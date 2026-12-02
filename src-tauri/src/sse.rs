use futures_util::StreamExt;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use tauri::{AppHandle, Manager};
use tokio_util::sync::CancellationToken;

#[derive(Debug, Clone, Deserialize)]
pub struct SseStartOptions {
    pub url: String,
    pub method: Option<String>,
    pub headers: Option<HashMap<String, String>>,
    pub body: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
struct SseConnectedPayload {
    #[serde(rename = "statusCode")]
    status_code: u16,
    headers: HashMap<String, String>,
}

pub async fn start_sse_stream(
    app: AppHandle,
    stream_id: String,
    options: SseStartOptions,
    cancel_token: CancellationToken,
) {
    let method_str = options
        .method
        .as_deref()
        .unwrap_or("GET")
        .to_uppercase();
    let method = reqwest::Method::from_bytes(method_str.as_bytes()).unwrap_or(reqwest::Method::GET);

    let client = match reqwest::Client::builder()
        .danger_accept_invalid_certs(true)
        .redirect(reqwest::redirect::Policy::limited(5))
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            let _ = app.emit_all(&format!("sse:error:{}", stream_id), e.to_string());
            return;
        }
    };

    let mut req_headers = HeaderMap::new();
    req_headers.insert(
        HeaderName::from_static("accept"),
        HeaderValue::from_static("text/event-stream, text/*, */*"),
    );
    req_headers.insert(
        HeaderName::from_static("cache-control"),
        HeaderValue::from_static("no-cache"),
    );

    let has_ua = options
        .headers
        .as_ref()
        .map(|h| h.keys().any(|k| k.eq_ignore_ascii_case("user-agent")))
        .unwrap_or(false);

    if !has_ua {
        req_headers.insert(
            HeaderName::from_static("user-agent"),
            HeaderValue::from_static("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 MyPost/1.0"),
        );
    }

    if let Some(custom) = &options.headers {
        for (k, v) in custom {
            if let (Ok(hn), Ok(hv)) = (
                HeaderName::from_bytes(k.as_bytes()),
                HeaderValue::from_str(v),
            ) {
                req_headers.insert(hn, hv);
            }
        }
    }

    let mut req_builder = client.request(method.clone(), &options.url).headers(req_headers);
    if let Some(body) = options.body {
        if !body.is_empty() && method != reqwest::Method::GET && method != reqwest::Method::HEAD {
            req_builder = req_builder.body(body);
        }
    }

    let resp = tokio::select! {
        _ = cancel_token.cancelled() => {
            return;
        }
        r = req_builder.send() => match r {
            Ok(res) => res,
            Err(e) => {
                let _ = app.emit_all(&format!("sse:error:{}", stream_id), e.to_string());
                return;
            }
        }
    };

    let status = resp.status();
    let status_code = status.as_u16();
    if status_code >= 400 {
        let reason = status.canonical_reason().unwrap_or("请求失败");
        let err_body = resp.text().await.unwrap_or_default();
        let trimmed = err_body.trim();
        let suffix = if trimmed.is_empty() {
            String::new()
        } else {
            let preview: String = trimmed.chars().take(150).collect();
            format!(": {}", preview)
        };
        let _ = app.emit_all(
            &format!("sse:error:{}", stream_id),
            format!("HTTP {} {}{}", status_code, reason, suffix),
        );
        return;
    }

    let mut res_headers = HashMap::new();
    for (k, v) in resp.headers() {
        if let Ok(vs) = v.to_str() {
            res_headers
                .entry(k.as_str().to_string())
                .and_modify(|existing: &mut String| {
                    existing.push_str(", ");
                    existing.push_str(vs);
                })
                .or_insert_with(|| vs.to_string());
        }
    }

    let _ = app.emit_all(
        &format!("sse:connected:{}", stream_id),
        SseConnectedPayload {
            status_code,
            headers: res_headers,
        },
    );

    let mut stream = resp.bytes_stream();
    let mut pending_utf8: Vec<u8> = Vec::new();

    loop {
        tokio::select! {
            _ = cancel_token.cancelled() => {
                break;
            }
            next_item = stream.next() => {
                match next_item {
                    Some(Ok(chunk)) => {
                        pending_utf8.extend_from_slice(&chunk);
                        match std::str::from_utf8(&pending_utf8) {
                            Ok(valid) => {
                                let _ = app.emit_all(&format!("sse:chunk:{}", stream_id), valid.to_string());
                                pending_utf8.clear();
                            }
                            Err(e) => {
                                let valid_up_to = e.valid_up_to();
                                if valid_up_to > 0 {
                                    let valid = String::from_utf8_lossy(&pending_utf8[..valid_up_to]).to_string();
                                    let _ = app.emit_all(&format!("sse:chunk:{}", stream_id), valid);
                                    pending_utf8.drain(..valid_up_to);
                                }
                                if e.error_len().is_some() {
                                    // Invalid sequence, emit lossy and clear
                                    let lossy = String::from_utf8_lossy(&pending_utf8).to_string();
                                    let _ = app.emit_all(&format!("sse:chunk:{}", stream_id), lossy);
                                    pending_utf8.clear();
                                }
                            }
                        }
                    }
                    Some(Err(e)) => {
                        let _ = app.emit_all(&format!("sse:error:{}", stream_id), e.to_string());
                        return;
                    }
                    None => {
                        if !pending_utf8.is_empty() {
                            let rest = String::from_utf8_lossy(&pending_utf8).to_string();
                            let _ = app.emit_all(&format!("sse:chunk:{}", stream_id), rest);
                        }
                        let _ = app.emit_all(&format!("sse:end:{}", stream_id), ());
                        return;
                    }
                }
            }
        }
    }
}
