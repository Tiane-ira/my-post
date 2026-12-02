#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod doc_share;
mod file_db;
mod models;
mod network;
mod sse;
mod state;
mod ws_proxy;

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use chrono::Utc;
use serde::Serialize;
use serde_json::Value;
use single_instance::SingleInstance;
use std::collections::HashMap;
use std::fs::{self, OpenOptions};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::Duration;
use tauri::{
    api::dialog::blocking::FileDialogBuilder, AppHandle, CustomMenuItem, Manager, State,
    SystemTray, SystemTrayEvent, SystemTrayMenu, SystemTrayMenuItem, WindowBuilder, WindowEvent,
    WindowUrl,
};
use tokio_util::sync::CancellationToken;

use models::{
    ApiTreeNode, DocShareItem, DocShareRecord, EnvironmentInfo, GlobalParams, HttpResponseResult,
    ProjectInfo, RequestOptions, ShareCreateResult, ShareServerInfo,
};
use sse::SseStartOptions;
use state::{AppState, WsControlMsg};
use ws_proxy::WsConnectOptions;

#[derive(Debug, Clone, Serialize)]
struct OpenedFileResult {
    #[serde(rename = "filePath")]
    file_path: String,
    #[serde(rename = "fileName")]
    file_name: String,
}

#[derive(Debug, Clone, Serialize)]
struct ReadDocFileResult {
    #[serde(rename = "filePath")]
    file_path: String,
    #[serde(rename = "fileName")]
    file_name: String,
    content: String,
}

#[cfg(target_os = "linux")]
fn configure_linux_runtime_env() {
    // 1. Disable DMABUF renderer by default to avoid white/black screen on VMs / domestic GPUs
    let force_gpu = std::env::args().any(|a| a == "--enable-gpu")
        || std::env::var("MYPOST_ENABLE_GPU").as_deref() == Ok("1");
    if !force_gpu && std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    }

    // 2. Probe unprivileged user namespaces; disable WebKitGTK bwrap sandbox when restricted
    let userns_disabled = fs::read_to_string("/proc/sys/kernel/unprivileged_userns_clone")
        .map(|s| s.trim() == "0")
        .unwrap_or(false);
    let in_container = Path::new("/.dockerenv").exists()
        || Path::new("/run/.containerenv").exists()
        || std::env::var_os("container").is_some();

    if (userns_disabled || in_container)
        && std::env::var_os("WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS").is_none()
    {
        std::env::set_var("WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS", "1");
    }

    // 3. Ensure TMPDIR points to a writable user-owned directory
    let current_tmp = std::env::var("TMPDIR").unwrap_or_default();
    if current_tmp.is_empty() || current_tmp == "/tmp" || current_tmp == "/tmp/" {
        let cache_base = std::env::var("XDG_CACHE_HOME")
            .ok()
            .filter(|s| !s.is_empty())
            .map(PathBuf::from)
            .or_else(|| dirs::cache_dir())
            .or_else(|| dirs::home_dir().map(|h| h.join(".cache")));
        if let Some(base) = cache_base {
            let safe_tmp = base.join("mypost_tmp");
            if fs::create_dir_all(&safe_tmp).is_ok() {
                std::env::set_var("TMPDIR", safe_tmp);
            }
        }
    }
}

fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_always_on_top(true);
        let _ = win.set_focus();
        let _ = win.set_always_on_top(false);
    }
}

fn notify_existing_instance(port_file: &Path) {
    if let Ok(port_str) = fs::read_to_string(port_file) {
        if let Ok(port) = port_str.trim().parse::<u16>() {
            if let Ok(mut stream) =
                TcpStream::connect_timeout(&format!("127.0.0.1:{}", port).parse().unwrap(), Duration::from_millis(800))
            {
                let _ = stream.write_all(b"SHOW\n");
            }
        }
    }
}

