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
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
use tokio_util::sync::CancellationToken;

use models::{
    ApiTreeNode, DocShareItem, DocShareRecord, EnvironmentInfo, GlobalParams, HttpResponseResult,
    ProjectInfo, RequestOptions, ShareCreateResult, ShareServerInfo, WindowState,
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
    // 1. Disable AT-SPI accessibility bridge by default to prevent synchronous D-Bus deadlocks
    //    when focusing contenteditable / CodeMirror editors under WebKitGTK 4.1 on Linux desktops.
    let enable_a11y = std::env::args().any(|a| a == "--enable-a11y")
        || std::env::var("MYPOST_ENABLE_A11Y").as_deref() == Ok("1");
    if !enable_a11y {
        if std::env::var_os("NO_AT_BRIDGE").is_none() {
            std::env::set_var("NO_AT_BRIDGE", "1");
        }
        if std::env::var_os("GTK_A11Y").is_none() {
            std::env::set_var("GTK_A11Y", "none");
        }
    }

    // 2. Disable DMABUF renderer & accelerated compositing by default to avoid GPU/compositor
    //    deadlocks, white/black screens, and UI freezes on Linux WebKitGTK 4.1 (NVIDIA/Mesa/Wayland).
    let force_gpu = std::env::args().any(|a| a == "--enable-gpu")
        || std::env::var("MYPOST_ENABLE_GPU").as_deref() == Ok("1");
    if !force_gpu {
        if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
            std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
        }
        if std::env::var_os("WEBKIT_DISABLE_COMPOSITING_MODE").is_none() {
            std::env::set_var("WEBKIT_DISABLE_COMPOSITING_MODE", "1");
        }
    } else if std::env::var_os("__NV_DISABLE_EXPLICIT_SYNC").is_none() {
        std::env::set_var("__NV_DISABLE_EXPLICIT_SYNC", "1");
    }

    // 3. Probe unprivileged user namespaces; disable WebKitGTK bwrap sandbox when restricted
    let userns_disabled = fs::read_to_string("/proc/sys/kernel/unprivileged_userns_clone")
        .map(|s| s.trim() == "0")
        .unwrap_or(false);
    let apparmor_userns_restricted =
        fs::read_to_string("/proc/sys/kernel/apparmor_restrict_unprivileged_userns")
            .map(|s| s.trim() == "1")
            .unwrap_or(false);
    let in_container = Path::new("/.dockerenv").exists()
        || Path::new("/run/.containerenv").exists()
        || std::env::var_os("container").is_some();

    if (userns_disabled || apparmor_userns_restricted || in_container)
        && std::env::var_os("WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS").is_none()
    {
        std::env::set_var("WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS", "1");
    }

    // 4. Ensure TMPDIR points to a writable user-owned directory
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

fn is_rect_visible_on_bounds(
    x: i32,
    y: i32,
    w: u32,
    h: u32,
    monitors: &[(i32, i32, u32, u32)],
) -> bool {
    if monitors.is_empty() {
        return true;
    }
    let win_right = x.saturating_add(w as i32);
    let win_bottom = y.saturating_add(h as i32);
    monitors.iter().any(|&(mx, my, mw, mh)| {
        let mon_right = mx.saturating_add(mw as i32);
        let mon_bottom = my.saturating_add(mh as i32);
        let overlap_w = win_right.min(mon_right) - x.max(mx);
        let overlap_h = win_bottom.min(mon_bottom) - y.max(my);
        overlap_w >= 100 && overlap_h >= 60 && y >= my - 20 && y < mon_bottom - 40
    })
}

fn center_rect_on_monitor(
    width: u32,
    height: u32,
    monitor: (i32, i32, u32, u32),
) -> (i32, i32) {
    let (mx, my, mw, mh) = monitor;
    let dx = (mw as i32 - width as i32) / 2;
    let dy = (mh as i32 - height as i32) / 2;
    (mx.saturating_add(dx.max(0)), my.saturating_add(dy.max(0)))
}

fn reveal_window(win: &tauri::WebviewWindow, state: &AppState) {
    let should_maximize = state.pending_restore_maximize.load(Ordering::SeqCst);
    if should_maximize {
        // Keep pending_restore_maximize true while maximize/show emit OS resize events
        let _ = win.maximize();
        let _ = win.show();
        state.pending_restore_maximize.store(false, Ordering::SeqCst);
        let _ = win.emit("window:maximized-changed", true);
    } else {
        let _ = win.show();
    }
}

