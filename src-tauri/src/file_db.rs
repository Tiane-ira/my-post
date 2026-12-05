use chrono::Utc;
use rand::Rng;
use serde_json::{json, Map, Value};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use crate::models::{
    ApiTreeNode, EnvironmentInfo, EnvironmentService, GlobalParams, KeyValueItem, ProjectInfo,
    WindowState,
};

pub struct FileDB {
    user_data_dir: PathBuf,
    registry_file: PathBuf,
    lock: Mutex<()>,
}

impl FileDB {
    pub fn new() -> Self {
        let dir = dirs::config_dir()
            .map(|p| p.join("mypost"))
            .unwrap_or_else(|| PathBuf::from(".mypost-data"));
        Self::with_dir(dir)
    }

    pub fn with_dir(user_data_dir: PathBuf) -> Self {
        let registry_file = user_data_dir.join("offline-projects.json");
        let db = Self {
            user_data_dir,
            registry_file,
            lock: Mutex::new(()),
        };
        db.ensure_dir(&db.user_data_dir);
        db.ensure_registry();
        db
    }

    pub fn get_user_data_dir(&self) -> &Path {
        &self.user_data_dir
    }

    fn ensure_dir(&self, dir: &Path) {
        if !dir.exists() {
            let _ = fs::create_dir_all(dir);
        }
    }

    fn safe_read_json<T: serde::de::DeserializeOwned>(&self, file_path: &Path) -> Option<T> {
        if !file_path.exists() {
            return None;
        }
        match fs::read_to_string(file_path) {
            Ok(raw) => serde_json::from_str::<T>(raw.trim_start_matches('\u{feff}')).ok(),
            Err(err) => {
                eprintln!("Failed to read JSON at {:?}: {}", file_path, err);
                None
            }
        }
    }

    fn atomic_write_json(&self, file_path: &Path, data: &Value) {
        if let Some(parent) = file_path.parent() {
            self.ensure_dir(parent);
        }
        let content = match serde_json::to_string_pretty(data) {
            Ok(s) => s,
            Err(err) => {
                eprintln!("Failed to serialize JSON for {:?}: {}", file_path, err);
                return;
            }
        };
        let suffix: u32 = rand::thread_rng().gen();
        let file_name = file_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("data.json");
        let temp_file = file_path.with_file_name(format!("{}.{:08x}.tmp", file_name, suffix));

        if fs::write(&temp_file, &content).is_ok() {
            if fs::rename(&temp_file, file_path).is_err() {
                // Fallback for Windows file-locking
                let _ = fs::write(file_path, &content);
                let _ = fs::remove_file(&temp_file);
            }
        } else {
            let _ = fs::write(file_path, &content);
        }
    }

    fn ensure_registry(&self) {
        if !self.registry_file.exists() {
            self.atomic_write_json(&self.registry_file, &Value::Array(vec![]));
        }
    }

    fn read_registry(&self) -> Vec<Value> {
        self.safe_read_json::<Vec<Value>>(&self.registry_file)
            .unwrap_or_default()
    }

    fn get_project_path_unlocked(&self, project_id: &str) -> PathBuf {
        let list = self.read_registry();
        for item in list {
            if item.get("project_id").and_then(|v| v.as_str()) == Some(project_id) {
                if let Some(p) = item.get("path").and_then(|v| v.as_str()) {
                    if !p.is_empty() {
                        return PathBuf::from(p);
                    }
                }
            }
        }
        self.user_data_dir.join("offline-data").join(project_id)
    }

    pub fn list_projects(&self) -> Vec<ProjectInfo> {
        let _guard = self.lock.lock().unwrap();
        let list = self.read_registry();
        let mut projects = Vec::new();
        let now = Utc::now().to_rfc3339();

        for item in &list {
            let Some(project_id) = item.get("project_id").and_then(|v| v.as_str()) else {
                continue;
            };
            let proj_dir = item
                .get("path")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
                .map(PathBuf::from)
                .unwrap_or_else(|| self.user_data_dir.join("offline-data").join(project_id));
            let proj_json_path = proj_dir.join("project.json");
            let meta = self.safe_read_json::<Value>(&proj_json_path);

            let item_created = item
                .get("created_at")
                .and_then(|v| v.as_str())
                .unwrap_or(&now)
                .to_string();

            if let Some(m) = meta {
                projects.push(ProjectInfo {
                    project_id: project_id.to_string(),
                    name: m
                        .get("name")
                        .and_then(|v| v.as_str())
                        .unwrap_or("未命名项目")
                        .to_string(),
                    intro: Some(
                        m.get("intro")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string(),
                    ),
                    path: proj_dir.to_string_lossy().to_string(),
                    created_at: m
                        .get("created_at")
                        .and_then(|v| v.as_str())
                        .unwrap_or(&item_created)
                        .to_string(),
                    updated_at: m
                        .get("updated_at")
                        .and_then(|v| v.as_str())
                        .unwrap_or(&now)
                        .to_string(),
                });
            } else {
                projects.push(ProjectInfo {
                    project_id: project_id.to_string(),
                    name: item
                        .get("name")
                        .and_then(|v| v.as_str())
                        .unwrap_or("未命名项目")
                        .to_string(),
                    intro: Some(String::new()),
                    path: proj_dir.to_string_lossy().to_string(),
                    created_at: item_created,
                    updated_at: now.clone(),
                });
            }
        }

        if projects.is_empty() {
            let default_proj = self.create_project_unlocked(
                "我的默认项目",
                "mypost API 协同与管理示例项目",
                None,
            );
            projects.push(default_proj);
        }

        projects
    }

    pub fn create_project(
        &self,
        name: &str,
        intro: Option<&str>,
        custom_path: Option<&str>,
    ) -> ProjectInfo {
        let _guard = self.lock.lock().unwrap();
        self.create_project_unlocked(name, intro.unwrap_or(""), custom_path)
    }