fn start_wakeup_listener(app: AppHandle, port_file: PathBuf) {
    std::thread::spawn(move || {
        if let Ok(listener) = TcpListener::bind("127.0.0.1:0") {
            if let Ok(addr) = listener.local_addr() {
                let _ = fs::write(&port_file, addr.port().to_string());
            }
            for stream in listener.incoming().flatten() {
                let mut s = stream;
                let mut buf = [0u8; 32];
                if let Ok(n) = s.read(&mut buf) {
                    if String::from_utf8_lossy(&buf[..n]).contains("SHOW") {
                        show_main_window(&app);
                    }
                }
            }
        }
    });
}

// ---------------- Window & App Commands ----------------

#[tauri::command]
fn window_minimize(app: AppHandle) {
    if let Some(w) = app.get_window("main") {
        let _ = w.minimize();
    }
}

#[tauri::command]
fn window_maximize(app: AppHandle) {
    if let Some(w) = app.get_window("main") {
        if w.is_maximized().unwrap_or(false) {
            let _ = w.unmaximize();
        } else {
            let _ = w.maximize();
        }
    }
}

#[tauri::command]
fn window_close(app: AppHandle, state: State<'_, AppState>) {
    if let Some(w) = app.get_window("main") {
        if !state.is_quitting.load(Ordering::SeqCst) && state.close_to_tray.load(Ordering::SeqCst) {
            let _ = w.hide();
        } else {
            let _ = w.close();
        }
    }
}

#[tauri::command]
fn window_is_maximized(app: AppHandle) -> bool {
    app.get_window("main")
        .and_then(|w| w.is_maximized().ok())
        .unwrap_or(false)
}

#[tauri::command]
fn app_show_main_window(app: AppHandle) {
    if let Some(w) = app.get_window("main") {
        let _ = w.show();
    }
}

#[tauri::command]
async fn app_quit(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    state.is_quitting.store(true, Ordering::SeqCst);
    state.doc_share.stop().await;
    app.exit(0);
    Ok(())
}

#[tauri::command]
fn app_get_close_to_tray(state: State<'_, AppState>) -> bool {
    state.close_to_tray.load(Ordering::SeqCst)
}

#[tauri::command]
fn app_set_close_to_tray(enabled: bool, state: State<'_, AppState>) -> bool {
    state.close_to_tray.store(enabled, Ordering::SeqCst);
    enabled
}

#[tauri::command]
fn app_write_debug_log(text: String, state: State<'_, AppState>) {
    let log_file = state.file_db.get_user_data_dir().join("runtime_error.log");
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(log_file) {
        let _ = writeln!(file, "[{}] {}\n", Utc::now().to_rfc3339(), text);
    }
    eprintln!("[debug-log] {}", text);
}

// ---------------- FileDB Commands ----------------

#[tauri::command]
fn db_list_projects(state: State<'_, AppState>) -> Vec<ProjectInfo> {
    state.file_db.list_projects()
}

#[tauri::command]
fn db_create_project(
    name: String,
    intro: Option<String>,
    custom_path: Option<String>,
    state: State<'_, AppState>,
) -> ProjectInfo {
    state
        .file_db
        .create_project(&name, intro.as_deref(), custom_path.as_deref())
}

#[tauri::command]
fn db_update_project(
    project_id: String,
    updates: Value,
    state: State<'_, AppState>,
) -> Option<ProjectInfo> {
    let name = updates.get("name").and_then(|v| v.as_str());
    let intro = updates.get("intro").and_then(|v| v.as_str());
    state.file_db.update_project(&project_id, name, intro)
}

#[tauri::command]
fn db_delete_project(
    project_id: String,
    delete_files: Option<bool>,
    state: State<'_, AppState>,
) -> bool {
    state
        .file_db
        .delete_project(&project_id, delete_files.unwrap_or(false))
}

#[tauri::command]
fn db_get_project_tree(project_id: String, state: State<'_, AppState>) -> Vec<ApiTreeNode> {
    state.file_db.get_project_tree(&project_id)
}

#[tauri::command]
fn db_save_project_tree(
    project_id: String,
    items: Vec<ApiTreeNode>,
    state: State<'_, AppState>,
) -> bool {
    state.file_db.save_project_tree(&project_id, items)
}

