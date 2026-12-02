use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use chrono::Local;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use reqwest::multipart::{Form, Part};
use reqwest::Version;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::Path;
use std::time::{Duration, Instant};
use tokio::fs;
use tokio_util::sync::CancellationToken;
use url::Url;

use crate::models::{
    ActualRequestInfo, FormParamRecord, HttpResponseResult, ParsedCookie, RequestOptions,
};

const TEXT_EXACT_MIMES: &[&str] = &[
    "application/json",
    "application/xml",
    "application/javascript",
    "application/x-javascript",
    "application/ecmascript",
    "application/x-www-form-urlencoded",
    "application/graphql",
    "application/sql",
    "application/yaml",
    "application/x-yaml",
    "application/toml",
    "application/xhtml+xml",
    "image/svg+xml",
];

const BINARY_EXACT_MIMES: &[&str] = &[
    "application/octet-stream",
    "application/pdf",
    "application/zip",
    "application/x-zip-compressed",
    "application/x-rar-compressed",
    "application/vnd.rar",
    "application/x-7z-compressed",
    "application/gzip",
    "application/x-gzip",
    "application/x-tar",
    "application/x-bzip2",
    "application/msword",
    "application/rtf",
    "application/epub+zip",
    "application/wasm",
    "application/msgpack",
    "application/x-msgpack",
    "application/protobuf",
    "application/x-protobuf",
    "application/x-msdownload",
    "application/x-executable",
];

const HOP_BY_HOP_H2_HEADERS: &[&str] = &[
    "connection",
    "keep-alive",
    "proxy-connection",
    "transfer-encoding",
    "upgrade",
    "te",
    "host",
];

pub fn interpolate(template: &str, vars: &HashMap<String, String>) -> String {
    if template.is_empty() {
        return String::new();
    }
    let mut result = template.to_string();
    for _ in 0..5 {
        let mut next = String::with_capacity(result.len());
        let mut rest = result.as_str();
        let mut replaced = false;

        while let Some(start) = rest.find("{{") {
            next.push_str(&rest[..start]);
            let after_open = &rest[start + 2..];
            if let Some(end) = after_open.find("}}") {
                let inner = after_open[..end].trim();
                let valid_key = !inner.is_empty()
                    && inner
                        .chars()
                        .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-' || c == '.');
                if valid_key {
                    if let Some(val) = vars.get(inner) {
                        next.push_str(val);
                        replaced = true;
                        rest = &after_open[end + 2..];
                        continue;
                    }
                }
                next.push_str("{{");
                next.push_str(&after_open[..end + 2]);
                rest = &after_open[end + 2..];
            } else {
                next.push_str(&rest[start..]);
                rest = "";
                break;
            }
        }
        next.push_str(rest);
        result = next;
        if !replaced {
            break;
        }
    }
    result
}

fn now_time_str() -> String {
    Local::now().format("%H:%M:%S").to_string()
}

fn is_item_checked(item: &Value) -> bool {
    match item.get("is_checked") {
        None => true,
        Some(v) => {
            v.as_i64() == Some(1)
                || v.as_bool() == Some(true)
                || v.as_str() == Some("1")
        }
    }
}

fn encode_uri_component(input: &str) -> String {
    url::form_urlencoded::byte_serialize(input.as_bytes())
        .collect::<String>()
        .replace('+', "%20")
}

fn replace_path_token(url_str: &str, key: &str, encoded_val: &str) -> String {
    let mut out = replace_colon_token(url_str, key, encoded_val);
    out = replace_single_brace_token(&out, key, encoded_val);
    out
}

fn is_path_delim(ch: char) -> bool {
    matches!(ch, '/' | '?' | '&' | '#')
}

fn replace_colon_token(input: &str, key: &str, replacement: &str) -> String {
    let pattern = format!(":{}", key);
    let mut out = String::with_capacity(input.len());
    let mut idx = 0;
    while let Some(pos) = input[idx..].find(&pattern) {
        let abs = idx + pos;
        let end = abs + pattern.len();
        let after_ok = input[end..]
            .chars()
            .next()
            .map(is_path_delim)
            .unwrap_or(true);
        if after_ok {
            out.push_str(&input[idx..abs]);
            out.push_str(replacement);
            idx = end;
        } else {
            out.push_str(&input[idx..abs + 1]);
            idx = abs + 1;
        }
    }
    out.push_str(&input[idx..]);
    out
}

fn replace_single_brace_token(input: &str, key: &str, replacement: &str) -> String {
    let pattern = format!("{{{}}}", key);
    let mut out = String::with_capacity(input.len());
    let mut idx = 0;
    while let Some(pos) = input[idx..].find(&pattern) {
        let abs = idx + pos;
        let end = abs + pattern.len();
        let prev_is_brace = abs > 0 && input.as_bytes()[abs - 1] == b'{';
        let next_is_brace = input.as_bytes().get(end) == Some(&b'}');
        if !prev_is_brace && !next_is_brace {
            out.push_str(&input[idx..abs]);
            out.push_str(replacement);
            idx = end;
        } else {
            out.push_str(&input[idx..abs + 1]);
            idx = abs + 1;
        }
    }
    out.push_str(&input[idx..]);
    out
}