fn flush_window_state(state: &AppState) {
    if !state.window_state_dirty.swap(false, Ordering::SeqCst) {
        return;
    }
    let snapshot = state.window_state.lock().unwrap().clone();
    if let Some(ws) = snapshot {
        state.file_db.save_window_state(&ws);
    }
}

fn capture_live_window_state(win: &tauri::Window, state: &AppState) -> bool {
    if win.label() != "main"
        || !state.window_state_ready.load(Ordering::SeqCst)
        || state.pending_restore_maximize.load(Ordering::SeqCst)
    {
        return false;
    }
    if win.is_minimized().unwrap_or(false) || !win.is_visible().unwrap_or(false) {
        return false;
    }

    let is_max = win.is_maximized().unwrap_or(false);
    let mut guard = state.window_state.lock().unwrap();
    let next = if is_max {
        let mut ws = guard.clone().unwrap_or(WindowState {
            x: 0,
            y: 0,
            width: 1280,
            height: 820,
            maximized: true,
        });
        ws.maximized = true;
        // If maximized window moved to a different monitor (e.g. Win+Shift+Arrow), anchor restore coords to that monitor
        if let Ok(Some(mon)) = win.current_monitor() {
            let p = mon.position();
            let s = mon.size();
            let mon_bounds = (p.x, p.y, s.width, s.height);
            if !is_rect_visible_on_bounds(ws.x, ws.y, ws.width, ws.height, &[mon_bounds]) {
                let (cx, cy) = center_rect_on_monitor(ws.width, ws.height, mon_bounds);
                ws.x = cx;
                ws.y = cy;
            }
        }
        ws
    } else if let (Ok(pos), Ok(size)) = (win.outer_position(), win.inner_size()) {
        if size.width >= 200 && size.height >= 200 && pos.x > -30000 && pos.y > -30000 {
            WindowState {
                x: pos.x,
                y: pos.y,
                width: size.width,
                height: size.height,
                maximized: false,
            }
        } else {
            return false;
        }
    } else {
        return false;
    };

    if guard.as_ref() == Some(&next) {
        return false;
    }
    *guard = Some(next);
    state.window_state_dirty.store(true, Ordering::SeqCst);
    true
}

fn capture_and_flush_window_state(win: &tauri::Window, state: &AppState) {
    let _ = capture_live_window_state(win, state);
    flush_window_state(state);
}

fn record_window_state_change(win: &tauri::Window, state: &AppState) {
    if !capture_live_window_state(win, state) {
        return;
    }

    let seq = state.window_state_seq.fetch_add(1, Ordering::SeqCst) + 1;
    let file_db = state.file_db.clone();
    let ws_arc = state.window_state.clone();
    let dirty_arc = state.window_state_dirty.clone();
    let seq_arc = state.window_state_seq.clone();

    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(350)).await;
        if seq_arc.load(Ordering::SeqCst) == seq && dirty_arc.swap(false, Ordering::SeqCst) {
            let snapshot = ws_arc.lock().unwrap().clone();
            if let Some(ws) = snapshot {
                file_db.save_window_state(&ws);
            }
        }
    });
}

fn restore_main_window_state(win: &tauri::WebviewWindow, state: &AppState) {
    let saved = state.file_db.get_window_state();
    if let Some(ws) = saved {
        let monitors: Vec<(i32, i32, u32, u32)> = win
            .available_monitors()
            .unwrap_or_default()
            .into_iter()
            .map(|m| {
                let p = m.position();
                let s = m.size();
                (p.x, p.y, s.width, s.height)
            })
            .collect();

        let mut width = ws.width.max(400);
        let mut height = ws.height.max(300);
        let mut restored_x = ws.x;
        let mut restored_y = ws.y;

        if is_rect_visible_on_bounds(ws.x, ws.y, width, height, &monitors) {
            let _ = win.set_position(tauri::PhysicalPosition::new(ws.x, ws.y));
            let _ = win.set_size(tauri::PhysicalSize::new(width, height));
            // Re-apply position after size to prevent Windows mixed-DPI WM_DPICHANGED drift
            let _ = win.set_position(tauri::PhysicalPosition::new(ws.x, ws.y));
        } else {
            if let Ok(Some(primary)) = win.primary_monitor() {
                let ps = primary.size();
                width = width.min(ps.width.max(400));
                height = height.min(ps.height.max(300));
            }
            let _ = win.set_size(tauri::PhysicalSize::new(width, height));
            let _ = win.center();
            if let Ok(pos) = win.outer_position() {
                restored_x = pos.x;
                restored_y = pos.y;
            }
        }

        if ws.maximized {
            state.pending_restore_maximize.store(true, Ordering::SeqCst);
        }
        *state.window_state.lock().unwrap() = Some(WindowState {
            x: restored_x,
            y: restored_y,
            width,
            height,
            maximized: ws.maximized,
        });
    } else {
        let _ = win.center();
        if let (Ok(pos), Ok(size)) = (win.outer_position(), win.inner_size()) {
            if size.width >= 200 && size.height >= 200 && pos.x > -30000 && pos.y > -30000 {
                *state.window_state.lock().unwrap() = Some(WindowState {
                    x: pos.x,
                    y: pos.y,
                    width: size.width,
                    height: size.height,
                    maximized: false,
                });
                state.window_state_dirty.store(true, Ordering::SeqCst);
            }
        }
    }
    state.window_state_ready.store(true, Ordering::SeqCst);
}