    fn create_project_unlocked(
        &self,
        name: &str,
        intro: &str,
        custom_path: Option<&str>,
    ) -> ProjectInfo {
        let random_bytes: [u8; 6] = rand::thread_rng().gen();
        let project_id: String = random_bytes.iter().map(|b| format!("{:02x}", b)).collect();
        let proj_dir = custom_path
            .filter(|s| !s.trim().is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| self.user_data_dir.join("offline-data").join(&project_id));

        self.ensure_dir(&proj_dir);
        self.ensure_dir(&proj_dir.join("apis"));
        self.ensure_dir(&proj_dir.join("envs"));
        self.ensure_dir(&proj_dir.join("settings"));

        let now = Utc::now().to_rfc3339();
        let project_meta = json!({
            "project_id": project_id,
            "name": name,
            "intro": intro,
            "created_at": now,
            "updated_at": now,
        });
        self.atomic_write_json(&proj_dir.join("project.json"), &project_meta);

        self.atomic_write_json(
            &proj_dir.join("apis").join("index.json"),
            &json!({
                "project_id": project_id,
                "items": []
            }),
        );

        let default_env_id = "env-default";
        self.atomic_write_json(
            &proj_dir.join("envs").join("index.json"),
            &json!({
                "list": [{
                    "env_id": default_env_id,
                    "name": "默认环境",
                    "pre_url": ""
                }]
            }),
        );
        self.atomic_write_json(
            &proj_dir.join("envs").join(format!("{}.json", default_env_id)),
            &json!({
                "env_id": default_env_id,
                "name": "默认环境",
                "pre_url": "",
                "list": []
            }),
        );

        self.atomic_write_json(
            &proj_dir.join("global_params.json"),
            &json!({
                "header": [],
                "query": [],
                "body": [],
                "vars": []
            }),
        );

        let mut list = self.read_registry();
        list.insert(
            0,
            json!({
                "project_id": project_id,
                "path": proj_dir.to_string_lossy().to_string(),
                "created_at": now,
            }),
        );
        self.atomic_write_json(&self.registry_file, &Value::Array(list));

        ProjectInfo {
            project_id,
            name: name.to_string(),
            intro: Some(intro.to_string()),
            path: proj_dir.to_string_lossy().to_string(),
            created_at: now.clone(),
            updated_at: now,
        }
    }

    pub fn update_project(
        &self,
        project_id: &str,
        name: Option<&str>,
        intro: Option<&str>,
    ) -> Option<ProjectInfo> {
        let _guard = self.lock.lock().unwrap();
        let proj_dir = self.get_project_path_unlocked(project_id);
        let proj_json_path = proj_dir.join("project.json");
        let now = Utc::now().to_rfc3339();

        let mut meta = self
            .safe_read_json::<Value>(&proj_json_path)
            .and_then(|v| v.as_object().cloned())
            .unwrap_or_else(|| {
                let mut m = Map::new();
                m.insert("project_id".into(), Value::String(project_id.to_string()));
                m.insert("name".into(), Value::String("未命名项目".to_string()));
                m.insert("intro".into(), Value::String(String::new()));
                m.insert("created_at".into(), Value::String(now.clone()));
                m.insert("updated_at".into(), Value::String(now.clone()));
                m
            });

        if let Some(n) = name {
            let trimmed = n.trim();
            if !trimmed.is_empty() {
                meta.insert("name".into(), Value::String(trimmed.to_string()));
            }
        }
        if let Some(i) = intro {
            meta.insert("intro".into(), Value::String(i.trim().to_string()));
        }
        meta.insert("updated_at".into(), Value::String(now.clone()));

        let meta_val = Value::Object(meta.clone());
        self.atomic_write_json(&proj_json_path, &meta_val);

        let updated_name = meta
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or("未命名项目")
            .to_string();

        let mut list = self.read_registry();
        let mut changed_reg = false;
        for item in &mut list {
            if item.get("project_id").and_then(|v| v.as_str()) == Some(project_id) {
                if let Some(obj) = item.as_object_mut() {
                    obj.insert("name".into(), Value::String(updated_name.clone()));
                    obj.insert("updated_at".into(), Value::String(now.clone()));
                    changed_reg = true;
                }
            }
        }
        if changed_reg {
            self.atomic_write_json(&self.registry_file, &Value::Array(list));
        }

        Some(ProjectInfo {
            project_id: project_id.to_string(),
            name: updated_name,
            intro: Some(
                meta.get("intro")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string(),
            ),
            path: proj_dir.to_string_lossy().to_string(),
            created_at: meta
                .get("created_at")
                .and_then(|v| v.as_str())
                .unwrap_or(&now)
                .to_string(),
            updated_at: now,
        })
    }

    pub fn delete_project(&self, project_id: &str, delete_files: bool) -> bool {
        let _guard = self.lock.lock().unwrap();
        let mut list = self.read_registry();
        let mut target_path: Option<PathBuf> = None;

        if let Some(idx) = list
            .iter()
            .position(|p| p.get("project_id").and_then(|v| v.as_str()) == Some(project_id))
        {
            target_path = list[idx]
                .get("path")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
                .map(PathBuf::from);
            list.remove(idx);
            self.atomic_write_json(&self.registry_file, &Value::Array(list));
        }

        let proj_dir =
            target_path.unwrap_or_else(|| self.user_data_dir.join("offline-data").join(project_id));

        if delete_files {
            let canonical_user_data = fs::canonicalize(&self.user_data_dir).ok();
            let canonical_proj = fs::canonicalize(&proj_dir).ok();
            let is_sub_of_user_data = match (canonical_user_data, canonical_proj) {
                (Some(ud), Some(pd)) => pd.starts_with(ud),
                _ => proj_dir.starts_with(&self.user_data_dir),
            };
            let proj_json = proj_dir.join("project.json");
            if proj_dir.exists() && (proj_json.exists() || is_sub_of_user_data) {
                let _ = fs::remove_dir_all(&proj_dir);
            }
        }

        true
    }

