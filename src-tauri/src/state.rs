use std::collections::HashMap;
use std::sync::atomic::AtomicBool;
use std::sync::Arc;
use tokio::sync::{mpsc, Mutex};
use tokio_util::sync::CancellationToken;

use crate::doc_share::DocShareServer;
use crate::file_db::FileDB;

pub struct WsConnectionHandle {
    pub tx: mpsc::UnboundedSender<WsControlMsg>,
}

pub enum WsControlMsg {
    Text(String),
    Close(u16, String),
}

pub struct AppState {
    pub file_db: Arc<FileDB>,
    pub doc_share: Arc<DocShareServer>,
    pub active_requests: Arc<Mutex<HashMap<String, CancellationToken>>>,
    pub active_sse_streams: Arc<Mutex<HashMap<String, CancellationToken>>>,
    pub active_ws_conns: Arc<Mutex<HashMap<String, WsConnectionHandle>>>,
    pub close_to_tray: Arc<AtomicBool>,
    pub is_quitting: Arc<AtomicBool>,
    pub has_shown_tray_hint: Arc<AtomicBool>,
}

impl AppState {
    pub fn new() -> Self {
        let file_db = Arc::new(FileDB::new());
        let doc_share = Arc::new(DocShareServer::new(Some(file_db.get_user_data_dir())));
        Self {
            file_db,
            doc_share,
            active_requests: Arc::new(Mutex::new(HashMap::new())),
            active_sse_streams: Arc::new(Mutex::new(HashMap::new())),
            active_ws_conns: Arc::new(Mutex::new(HashMap::new())),
            close_to_tray: Arc::new(AtomicBool::new(true)),
            is_quitting: Arc::new(AtomicBool::new(false)),
            has_shown_tray_hint: Arc::new(AtomicBool::new(false)),
        }
    }
}