fn apply_path_params(
    url: &str,
    path_params: &[Value],
    vars: &HashMap<String, String>,
) -> (String, HashMap<String, String>) {
    let mut target_url = interpolate(url, vars).trim().to_string();
    let mut applied = HashMap::new();

    for item in path_params {
        if !is_item_checked(item) {
            continue;
        }
        let raw_key = item.get("key").and_then(|v| v.as_str()).unwrap_or("");
        if raw_key.is_empty() {
            continue;
        }
        let mut key = interpolate(raw_key, vars).trim().to_string();
        if let Some(stripped) = key.strip_prefix(':') {
            key = stripped.to_string();
        } else if key.starts_with('{') && key.ends_with('}') && key.len() >= 2 {
            key = key[1..key.len() - 1].to_string();
        }
        if key.is_empty() {
            continue;
        }
        let raw_val = interpolate(item.get("value").and_then(|v| v.as_str()).unwrap_or(""), vars);
        applied.insert(key.clone(), raw_val.clone());
        let encoded = encode_uri_component(&raw_val);
        target_url = replace_path_token(&target_url, &key, &encoded);
    }

    (target_url, applied)
}

fn has_scheme(url: &str) -> bool {
    if let Some(pos) = url.find("://") {
        let scheme = &url[..pos];
        !scheme.is_empty()
            && scheme
                .chars()
                .next()
                .map(|c| c.is_ascii_alphabetic())
                .unwrap_or(false)
            && scheme
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '.' | '-'))
    } else {
        false
    }
}

fn build_request_url(raw_url: &str, base_url: &str) -> String {
    let trimmed_url = raw_url.trim();
    let mut trimmed_base = base_url.trim().to_string();
    let clean_trailing_q = |s: String| s.trim_end_matches('?').to_string();

    if trimmed_base.is_empty() {
        if trimmed_url.is_empty() {
            return String::new();
        }
        if !has_scheme(trimmed_url) && !trimmed_url.starts_with('/') {
            return clean_trailing_q(format!("http://{}", trimmed_url));
        }
        return clean_trailing_q(trimmed_url.to_string());
    }

    if !has_scheme(&trimmed_base) {
        trimmed_base = format!("http://{}", trimmed_base);
    }
    let clean_base = trimmed_base.trim_end_matches('/').to_string();

    if trimmed_url.is_empty() {
        return clean_trailing_q(clean_base);
    }

    if trimmed_url.starts_with(&clean_base) {
        return clean_trailing_q(trimmed_url.to_string());
    }

    if trimmed_url.starts_with("http://") || trimmed_url.starts_with("https://") {
        return clean_trailing_q(trimmed_url.to_string());
    }

    if trimmed_url.starts_with('?') {
        return clean_trailing_q(format!("{}{}", clean_base, trimmed_url));
    }

    let clean_path = trimmed_url.trim_start_matches('/');
    clean_trailing_q(format!("{}/{}", clean_base, clean_path))
}

pub fn parse_set_cookie_headers(headers: &HeaderMap) -> Vec<ParsedCookie> {
    let mut results = Vec::new();
    for val in headers.get_all(reqwest::header::SET_COOKIE) {
        let Ok(raw) = val.to_str() else { continue };
        let parts: Vec<&str> = raw.split(';').map(|p| p.trim()).collect();
        if parts.is_empty() {
            continue;
        }
        let first = parts[0];
        let (name, value) = match first.find('=') {
            Some(idx) if idx > 0 => (first[..idx].trim().to_string(), first[idx + 1..].trim().to_string()),
            _ => (first.trim().to_string(), String::new()),
        };

        let mut domain = None;
        let mut path = None;
        let mut expires = None;
        let mut http_only = false;
        let mut secure = false;

        for attr in &parts[1..] {
            let mut split = attr.splitn(2, '=');
            let k = split.next().unwrap_or("").trim().to_lowercase();
            let v = split.next().unwrap_or("").trim().to_string();
            match k.as_str() {
                "domain" => domain = Some(v),
                "path" => path = Some(v),
                "expires" => expires = Some(v),
                "httponly" => http_only = true,
                "secure" => secure = true,
                _ => {}
            }
        }

        results.push(ParsedCookie {
            name,
            value,
            domain,
            path,
            expires,
            http_only: Some(http_only),
            secure: Some(secure),
            raw: Some(raw.to_string()),
        });
    }
    results
}

fn parse_content_type(headers: &HashMap<String, String>) -> (String, Option<String>) {
    let raw = headers
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case("content-type"))
        .map(|(_, v)| v.as_str())
        .unwrap_or("");
    if raw.is_empty() {
        return (String::new(), None);
    }
    let parts: Vec<&str> = raw.split(';').map(|s| s.trim()).collect();
    let mime_type = parts.first().unwrap_or(&"").to_lowercase();
    let mut charset = None;
    for part in &parts[1..] {
        let lower = part.to_lowercase();
        if let Some(idx) = lower.find("charset") {
            let after = part[idx + 7..].trim();
            if let Some(rest) = after.strip_prefix('=') {
                let cleaned = rest.trim().trim_matches('"').trim().to_string();
                if !cleaned.is_empty() {
                    charset = Some(cleaned);
                    break;
                }
            }
        }
    }
    (mime_type, charset)
}