#[tauri::command]
fn db_get_api_detail(
    project_id: String,
    target_id: String,
    state: State<'_, AppState>,
) -> Option<Value> {
    state.file_db.get_api_detail(&project_id, &target_id)
}

#[tauri::command]
fn db_save_api_detail(
    project_id: String,
    target_id: String,
    detail: Value,
    state: State<'_, AppState>,
) -> bool {
    state
        .file_db
        .save_api_detail(&project_id, &target_id, detail)
}

#[tauri::command]
fn db_delete_api(project_id: String, target_id: String, state: State<'_, AppState>) -> bool {
    state.file_db.delete_api(&project_id, &target_id)
}

#[tauri::command]
fn db_batch_import_apis(
    project_id: String,
    api_details: Vec<Value>,
    tree: Vec<ApiTreeNode>,
    state: State<'_, AppState>,
) -> bool {
    state
        .file_db
        .batch_import_apis(&project_id, api_details, tree)
}

#[tauri::command]
fn db_clear_project_apis(project_id: String, state: State<'_, AppState>) -> bool {
    state.file_db.clear_project_apis(&project_id)
}

#[tauri::command]
fn db_move_api(
    project_id: String,
    target_id: String,
    new_parent_id: String,
    state: State<'_, AppState>,
) -> bool {
    state
        .file_db
        .move_api(&project_id, &target_id, &new_parent_id)
}

#[tauri::command]
fn db_save_response_example(
    project_id: String,
    target_id: String,
    example: Value,
    state: State<'_, AppState>,
) -> bool {
    state
        .file_db
        .save_response_example(&project_id, &target_id, example)
}

#[tauri::command]
fn db_get_envs(project_id: String, state: State<'_, AppState>) -> Vec<EnvironmentInfo> {
    state.file_db.get_envs(&project_id)
}

#[tauri::command]
fn db_save_env(project_id: String, env: EnvironmentInfo, state: State<'_, AppState>) -> bool {
    state.file_db.save_env(&project_id, env)
}

#[tauri::command]
fn db_delete_env(project_id: String, env_id: String, state: State<'_, AppState>) -> bool {
    state.file_db.delete_env(&project_id, &env_id)
}

#[tauri::command]
fn db_get_global_params(project_id: String, state: State<'_, AppState>) -> GlobalParams {
    state.file_db.get_global_params(&project_id)
}

#[tauri::command]
fn db_save_global_params(
    project_id: String,
    params: Value,
    state: State<'_, AppState>,
) -> bool {
    state.file_db.save_global_params(&project_id, params)
}

// ---------------- Network Engine Commands ----------------

#[tauri::command]
async fn net_send_request(
    api: Value,
    env_vars: HashMap<String, String>,
    global_vars: HashMap<String, String>,
    pre_url: Option<String>,
    request_id: Option<String>,
    options: Option<RequestOptions>,
    state: State<'_, AppState>,
) -> Result<HttpResponseResult, String> {
    let token = CancellationToken::new();
    if let Some(ref rid) = request_id {
        let mut guard = state.active_requests.lock().await;
        guard.insert(rid.clone(), token.clone());
    }

    let result = network::execute_request(
        api,
        env_vars,
        global_vars,
        pre_url.unwrap_or_default(),
        token,
        options,
    )
    .await;

    if let Some(ref rid) = request_id {
        let mut guard = state.active_requests.lock().await;
        guard.remove(rid);
    }

    Ok(result)
}

#[tauri::command]
async fn net_cancel_request(request_id: String, state: State<'_, AppState>) -> Result<bool, String> {
    let mut guard = state.active_requests.lock().await;
    if let Some(token) = guard.remove(&request_id) {
        token.cancel();
        return Ok(true);
    }
    Ok(false)
}

#[tauri::command]
async fn net_fetch_doc_url(url: String) -> Result<String, String> {
    network::fetch_doc_url(&url).await
}