fn show_main_window(app: &AppHandle) {
    let app_handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(win) = app_handle.get_webview_window("main") {
            let state = app_handle.state::<AppState>();
            let _ = win.unminimize();
            reveal_window(&win, &state);
            let _ = win.set_always_on_top(true);
            let _ = win.set_focus();
            let _ = win.set_always_on_top(false);
        }
    });
}

fn send_instance_command(port_file: &Path, cmd: &[u8]) -> bool {
    if let Ok(port_str) = fs::read_to_string(port_file) {
        if let Ok(port) = port_str.trim().parse::<u16>() {
            if let Ok(addr) = format!("127.0.0.1:{}", port).parse() {
                if let Ok(mut stream) =
                    TcpStream::connect_timeout(&addr, Duration::from_millis(800))
                {
                    let ok = stream.write_all(cmd).is_ok() && stream.flush().is_ok();
                    let _ = stream.shutdown(std::net::Shutdown::Both);
                    return ok;
                }
            }
        }
    }
    false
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
                    let msg = String::from_utf8_lossy(&buf[..n]);
                    if msg.contains("QUIT") {
                        let app_handle = app.clone();
                        let state = app_handle.state::<AppState>();
                        flush_window_state(&state);
                        state.is_quitting.store(true, Ordering::SeqCst);
                        let ds = state.doc_share.clone();
                        tauri::async_runtime::block_on(async move {
                            ds.stop().await;
                        });
                        app_handle.exit(0);
                        break;
                    } else if msg.contains("SHOW") {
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
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.minimize();
    }
}

#[tauri::command]
fn window_maximize(app: AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        if w.is_maximized().unwrap_or(false) {
            let _ = w.unmaximize();
        } else {
            let _ = w.maximize();
        }
    }
}

#[tauri::command]
fn window_close(app: AppHandle, state: State<'_, AppState>) {
    if let Some(w) = app.get_webview_window("main") {
        capture_and_flush_window_state(&w.as_ref().window(), &state);
        if !state.is_quitting.load(Ordering::SeqCst) && state.close_to_tray.load(Ordering::SeqCst) {
            let _ = w.hide();
        } else {
            let _ = w.close();
        }
    }
}

#[tauri::command]
fn window_is_maximized(app: AppHandle) -> bool {
    app.get_webview_window("main")
        .and_then(|w| w.is_maximized().ok())
        .unwrap_or(false)
}

#[tauri::command]
fn app_show_main_window(app: AppHandle, state: State<'_, AppState>) {
    if let Some(w) = app.get_webview_window("main") {
        reveal_window(&w, &state);
    }
}