fn is_binary_response(headers: &HashMap<String, String>, bytes: &[u8]) -> bool {
    let (mime, charset) = parse_content_type(headers);
    let sample_len = bytes.len().min(8192);
    let sample = &bytes[..sample_len];
    let has_null = sample.contains(&0);

    if !mime.is_empty() {
        if mime.starts_with("text/")
            || TEXT_EXACT_MIMES.contains(&mime.as_str())
            || mime.ends_with("+json")
            || mime.ends_with("+xml")
        {
            return !bytes.is_empty() && has_null;
        }
        if mime.starts_with("image/")
            || mime.starts_with("audio/")
            || mime.starts_with("video/")
            || mime.starts_with("font/")
            || mime.starts_with("application/vnd.")
            || BINARY_EXACT_MIMES.contains(&mime.as_str())
        {
            return true;
        }
    }

    if bytes.is_empty() {
        return false;
    }
    if has_null {
        return true;
    }

    if let Some(cs) = charset {
        let lower = cs.to_lowercase();
        if lower != "utf-8" && lower != "utf8" {
            return false;
        }
    }

    if std::str::from_utf8(sample).is_err() {
        // Check if sample only failed at multi-byte boundary
        let valid_up_to = std::str::from_utf8(sample).err().map(|e| e.valid_up_to()).unwrap_or(sample.len());
        if sample.len() - valid_up_to > 3 {
            return true;
        }
    }

    let control_count = sample
        .iter()
        .filter(|&&b| b < 0x20 && !matches!(b, 0x09 | 0x0a | 0x0d | 0x0c | 0x08))
        .count();
    (control_count as f64) / (sample_len as f64) > 0.05
}

fn decode_text_buffer(bytes: &[u8], charset: Option<&str>) -> String {
    if bytes.is_empty() {
        return String::new();
    }
    if let Some(cs) = charset {
        if let Some(enc) = encoding_rs::Encoding::for_label(cs.as_bytes()) {
            let (cow, _, _) = enc.decode(bytes);
            return cow.into_owned();
        }
    }
    String::from_utf8_lossy(bytes).into_owned()
}