    fn get_project_tree_unlocked(&self, project_id: &str) -> Vec<ApiTreeNode> {
        let proj_dir = self.get_project_path_unlocked(project_id);
        let tree_file = proj_dir.join("apis").join("index.json");
        let Some(data) = self.safe_read_json::<Value>(&tree_file) else {
            return vec![];
        };
        if data.is_array() {
            return serde_json::from_value(data).unwrap_or_default();
        }
        if let Some(items) = data.get("items") {
            if items.is_array() {
                return serde_json::from_value(items.clone()).unwrap_or_default();
            }
        }
        vec![]
    }

    fn save_project_tree_unlocked(&self, project_id: &str, items: &[ApiTreeNode]) -> bool {
        let proj_dir = self.get_project_path_unlocked(project_id);
        let tree_file = proj_dir.join("apis").join("index.json");
        let items_val = serde_json::to_value(items).unwrap_or_else(|_| Value::Array(vec![]));
        self.atomic_write_json(
            &tree_file,
            &json!({
                "project_id": project_id,
                "items": items_val
            }),
        );
        true
    }

    pub fn get_project_tree(&self, project_id: &str) -> Vec<ApiTreeNode> {
        let _guard = self.lock.lock().unwrap();
        self.get_project_tree_unlocked(project_id)
    }

    pub fn save_project_tree(&self, project_id: &str, items: Vec<ApiTreeNode>) -> bool {
        let _guard = self.lock.lock().unwrap();
        self.save_project_tree_unlocked(project_id, &items)
    }

    fn extract_parameter_array(source: Option<&Value>) -> Value {
        match source {
            Some(v) if v.is_array() => v.clone(),
            Some(v) => v
                .get("parameter")
                .filter(|p| p.is_array())
                .cloned()
                .unwrap_or_else(|| Value::Array(vec![])),
            None => Value::Array(vec![]),
        }
    }

    pub fn get_api_detail(&self, project_id: &str, target_id: &str) -> Option<Value> {
        let _guard = self.lock.lock().unwrap();
        self.get_api_detail_unlocked(project_id, target_id)
    }

    fn get_api_detail_unlocked(&self, project_id: &str, target_id: &str) -> Option<Value> {
        let proj_dir = self.get_project_path_unlocked(project_id);
        let api_file = proj_dir.join("apis").join(format!("{}.json", target_id));
        let raw = self.safe_read_json::<Value>(&api_file)?;
        let raw_obj = raw.as_object()?;

        let req_source = raw_obj
            .get("request")
            .or_else(|| raw_obj.get("data").and_then(|d| d.get("request")));
        let res_source = raw_obj
            .get("response")
            .or_else(|| raw_obj.get("data").and_then(|d| d.get("response")));

        let path_source = req_source.and_then(|r| r.get("path").or_else(|| r.get("restful")));
        let path_params = Self::extract_parameter_array(path_source);

        let query_source = req_source.and_then(|r| r.get("query"));
        let query_params = Self::extract_parameter_array(query_source);
        let query_add_equal = query_source
            .and_then(|q| q.get("query_add_equal"))
            .and_then(|v| v.as_i64())
            .unwrap_or(1);

        let header_params = Self::extract_parameter_array(req_source.and_then(|r| r.get("header")));
        let cookie_source = req_source.and_then(|r| r.get("cookie"));
        let cookie_params = Self::extract_parameter_array(cookie_source);
        let cookie_url_encode = cookie_source
            .and_then(|c| c.get("cookie_url_encode"))
            .and_then(|v| v.as_i64())
            .unwrap_or(0);

        let body_source = req_source.and_then(|r| r.get("body"));
        let body_mode = body_source
            .and_then(|b| b.get("mode"))
            .and_then(|v| v.as_str())
            .unwrap_or("none");
        let body_raw_type = body_source
            .and_then(|b| b.get("raw_type"))
            .and_then(|v| v.as_str())
            .unwrap_or("json");
        let body_raw = body_source
            .and_then(|b| b.get("raw"))
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let body_params = body_source
            .and_then(|b| b.get("parameter"))
            .filter(|v| v.is_array())
            .cloned()
            .unwrap_or_else(|| Value::Array(vec![]));
        let body_urlencoded = body_source
            .and_then(|b| b.get("urlencoded"))
            .filter(|v| v.is_array())
            .cloned()
            .unwrap_or_else(|| Value::Array(vec![]));

        let mut normalized = raw_obj.clone();
        if normalized
            .get("target_id")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .is_empty()
        {
            normalized.insert("target_id".into(), Value::String(target_id.to_string()));
        }
        if normalized
            .get("parent_id")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .is_empty()
        {
            normalized.insert("parent_id".into(), Value::String("0".to_string()));
        }
        if normalized
            .get("project_id")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .is_empty()
        {
            normalized.insert("project_id".into(), Value::String(project_id.to_string()));
        }
        if normalized
            .get("target_type")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .is_empty()
        {
            normalized.insert("target_type".into(), Value::String("api".to_string()));
        }
        if normalized
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .is_empty()
        {
            normalized.insert("name".into(), Value::String("未命名接口".to_string()));
        }
        let method = normalized
            .get("method")
            .and_then(|v| v.as_str())
            .unwrap_or("GET")
            .to_uppercase();
        normalized.insert("method".into(), Value::String(method));
        let protocol = if normalized.get("protocol").and_then(|v| v.as_str()) == Some("http/2") {
            "http/2"
        } else {
            "http/1.1"
        };
        normalized.insert("protocol".into(), Value::String(protocol.to_string()));
        if !normalized.contains_key("url") {
            normalized.insert("url".into(), Value::String(String::new()));
        }
        if !normalized.contains_key("sort") {
            normalized.insert("sort".into(), json!(1000));
        }
        if !normalized.contains_key("status") {
            normalized.insert("status".into(), json!(1));
        }

        let mut body_obj = Map::new();
        body_obj.insert("mode".into(), Value::String(body_mode.to_string()));
        body_obj.insert("raw_type".into(), Value::String(body_raw_type.to_string()));
        body_obj.insert("raw".into(), Value::String(body_raw.to_string()));
        body_obj.insert("parameter".into(), body_params);
        body_obj.insert("urlencoded".into(), body_urlencoded);
        if let Some(bf) = body_source.and_then(|b| b.get("binary_file")) {
            body_obj.insert("binary_file".into(), bf.clone());
        }
        if let Some(mr) = body_source.and_then(|b| b.get("msgpack_raw")) {
            body_obj.insert("msgpack_raw".into(), mr.clone());
        }
        if let Some(rj) = body_source.and_then(|b| b.get("raw_json")) {
            body_obj.insert("raw_json".into(), rj.clone());
        }
        if let Some(rx) = body_source.and_then(|b| b.get("raw_xml")) {
            body_obj.insert("raw_xml".into(), rx.clone());
        }
        if let Some(rt) = body_source.and_then(|b| b.get("raw_text")) {
            body_obj.insert("raw_text".into(), rt.clone());
        }

        let mut req_map = Map::new();
        req_map.insert(
            "query".into(),
            json!({ "parameter": query_params, "query_add_equal": query_add_equal }),
        );
        req_map.insert("path".into(), json!({ "parameter": path_params }));
        req_map.insert("header".into(), json!({ "parameter": header_params }));
        req_map.insert(
            "cookie".into(),
            json!({ "parameter": cookie_params, "cookie_url_encode": cookie_url_encode }),
        );
        req_map.insert("body".into(), Value::Object(body_obj));
        req_map.insert(
            "auth".into(),
            req_source
                .and_then(|r| r.get("auth"))
                .cloned()
                .unwrap_or_else(|| json!({ "type": "none" })),
        );
        req_map.insert(
            "pre_tasks".into(),
            req_source
                .and_then(|r| r.get("pre_tasks"))
                .filter(|v| v.is_array())
                .cloned()
                .unwrap_or_else(|| Value::Array(vec![])),
        );
        req_map.insert(
            "post_tasks".into(),
            req_source
                .and_then(|r| r.get("post_tasks"))
                .filter(|v| v.is_array())
                .cloned()
                .unwrap_or_else(|| Value::Array(vec![])),
        );
        if let Some(di) = req_source
            .and_then(|r| r.get("disabled_inherited"))
            .filter(|v| v.is_object())
        {
            req_map.insert("disabled_inherited".into(), di.clone());
        }
        normalized.insert("request".into(), Value::Object(req_map));

        let mut res_map = Map::new();
        res_map.insert(
            "example".into(),
            res_source
                .and_then(|r| r.get("example"))
                .filter(|v| v.is_array())
                .cloned()
                .unwrap_or_else(|| Value::Array(vec![])),
        );
        res_map.insert(
            "is_check_result".into(),
            json!(res_source
                .and_then(|r| r.get("is_check_result"))
                .and_then(|v| v.as_i64())
                .unwrap_or(1)),
        );
        if let Some(sr) = res_source.and_then(|r| r.get("savedResponse")) {
            if !sr.is_null() {
                res_map.insert("savedResponse".into(), sr.clone());
            }
        }
        if let Some(sse) = res_source
            .and_then(|r| r.get("savedSseEvents"))
            .filter(|v| v.is_array())
        {
            res_map.insert("savedSseEvents".into(), sse.clone());
        }
        normalized.insert("response".into(), Value::Object(res_map));

        if !normalized.contains_key("websocket") {
            if let Some(ws) = raw_obj.get("data").and_then(|d| d.get("websocket")) {
                normalized.insert("websocket".into(), ws.clone());
            }
        }

        Some(Value::Object(normalized))
    }

