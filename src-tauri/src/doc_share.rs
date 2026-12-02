use axum::{
    extract::{Path as AxumPath, Query, State as AxumState},
    http::{header, Method, StatusCode},
    response::{Html, IntoResponse, Response},
    routing::get,
    Router,
};
use chrono::Utc;
use std::collections::HashMap;
use std::fs;
use std::net::{IpAddr, SocketAddr};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tokio::net::TcpListener;
use tokio::sync::{Mutex, RwLock};
use tokio::task::JoinHandle;

use crate::models::{DocShareItem, DocShareRecord, ShareCreateResult, ShareServerInfo};

const DOC_SHARE_TEMPLATE: &str = include_str!("doc_share_template.html");

pub struct DocShareServer {
    port: RwLock<u16>,
    is_running: RwLock<bool>,
    shares: Arc<RwLock<HashMap<String, DocShareRecord>>>,
    storage_file: Option<PathBuf>,
    server_task: Mutex<Option<JoinHandle<()>>>,
}

impl DocShareServer {
    pub fn new(storage_dir: Option<&Path>) -> Self {
        let mut storage_file = None;
        let mut loaded = HashMap::new();

        if let Some(dir) = storage_dir {
            if !dir.exists() {
                let _ = fs::create_dir_all(dir);
            }
            let file_path = dir.join("doc-shares.json");
            if file_path.exists() {
                if let Ok(raw) = fs::read_to_string(&file_path) {
                    if let Ok(list) = serde_json::from_str::<Vec<DocShareRecord>>(&raw) {
                        for item in list {
                            if !item.share_id.is_empty() {
                                loaded.insert(item.share_id.clone(), item);
                            }
                        }
                    }
                }
            }
            storage_file = Some(file_path);
        }

        Self {
            port: RwLock::new(30990),
            is_running: RwLock::new(false),
            shares: Arc::new(RwLock::new(loaded)),
            storage_file,
            server_task: Mutex::new(None),
        }
    }

    async fn save_shares_to_disk(&self) {
        let Some(ref file_path) = self.storage_file else {
            return;
        };
        let list: Vec<DocShareRecord> = {
            let guard = self.shares.read().await;
            guard.values().cloned().collect()
        };
        if let Ok(content) = serde_json::to_string_pretty(&list) {
            let temp = file_path.with_extension(format!("{}.tmp", Utc::now().timestamp_millis()));
            if fs::write(&temp, &content).is_ok() {
                if fs::rename(&temp, file_path).is_err() {
                    let _ = fs::write(file_path, &content);
                    let _ = fs::remove_file(&temp);
                }
            } else {
                let _ = fs::write(file_path, &content);
            }
        }
    }

    pub fn get_lan_ips(&self) -> Vec<String> {
        let mut ips = Vec::new();
        if let Ok(ifaces) = local_ip_address::list_afinet_netifas() {
            for (_name, ip) in ifaces {
                if let IpAddr::V4(v4) = ip {
                    if !v4.is_loopback() && !v4.is_link_local() {
                        let s = v4.to_string();
                        if !ips.contains(&s) {
                            ips.push(s);
                        }
                    }
                }
            }
        }
        ips.sort_by(|a, b| {
            let score = |ip: &str| -> u8 {
                if ip.starts_with("192.168.") {
                    0
                } else if ip.starts_with("10.") {
                    1
                } else if ip.starts_with("172.") {
                    2
                } else {
                    3
                }
            };
            score(a).cmp(&score(b))
        });
        if ips.is_empty() {
            ips.push("127.0.0.1".to_string());
        }
        ips
    }

    pub fn get_primary_ip(&self) -> String {
        self.get_lan_ips()
            .into_iter()
            .next()
            .unwrap_or_else(|| "127.0.0.1".to_string())
    }

    pub async fn get_server_info(&self) -> ShareServerInfo {
        let port = *self.port.read().await;
        let running = *self.is_running.read().await;
        let all_ips = self.get_lan_ips();
        let primary_ip = all_ips
            .first()
            .cloned()
            .unwrap_or_else(|| "127.0.0.1".to_string());
        let base_url = format!("http://{}:{}", primary_ip, port);
        ShareServerInfo {
            port,
            primary_ip,
            all_ips,
            running,
            base_url,
        }
    }

