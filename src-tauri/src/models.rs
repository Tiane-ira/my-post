use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct KeyValueItem {
    #[serde(default)]
    pub param_id: String,
    #[serde(default)]
    pub key: String,
    #[serde(default)]
    pub value: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default = "default_checked")]
    pub is_checked: i64,
    #[serde(rename = "type", skip_serializing_if = "Option::is_none")]
    pub item_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub content_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_required: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub required: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_name: Option<String>,
}

fn default_checked() -> i64 {
    1
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ApiTreeNode {
    pub target_id: String,
    #[serde(default = "default_parent_id")]
    pub parent_id: String,
    #[serde(default = "default_target_type")]
    pub target_type: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub method: String,
    #[serde(default)]
    pub url: String,
    #[serde(default = "default_sort")]
    pub sort: i64,
    #[serde(default = "default_status")]
    pub status: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mark_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}

fn default_parent_id() -> String {
    "0".to_string()
}

fn default_target_type() -> String {
    "api".to_string()
}

fn default_sort() -> i64 {
    1000
}

fn default_status() -> i64 {
    1
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectInfo {
    pub project_id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub intro: Option<String>,
    pub path: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct EnvironmentService {
    pub service_id: String,
    pub name: String,
    pub pre_url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_default: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct EnvironmentInfo {
    pub env_id: String,
    pub name: String,
    #[serde(default)]
    pub pre_url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub services: Option<Vec<EnvironmentService>>,
    #[serde(default)]
    pub list: Vec<KeyValueItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct GlobalParams {
    #[serde(default)]
    pub header: Vec<KeyValueItem>,
    #[serde(default)]
    pub query: Vec<KeyValueItem>,
    #[serde(default)]
    pub body: Vec<KeyValueItem>,
    #[serde(default)]
    pub vars: Vec<KeyValueItem>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cookie: Option<Vec<KeyValueItem>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub auth: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pre_tasks: Option<Vec<Value>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub post_tasks: Option<Vec<Value>>,
    #[serde(rename = "cookieManager", skip_serializing_if = "Option::is_none")]
    pub cookie_manager: Option<Vec<Value>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RequestOptions {
    #[serde(rename = "timeoutMs")]
    pub timeout_ms: Option<u64>,
    #[serde(rename = "rejectUnauthorized")]
    pub reject_unauthorized: Option<bool>,
    #[serde(rename = "maxRedirects")]
    pub max_redirects: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FormParamRecord {
    pub value: String,
    #[serde(rename = "type")]
    pub param_type: String,
    #[serde(rename = "fileName", skip_serializing_if = "Option::is_none")]
    pub file_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ActualRequestInfo {
    pub method: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub protocol: Option<String>,
    pub url: String,
    #[serde(rename = "fullUrl")]
    pub full_url: String,
    pub headers: HashMap<String, String>,
    #[serde(rename = "queryParams")]
    pub query_params: HashMap<String, Value>,
    #[serde(rename = "pathParams", skip_serializing_if = "Option::is_none")]
    pub path_params: Option<HashMap<String, String>>,
    #[serde(rename = "bodyMode", skip_serializing_if = "Option::is_none")]
    pub body_mode: Option<String>,
    #[serde(rename = "bodyData", skip_serializing_if = "Option::is_none")]
    pub body_data: Option<Value>,
    #[serde(rename = "bodySummary", skip_serializing_if = "Option::is_none")]
    pub body_summary: Option<String>,
    #[serde(rename = "formParams", skip_serializing_if = "Option::is_none")]
    pub form_params: Option<HashMap<String, FormParamRecord>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ParsedCookie {
    pub name: String,
    pub value: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub domain: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expires: Option<String>,
    #[serde(rename = "httpOnly", skip_serializing_if = "Option::is_none")]
    pub http_only: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub secure: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub raw: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TestResult {
    pub title: String,
    pub passed: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HttpResponseResult {
    #[serde(rename = "statusCode")]
    pub status_code: u16,
    #[serde(rename = "statusText")]
    pub status_text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub protocol: Option<String>,
    #[serde(rename = "timeMs")]
    pub time_ms: u64,
    #[serde(rename = "sizeBytes")]
    pub size_bytes: usize,
    pub headers: HashMap<String, String>,
    pub data: Value,
    #[serde(rename = "rawText")]
    pub raw_text: String,
    #[serde(rename = "rawBase64", skip_serializing_if = "Option::is_none")]
    pub raw_base64: Option<String>,
    #[serde(rename = "isBinary", skip_serializing_if = "Option::is_none")]
    pub is_binary: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tests: Option<Vec<TestResult>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub logs: Option<Vec<String>>,
    #[serde(rename = "actualRequest", skip_serializing_if = "Option::is_none")]
    pub actual_request: Option<ActualRequestInfo>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cookies: Option<Vec<ParsedCookie>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DocShareRecord {
    #[serde(rename = "shareId")]
    pub share_id: String,
    pub title: String,
    #[serde(rename = "projectId")]
    pub project_id: String,
    #[serde(rename = "projectName")]
    pub project_name: String,
    pub scope: String,
    #[serde(rename = "targetId", skip_serializing_if = "Option::is_none")]
    pub target_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub password: Option<String>,
    #[serde(rename = "createdAt")]
    pub created_at: i64,
    #[serde(rename = "expiresAt", skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<i64>,
    pub tree: Vec<Value>,
    pub apis: Vec<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DocShareItem {
    #[serde(flatten)]
    pub record: DocShareRecord,
    #[serde(rename = "lanUrl")]
    pub lan_url: String,
    #[serde(rename = "localUrl")]
    pub local_url: String,
    #[serde(rename = "apiCount")]
    pub api_count: usize,
    #[serde(rename = "isExpired")]
    pub is_expired: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShareServerInfo {
    pub port: u16,
    #[serde(rename = "primaryIp")]
    pub primary_ip: String,
    #[serde(rename = "allIps")]
    pub all_ips: Vec<String>,
    pub running: bool,
    #[serde(rename = "baseUrl")]
    pub base_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShareCreateResult {
    #[serde(rename = "lanUrl")]
    pub lan_url: String,
    #[serde(rename = "localUrl")]
    pub local_url: String,
    #[serde(rename = "shareId")]
    pub share_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct WindowState {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    #[serde(default)]
    pub maximized: bool,
}