    fn normalize_saved_response_fields(
        response_obj: &mut Map<String, Value>,
        incoming: Option<&Map<String, Value>>,
    ) {
        if let Some(inc) = incoming {
            if inc.contains_key("savedResponse") {
                let is_empty = inc
                    .get("savedResponse")
                    .map(|v| v.is_null())
                    .unwrap_or(true);
                if is_empty {
                    response_obj.remove("savedResponse");
                }
            }
            if inc.contains_key("savedSseEvents") {
                let is_empty = inc
                    .get("savedSseEvents")
                    .and_then(|v| v.as_array())
                    .map(|a| a.is_empty())
                    .unwrap_or(true);
                if is_empty {
                    response_obj.remove("savedSseEvents");
                }
            }
        }
    }

    fn merge_json_objects(base: &Map<String, Value>, overlay: &Map<String, Value>) -> Map<String, Value> {
        let mut out = base.clone();
        for (k, v) in overlay {
            out.insert(k.clone(), v.clone());
        }
        out
    }

    fn write_api_detail_file(&self, api_file: &Path, detail: &Value) {
        let existing_val = self.safe_read_json::<Value>(api_file).unwrap_or_else(|| json!({}));
        let existing_obj = existing_val.as_object().cloned().unwrap_or_default();
        let detail_obj = detail.as_object().cloned().unwrap_or_default();

        let mut to_save = Self::merge_json_objects(&existing_obj, &detail_obj);

        let incoming_res = detail_obj.get("response").and_then(|v| v.as_object());
        if let Some(res) = incoming_res {
            let mut res_cloned = res.clone();
            Self::normalize_saved_response_fields(&mut res_cloned, Some(res));
            to_save.insert("response".into(), Value::Object(res_cloned));
        }

        if existing_obj.contains_key("data") || !existing_obj.contains_key("request") {
            let existing_data = existing_obj
                .get("data")
                .and_then(|v| v.as_object())
                .cloned()
                .unwrap_or_default();
            let mut data_obj = existing_data.clone();

            if let Some(ws) = detail_obj.get("websocket") {
                data_obj.insert("websocket".into(), ws.clone());
            }

            let existing_data_req = existing_data
                .get("request")
                .and_then(|v| v.as_object())
                .cloned()
                .unwrap_or_default();
            let detail_req = detail_obj
                .get("request")
                .and_then(|v| v.as_object())
                .cloned()
                .unwrap_or_default();
            let mut data_req = Self::merge_json_objects(&existing_data_req, &detail_req);
            if let Some(p) = detail_req.get("path") {
                data_req.insert("restful".into(), p.clone());
            }
            data_obj.insert("request".into(), Value::Object(data_req));

            let existing_data_res = existing_data
                .get("response")
                .and_then(|v| v.as_object())
                .cloned()
                .unwrap_or_default();
            let detail_res_map = incoming_res.cloned().unwrap_or_default();
            let mut data_res = Self::merge_json_objects(&existing_data_res, &detail_res_map);
            Self::normalize_saved_response_fields(&mut data_res, incoming_res);
            data_obj.insert("response".into(), Value::Object(data_res));

            to_save.insert("data".into(), Value::Object(data_obj));
        }

        self.atomic_write_json(api_file, &Value::Object(to_save));
    }

