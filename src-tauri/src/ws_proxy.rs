use futures_util::{SinkExt, StreamExt};
use http::HeaderName;
use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::pki_types::{CertificateDer, ServerName, UnixTime};
use rustls::{ClientConfig, DigitallySignedStruct, RootCertStore, SignatureScheme};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Arc;
use tauri::{AppHandle, Manager};
use tokio::sync::{mpsc, Mutex};
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::protocol::frame::coding::CloseCode;
use tokio_tungstenite::tungstenite::protocol::CloseFrame;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{connect_async_tls_with_config, Connector};

use crate::state::{WsConnectionHandle, WsControlMsg};

#[derive(Debug, Clone, Deserialize)]
pub struct WsConnectOptions {
    pub url: String,
    pub protocols: Option<Vec<String>>,
    pub headers: Option<HashMap<String, String>>,
    #[serde(rename = "rejectUnauthorized")]
    pub reject_unauthorized: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
struct WsClosePayload {
    code: u16,
    reason: String,
}

#[derive(Debug)]
struct NoCertificateVerification;

impl ServerCertVerifier for NoCertificateVerification {
    fn verify_server_cert(
        &self,
        _end_entity: &CertificateDer<'_>,
        _intermediates: &[CertificateDer<'_>],
        _server_name: &ServerName<'_>,
        _ocsp_response: &[u8],
        _now: UnixTime,
    ) -> Result<ServerCertVerified, rustls::Error> {
        Ok(ServerCertVerified::assertion())
    }

    fn verify_tls12_signature(
        &self,
        _message: &[u8],
        _cert: &CertificateDer<'_>,
        _dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        Ok(HandshakeSignatureValid::assertion())
    }

    fn verify_tls13_signature(
        &self,
        _message: &[u8],
        _cert: &CertificateDer<'_>,
        _dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        Ok(HandshakeSignatureValid::assertion())
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        vec![
            SignatureScheme::RSA_PKCS1_SHA256,
            SignatureScheme::ECDSA_NISTP256_SHA256,
            SignatureScheme::RSA_PKCS1_SHA384,
            SignatureScheme::ECDSA_NISTP384_SHA384,
            SignatureScheme::RSA_PKCS1_SHA512,
            SignatureScheme::ECDSA_NISTP521_SHA512,
            SignatureScheme::RSA_PSS_SHA256,
            SignatureScheme::RSA_PSS_SHA384,
            SignatureScheme::RSA_PSS_SHA512,
            SignatureScheme::ED25519,
        ]
    }
}

fn build_tls_connector(reject_unauthorized: bool) -> Connector {
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let config = if reject_unauthorized {
        let mut root_store = RootCertStore::empty();
        root_store.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
        ClientConfig::builder_with_provider(provider)
            .with_safe_default_protocol_versions()
            .expect("valid tls versions")
            .with_root_certificates(root_store)
            .with_no_client_auth()
    } else {
        ClientConfig::builder_with_provider(provider)
            .with_safe_default_protocol_versions()
            .expect("valid tls versions")
            .dangerous()
            .with_custom_certificate_verifier(Arc::new(NoCertificateVerification))
            .with_no_client_auth()
    };
    Connector::Rustls(Arc::new(config))
}

pub async fn connect_websocket(
    app: AppHandle,
    conn_id: String,
    options: WsConnectOptions,
    conns_map: Arc<Mutex<HashMap<String, WsConnectionHandle>>>,
) {
    let mut request = match options.url.as_str().into_client_request() {
        Ok(r) => r,
        Err(e) => {
            let _ = app.emit_all(&format!("ws:error:{}", conn_id), e.to_string());
            let _ = app.emit_all(
                &format!("ws:close:{}", conn_id),
                WsClosePayload {
                    code: 1006,
                    reason: e.to_string(),
                },
            );
            return;
        }
    };

    if let Some(custom_headers) = &options.headers {
        for (k, v) in custom_headers {
            if let (Ok(hn), Ok(hv)) = (
                HeaderName::from_bytes(k.as_bytes()),
                http::HeaderValue::from_str(v),
            ) {
                request.headers_mut().insert(hn, hv);
            }
        }
    }

    if let Some(protos) = &options.protocols {
        let joined = protos
            .iter()
            .map(|p| p.trim())
            .filter(|p| !p.is_empty())
            .collect::<Vec<_>>()
            .join(", ");
        if !joined.is_empty() {
            if let Ok(hv) = http::HeaderValue::from_str(&joined) {
                request
                    .headers_mut()
                    .insert(HeaderName::from_static("sec-websocket-protocol"), hv);
            }
        }
    }

    let reject_unauth = options.reject_unauthorized.unwrap_or(false);
    let connector = build_tls_connector(reject_unauth);

    let ws_stream = match connect_async_tls_with_config(request, None, false, Some(connector)).await
    {
        Ok((stream, _resp)) => stream,
        Err(e) => {
            let _ = app.emit_all(&format!("ws:error:{}", conn_id), e.to_string());
            let _ = app.emit_all(
                &format!("ws:close:{}", conn_id),
                WsClosePayload {
                    code: 1006,
                    reason: e.to_string(),
                },
            );
            return;
        }
    };

    let (mut write, mut read) = ws_stream.split();
    let (tx, mut rx) = mpsc::unbounded_channel::<WsControlMsg>();

    {
        let mut map = conns_map.lock().await;
        map.insert(conn_id.clone(), WsConnectionHandle { tx });
    }

    let _ = app.emit_all(&format!("ws:open:{}", conn_id), ());

    let write_task = tokio::spawn(async move {
        while let Some(msg) = rx.recv().await {
            match msg {
                WsControlMsg::Text(text) => {
                    if write.send(Message::Text(text)).await.is_err() {
                        break;
                    }
                }
                WsControlMsg::Close(code, reason) => {
                    let frame = Some(CloseFrame {
                        code: CloseCode::from(code),
                        reason: reason.into(),
                    });
                    let _ = write.send(Message::Close(frame)).await;
                    let _ = write.close().await;
                    break;
                }
            }
        }
    });

    let mut close_code: u16 = 1000;
    let mut close_reason = String::new();

    while let Some(msg_res) = read.next().await {
        match msg_res {
            Ok(Message::Text(txt)) => {
                let _ = app.emit_all(&format!("ws:message:{}", conn_id), txt);
            }
            Ok(Message::Binary(bin)) => {
                let text = String::from_utf8_lossy(&bin).into_owned();
                let _ = app.emit_all(&format!("ws:message:{}", conn_id), text);
            }
            Ok(Message::Close(frame_opt)) => {
                if let Some(frame) = frame_opt {
                    close_code = u16::from(frame.code);
                    close_reason = frame.reason.to_string();
                }
                break;
            }
            Ok(Message::Ping(_)) | Ok(Message::Pong(_)) | Ok(Message::Frame(_)) => {}
            Err(e) => {
                close_code = 1006;
                close_reason = e.to_string();
                let _ = app.emit_all(&format!("ws:error:{}", conn_id), e.to_string());
                break;
            }
        }
    }

    write_task.abort();
    {
        let mut map = conns_map.lock().await;
        map.remove(&conn_id);
    }
    let _ = app.emit_all(
        &format!("ws:close:{}", conn_id),
        WsClosePayload {
            code: close_code,
            reason: close_reason,
        },
    );
}
