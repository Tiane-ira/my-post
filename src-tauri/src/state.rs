use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64};
use std::sync::{Arc, Mutex as StdMutex};
use tokio::sync::{mpsc, Mutex};
use tokio_util::sync::CancellationToken;

use crate::doc_share::DocShareServer;
use crate::file_db::FileDB;
use crate::models::WindowState;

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
    pub window_state: Arc<StdMutex<Option<WindowState>>>,
    pub window_state_dirty: Arc<AtomicBool>,
    pub window_state_seq: Arc<AtomicU64>,
    pub window_state_ready: Arc<AtomicBool>,
    pub pending_restore_maximize: Arc<AtomicBool>,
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
            close_to_tray: Arc::new(AtomicBool::new(!cfg!(debug_assertions))),
            is_quitting: Arc::new(AtomicBool::new(false)),
            has_shown_tray_hint: Arc::new(AtomicBool::new(false)),
            window_state: Arc::new(StdMutex::new(None)),
            window_state_dirty: Arc::new(AtomicBool::new(false)),
            window_state_seq: Arc::new(AtomicU64::new(0)),
            window_state_ready: Arc::new(AtomicBool::new(false)),
            pending_restore_maximize: Arc::new(AtomicBool::new(false)),
        }
    }
}