    pub fn save_api_detail(&self, project_id: &str, target_id: &str, detail: Value) -> bool {
        let _guard = self.lock.lock().unwrap();
        self.save_api_detail_unlocked(project_id, target_id, detail)
    }

    fn save_api_detail_unlocked(&self, project_id: &str, target_id: &str, detail: Value) -> bool {
        let proj_dir = self.get_project_path_unlocked(project_id);
        let api_file = proj_dir.join("apis").join(format!("{}.json", target_id));
        self.write_api_detail_file(&api_file, &detail);

        if target_id != "0" {
            let mut tree = self.get_project_tree_unlocked(project_id);
            let now = Utc::now().to_rfc3339();
            let detail_name = detail
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("未命名接口")
                .to_string();
            let detail_method = detail
                .get("method")
                .and_then(|v| v.as_str())
                .unwrap_or("GET")
                .to_string();
            let detail_url = detail
                .get("url")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();

            if let Some(existing) = tree.iter_mut().find(|t| t.target_id == target_id) {
                existing.name = detail_name;
                existing.method = detail_method;
                existing.url = detail_url;
                existing.updated_at = Some(now);
            } else {
                let parent_id = detail
                    .get("parent_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or("0")
                    .to_string();
                let target_type = detail
                    .get("target_type")
                    .and_then(|v| v.as_str())
                    .unwrap_or("api")
                    .to_string();
                let sort = detail
                    .get("sort")
                    .and_then(|v| v.as_i64())
                    .unwrap_or(((tree.len() + 1) * 1000) as i64);
                let status = detail.get("status").and_then(|v| v.as_i64()).unwrap_or(1);

                tree.push(ApiTreeNode {
                    target_id: target_id.to_string(),
                    parent_id,
                    target_type,
                    name: detail_name,
                    method: detail_method,
                    url: detail_url,
                    sort,
                    status,
                    mark_id: None,
                    created_at: Some(now.clone()),
                    updated_at: Some(now),
                });
            }
            self.save_project_tree_unlocked(project_id, &tree);
        }

        true
    }

    pub fn batch_import_apis(
        &self,
        project_id: &str,
        api_details: Vec<Value>,
        tree: Vec<ApiTreeNode>,
    ) -> bool {
        let _guard = self.lock.lock().unwrap();
        let proj_dir = self.get_project_path_unlocked(project_id);
        let apis_dir = proj_dir.join("apis");
        self.ensure_dir(&apis_dir);

        for detail in api_details {
            let target_id = detail
                .get("target_id")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            if target_id.is_empty() {
                continue;
            }
            let api_file = apis_dir.join(format!("{}.json", target_id));
            self.write_api_detail_file(&api_file, &detail);
        }

        self.save_project_tree_unlocked(project_id, &tree);
        true
    }

    pub fn delete_api(&self, project_id: &str, target_id: &str) -> bool {
        let _guard = self.lock.lock().unwrap();
        let proj_dir = self.get_project_path_unlocked(project_id);
        let tree = self.get_project_tree_unlocked(project_id);

        let mut to_delete_ids = HashSet::new();
        to_delete_ids.insert(target_id.to_string());

        let mut changed = true;
        while changed {
            changed = false;
            for item in &tree {
                if !item.parent_id.is_empty()
                    && to_delete_ids.contains(&item.parent_id)
                    && !to_delete_ids.contains(&item.target_id)
                {
                    to_delete_ids.insert(item.target_id.clone());
                    changed = true;
                }
            }
        }

        for id in &to_delete_ids {
            let api_file = proj_dir.join("apis").join(format!("{}.json", id));
            if api_file.exists() {
                let _ = fs::remove_file(&api_file);
            }
        }

        let new_tree: Vec<ApiTreeNode> = tree
            .into_iter()
            .filter(|t| !to_delete_ids.contains(&t.target_id))
            .collect();
        self.save_project_tree_unlocked(project_id, &new_tree);
        true
    }

    pub fn clear_project_apis(&self, project_id: &str) -> bool {
        let _guard = self.lock.lock().unwrap();
        let proj_dir = self.get_project_path_unlocked(project_id);
        let apis_dir = proj_dir.join("apis");
        if apis_dir.exists() {
            if let Ok(entries) = fs::read_dir(&apis_dir) {
                for entry in entries.flatten() {
                    let path = entry.path();
                    let name = entry.file_name();
                    let name_str = name.to_string_lossy();
                    if name_str != "index.json" && name_str.ends_with(".json") {
                        let _ = fs::remove_file(path);
                    }
                }
            }
        }
        self.save_project_tree_unlocked(project_id, &[]);
        true
    }

    pub fn get_envs(&self, project_id: &str) -> Vec<EnvironmentInfo> {
        let _guard = self.lock.lock().unwrap();
        let proj_dir = self.get_project_path_unlocked(project_id);
        let index_file = proj_dir.join("envs").join("index.json");
        let index_data = self
            .safe_read_json::<Value>(&index_file)
            .unwrap_or_else(|| json!({ "list": [] }));

        let raw_list = if index_data.is_array() {
            index_data.as_array().cloned().unwrap_or_default()
        } else if let Some(arr) = index_data.get("list").and_then(|v| v.as_array()) {
            arr.clone()
        } else if let Some(arr) = index_data.get("items").and_then(|v| v.as_array()) {
            arr.clone()
        } else {
            vec![]
        };

        let mut result = Vec::new();
        for item in raw_list {
            let Some(env_id) = item.get("env_id").and_then(|v| v.as_str()) else {
                continue;
            };
            let env_file = proj_dir.join("envs").join(format!("{}.json", env_id));
            let env_data = self
                .safe_read_json::<Value>(&env_file)
                .unwrap_or_else(|| json!({}));

            let raw_var_list = env_data.get("list").or_else(|| env_data.get("env_var_list"));
            let mut var_list: Vec<KeyValueItem> = Vec::new();
            if let Some(arr) = raw_var_list.and_then(|v| v.as_array()) {
                for entry in arr {
                    if let Ok(kv) = serde_json::from_value::<KeyValueItem>(entry.clone()) {
                        var_list.push(kv);
                    }
                }
            } else if let Some(obj) = raw_var_list.and_then(|v| v.as_object()) {
                for (idx, (key, val)) in obj.iter().enumerate() {
                    let param_id = val
                        .get("param_id")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string())
                        .unwrap_or_else(|| format!("v-{}", idx));
                    let value = if val.is_object() {
                        val.get("value")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string()
                    } else {
                        val.as_str()
                            .map(|s| s.to_string())
                            .unwrap_or_else(|| val.to_string())
                    };
                    let description = if val.is_object() {
                        val.get("description")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string()
                    } else {
                        String::new()
                    };
                    let is_checked = if val.is_object() {
                        val.get("is_checked").and_then(|v| v.as_i64()).unwrap_or(1)
                    } else {
                        1
                    };
                    var_list.push(KeyValueItem {
                        param_id,
                        key: key.clone(),
                        value,
                        description: Some(description),
                        is_checked,
                        ..Default::default()
                    });
                }
            }

            let raw_services = env_data
                .get("services")
                .and_then(|v| v.as_array())
                .or_else(|| env_data.get("server_list").and_then(|v| v.as_array()))
                .cloned()
                .unwrap_or_default();

            let mut services: Vec<EnvironmentService> = raw_services
                .iter()
                .filter(|s| s.is_object())
                .enumerate()
                .map(|(idx, s)| EnvironmentService {
                    service_id: s
                        .get("service_id")
                        .or_else(|| s.get("server_id"))
                        .and_then(|v| v.as_str())
                        .map(|v| v.to_string())
                        .unwrap_or_else(|| format!("srv-{}", idx + 1)),
                    name: s
                        .get("name")
                        .and_then(|v| v.as_str())
                        .map(|v| v.to_string())
                        .unwrap_or_else(|| {
                            if idx == 0 {
                                "默认服务".to_string()
                            } else {
                                format!("服务 {}", idx + 1)
                            }
                        }),
                    pre_url: s
                        .get("pre_url")
                        .or_else(|| s.get("uri"))
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string(),
                    is_default: Some(
                        s.get("is_default")
                            .and_then(|v| v.as_bool())
                            .unwrap_or(idx == 0),
                    ),
                })
                .collect();

            let default_service_url = services
                .iter()
                .find(|s| s.is_default == Some(true))
                .or_else(|| services.first())
                .map(|s| s.pre_url.clone())
                .unwrap_or_default();

            let pre_url = env_data
                .get("pre_url")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
                .or_else(|| {
                    item.get("pre_url")
                        .and_then(|v| v.as_str())
                        .filter(|s| !s.is_empty())
                })
                .map(|s| s.to_string())
                .unwrap_or(default_service_url);

            if services.is_empty() {
                services.push(EnvironmentService {
                    service_id: "1".to_string(),
                    name: "默认服务".to_string(),
                    pre_url: pre_url.clone(),
                    is_default: Some(true),
                });
            }

            result.push(EnvironmentInfo {
                env_id: env_id.to_string(),
                name: item
                    .get("name")
                    .and_then(|v| v.as_str())
                    .unwrap_or("环境")
                    .to_string(),
                pre_url,
                services: Some(services),
                list: var_list,
            });
        }

        result
    }