pub async fn execute_request(
    api: Value,
    env_vars: HashMap<String, String>,
    global_vars: HashMap<String, String>,
    pre_url: String,
    cancel_token: CancellationToken,
    options: Option<RequestOptions>,
) -> HttpResponseResult {
    let start = Instant::now();
    let protocol = if api.get("protocol").and_then(|v| v.as_str()) == Some("http/2") {
        "http/2".to_string()
    } else {
        "http/1.1".to_string()
    };
    let mut all_logs: Vec<String> = Vec::new();

    if cancel_token.is_cancelled() {
        all_logs.push(format!("[{}] [CANCEL] 请求已被手动取消", now_time_str()));
        return HttpResponseResult {
            status_code: 0,
            status_text: "Canceled".to_string(),
            protocol: Some(protocol),
            time_ms: 0,
            size_bytes: 0,
            headers: HashMap::new(),
            data: Value::Null,
            raw_text: String::new(),
            raw_base64: None,
            is_binary: None,
            error: Some("请求已被手动取消".to_string()),
            tests: None,
            logs: Some(all_logs),
            actual_request: None,
            cookies: None,
        };
    }

    let mut merged_vars = global_vars;
    for (k, v) in env_vars {
        merged_vars.insert(k, v);
    }

    let request = api.get("request").cloned().unwrap_or_else(|| json!({}));
    let resolved_pre_url = interpolate(&pre_url, &merged_vars);

    let path_list = request
        .get("path")
        .and_then(|p| p.get("parameter"))
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    let raw_api_url = api.get("url").and_then(|v| v.as_str()).unwrap_or("").trim();
    let (path_resolved_url, path_params) = apply_path_params(raw_api_url, &path_list, &merged_vars);
    let mut target_url = build_request_url(&path_resolved_url, &resolved_pre_url);

    // Query params
    let mut query_pairs: Vec<(String, String)> = Vec::new();
    let mut query_record: HashMap<String, Value> = HashMap::new();
    if let Some(q_arr) = request
        .get("query")
        .and_then(|q| q.get("parameter"))
        .and_then(|v| v.as_array())
    {
        for item in q_arr {
            if !is_item_checked(item) {
                continue;
            }
            let key = item.get("key").and_then(|v| v.as_str()).unwrap_or("");
            if key.is_empty() {
                continue;
            }
            let rk = interpolate(key, &merged_vars);
            let rv = interpolate(item.get("value").and_then(|v| v.as_str()).unwrap_or(""), &merged_vars);
            let is_arr_type = item.get("data_type").and_then(|v| v.as_str()) == Some("array")
                || item.get("type").and_then(|v| v.as_str()) == Some("array");
            if is_arr_type && rv.starts_with('[') && rv.ends_with(']') {
                if let Ok(Value::Array(elems)) = serde_json::from_str::<Value>(&rv) {
                    let mut arr_vals = Vec::new();
                    for elem in elems {
                        let es = match elem {
                            Value::String(s) => s,
                            other => other.to_string(),
                        };
                        query_pairs.push((rk.clone(), es.clone()));
                        arr_vals.push(Value::String(es));
                    }
                    query_record.insert(rk, Value::Array(arr_vals));
                    continue;
                }
            }
            query_pairs.push((rk.clone(), rv.clone()));
            match query_record.get_mut(&rk) {
                Some(Value::Array(arr)) => arr.push(Value::String(rv)),
                Some(existing) => {
                    let prev = existing.clone();
                    *existing = Value::Array(vec![prev, Value::String(rv)]);
                }
                None => {
                    query_record.insert(rk, Value::String(rv));
                }
            }
        }
    }

    // Remove duplicate query keys already inside target_url
    if target_url.contains('?') && !query_pairs.is_empty() {
        if let Some((base_part, q_part)) = target_url.split_once('?') {
            let new_keys: std::collections::HashSet<&str> =
                query_pairs.iter().map(|(k, _)| k.as_str()).collect();
            let remaining: Vec<(String, String)> = url::form_urlencoded::parse(q_part.as_bytes())
                .filter(|(k, _)| !new_keys.contains(k.as_ref()))
                .map(|(k, v)| (k.into_owned(), v.into_owned()))
                .collect();
            if remaining.is_empty() {
                target_url = base_part.to_string();
            } else {
                let mut ser = url::form_urlencoded::Serializer::new(String::new());
                for (k, v) in remaining {
                    ser.append_pair(&k, &v);
                }
                target_url = format!("{}?{}", base_part, ser.finish());
            }
        }
    }

    // Headers
    let disabled_headers: std::collections::HashSet<String> = request
        .get("disabled_inherited")
        .and_then(|d| d.get("header"))
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(|s| s.to_string()))
                .collect()
        })
        .unwrap_or_default();
    let disable_ua = disabled_headers.contains("system:system:user-agent");
    let disable_ct = disabled_headers.contains("system:system:content-type");

    let mut headers: HashMap<String, String> = HashMap::new();
    let mut header_key_lookup: HashMap<String, String> = HashMap::new();
    if !disable_ua {
        headers.insert(
            "User-Agent".to_string(),
            "mypost/1.0 (Desktop; Offline)".to_string(),
        );
        header_key_lookup.insert("user-agent".to_string(), "User-Agent".to_string());
    }

    if let Some(h_arr) = request
        .get("header")
        .and_then(|h| h.get("parameter"))
        .and_then(|v| v.as_array())
    {
        for item in h_arr {
            if !is_item_checked(item) {
                continue;
            }
            let key = item.get("key").and_then(|v| v.as_str()).unwrap_or("");
            if key.is_empty() {
                continue;
            }
            let rk = interpolate(key, &merged_vars).trim().to_string();
            let rv = interpolate(item.get("value").and_then(|v| v.as_str()).unwrap_or(""), &merged_vars);
            let lower = rk.to_lowercase();
            if let Some(existing_key) = header_key_lookup.get(&lower) {
                if existing_key != &rk {
                    headers.remove(existing_key);
                }
            }
            headers.insert(rk.clone(), rv);
            header_key_lookup.insert(lower, rk);
        }
    }

    // Cookies
    if let Some(cookie_obj) = request.get("cookie") {
        let should_encode = cookie_obj.get("cookie_url_encode").and_then(|v| v.as_i64()) == Some(1);
        if let Some(c_arr) = cookie_obj.get("parameter").and_then(|v| v.as_array()) {
            let mut cookie_parts = Vec::new();
            for item in c_arr {
                if !is_item_checked(item) {
                    continue;
                }
                let key = item.get("key").and_then(|v| v.as_str()).unwrap_or("");
                if key.is_empty() {
                    continue;
                }
                let ck = interpolate(key, &merged_vars);
                let raw_cv = interpolate(item.get("value").and_then(|v| v.as_str()).unwrap_or(""), &merged_vars);
                let cv = if should_encode {
                    encode_uri_component(&raw_cv)
                } else {
                    raw_cv
                };
                cookie_parts.push(format!("{}={}", ck, cv));
            }
            if !cookie_parts.is_empty() {
                let joined = cookie_parts.join("; ");
                let existing = headers.get("Cookie").cloned().unwrap_or_default();
                let next_cookie = if existing.is_empty() {
                    joined
                } else {
                    format!("{}; {}", existing, joined)
                };
                headers.insert("Cookie".to_string(), next_cookie);
            }
        }
    }

    // Auth
    if let Some(auth) = request.get("auth") {
        let auth_type = auth.get("type").and_then(|v| v.as_str()).unwrap_or("none");
        if auth_type == "bearer" {
            if let Some(tok) = auth.get("bearer").and_then(|b| b.get("token")).and_then(|v| v.as_str()) {
                if !tok.is_empty() {
                    headers.insert(
                        "Authorization".to_string(),
                        format!("Bearer {}", interpolate(tok, &merged_vars)),
                    );
                }
            }
        } else if auth_type == "basic" {
            if let Some(basic) = auth.get("basic") {
                let u = interpolate(basic.get("username").and_then(|v| v.as_str()).unwrap_or(""), &merged_vars);
                let p = interpolate(basic.get("password").and_then(|v| v.as_str()).unwrap_or(""), &merged_vars);
                let cred = BASE64.encode(format!("{}:{}", u, p).as_bytes());
                headers.insert("Authorization".to_string(), format!("Basic {}", cred));
            }
        } else if auth_type == "apikey" {
            if let Some(ak) = auth.get("apikey") {
                let k = interpolate(ak.get("key").and_then(|v| v.as_str()).unwrap_or(""), &merged_vars);
                let v = interpolate(ak.get("value").and_then(|v| v.as_str()).unwrap_or(""), &merged_vars);
                if ak.get("in").and_then(|x| x.as_str()) == Some("header") {
                    headers.insert(k, v);
                } else {
                    query_pairs.push((k.clone(), v.clone()));
                    query_record.insert(k, Value::String(v));
                }
            }
        }
    }

    // Body preparation
    let body_obj = request.get("body").cloned().unwrap_or_else(|| json!({}));
    let body_mode = body_obj
        .get("mode")
        .and_then(|v| v.as_str())
        .unwrap_or("none")
        .to_string();

    enum PreparedBody {
        None,
        Bytes(Vec<u8>),
        Multipart(Form),
    }

    let mut prepared_body = PreparedBody::None;
    let mut recorded_body_data: Option<Value> = None;
    let mut form_params_recorded: HashMap<String, FormParamRecord> = HashMap::new();

    match body_mode.as_str() {
        "json" => {
            let raw_body = interpolate(
                body_obj.get("raw").and_then(|v| v.as_str()).unwrap_or("{}"),
                &merged_vars,
            );
            if !disable_ct && !headers.keys().any(|k| k.eq_ignore_ascii_case("content-type")) {
                headers.insert("Content-Type".to_string(), "application/json".to_string());
            }
            if let Ok(parsed) = serde_json::from_str::<Value>(&raw_body) {
                recorded_body_data = Some(Value::String(
                    serde_json::to_string_pretty(&parsed).unwrap_or_else(|_| raw_body.clone()),
                ));
            } else {
                recorded_body_data = Some(Value::String(raw_body.clone()));
            }
            prepared_body = PreparedBody::Bytes(raw_body.into_bytes());
        }
        "form-data" => {
            let mut form = Form::new();
            if let Some(items) = body_obj.get("parameter").and_then(|v| v.as_array()) {
                for item in items {
                    if !is_item_checked(item) {
                        continue;
                    }
                    let key = item.get("key").and_then(|v| v.as_str()).unwrap_or("");
                    if key.is_empty() {
                        continue;
                    }
                    let rk = interpolate(key, &merged_vars);
                    let is_file = item.get("type").and_then(|v| v.as_str()) == Some("file")
                        || item.get("data_type").and_then(|v| v.as_str()) == Some("file");

                    if is_file {
                        let file_path = item
                            .get("file_path")
                            .and_then(|v| v.as_str())
                            .or_else(|| item.get("value").and_then(|v| v.as_str()))
                            .unwrap_or("");
                        if !file_path.is_empty() && Path::new(file_path).exists() {
                            match fs::read(file_path).await {
                                Ok(bytes) => {
                                    let file_name = item
                                        .get("file_name")
                                        .and_then(|v| v.as_str())
                                        .filter(|s| !s.is_empty())
                                        .map(|s| s.to_string())
                                        .unwrap_or_else(|| {
                                            Path::new(file_path)
                                                .file_name()
                                                .and_then(|n| n.to_str())
                                                .unwrap_or("file")
                                                .to_string()
                                        });
                                    let mime = item
                                        .get("content_type")
                                        .and_then(|v| v.as_str())
                                        .filter(|s| !s.is_empty() && !s.contains("自动"))
                                        .unwrap_or("application/octet-stream");
                                    let part = match Part::bytes(bytes.clone())
                                        .file_name(file_name.clone())
                                        .mime_str(mime)
                                    {
                                        Ok(p) => p,
                                        Err(_) => Part::bytes(bytes).file_name(file_name.clone()),
                                    };
                                    form = form.part(rk.clone(), part);
                                    form_params_recorded.insert(
                                        rk,
                                        FormParamRecord {
                                            value: file_path.to_string(),
                                            param_type: "file".to_string(),
                                            file_name: Some(file_name),
                                        },
                                    );
                                }
                                Err(e) => {
                                    all_logs.push(format!("[Form-Data] 读取文件异常 {}: {}", file_path, e));
                                }
                            }
                        } else {
                            if !file_path.is_empty() {
                                all_logs.push(format!("[Form-Data] 未找到指定文件: {}", file_path));
                            }
                            form_params_recorded.insert(
                                rk,
                                FormParamRecord {
                                    value: if file_path.is_empty() {
                                        "(未选择文件)".to_string()
                                    } else {
                                        file_path.to_string()
                                    },
                                    param_type: "file".to_string(),
                                    file_name: None,
                                },
                            );
                        }
                    } else {
                        let rv = interpolate(
                            item.get("value").and_then(|v| v.as_str()).unwrap_or(""),
                            &merged_vars,
                        );
                        form = form.text(rk.clone(), rv.clone());
                        form_params_recorded.insert(
                            rk,
                            FormParamRecord {
                                value: rv,
                                param_type: item
                                    .get("data_type")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("string")
                                    .to_string(),
                                file_name: None,
                            },
                        );
                    }
                }
            }
            // Let reqwest set multipart/form-data with boundary
            headers.retain(|k, _| !k.eq_ignore_ascii_case("content-type"));
            prepared_body = PreparedBody::Multipart(form);
        }
        "urlencoded" => {
            let urlencoded_items = body_obj
                .get("urlencoded")
                .and_then(|v| v.as_array())
                .filter(|a| !a.is_empty())
                .or_else(|| body_obj.get("parameter").and_then(|v| v.as_array()));
            let mut ser = url::form_urlencoded::Serializer::new(String::new());
            if let Some(items) = urlencoded_items {
                for item in items {
                    if !is_item_checked(item) {
                        continue;
                    }
                    let key = item.get("key").and_then(|v| v.as_str()).unwrap_or("");
                    if key.is_empty() {
                        continue;
                    }
                    let rk = interpolate(key, &merged_vars);
                    let rv = interpolate(
                        item.get("value").and_then(|v| v.as_str()).unwrap_or(""),
                        &merged_vars,
                    );
                    ser.append_pair(&rk, &rv);
                    form_params_recorded.insert(
                        rk,
                        FormParamRecord {
                            value: rv,
                            param_type: item
                                .get("data_type")
                                .and_then(|v| v.as_str())
                                .unwrap_or("string")
                                .to_string(),
                            file_name: None,
                        },
                    );
                }
            }
            let encoded = ser.finish();
            if !disable_ct && !headers.keys().any(|k| k.eq_ignore_ascii_case("content-type")) {
                headers.insert(
                    "Content-Type".to_string(),
                    "application/x-www-form-urlencoded".to_string(),
                );
            }
            recorded_body_data = Some(Value::String(encoded.clone()));
            prepared_body = PreparedBody::Bytes(encoded.into_bytes());
        }
        "binary" => {
            let raw_path = body_obj
                .get("binary_file")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
                .or_else(|| body_obj.get("raw").and_then(|v| v.as_str()))
                .unwrap_or("");
            let bytes = if !raw_path.is_empty() && Path::new(raw_path).exists() {
                fs::read(raw_path)
                    .await
                    .unwrap_or_else(|_| interpolate(raw_path, &merged_vars).into_bytes())
            } else {
                interpolate(raw_path, &merged_vars).into_bytes()
            };
            if !disable_ct && !headers.keys().any(|k| k.eq_ignore_ascii_case("content-type")) {
                headers.insert(
                    "Content-Type".to_string(),
                    "application/octet-stream".to_string(),
                );
            }
            prepared_body = PreparedBody::Bytes(bytes);
        }
        "msgpack" => {
            let raw_text = interpolate(
                body_obj
                    .get("msgpack_raw")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.is_empty())
                    .or_else(|| body_obj.get("raw").and_then(|v| v.as_str()))
                    .unwrap_or(""),
                &merged_vars,
            );
            if !disable_ct && !headers.keys().any(|k| k.eq_ignore_ascii_case("content-type")) {
                headers.insert(
                    "Content-Type".to_string(),
                    "application/msgpack".to_string(),
                );
            }
            let packed = match serde_json::from_str::<Value>(&raw_text) {
                Ok(parsed) => rmp_serde::to_vec(&parsed).unwrap_or_else(|_| raw_text.as_bytes().to_vec()),
                Err(_) => rmp_serde::to_vec(&raw_text).unwrap_or_else(|_| raw_text.as_bytes().to_vec()),
            };
            recorded_body_data = Some(Value::String(raw_text));
            prepared_body = PreparedBody::Bytes(packed);
        }
        "raw" => {
            let raw_text = interpolate(
                body_obj.get("raw").and_then(|v| v.as_str()).unwrap_or(""),
                &merged_vars,
            );
            let raw_type = body_obj
                .get("raw_type")
                .and_then(|v| v.as_str())
                .unwrap_or("json");
            if !disable_ct && !headers.keys().any(|k| k.eq_ignore_ascii_case("content-type")) {
                let ct = match raw_type {
                    "json" => "application/json",
                    "xml" => "application/xml",
                    _ => "text/plain",
                };
                headers.insert("Content-Type".to_string(), ct.to_string());
            }
            if raw_type == "json" {
                if let Ok(parsed) = serde_json::from_str::<Value>(&raw_text) {
                    recorded_body_data = Some(Value::String(
                        serde_json::to_string_pretty(&parsed).unwrap_or_else(|_| raw_text.clone()),
                    ));
                } else {
                    recorded_body_data = Some(Value::String(raw_text.clone()));
                }
            } else {
                recorded_body_data = Some(Value::String(raw_text.clone()));
            }
            prepared_body = PreparedBody::Bytes(raw_text.into_bytes());
        }
        _ => {}
    }

    // Full URL with query params
    let full_sent_url = if query_pairs.is_empty() {
        target_url.clone()
    } else {
        let mut ser = url::form_urlencoded::Serializer::new(String::new());
        for (k, v) in &query_pairs {
            ser.append_pair(k, v);
        }
        let qs = ser.finish();
        if target_url.contains('?') {
            format!("{}&{}", target_url, qs)
        } else {
            format!("{}?{}", target_url, qs)
        }
    };

    let method_str = api
        .get("method")
        .and_then(|v| v.as_str())
        .unwrap_or("GET")
        .to_uppercase();

    let actual_request = ActualRequestInfo {
        method: method_str.clone(),
        protocol: Some(protocol.clone()),
        url: target_url.clone(),
        full_url: full_sent_url.clone(),
        headers: headers.clone(),
        query_params: query_record.clone(),
        path_params: Some(path_params.clone()),
        body_mode: Some(body_mode.clone()),
        body_data: recorded_body_data.clone(),
        body_summary: None,
        form_params: Some(form_params_recorded.clone()),
    };

    let req_time_str = now_time_str();
    all_logs.push(format!(
        "[{}] [REQ] 发起请求 ({}): {} {}",
        req_time_str,
        protocol.to_uppercase(),
        method_str,
        full_sent_url
    ));
    if !headers.is_empty() {
        all_logs.push(format!(
            "[{}] [REQ-HEADER] {}",
            req_time_str,
            serde_json::to_string(&headers).unwrap_or_default()
        ));
    }
    if !query_record.is_empty() {
        all_logs.push(format!(
            "[{}] [REQ-QUERY] {}",
            req_time_str,
            serde_json::to_string(&query_record).unwrap_or_default()
        ));
    }
    if !path_params.is_empty() {
        all_logs.push(format!(
            "[{}] [REQ-PATH] {}",
            req_time_str,
            serde_json::to_string(&path_params).unwrap_or_default()
        ));
    }
    if body_mode != "none" {
        let summary = recorded_body_data
            .as_ref()
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
            .or_else(|| {
                if form_params_recorded.is_empty() {
                    None
                } else {
                    serde_json::to_string(&form_params_recorded).ok()
                }
            })
            .unwrap_or_else(|| "<空载荷>".to_string());
        all_logs.push(format!(
            "[{}] [REQ-BODY] (mode: {}) {}",
            req_time_str, body_mode, summary
        ));
    }

    let timeout_ms = options.as_ref().and_then(|o| o.timeout_ms).unwrap_or(0);
    let max_redirects = options.as_ref().and_then(|o| o.max_redirects).unwrap_or(10);
    let reject_unauth = options
        .as_ref()
        .and_then(|o| o.reject_unauthorized)
        .unwrap_or(false);

    let mut client_builder = reqwest::Client::builder()
        .danger_accept_invalid_certs(!reject_unauth)
        .redirect(if max_redirects == 0 {
            reqwest::redirect::Policy::none()
        } else {
            reqwest::redirect::Policy::limited(max_redirects)
        });

    if timeout_ms > 0 {
        client_builder = client_builder.timeout(Duration::from_millis(timeout_ms));
    }

    if protocol == "http/2" {
        if full_sent_url.to_lowercase().starts_with("http://") {
            client_builder = client_builder.http2_prior_knowledge();
        }
    } else {
        client_builder = client_builder.http1_only();
    }

    let client = match client_builder.build() {
        Ok(c) => c,
        Err(err) => {
            all_logs.push(format!("[{}] [ERROR] 初始化客户端失败: {}", now_time_str(), err));
            return HttpResponseResult {
                status_code: 0,
                status_text: "Network Error".to_string(),
                protocol: Some(protocol),
                time_ms: start.elapsed().as_millis() as u64,
                size_bytes: 0,
                headers: HashMap::new(),
                data: Value::Null,
                raw_text: String::new(),
                raw_base64: None,
                is_binary: None,
                error: Some(err.to_string()),
                tests: None,
                logs: Some(all_logs),
                actual_request: Some(actual_request),
                cookies: None,
            };
        }
    };

    let req_method = reqwest::Method::from_bytes(method_str.as_bytes()).unwrap_or(reqwest::Method::GET);
    let mut req_builder = client.request(req_method.clone(), &full_sent_url);
    if protocol == "http/2" {
        req_builder = req_builder.version(Version::HTTP_2);
    }

    let mut reqwest_headers = HeaderMap::new();
    for (k, v) in &headers {
        let lower = k.to_lowercase();
        if protocol == "http/2" && HOP_BY_HOP_H2_HEADERS.contains(&lower.as_str()) {
            all_logs.push(format!(
                "[HTTP/2] 自动过滤 RFC 9113 禁止的逐跳/保留请求头: {}",
                k
            ));
            continue;
        }
        if let (Ok(hn), Ok(hv)) = (
            HeaderName::from_bytes(k.as_bytes()),
            HeaderValue::from_str(v),
        ) {
            reqwest_headers.insert(hn, hv);
        }
    }
    req_builder = req_builder.headers(reqwest_headers);

    if req_method != reqwest::Method::GET && req_method != reqwest::Method::HEAD {
        match prepared_body {
            PreparedBody::Bytes(b) => {
                req_builder = req_builder.body(b);
            }
            PreparedBody::Multipart(form) => {
                req_builder = req_builder.multipart(form);
            }
            PreparedBody::None => {}
        }
    }

    let send_fut = async {
        let resp = req_builder.send().await?;
        let status = resp.status();
        let resp_headers_raw = resp.headers().clone();
        let actual_ver = resp.version();
        let body_bytes = resp.bytes().await?;
        Ok::<_, reqwest::Error>((status, resp_headers_raw, actual_ver, body_bytes))
    };

    let exec_result = tokio::select! {
        _ = cancel_token.cancelled() => {
            let err_time = now_time_str();
            all_logs.push(format!("[{}] [CANCEL] 请求已被手动取消", err_time));
            return HttpResponseResult {
                status_code: 0,
                status_text: "Canceled".to_string(),
                protocol: Some(protocol),
                time_ms: start.elapsed().as_millis() as u64,
                size_bytes: 0,
                headers: HashMap::new(),
                data: Value::Null,
                raw_text: String::new(),
                raw_base64: None,
                is_binary: None,
                error: Some("请求已被手动取消".to_string()),
                tests: None,
                logs: Some(all_logs),
                actual_request: Some(actual_request),
                cookies: None,
            };
        }
        res = send_fut => res
    };

    match exec_result {
        Ok((status, resp_headers_raw, _actual_ver, body_bytes)) => {
            let time_ms = start.elapsed().as_millis() as u64;
            let raw_slice = body_bytes.as_ref();
            let size_bytes = raw_slice.len();
            let raw_base64 = if size_bytes > 0 {
                BASE64.encode(raw_slice)
            } else {
                String::new()
            };

            let mut res_headers: HashMap<String, String> = HashMap::new();
            for (k, v) in resp_headers_raw.iter() {
                let k_str = k.as_str();
                if k_str.starts_with(':') {
                    continue;
                }
                if let Ok(v_str) = v.to_str() {
                    res_headers
                        .entry(k_str.to_string())
                        .and_modify(|existing| {
                            existing.push_str(", ");
                            existing.push_str(v_str);
                        })
                        .or_insert_with(|| v_str.to_string());
                }
            }

            let is_binary = is_binary_response(&res_headers, raw_slice);
            let (_, charset) = parse_content_type(&res_headers);
            let raw_text = if is_binary {
                String::new()
            } else {
                decode_text_buffer(raw_slice, charset.as_deref())
            };

            let parsed_data = if is_binary {
                Value::Null
            } else {
                serde_json::from_str::<Value>(&raw_text)
                    .unwrap_or_else(|_| Value::String(raw_text.clone()))
            };

            let cookies = parse_set_cookie_headers(&resp_headers_raw);
            let status_code = status.as_u16();
            let status_text = status.canonical_reason().unwrap_or("OK").to_string();
            let res_time = now_time_str();
            all_logs.push(format!(
                "[{}] [RES] 响应完成: {} {} {} (耗时: {}ms, 大小: {} B)",
                res_time,
                protocol.to_uppercase(),
                status_code,
                status_text,
                time_ms,
                size_bytes
            ));
            if !res_headers.is_empty() {
                all_logs.push(format!(
                    "[{}] [RES-HEADER] {}",
                    res_time,
                    serde_json::to_string(&res_headers).unwrap_or_default()
                ));
            }

            HttpResponseResult {
                status_code,
                status_text,
                protocol: Some(protocol),
                time_ms,
                size_bytes,
                headers: res_headers,
                data: parsed_data,
                raw_text,
                raw_base64: Some(raw_base64),
                is_binary: Some(is_binary),
                error: None,
                tests: Some(vec![]),
                logs: Some(all_logs),
                actual_request: Some(actual_request),
                cookies: Some(cookies),
            }
        }
        Err(err) => {
            let time_ms = start.elapsed().as_millis() as u64;
            let err_time = now_time_str();
            all_logs.push(format!("[{}] [ERROR] 请求异常: {}", err_time, err));
            HttpResponseResult {
                status_code: 0,
                status_text: "Network Error".to_string(),
                protocol: Some(protocol),
                time_ms,
                size_bytes: 0,
                headers: HashMap::new(),
                data: Value::Null,
                raw_text: String::new(),
                raw_base64: None,
                is_binary: None,
                error: Some(err.to_string()),
                tests: None,
                logs: Some(all_logs),
                actual_request: Some(actual_request),
                cookies: None,
            }
        }
    }
}