#[tauri::command]
async fn app_quit(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("main") {
        capture_and_flush_window_state(&w.as_ref().window(), &state);
    } else {
        flush_window_state(&state);
    }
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

#[tauri::command]
fn db_get_workspace_state(state: State<'_, AppState>) -> Option<Value> {
    state.file_db.get_workspace_state()
}

#[tauri::command]
fn db_save_workspace_state(workspace: Value, state: State<'_, AppState>) -> bool {
    state.file_db.save_workspace_state(workspace)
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
async fn dialog_open_file(app: AppHandle) -> Result<Option<OpenedFileResult>, String> {
    tokio::task::spawn_blocking(move || {
        let picked = app.dialog().file().blocking_pick_file();
        let Some(fp) = picked else {
            return Ok(None);
        };
        let p = fp.into_path().map_err(|e| e.to_string())?;
        Ok(Some(OpenedFileResult {
            file_name: p
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("")
                .to_string(),
            file_path: p.to_string_lossy().to_string(),
        }))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn dialog_read_doc_file(app: AppHandle) -> Result<Option<ReadDocFileResult>, String> {
    tokio::task::spawn_blocking(move || {
        let picked = app
            .dialog()
            .file()
            .add_filter(
                "API Document (*.json, *.yaml, *.yml)",
                &["json", "yaml", "yml", "txt"],
            )
            .add_filter("All Files", &["*"])
            .blocking_pick_file();
        let Some(fp) = picked else {
            return Ok(None);
        };
        let p = fp.into_path().map_err(|e| e.to_string())?;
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
async fn dialog_select_directory(app: AppHandle) -> Result<Option<String>, String> {
    tokio::task::spawn_blocking(move || {
        let picked = app.dialog().file().blocking_pick_folder();
        let Some(fp) = picked else {
            return Ok(None);
        };
        let p = fp.into_path().map_err(|e| e.to_string())?;
        Ok(Some(p.to_string_lossy().to_string()))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn dialog_save_file(
    app: AppHandle,
    default_path: String,
    content: String,
    is_base64: Option<bool>,
) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || {
        let mut builder = app.dialog().file();
        if !default_path.is_empty() {
            builder = builder.set_file_name(&default_path);
        }
        let Some(fp) = builder.blocking_save_file() else {
            return Ok(false);
        };
        let dest = fp.into_path().map_err(|e| e.to_string())?;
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
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| e.to_string())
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

fn setup_tray(app: &tauri::App) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "显示主窗口", true, None::<&str>)?;
    let hide = MenuItem::with_id(app, "hide", "最小化到托盘", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", "退出 mypost", true, None::<&str>)?;
    let tray_menu = Menu::with_items(app, &[&show, &hide, &separator, &quit])?;

    let _tray = TrayIconBuilder::new()
        .icon(tauri::include_image!("icons/icon.png"))
        .menu(&tray_menu)
        .tooltip("mypost - 专为个人打造的纯本地 API 调试与管理工具")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_main_window(app),
            "hide" => {
                if let Some(w) = app.get_webview_window("main") {
                    let state = app.state::<AppState>();
                    capture_and_flush_window_state(&w.as_ref().window(), &state);
                    let _ = w.hide();
                }
            }
            "quit" => {
                let state = app.state::<AppState>();
                if let Some(w) = app.get_webview_window("main") {
                    capture_and_flush_window_state(&w.as_ref().window(), &state);
                } else {
                    flush_window_state(&state);
                }
                state.is_quitting.store(true, Ordering::SeqCst);
                let ds = state.doc_share.clone();
                tauri::async_runtime::block_on(async move {
                    ds.stop().await;
                });
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| match event {
            TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } => {
                let app = tray.app_handle();
                if let Some(w) = app.get_webview_window("main") {
                    let visible = w.is_visible().unwrap_or(false);
                    let focused = w.is_focused().unwrap_or(false);
                    if visible && focused {
                        let state = app.state::<AppState>();
                        capture_and_flush_window_state(&w.as_ref().window(), &state);
                        let _ = w.hide();
                    } else {
                        show_main_window(app);
                    }
                } else {
                    show_main_window(app);
                }
            }
            TrayIconEvent::DoubleClick {
                button: MouseButton::Left,
                ..
            } => {
                show_main_window(tray.app_handle());
            }
            _ => {}
        })
        .build(app)?;

    Ok(())
}

fn main() {
    #[cfg(target_os = "linux")]
    configure_linux_runtime_env();

    let app_state = AppState::new();
    let instance_id = if cfg!(debug_assertions) {
        "com.tiane.mypost.dev"
    } else {
        "com.tiane.mypost"
    };
    let port_file_name = if cfg!(debug_assertions) {
        "instance.dev.port"
    } else {
        "instance.port"
    };
    let instance_port_file = app_state.file_db.get_user_data_dir().join(port_file_name);

    let mut instance_lock = SingleInstance::new(instance_id).ok();
    let is_single = instance_lock.as_ref().map(|l| l.is_single()).unwrap_or(true);
    if !is_single {
        if cfg!(debug_assertions) {
            drop(instance_lock.take());
            // In dev mode, terminate any stale dev instance left in tray so `tauri dev` can restart cleanly
            let _ = send_instance_command(&instance_port_file, b"QUIT\n");
            for _ in 0..20 {
                std::thread::sleep(Duration::from_millis(100));
                if let Ok(next_lock) = SingleInstance::new(instance_id) {
                    if next_lock.is_single() {
                        instance_lock = Some(next_lock);
                        break;
                    }
                }
            }
        } else {
            send_instance_command(&instance_port_file, b"SHOW\n");
            return;
        }
    }
    let _instance_lock = instance_lock;

    let doc_share_arc = app_state.doc_share.clone();
    let last_maximized = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let wakeup_port_file = instance_port_file.clone();
    let cleanup_port_file = instance_port_file.clone();

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_os::init())
        .plugin(tauri_plugin_opener::init())
        .manage(app_state)
        .setup(move |app| {
            setup_tray(app)?;

            let app_handle = app.handle().clone();
            start_wakeup_listener(app_handle, wakeup_port_file.clone());

            let builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("mypost")
                .inner_size(1280.0, 820.0)
                .min_inner_size(980.0, 640.0)
                .visible(false)
                .disable_drag_drop_handler();

            #[cfg(target_os = "macos")]
            let builder = builder
                .decorations(true)
                .title_bar_style(tauri::TitleBarStyle::Overlay)
                .hidden_title(true);

            #[cfg(not(target_os = "macos"))]
            let builder = builder.decorations(false);

            let main_win = builder.build()?;
            restore_main_window_state(&main_win, &app.state::<AppState>());

            // Fallback timer: ensure window appears even if frontend event is delayed
            let app_fallback = app.handle().clone();
            std::thread::spawn(move || {
                let delay_ms = if cfg!(debug_assertions) { 15000 } else { 2500 };
                std::thread::sleep(Duration::from_millis(delay_ms));
                let app_inner = app_fallback.clone();
                let _ = app_fallback.run_on_main_thread(move || {
                    if let Some(win) = app_inner.get_webview_window("main") {
                        if !win.is_visible().unwrap_or(true) {
                            let state = app_inner.state::<AppState>();
                            reveal_window(&win, &state);
                        }
                    }
                });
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
        .on_window_event(move |win, event| {
            match event {
                WindowEvent::CloseRequested { api, .. } => {
                    let app = win.app_handle();
                    let state = app.state::<AppState>();
                    capture_and_flush_window_state(win, &state);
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
                WindowEvent::Moved(_) => {
                    let state = win.app_handle().state::<AppState>();
                    record_window_state_change(win, &state);
                }
                WindowEvent::Resized(_) => {
                    if let Ok(is_max) = win.is_maximized() {
                        let prev = last_maximized.swap(is_max, Ordering::SeqCst);
                        if prev != is_max {
                            let _ = win.emit("window:maximized-changed", is_max);
                        }
                    }
                    let state = win.app_handle().state::<AppState>();
                    record_window_state_change(win, &state);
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
            db_get_workspace_state,
            db_save_workspace_state,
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
        .build(tauri::generate_context!())
        .expect("error while running tauri application");

    app.run(move |app_handle, event| {
        if let tauri::RunEvent::Exit = event {
            flush_window_state(&app_handle.state::<AppState>());
            let _ = fs::remove_file(&cleanup_port_file);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::{center_rect_on_monitor, is_rect_visible_on_bounds};

    #[test]
    fn test_window_bounds_visibility() {
        let monitors = vec![(0, 0, 1920, 1080), (1920, 0, 1920, 1080)];
        assert!(is_rect_visible_on_bounds(100, 100, 1280, 820, &monitors));
        // Windows invisible resize border offset (-8, 0)
        assert!(is_rect_visible_on_bounds(-8, 0, 1280, 820, &monitors));
        // Second monitor
        assert!(is_rect_visible_on_bounds(2000, 120, 1200, 800, &monitors));
        // Disconnected third monitor
        assert!(!is_rect_visible_on_bounds(4000, 100, 1280, 820, &monitors));
        // Minimized sentinel coordinates
        assert!(!is_rect_visible_on_bounds(-32000, -32000, 160, 28, &monitors));
        // Title bar stuck above top edge
        assert!(!is_rect_visible_on_bounds(100, -100, 1280, 820, &monitors));
    }

    #[test]
    fn test_center_rect_on_monitor() {
        assert_eq!(
            center_rect_on_monitor(1280, 820, (1920, 0, 1920, 1080)),
            (2240, 130)
        );
        // Oversized window clamps to monitor top-left
        assert_eq!(
            center_rect_on_monitor(2000, 1200, (-1920, 0, 1920, 1080)),
            (-1920, 0)
        );
    }
}