    pub fn save_env(&self, project_id: &str, env: EnvironmentInfo) -> bool {
        let _guard = self.lock.lock().unwrap();
        let proj_dir = self.get_project_path_unlocked(project_id);
        let env_file = proj_dir.join("envs").join(format!("{}.json", env.env_id));
        let existing = self
            .safe_read_json::<Value>(&env_file)
            .and_then(|v| v.as_object().cloned())
            .unwrap_or_default();

        let services = match &env.services {
            Some(s) if !s.is_empty() => s.clone(),
            _ => vec![EnvironmentService {
                service_id: "1".to_string(),
                name: "默认服务".to_string(),
                pre_url: env.pre_url.clone(),
                is_default: Some(true),
            }],
        };
        let effective_pre_url = if !env.pre_url.is_empty() {
            env.pre_url.clone()
        } else {
            services
                .iter()
                .find(|s| s.is_default == Some(true))
                .or_else(|| services.first())
                .map(|s| s.pre_url.clone())
                .unwrap_or_default()
        };

        let mut env_to_save = env.clone();
        env_to_save.pre_url = effective_pre_url.clone();
        env_to_save.services = Some(services.clone());

        let env_val_map = serde_json::to_value(&env_to_save)
            .ok()
            .and_then(|v| v.as_object().cloned())
            .unwrap_or_default();
        let mut to_save = Self::merge_json_objects(&existing, &env_val_map);

        let server_list: Vec<Value> = services
            .iter()
            .map(|s| {
                json!({
                    "name": s.name,
                    "server_id": s.service_id,
                    "uri": s.pre_url,
                    "is_default": s.is_default,
                })
            })
            .collect();
        to_save.insert("server_list".into(), Value::Array(server_list));

        self.atomic_write_json(&env_file, &Value::Object(to_save));

        let index_file = proj_dir.join("envs").join("index.json");
        let mut index_data = self
            .safe_read_json::<Value>(&index_file)
            .and_then(|v| v.as_object().cloned())
            .unwrap_or_else(|| {
                let mut m = Map::new();
                m.insert("list".into(), Value::Array(vec![]));
                m
            });

        let is_items = index_data.get("items").map(|v| v.is_array()).unwrap_or(false);
        let key_name = if is_items { "items" } else { "list" };
        let mut list = index_data
            .get(key_name)
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();

        let entry = json!({
            "env_id": env.env_id,
            "name": env.name,
            "pre_url": env.pre_url,
        });

        if let Some(pos) = list
            .iter()
            .position(|e| e.get("env_id").and_then(|v| v.as_str()) == Some(&env.env_id))
        {
            let existing_entry = list[pos].as_object().cloned().unwrap_or_default();
            let entry_obj = entry.as_object().cloned().unwrap_or_default();
            list[pos] = Value::Object(Self::merge_json_objects(&existing_entry, &entry_obj));
        } else {
            list.push(entry);
        }
        index_data.insert(key_name.into(), Value::Array(list));
        self.atomic_write_json(&index_file, &Value::Object(index_data));
        true
    }