    pub async fn start(&self, preferred_port: u16) -> Result<ShareServerInfo, String> {
        if *self.is_running.read().await {
            return Ok(self.get_server_info().await);
        }

        let candidates = [
            preferred_port,
            30991,
            30992,
            30993,
            30994,
            30995,
            0,
        ];

        let mut bound_listener: Option<TcpListener> = None;
        for port_try in candidates {
            let addr = SocketAddr::from(([0, 0, 0, 0], port_try));
            if let Ok(listener) = TcpListener::bind(addr).await {
                bound_listener = Some(listener);
                break;
            }
        }

        let listener = bound_listener.ok_or_else(|| "无法绑定任何局域网文档分享端口".to_string())?;
        let actual_port = listener.local_addr().map_err(|e| e.to_string())?.port();

        {
            let mut p = self.port.write().await;
            *p = actual_port;
            let mut r = self.is_running.write().await;
            *r = true;
        }

        let shares_clone = self.shares.clone();
        let app = Router::new()
            .route("/share/:share_id", get(handle_share_request).options(handle_options))
            .fallback(handle_not_found)
            .with_state(shares_clone);

        let handle = tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });

        {
            let mut task_guard = self.server_task.lock().await;
            *task_guard = Some(handle);
        }

        println!(
            "[DocShareServer] LAN Documentation Server listening on 0.0.0.0:{}",
            actual_port
        );
        Ok(self.get_server_info().await)
    }

    pub async fn stop(&self) {
        let mut task_guard = self.server_task.lock().await;
        if let Some(handle) = task_guard.take() {
            handle.abort();
        }
        let mut r = self.is_running.write().await;
        *r = false;
    }

    pub async fn register_share(&self, record: DocShareRecord) -> ShareCreateResult {
        let share_id = record.share_id.clone();
        {
            let mut guard = self.shares.write().await;
            guard.insert(share_id.clone(), record);
        }
        self.save_shares_to_disk().await;

        let port = *self.port.read().await;
        let primary_ip = self.get_primary_ip();
        ShareCreateResult {
            lan_url: format!("http://{}:{}/share/{}", primary_ip, port, share_id),
            local_url: format!("http://127.0.0.1:{}/share/{}", port, share_id),
            share_id,
        }
    }

    pub async fn list_shares(&self) -> Vec<DocShareItem> {
        let port = *self.port.read().await;
        let primary_ip = self.get_primary_ip();
        let now_ms = Utc::now().timestamp_millis();

        let guard = self.shares.read().await;
        let mut results: Vec<DocShareItem> = guard
            .values()
            .map(|record| {
                let api_count = record.apis.len();
                let is_expired = record.expires_at.map(|e| now_ms > e).unwrap_or(false);
                DocShareItem {
                    lan_url: format!("http://{}:{}/share/{}", primary_ip, port, record.share_id),
                    local_url: format!("http://127.0.0.1:{}/share/{}", port, record.share_id),
                    api_count,
                    is_expired,
                    record: record.clone(),
                }
            })
            .collect();

        results.sort_by(|a, b| b.record.created_at.cmp(&a.record.created_at));
        results
    }

    pub async fn delete_share(&self, share_id: &str) -> bool {
        let existed = {
            let mut guard = self.shares.write().await;
            guard.remove(share_id).is_some()
        };
        if existed {
            self.save_shares_to_disk().await;
        }
        existed
    }

    pub async fn clear_all_shares(&self) -> bool {
        {
            let mut guard = self.shares.write().await;
            guard.clear();
        }
        self.save_shares_to_disk().await;
        true
    }
}

fn with_cors_headers(mut res: Response) -> Response {
    let headers = res.headers_mut();
    headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*".parse().unwrap());
    headers.insert(
        header::ACCESS_CONTROL_ALLOW_METHODS,
        "GET, POST, OPTIONS".parse().unwrap(),
    );
    headers.insert(
        header::ACCESS_CONTROL_ALLOW_HEADERS,
        "Content-Type, Authorization, *".parse().unwrap(),
    );
    res
}

async fn handle_options(_method: Method) -> Response {
    with_cors_headers(StatusCode::NO_CONTENT.into_response())
}

async fn handle_not_found() -> Response {
    with_cors_headers((StatusCode::NOT_FOUND, Html(render_not_found_html())).into_response())
}

async fn handle_share_request(
    AxumPath(share_id): AxumPath<String>,
    Query(query): Query<HashMap<String, String>>,
    AxumState(shares): AxumState<Arc<RwLock<HashMap<String, DocShareRecord>>>>,
) -> Response {
    let record_opt = {
        let guard = shares.read().await;
        guard.get(&share_id).cloned()
    };

    let Some(record) = record_opt else {
        return with_cors_headers(
            (StatusCode::NOT_FOUND, Html(render_not_found_html())).into_response(),
        );
    };

    let now_ms = Utc::now().timestamp_millis();
    if let Some(exp) = record.expires_at {
        if now_ms > exp {
            return with_cors_headers(
                (StatusCode::GONE, Html(render_expired_html())).into_response(),
            );
        }
    }

    if let Some(ref pwd) = record.password {
        if !pwd.trim().is_empty() {
            let provided = query.get("pwd").map(|s| s.as_str());
            if provided != Some(pwd.as_str()) {
                return with_cors_headers(
                    (
                        StatusCode::OK,
                        Html(render_password_prompt_html(
                            &record.title,
                            &share_id,
                            provided.is_some(),
                        )),
                    )
                        .into_response(),
                );
            }
        }
    }

    with_cors_headers((StatusCode::OK, Html(render_doc_spa_html(&record))).into_response())
}

fn escape_html(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#039;")
}