// ---------------- Dialog & Shell Commands ----------------

#[tauri::command]
async fn dialog_open_file() -> Result<Option<OpenedFileResult>, String> {
    tokio::task::spawn_blocking(|| {
        let picked = FileDialogBuilder::new().pick_file();
        picked.map(|p| OpenedFileResult {
            file_name: p
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("")
                .to_string(),
            file_path: p.to_string_lossy().to_string(),
        })
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn dialog_read_doc_file() -> Result<Option<ReadDocFileResult>, String> {
    tokio::task::spawn_blocking(|| {
        let picked = FileDialogBuilder::new()
            .add_filter(
                "API Document (*.json, *.yaml, *.yml)",
                &["json", "yaml", "yml", "txt"],
            )
            .add_filter("All Files", &["*"])
            .pick_file();
        let Some(p) = picked else {
            return Ok(None);
        };
        let raw = fs::read_to_string(&p).map_err(|e| e.to_string())?;
        let content = raw.trim_start_matches('\u{feff}').to_string();
        Ok(Some(ReadDocFileResult {
            file_name: p
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("")
                .to_string(),
            file_path: p.to_string_lossy().to_string(),
            content,
        }))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn dialog_select_directory() -> Result<Option<String>, String> {
    tokio::task::spawn_blocking(|| {
        FileDialogBuilder::new()
            .pick_folder()
            .map(|p| p.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn dialog_save_file(
    default_path: String,
    content: String,
    is_base64: Option<bool>,
) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || {
        let mut builder = FileDialogBuilder::new();
        if !default_path.is_empty() {
            builder = builder.set_file_name(&default_path);
        }
        let Some(dest) = builder.save_file() else {
            return Ok(false);
        };
        if is_base64.unwrap_or(false) {
            let bytes = BASE64.decode(content.as_bytes()).map_err(|e| e.to_string())?;
            fs::write(dest, bytes).map_err(|e| e.to_string())?;
        } else {
            fs::write(dest, content.as_bytes()).map_err(|e| e.to_string())?;
        }
        Ok(true)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn shell_open_path(target_path: String) -> bool {
    if target_path.trim().is_empty() {
        return false;
    }
    #[cfg(target_os = "windows")]
    let res = std::process::Command::new("explorer")
        .arg(&target_path)
        .spawn();
    #[cfg(target_os = "macos")]
    let res = std::process::Command::new("open").arg(&target_path).spawn();
    #[cfg(target_os = "linux")]
    let res = std::process::Command::new("xdg-open")
        .arg(&target_path)
        .spawn();

    res.is_ok()
}

#[tauri::command]
fn shell_open_external(app: AppHandle, url: String) -> Result<(), String> {
    tauri::api::shell::open(&app.shell_scope(), url, None).map_err(|e| e.to_string())
}

// ---------------- LAN Share Commands ----------------

#[tauri::command]
async fn share_create_doc_share(
    record: DocShareRecord,
    state: State<'_, AppState>,
) -> Result<ShareCreateResult, String> {
    Ok(state.doc_share.register_share(record).await)
}

#[tauri::command]
async fn share_list_doc_shares(state: State<'_, AppState>) -> Result<Vec<DocShareItem>, String> {
    Ok(state.doc_share.list_shares().await)
}

#[tauri::command]
async fn share_delete_doc_share(
    share_id: String,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    Ok(state.doc_share.delete_share(&share_id).await)
}

#[tauri::command]
async fn share_clear_all_doc_shares(state: State<'_, AppState>) -> Result<bool, String> {
    Ok(state.doc_share.clear_all_shares().await)
}

#[tauri::command]
async fn share_get_server_info(state: State<'_, AppState>) -> Result<ShareServerInfo, String> {
    Ok(state.doc_share.get_server_info().await)
}

// ---------------- SSE Commands ----------------

#[tauri::command]
async fn sse_start(
    app: AppHandle,
    stream_id: String,
    options: SseStartOptions,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    let token = CancellationToken::new();
    {
        let mut guard = state.active_sse_streams.lock().await;
        if let Some(prev) = guard.remove(&stream_id) {
            prev.cancel();
        }
        guard.insert(stream_id.clone(), token.clone());
    }

    let streams_map = state.active_sse_streams.clone();
    let sid = stream_id.clone();
    tokio::spawn(async move {
        sse::start_sse_stream(app, sid.clone(), options, token).await;
        let mut guard = streams_map.lock().await;
        guard.remove(&sid);
    });

    Ok(true)
}

#[tauri::command]
async fn sse_stop(stream_id: String, state: State<'_, AppState>) -> Result<bool, String> {
    let mut guard = state.active_sse_streams.lock().await;
    if let Some(token) = guard.remove(&stream_id) {
        token.cancel();
    }
    Ok(true)
}

// ---------------- WebSocket Proxy Commands ----------------

#[tauri::command]
async fn ws_connect(
    app: AppHandle,
    conn_id: String,
    options: WsConnectOptions,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    // Close existing connection if reusing conn_id
    {
        let mut guard = state.active_ws_conns.lock().await;
        if let Some(prev) = guard.remove(&conn_id) {
            let _ = prev
                .tx
                .send(WsControlMsg::Close(1000, "Replaced".to_string()));
        }
    }

    let conns_map = state.active_ws_conns.clone();
    tokio::spawn(async move {
        ws_proxy::connect_websocket(app, conn_id, options, conns_map).await;
    });
    Ok(true)
}

#[tauri::command]
async fn ws_send(
    conn_id: String,
    message: String,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    let guard = state.active_ws_conns.lock().await;
    if let Some(handle) = guard.get(&conn_id) {
        handle
            .tx
            .send(WsControlMsg::Text(message))
            .map_err(|e| e.to_string())?;
        return Ok(true);
    }
    Err("WebSocket 连接未建立或已断开".to_string())
}

#[tauri::command]
async fn ws_disconnect(
    conn_id: String,
    code: Option<u16>,
    reason: Option<String>,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    let mut guard = state.active_ws_conns.lock().await;
    if let Some(handle) = guard.remove(&conn_id) {
        let _ = handle.tx.send(WsControlMsg::Close(
            code.unwrap_or(1000),
            reason.unwrap_or_else(|| "User closed".to_string()),
        ));
        return Ok(true);
    }
    Ok(false)
}

fn build_tray() -> SystemTray {
    let show = CustomMenuItem::new("show".to_string(), "显示主窗口");
    let hide = CustomMenuItem::new("hide".to_string(), "最小化到托盘");
    let quit = CustomMenuItem::new("quit".to_string(), "退出 mypost");
    let tray_menu = SystemTrayMenu::new()
        .add_item(show)
        .add_item(hide)
        .add_native_item(SystemTrayMenuItem::Separator)
        .add_item(quit);
    SystemTray::new()
        .with_menu(tray_menu)
        .with_tooltip("mypost - 专为个人打造的纯本地 API 调试与管理工具")
}

fn main() {
    #[cfg(target_os = "linux")]
    configure_linux_runtime_env();

    let app_state = AppState::new();
    let instance_port_file = app_state.file_db.get_user_data_dir().join("instance.port");

    let instance_lock = SingleInstance::new("com.tiane.mypost").ok();
    if let Some(ref lock) = instance_lock {
        if !lock.is_single() {
            notify_existing_instance(&instance_port_file);
            return;
        }
    }

    let doc_share_arc = app_state.doc_share.clone();
    let last_maximized = Arc::new(std::sync::atomic::AtomicBool::new(false));

    tauri::Builder::default()
        .manage(app_state)
        .system_tray(build_tray())
        .on_system_tray_event(|app, event| match event {
            SystemTrayEvent::LeftClick { .. } => {
                if let Some(w) = app.get_window("main") {
                    let visible = w.is_visible().unwrap_or(false);
                    let focused = w.is_focused().unwrap_or(false);
                    if visible && focused {
                        let _ = w.hide();
                    } else {
                        show_main_window(app);
                    }
                } else {
                    show_main_window(app);
                }
            }
            SystemTrayEvent::DoubleClick { .. } => {
                show_main_window(app);
            }
            SystemTrayEvent::MenuItemClick { id, .. } => match id.as_str() {
                "show" => show_main_window(app),
                "hide" => {
                    if let Some(w) = app.get_window("main") {
                        let _ = w.hide();
                    }
                }
                "quit" => {
                    let state = app.state::<AppState>();
                    state.is_quitting.store(true, Ordering::SeqCst);
                    let ds = state.doc_share.clone();
                    tauri::async_runtime::block_on(async move {
                        ds.stop().await;
                    });
                    app.exit(0);
                }
                _ => {}
            },
            _ => {}
        })
        .setup(move |app| {
            let app_handle = app.handle();
            start_wakeup_listener(app_handle.clone(), instance_port_file.clone());

            let builder = WindowBuilder::new(app, "main", WindowUrl::App("index.html".into()))
                .title("mypost")
                .inner_size(1280.0, 820.0)
                .min_inner_size(980.0, 640.0)
                .center()
                .visible(false)
                .disable_file_drop_handler();

            #[cfg(target_os = "macos")]
            let builder = builder
                .decorations(true)
                .title_bar_style(tauri::TitleBarStyle::Overlay)
                .hidden_title(true);

            #[cfg(not(target_os = "macos"))]
            let builder = builder.decorations(false);

            let main_win = builder.build()?;

            // Fallback timer: ensure window appears even if frontend event is delayed
            let win_fallback = main_win.clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(2500));
                if !win_fallback.is_visible().unwrap_or(true) {
                    let _ = win_fallback.show();
                }
            });

            // Start LAN DocShareServer asynchronously in background
            let ds = doc_share_arc.clone();
            tauri::async_runtime::spawn(async move {
                if let Err(e) = ds.start(30990).await {
                    eprintln!("[main] Failed to auto-start DocShareServer: {}", e);
                }
            });

            Ok(())
        })
        .on_window_event(move |event| {
            let win = event.window();
            match event.event() {
                WindowEvent::CloseRequested { api, .. } => {
                    let app = win.app_handle();
                    let state = app.state::<AppState>();
                    if !state.is_quitting.load(Ordering::SeqCst)
                        && state.close_to_tray.load(Ordering::SeqCst)
                    {
                        api.prevent_close();
                        let _ = win.hide();
                        let _ = state
                            .has_shown_tray_hint
                            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst);
                    }
                }
                WindowEvent::Resized(_) => {
                    if let Ok(is_max) = win.is_maximized() {
                        let prev = last_maximized.swap(is_max, Ordering::SeqCst);
                        if prev != is_max {
                            let _ = win.emit("window:maximized-changed", is_max);
                        }
                    }
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            window_minimize,
            window_maximize,
            window_close,
            window_is_maximized,
            app_show_main_window,
            app_quit,
            app_get_close_to_tray,
            app_set_close_to_tray,
            app_write_debug_log,
            db_list_projects,
            db_create_project,
            db_update_project,
            db_delete_project,
            db_get_project_tree,
            db_save_project_tree,
            db_get_api_detail,
            db_save_api_detail,
            db_delete_api,
            db_batch_import_apis,
            db_clear_project_apis,
            db_move_api,
            db_save_response_example,
            db_get_envs,
            db_save_env,
            db_delete_env,
            db_get_global_params,
            db_save_global_params,
            net_send_request,
            net_cancel_request,
            net_fetch_doc_url,
            dialog_open_file,
            dialog_read_doc_file,
            dialog_select_directory,
            dialog_save_file,
            shell_open_path,
            shell_open_external,
            share_create_doc_share,
            share_list_doc_shares,
            share_delete_doc_share,
            share_clear_all_doc_shares,
            share_get_server_info,
            sse_start,
            sse_stop,
            ws_connect,
            ws_send,
            ws_disconnect,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