    pub fn delete_env(&self, project_id: &str, env_id: &str) -> bool {
        let _guard = self.lock.lock().unwrap();
        let proj_dir = self.get_project_path_unlocked(project_id);
        let env_file = proj_dir.join("envs").join(format!("{}.json", env_id));
        if env_file.exists() {
            let _ = fs::remove_file(&env_file);
        }

        let index_file = proj_dir.join("envs").join("index.json");
        let mut index_data = self
            .safe_read_json::<Value>(&index_file)
            .and_then(|v| v.as_object().cloned())
            .unwrap_or_else(|| {
                let mut m = Map::new();
                m.insert("list".into(), Value::Array(vec![]));
                m
            });

        let is_items = index_data.get("items").map(|v| v.is_array()).unwrap_or(false);
        let key_name = if is_items { "items" } else { "list" };
        let list: Vec<Value> = index_data
            .get(key_name)
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default()
            .into_iter()
            .filter(|e| e.get("env_id").and_then(|v| v.as_str()) != Some(env_id))
            .collect();

        index_data.insert(key_name.into(), Value::Array(list));
        self.atomic_write_json(&index_file, &Value::Object(index_data));
        true
    }

    pub fn get_global_params(&self, project_id: &str) -> GlobalParams {
        let _guard = self.lock.lock().unwrap();
        let proj_dir = self.get_project_path_unlocked(project_id);
        let file = proj_dir.join("global_params.json");
        let raw = self
            .safe_read_json::<Value>(&file)
            .unwrap_or_else(|| json!({}));

        let extract_kv = |field: &str| -> Vec<KeyValueItem> {
            let val = Self::extract_parameter_array(raw.get(field));
            serde_json::from_value(val).unwrap_or_default()
        };

        GlobalParams {
            header: extract_kv("header"),
            query: extract_kv("query"),
            body: extract_kv("body"),
            vars: raw
                .get("vars")
                .filter(|v| v.is_array())
                .and_then(|v| serde_json::from_value(v.clone()).ok())
                .unwrap_or_default(),
            cookie: Some(extract_kv("cookie")),
            auth: Some(
                raw.get("auth")
                    .cloned()
                    .unwrap_or_else(|| json!({ "type": "none" })),
            ),
            pre_tasks: Some(
                raw.get("pre_tasks")
                    .filter(|v| v.is_array())
                    .and_then(|v| serde_json::from_value(v.clone()).ok())
                    .unwrap_or_default(),
            ),
            post_tasks: Some(
                raw.get("post_tasks")
                    .filter(|v| v.is_array())
                    .and_then(|v| serde_json::from_value(v.clone()).ok())
                    .unwrap_or_default(),
            ),
            cookie_manager: Some(
                raw.get("cookieManager")
                    .filter(|v| v.is_array())
                    .and_then(|v| serde_json::from_value(v.clone()).ok())
                    .unwrap_or_default(),
            ),
        }
    }

    pub fn save_global_params(&self, project_id: &str, params: Value) -> bool {
        let _guard = self.lock.lock().unwrap();
        let proj_dir = self.get_project_path_unlocked(project_id);
        let file = proj_dir.join("global_params.json");
        self.atomic_write_json(&file, &params);
        true
    }

    pub fn move_api(&self, project_id: &str, target_id: &str, new_parent_id: &str) -> bool {
        let _guard = self.lock.lock().unwrap();
        let mut tree = self.get_project_tree_unlocked(project_id);
        let Some(pos) = tree.iter().position(|t| t.target_id == target_id) else {
            return false;
        };

        tree[pos].parent_id = new_parent_id.to_string();
        tree[pos].updated_at = Some(Utc::now().to_rfc3339());
        self.save_project_tree_unlocked(project_id, &tree);

        if let Some(mut detail) = self.get_api_detail_unlocked(project_id, target_id) {
            if let Some(obj) = detail.as_object_mut() {
                obj.insert("parent_id".into(), Value::String(new_parent_id.to_string()));
            }
            self.save_api_detail_unlocked(project_id, target_id, detail);
        }
        true
    }

    pub fn save_response_example(
        &self,
        project_id: &str,
        target_id: &str,
        mut example: Value,
    ) -> bool {
        let _guard = self.lock.lock().unwrap();
        let Some(mut detail) = self.get_api_detail_unlocked(project_id, target_id) else {
            return false;
        };

        let Some(detail_obj) = detail.as_object_mut() else {
            return false;
        };
        if !detail_obj.contains_key("response") || !detail_obj["response"].is_object() {
            detail_obj.insert("response".into(), json!({ "example": [] }));
        }
        let res_obj = detail_obj.get_mut("response").unwrap().as_object_mut().unwrap();
        if !res_obj.contains_key("example") || !res_obj["example"].is_array() {
            res_obj.insert("example".into(), Value::Array(vec![]));
        }

        let examples = res_obj.get_mut("example").unwrap().as_array_mut().unwrap();
        let example_id = example
            .get("example_id")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let is_default = example
            .get("expect")
            .and_then(|e| e.get("is_default"))
            .and_then(|v| v.as_i64())
            == Some(1);

        if is_default {
            for ex in examples.iter_mut() {
                if let Some(expect) = ex.get_mut("expect").and_then(|e| e.as_object_mut()) {
                    expect.insert("is_default".into(), json!(0));
                }
            }
        }

        if let Some(pos) = examples
            .iter()
            .position(|ex| ex.get("example_id").and_then(|v| v.as_str()) == Some(&example_id))
        {
            examples[pos] = example;
        } else {
            if examples.is_empty() {
                if let Some(expect) = example.get_mut("expect").and_then(|e| e.as_object_mut()) {
                    expect.insert("is_default".into(), json!(1));
                }
            }
            examples.push(example);
        }

        self.save_api_detail_unlocked(project_id, target_id, detail)
    }