fn render_doc_spa_html(record: &DocShareRecord) -> String {
    let data_json = serde_json::json!({
        "shareId": record.share_id,
        "title": record.title,
        "projectName": record.project_name,
        "scope": record.scope,
        "targetId": record.target_id.clone().unwrap_or_else(|| "0".to_string()),
        "createdAt": record.created_at,
        "tree": record.tree,
        "apis": record.apis,
    });
    let serialized = serde_json::to_string(&data_json)
        .unwrap_or_else(|_| "{}".to_string())
        .replace('<', "\\u003c")
        .replace('\u{2028}', "\\u2028")
        .replace('\u{2029}', "\\u2029");

    DOC_SHARE_TEMPLATE
        .replace("__MYPOST_TITLE__", &escape_html(&record.title))
        .replace("__MYPOST_SERIALIZED_DATA__", &serialized)
}

fn render_password_prompt_html(title: &str, share_id: &str, has_error: bool) -> String {
    let err_html = if has_error {
        "<div class=\"err\">密码错误，请重新输入</div>"
    } else {
        ""
    };
    format!(
        r#"<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <title>输入访问密码 - mypost</title>
  <style>
    body {{ background: #111317; color: #e6e8ec; font-family: -apple-system, sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }}
    .box {{ background: #1c1f28; border: 1px solid #282d3b; padding: 32px; border-radius: 12px; width: 360px; text-align: center; box-shadow: 0 8px 30px rgba(0,0,0,0.4); }}
    h2 {{ font-size: 18px; margin-bottom: 8px; color: #fff; }}
    p {{ font-size: 12px; color: #8b92a4; margin-bottom: 20px; }}
    input {{ width: 100%; padding: 10px 14px; background: #13151b; border: 1px solid #282d3b; border-radius: 6px; color: #fff; font-size: 14px; margin-bottom: 16px; box-sizing: border-box; outline: none; }}
    input:focus {{ border-color: #ff6b22; }}
    button {{ width: 100%; padding: 10px; background: #ff6b22; color: #fff; border: none; border-radius: 6px; font-weight: 700; cursor: pointer; }}
    button:hover {{ background: #fa5805; }}
    .err {{ color: #ef4444; font-size: 12px; margin-bottom: 12px; }}
  </style>
</head>
<body>
  <div class="box">
    <h2>🔒 文档受密码保护</h2>
    <p>{}</p>
    {}
    <form method="GET" action="/share/{}">
      <input type="password" name="pwd" placeholder="请输入文档访问密码" autofocus required />
      <button type="submit">进入文档</button>
    </form>
  </div>
</body>
</html>"#,
        escape_html(title),
        err_html,
        escape_html(share_id)
    )
}

fn render_not_found_html() -> &'static str {
    r#"<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <title>404 - 分享文档不存在</title>
  <style>
    body { background: #111317; color: #8b92a4; font-family: sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }
    .box { text-align: center; }
    h1 { font-size: 48px; color: #ff6b22; margin-bottom: 8px; }
  </style>
</head>
<body>
  <div class="box">
    <h1>404</h1>
    <p>该接口文档分享已被取消或链接不存在</p>
  </div>
</body>
</html>"#
}

fn render_expired_html() -> &'static str {
    r#"<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <title>410 - 分享链接已过期</title>
  <style>
    body { background: #111317; color: #8b92a4; font-family: sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }
    .box { text-align: center; }
    h1 { font-size: 48px; color: #ef4444; margin-bottom: 8px; }
  </style>
</head>
<body>
  <div class="box">
    <h1>410</h1>
    <p>此接口文档分享链接已超过有效期，请联系分享者重新生成</p>
  </div>
</body>
</html>"#
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_doc_share_lifecycle_and_server() {
        let server = DocShareServer::new(None);
        let info = server.start(31190).await.expect("start server");
        assert!(info.running);
        assert!(info.port > 0);
        assert!(!info.all_ips.is_empty());

        let record = DocShareRecord {
            share_id: "share_unit_1".to_string(),
            title: "测试文档".to_string(),
            project_id: "proj_1".to_string(),
            project_name: "Demo".to_string(),
            scope: "project".to_string(),
            target_id: None,
            password: Some("secret123".to_string()),
            created_at: Utc::now().timestamp_millis(),
            expires_at: None,
            tree: vec![],
            apis: vec![],
        };

        let created = server.register_share(record).await;
        assert_eq!(created.share_id, "share_unit_1");
        assert!(created.local_url.contains("/share/share_unit_1"));

        let list = server.list_shares().await;
        assert_eq!(list.len(), 1);
        assert!(!list[0].is_expired);

        // Verify HTTP endpoint password prompt and unlocked SPA
        let client = reqwest::Client::new();
        let locked_html = client
            .get(&created.local_url)
            .send()
            .await
            .unwrap()
            .text()
            .await
            .unwrap();
        assert!(locked_html.contains("文档受密码保护"));

        let unlocked_html = client
            .get(format!("{}?pwd=secret123", created.local_url))
            .send()
            .await
            .unwrap()
            .text()
            .await
            .unwrap();
        assert!(unlocked_html.contains("测试文档 - mypost 局域网接口文档"));

        assert!(server.delete_share("share_unit_1").await);
        assert_eq!(server.list_shares().await.len(), 0);
        server.stop().await;
    }
}