pub async fn fetch_doc_url(raw_url: &str) -> Result<String, String> {
    let mut target_url = raw_url.trim().to_string();
    if target_url.is_empty() {
        return Err("URL 不能为空".to_string());
    }
    if !target_url.to_lowercase().starts_with("http://")
        && !target_url.to_lowercase().starts_with("https://")
    {
        target_url = format!("http://{}", target_url);
    }

    let client = reqwest::Client::builder()
        .danger_accept_invalid_certs(true)
        .timeout(Duration::from_millis(25000))
        .build()
        .map_err(|e| e.to_string())?;

    let res = client
        .get(&target_url)
        .header(
            "Accept",
            "application/json, application/yaml, text/yaml, text/plain, */*",
        )
        .header("User-Agent", "mypost-desktop/1.0")
        .send()
        .await
        .map_err(|e| e.to_string())?;

    let raw_data = res.text().await.map_err(|e| e.to_string())?;

    if raw_data.contains("<html") || raw_data.contains("<!DOCTYPE html>") {
        if let Ok(parsed) = Url::parse(&target_url) {
            let origin = format!(
                "{}://{}{}",
                parsed.scheme(),
                parsed.host_str().unwrap_or(""),
                parsed.port().map(|p| format!(":{}", p)).unwrap_or_default()
            );
            let stripped_path = parsed
                .path()
                .replace("/swagger-ui.html", "")
                .replace("/swagger-ui/index.html", "")
                .replace("/swagger-ui", "")
                .replace("/doc.html", "");
            let trimmed_sub = stripped_path.trim_end_matches('/');

            let candidates = vec![
                format!("{}/v2/api-docs", origin),
                format!("{}/v3/api-docs", origin),
                format!("{}/api-docs", origin),
                format!("{}/swagger.json", origin),
                format!("{}/openapi.json", origin),
                format!("{}{}/v2/api-docs", origin, trimmed_sub),
                format!("{}{}/v3/api-docs", origin, trimmed_sub),
            ];

            for candidate in candidates {
                if let Ok(probe_res) = client
                    .get(&candidate)
                    .timeout(Duration::from_millis(4000))
                    .header("Accept", "application/json, */*")
                    .send()
                    .await
                {
                    if let Ok(probe_text) = probe_res.text().await {
                        if probe_text.contains("\"swagger\"")
                            || probe_text.contains("\"openapi\"")
                            || probe_text.contains("swagger:")
                            || probe_text.contains("openapi:")
                        {
                            return Ok(probe_text);
                        }
                    }
                }
            }
        }
    }

    Ok(raw_data)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_interpolate_nested() {
        let mut vars = HashMap::new();
        vars.insert("proto".into(), "https".into());
        vars.insert("host".into(), "api.io".into());
        vars.insert("base".into(), "{{proto}}://{{host}}".into());
        let res = interpolate("{{base}}/v1/{{unknown}}", &vars);
        assert_eq!(res, "https://api.io/v1/{{unknown}}");
    }

    #[test]
    fn test_apply_path_params() {
        let mut vars = HashMap::new();
        vars.insert("uid".into(), "42".into());
        let params = vec![json!({
            "key": "id",
            "value": "{{uid}}",
            "is_checked": 1
        })];
        let (url, applied) = apply_path_params("/users/:id/profile?x=1", &params, &vars);
        assert_eq!(url, "/users/42/profile?x=1");
        assert_eq!(applied.get("id").map(|s| s.as_str()), Some("42"));
    }

    #[test]
    fn test_build_request_url() {
        assert_eq!(
            build_request_url("get?a=1", "https://httpbin.org/"),
            "https://httpbin.org/get?a=1"
        );
        assert_eq!(
            build_request_url("localhost:3000/api?", ""),
            "http://localhost:3000/api"
        );
    }
}