    pub fn get_window_state(&self) -> Option<WindowState> {
        let _guard = self.lock.lock().unwrap();
        let file = self.user_data_dir.join("window-state.json");
        self.safe_read_json::<WindowState>(&file)
    }

    pub fn save_window_state(&self, state: &WindowState) -> bool {
        let _guard = self.lock.lock().unwrap();
        let file = self.user_data_dir.join("window-state.json");
        let Ok(val) = serde_json::to_value(state) else {
            return false;
        };
        self.atomic_write_json(&file, &val);
        true
    }

    pub fn get_workspace_state(&self) -> Option<Value> {
        let _guard = self.lock.lock().unwrap();
        let file = self.user_data_dir.join("workspace-state.json");
        self.safe_read_json::<Value>(&file)
    }

    pub fn save_workspace_state(&self, state: Value) -> bool {
        let _guard = self.lock.lock().unwrap();
        let file = self.user_data_dir.join("workspace-state.json");
        self.atomic_write_json(&file, &state);
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_test_dir(name: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("mypost_test_{}_{}", name, nanos))
    }

    #[test]
    fn test_project_and_api_crud() {
        let dir = temp_test_dir("crud");
        let db = FileDB::with_dir(dir.clone());

        let initial = db.list_projects();
        assert_eq!(initial.len(), 1);
        assert_eq!(initial[0].name, "我的默认项目");

        let proj = db.create_project("测试项目", Some("简介"), None);
        let detail = json!({
            "target_id": "api-1",
            "parent_id": "0",
            "project_id": proj.project_id,
            "target_type": "api",
            "name": "获取用户",
            "method": "get",
            "url": "/users/{{id}}",
            "request": {
                "query": { "parameter": [] },
                "path": { "parameter": [] },
                "header": { "parameter": [] },
                "body": { "mode": "none" },
                "auth": { "type": "none" }
            }
        });
        assert!(db.save_api_detail(&proj.project_id, "api-1", detail));

        let loaded = db.get_api_detail(&proj.project_id, "api-1").unwrap();
        assert_eq!(loaded["method"], "GET");
        assert_eq!(loaded["name"], "获取用户");

        let tree = db.get_project_tree(&proj.project_id);
        assert_eq!(tree.len(), 1);

        assert!(db.delete_api(&proj.project_id, "api-1"));
        assert!(db.get_api_detail(&proj.project_id, "api-1").is_none());
        assert_eq!(db.get_project_tree(&proj.project_id).len(), 0);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_recursive_folder_delete_and_env_compat() {
        let dir = temp_test_dir("folder_env");
        let db = FileDB::with_dir(dir.clone());
        let proj = db.create_project("树形测试", None, None);

        let tree = vec![
            ApiTreeNode {
                target_id: "fld-1".into(),
                parent_id: "0".into(),
                target_type: "folder".into(),
                name: "目录1".into(),
                method: "".into(),
                url: "".into(),
                sort: 1000,
                status: 1,
                mark_id: None,
                created_at: None,
                updated_at: None,
            },
            ApiTreeNode {
                target_id: "api-child".into(),
                parent_id: "fld-1".into(),
                target_type: "api".into(),
                name: "子接口".into(),
                method: "POST".into(),
                url: "/test".into(),
                sort: 2000,
                status: 1,
                mark_id: None,
                created_at: None,
                updated_at: None,
            },
        ];
        db.save_project_tree(&proj.project_id, tree);
        db.save_api_detail(
            &proj.project_id,
            "api-child",
            json!({
                "target_id": "api-child",
                "parent_id": "fld-1",
                "project_id": proj.project_id,
                "name": "子接口",
                "method": "POST",
                "url": "/test",
                "request": { "body": { "mode": "none" }, "auth": { "type": "none" } }
            }),
        );

        assert!(db.delete_api(&proj.project_id, "fld-1"));
        assert_eq!(db.get_project_tree(&proj.project_id).len(), 0);
        assert!(db.get_api_detail(&proj.project_id, "api-child").is_none());

        let envs = db.get_envs(&proj.project_id);
        assert_eq!(envs.len(), 1);
        assert_eq!(envs[0].name, "默认环境");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_window_and_workspace_state_persistence() {
        let dir = temp_test_dir("session_state");
        let db = FileDB::with_dir(dir.clone());

        assert!(db.get_window_state().is_none());
        let ws = WindowState {
            x: 120,
            y: 80,
            width: 1440,
            height: 900,
            maximized: true,
        };
        assert!(db.save_window_state(&ws));
        assert_eq!(db.get_window_state(), Some(ws));

        assert!(db.get_workspace_state().is_none());
        let workspace = json!({
            "version": 1,
            "activeProjectId": "proj-1",
            "activeNavTab": "apis",
            "isSidebarCollapsed": false,
            "projects": {
                "proj-1": {
                    "selectedEnvId": "env-default",
                    "activeTabId": "api-1",
                    "tabs": [{ "id": "api-1", "name": "Test", "method": "GET", "type": "api", "isDirty": false }]
                }
            }
        });
        assert!(db.save_workspace_state(workspace.clone()));
        assert_eq!(db.get_workspace_state(), Some(workspace));

        let _ = fs::remove_dir_all(&dir);
    }
}
