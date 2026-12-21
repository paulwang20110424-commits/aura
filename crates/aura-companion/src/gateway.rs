use crate::bandwidth::AdaptiveBandwidthController;
use crate::pairing::PairingStore;
use crate::protocol::{CompanionClientMessage, CompanionServerMessage};
use crate::tls::{build_tls_acceptor, detect_lan_ipv4, load_or_create_tls_identity, TlsIdentity};
use crate::types::{
    now_unix_ms, CompanionError, CompanionSnapshot, DeviceConnectionState, MobileAppLifecycle,
    PairingOffer,
};
use aura_automation::TaskSnapshot;
use aura_core::{AuraSettings, CompanionPreferences};
use aura_vision::{CameraDeviceInfo, VisionEngine};
use futures_util::{SinkExt, StreamExt};
use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex};
use tokio::net::TcpListener;
use tokio::sync::mpsc;
use tokio_tungstenite::accept_async;
use tokio_tungstenite::tungstenite::Message;
use tokio_util::sync::CancellationToken;

pub type CompanionEventCallback = Arc<dyn Fn(&CompanionSnapshot) + Send + Sync>;

fn spawn_async<F>(fut: F)
where
    F: std::future::Future<Output = ()> + Send + 'static,
{
    if let Ok(handle) = tokio::runtime::Handle::try_current() {
        handle.spawn(fut);
    } else {
        std::thread::spawn(move || {
            if let Ok(rt) = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
            {
                rt.block_on(fut);
            }
        });
    }
}

struct GatewayInner {
    running: bool,
    listen_host: String,
    listen_port: u16,
    pairing: PairingStore,
    bandwidth: AdaptiveBandwidthController,
    active_camera_device_id: Option<String>,
    last_error: Option<String>,
    clients: HashMap<String, mpsc::UnboundedSender<CompanionServerMessage>>,
    shutdown: Option<CancellationToken>,
}

/// Manages the encrypted `wss://` mobile companion listener, pairing offers,
/// device authentication/revocation, adaptive camera streaming into `VisionEngine`,
/// and remote task notification broadcasts.
pub struct CompanionGateway {
    identity: TlsIdentity,
    vision: Arc<VisionEngine>,
    inner: Arc<Mutex<GatewayInner>>,
}

impl CompanionGateway {
    pub fn new(config_dir: &Path, vision: Arc<VisionEngine>, prefs: &CompanionPreferences) -> Self {
        let identity = load_or_create_tls_identity(config_dir).unwrap_or_else(|err| {
            tracing::error!("Failed to initialize companion TLS identity: {err}");
            TlsIdentity {
                cert_pem: String::new(),
                key_pem: String::new(),
                cert_der: Vec::new(),
                cert_sha256_hex: String::new(),
            }
        });
        Self {
            identity,
            vision,
            inner: Arc::new(Mutex::new(GatewayInner {
                running: false,
                listen_host: detect_lan_ipv4(),
                listen_port: prefs.listen_port,
                pairing: PairingStore::new(),
                bandwidth: AdaptiveBandwidthController::new(prefs.max_bandwidth_kbps),
                active_camera_device_id: None,
                last_error: None,
                clients: HashMap::new(),
                shutdown: None,
            })),
        }
    }

    pub fn snapshot(&self) -> CompanionSnapshot {
        let now = now_unix_ms();
        let inner = self.inner.lock().expect("companion inner mutex");
        CompanionSnapshot {
            gateway_running: inner.running,
            listen_host: inner.listen_host.clone(),
            listen_port: inner.listen_port,
            cert_sha256: self.identity.cert_sha256_hex.clone(),
            active_pairing: inner.pairing.active_offer(now),
            devices: inner.pairing.list_devices(),
            active_camera_device_id: inner.active_camera_device_id.clone(),
            last_error: inner.last_error.clone(),
        }
    }

    pub fn update_bandwidth_limit(&self, max_kbps: u32, on_update: &CompanionEventCallback) {
        {
            let mut inner = self.inner.lock().expect("companion inner mutex");
            inner.bandwidth.set_max_kbps(max_kbps);
            let alloc = inner.bandwidth.compute_allocation(MobileAppLifecycle::Active);
            for tx in inner.clients.values() {
                let _ = tx.send(CompanionServerMessage::BandwidthHint {
                    allocation: alloc.clone(),
                });
            }
        }
        on_update(&self.snapshot());
    }

    pub fn start_gateway(
        &self,
        prefs: CompanionPreferences,
        settings: AuraSettings,
        on_update: CompanionEventCallback,
    ) -> Result<CompanionSnapshot, CompanionError> {
        prefs.validate().map_err(CompanionError::InvalidConfig)?;
        if self.identity.cert_pem.is_empty() || self.identity.key_pem.is_empty() {
            return Err(CompanionError::Tls(
                "Companion TLS certificate is not initialized.".to_string(),
            ));
        }

        let acceptor = build_tls_acceptor(&self.identity)?;
        let host = detect_lan_ipv4();
        let port = prefs.listen_port;
        let cancel = CancellationToken::new();

        {
            let mut inner = self.inner.lock().expect("companion inner mutex");
            if inner.running {
                return Ok(self.snapshot_locked(&inner));
            }
            inner.listen_host = host.clone();
            inner.listen_port = port;
            inner.bandwidth.set_max_kbps(prefs.max_bandwidth_kbps);
            inner.running = true;
            inner.last_error = None;
            inner.shutdown = Some(cancel.clone());
        }

        on_update(&self.snapshot());

        let inner_ref = Arc::clone(&self.inner);
        let vision_ref = Arc::clone(&self.vision);
        let cb_ref = Arc::clone(&on_update);
        let cert_fp = self.identity.cert_sha256_hex.clone();

        spawn_async(async move {
            let bind_addr = format!("0.0.0.0:{port}");
            let listener = match TcpListener::bind(&bind_addr).await {
                Ok(l) => l,
                Err(err) => {
                    let mut inner = inner_ref.lock().expect("companion inner mutex");
                    inner.running = false;
                    inner.shutdown = None;
                    inner.last_error = Some(format!("Failed to bind {bind_addr}: {err}"));
                    drop(inner);
                    cb_ref(&snapshot_from_inner(&inner_ref, &cert_fp));
                    return;
                }
            };

            tracing::info!("AURA Companion Gateway listening on wss://{bind_addr}");

            loop {
                tokio::select! {
                    _ = cancel.cancelled() => break,
                    accept_res = listener.accept() => {
                        let Ok((stream, _peer)) = accept_res else {
                            continue;
                        };
                        let tls_acceptor = acceptor.clone();
                        let inner_c = Arc::clone(&inner_ref);
                        let vision_c = Arc::clone(&vision_ref);
                        let prefs_c = prefs.clone();
                        let settings_c = settings.clone();
                        let cb_c = Arc::clone(&cb_ref);
                        let fp_c = cert_fp.clone();

                        tokio::spawn(async move {
                            let Ok(tls_stream) = tls_acceptor.accept(stream).await else {
                                return;
                            };
                            let Ok(ws_stream) = accept_async(tls_stream).await else {
                                return;
                            };
                            handle_client(ws_stream, inner_c, vision_c, prefs_c, settings_c, fp_c, cb_c).await;
                        });
                    }
                }
            }

            let mut inner = inner_ref.lock().expect("companion inner mutex");
            inner.running = false;
            inner.shutdown = None;
            for tx in inner.clients.values() {
                let _ = tx.send(CompanionServerMessage::Revoked {
                    reason: "Desktop gateway stopped.".to_string(),
                });
            }
            inner.clients.clear();
        });

        Ok(self.snapshot())
    }

    pub fn stop_gateway(&self, on_update: &CompanionEventCallback) -> CompanionSnapshot {
        {
            let mut inner = self.inner.lock().expect("companion inner mutex");
            if let Some(tok) = inner.shutdown.take() {
                tok.cancel();
            }
            inner.running = false;
            inner.active_camera_device_id = None;
            inner.clients.clear();
        }
        let snap = self.snapshot();
        on_update(&snap);
        snap
    }

    pub fn create_pairing_offer(
        &self,
        prefs: &CompanionPreferences,
        on_update: &CompanionEventCallback,
    ) -> Result<PairingOffer, CompanionError> {
        let offer = {
            let mut inner = self.inner.lock().expect("companion inner mutex");
            let host = inner.listen_host.clone();
            let port = prefs.listen_port;
            inner.listen_port = port;
            inner.pairing.create_offer(
                &host,
                port,
                &self.identity.cert_sha256_hex,
                prefs.pairing_ttl_secs,
                now_unix_ms(),
            )?
        };
        on_update(&self.snapshot());
        Ok(offer)
    }

    pub fn disconnect_device(
        &self,
        device_id: &str,
        on_update: &CompanionEventCallback,
    ) -> Result<CompanionSnapshot, CompanionError> {
        {
            let mut inner = self.inner.lock().expect("companion inner mutex");
            if inner.pairing.get_device(device_id).is_none() {
                return Err(CompanionError::DeviceNotFound(device_id.to_string()));
            }
            inner.clients.remove(device_id);
            inner.pairing.mark_disconnected(device_id);
            if inner.active_camera_device_id.as_deref() == Some(device_id) {
                inner.active_camera_device_id = None;
            }
        }
        let snap = self.snapshot();
        on_update(&snap);
        Ok(snap)
    }

    pub fn revoke_device(
        &self,
        device_id: &str,
        on_update: &CompanionEventCallback,
    ) -> Result<CompanionSnapshot, CompanionError> {
        {
            let mut inner = self.inner.lock().expect("companion inner mutex");
            if let Some(tx) = inner.clients.remove(device_id) {
                let _ = tx.send(CompanionServerMessage::Revoked {
                    reason: "Device pairing revoked by AURA Desktop.".to_string(),
                });
            }
            inner.pairing.revoke_device(device_id)?;
            if inner.active_camera_device_id.as_deref() == Some(device_id) {
                inner.active_camera_device_id = None;
            }
        }
        let snap = self.snapshot();
        on_update(&snap);
        Ok(snap)
    }

    pub fn select_phone_camera(
        &self,
        device_id: Option<&str>,
        on_update: &CompanionEventCallback,
    ) -> Result<CompanionSnapshot, CompanionError> {
        {
            let mut inner = self.inner.lock().expect("companion inner mutex");
            let target_id = match device_id {
                Some(id) => id.trim_start_matches("companion:").to_string(),
                None => inner
                    .clients
                    .keys()
                    .next()
                    .cloned()
                    .ok_or_else(|| {
                        CompanionError::DeviceOffline(
                            "No paired mobile device is currently connected. Pair your phone in Settings → Mobile Companion."
                                .to_string(),
                        )
                    })?,
            };

            let tx = inner.clients.get(&target_id).cloned().ok_or_else(|| {
                CompanionError::DeviceOffline(format!(
                    "Paired device '{target_id}' is not connected."
                ))
            })?;

            // Stop previous streaming device if different.
            if let Some(prev) = inner.active_camera_device_id.clone() {
                if prev != target_id {
                    if let Some(prev_tx) = inner.clients.get(&prev) {
                        let _ = prev_tx.send(CompanionServerMessage::CameraCommand {
                            action: "stop_stream".to_string(),
                            allocation: None,
                        });
                    }
                    if let Some(dev) = inner.pairing.get_device_mut(&prev) {
                        dev.camera_streaming = false;
                        if !dev.revoked {
                            dev.state = DeviceConnectionState::Connected;
                        }
                    }
                }
            }

            let lifecycle = inner
                .pairing
                .get_device(&target_id)
                .map(|d| d.app_lifecycle)
                .unwrap_or(MobileAppLifecycle::Active);
            let alloc = inner.bandwidth.compute_allocation(lifecycle);
            let _ = tx.send(CompanionServerMessage::CameraCommand {
                action: "start_stream".to_string(),
                allocation: Some(alloc.clone()),
            });

            if let Some(dev) = inner.pairing.get_device_mut(&target_id) {
                dev.camera_streaming = lifecycle == MobileAppLifecycle::Active;
                dev.target_fps = Some(alloc.target_fps);
                dev.state = if lifecycle == MobileAppLifecycle::Active {
                    DeviceConnectionState::StreamingCamera
                } else {
                    DeviceConnectionState::PausedBackground
                };
            }
            inner.active_camera_device_id = Some(target_id);
        }
        let snap = self.snapshot();
        on_update(&snap);
        Ok(snap)
    }

    pub fn stop_phone_camera(&self, on_update: &CompanionEventCallback) -> CompanionSnapshot {
        {
            let mut inner = self.inner.lock().expect("companion inner mutex");
            if let Some(active_id) = inner.active_camera_device_id.take() {
                let is_connected = if let Some(tx) = inner.clients.get(&active_id) {
                    let _ = tx.send(CompanionServerMessage::CameraCommand {
                        action: "stop_stream".to_string(),
                        allocation: None,
                    });
                    true
                } else {
                    false
                };
                if let Some(dev) = inner.pairing.get_device_mut(&active_id) {
                    dev.camera_streaming = false;
                    if !dev.revoked && is_connected {
                        dev.state = DeviceConnectionState::Connected;
                    }
                }
            }
        }
        let snap = self.snapshot();
        on_update(&snap);
        snap
    }

    pub fn list_companion_cameras(&self) -> Vec<CameraDeviceInfo> {
        let inner = self.inner.lock().expect("companion inner mutex");
        inner
            .pairing
            .list_devices()
            .into_iter()
            .filter(|d| !d.revoked && inner.clients.contains_key(&d.device_id))
            .map(|d| CameraDeviceInfo {
                id: format!("companion:{}", d.device_id),
                name: format!("{} (Mobile Companion)", d.device_name),
                model_id: Some(format!("{:?}", d.platform)),
                is_default: false,
                connected: true,
            })
            .collect()
    }

    pub fn broadcast_task_notification(&self, task: &TaskSnapshot) {
        let msg = CompanionServerMessage::TaskNotification {
            task_id: task.task_id.clone(),
            goal: task.goal.clone(),
            status: task.status,
            operation: task.current_operation.clone(),
            approval_id: task.pending_approval.as_ref().map(|a| a.id.clone()),
            approval_summary: task
                .pending_approval
                .as_ref()
                .map(|a| a.action_summary.clone()),
            timestamp_ms: now_unix_ms(),
        };
        let inner = self.inner.lock().expect("companion inner mutex");
        for tx in inner.clients.values() {
            let _ = tx.send(msg.clone());
        }
    }

    fn snapshot_locked(&self, inner: &GatewayInner) -> CompanionSnapshot {
        CompanionSnapshot {
            gateway_running: inner.running,
            listen_host: inner.listen_host.clone(),
            listen_port: inner.listen_port,
            cert_sha256: self.identity.cert_sha256_hex.clone(),
            active_pairing: inner.pairing.active_offer(now_unix_ms()),
            devices: inner.pairing.list_devices(),
            active_camera_device_id: inner.active_camera_device_id.clone(),
            last_error: inner.last_error.clone(),
        }
    }
}

fn snapshot_from_inner(inner_ref: &Arc<Mutex<GatewayInner>>, cert_sha256: &str) -> CompanionSnapshot {
    let inner = inner_ref.lock().expect("companion inner mutex");
    CompanionSnapshot {
        gateway_running: inner.running,
        listen_host: inner.listen_host.clone(),
        listen_port: inner.listen_port,
        cert_sha256: cert_sha256.to_string(),
        active_pairing: inner.pairing.active_offer(now_unix_ms()),
        devices: inner.pairing.list_devices(),
        active_camera_device_id: inner.active_camera_device_id.clone(),
        last_error: inner.last_error.clone(),
    }
}

async fn handle_client<S>(
    ws_stream: tokio_tungstenite::WebSocketStream<S>,
    inner_ref: Arc<Mutex<GatewayInner>>,
    vision: Arc<VisionEngine>,
    prefs: CompanionPreferences,
    settings: AuraSettings,
    cert_fp: String,
    on_update: CompanionEventCallback,
) where
    S: tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin + Send + 'static,
{
    let (mut sink, mut stream) = ws_stream.split();
    let (tx, mut rx) = mpsc::unbounded_channel::<CompanionServerMessage>();

    let writer = tokio::spawn(async move {
        while let Some(msg) = rx.recv().await {
            let Ok(json) = serde_json::to_string(&msg) else {
                continue;
            };
            if sink.send(Message::Text(json)).await.is_err() {
                break;
            }
        }
    });

    let mut authed_device_id: Option<String> = None;

    while let Some(Ok(frame)) = stream.next().await {
        let Message::Text(text) = frame else {
            continue;
        };
        let Ok(msg) = serde_json::from_str::<CompanionClientMessage>(&text) else {
            continue;
        };

        match msg {
            CompanionClientMessage::PairRequest {
                pairing_id,
                pairing_secret,
                device_name,
                platform,
            } => {
                let res = {
                    let mut inner = inner_ref.lock().expect("companion inner mutex");
                    inner.pairing.exchange_pairing(
                        &pairing_id,
                        &pairing_secret,
                        &device_name,
                        platform,
                        prefs.session_ttl_hours,
                        now_unix_ms(),
                    )
                };
                match res {
                    Ok((device, session_token)) => {
                        authed_device_id = Some(device.device_id.clone());
                        {
                            let mut inner = inner_ref.lock().expect("companion inner mutex");
                            inner.clients.insert(device.device_id.clone(), tx.clone());
                        }
                        let _ = tx.send(CompanionServerMessage::PairResult {
                            ok: true,
                            device: Some(device),
                            session_token: Some(session_token),
                            error: None,
                        });
                        on_update(&snapshot_from_inner(&inner_ref, &cert_fp));
                    }
                    Err(err) => {
                        let _ = tx.send(CompanionServerMessage::PairResult {
                            ok: false,
                            device: None,
                            session_token: None,
                            error: Some(err.to_string()),
                        });
                    }
                }
            }
            CompanionClientMessage::Auth {
                device_id,
                session_token,
            } => {
                let res = {
                    let mut inner = inner_ref.lock().expect("companion inner mutex");
                    inner
                        .pairing
                        .authenticate_session(&device_id, &session_token, now_unix_ms())
                        .map(|dev| {
                            let alloc = inner.bandwidth.compute_allocation(dev.app_lifecycle);
                            inner.clients.insert(dev.device_id.clone(), tx.clone());
                            (dev, alloc)
                        })
                };
                match res {
                    Ok((device, alloc)) => {
                        authed_device_id = Some(device.device_id.clone());
                        let _ = tx.send(CompanionServerMessage::AuthResult {
                            ok: true,
                            device: Some(device),
                            allocation: Some(alloc),
                            error: None,
                        });
                        on_update(&snapshot_from_inner(&inner_ref, &cert_fp));
                    }
                    Err(err) => {
                        let _ = tx.send(CompanionServerMessage::AuthResult {
                            ok: false,
                            device: None,
                            allocation: None,
                            error: Some(err.to_string()),
                        });
                        break;
                    }
                }
            }
            CompanionClientMessage::Heartbeat {
                client_ts_ms,
                app_lifecycle,
            } => {
                let Some(ref dev_id) = authed_device_id else {
                    continue;
                };
                let server_ts = now_unix_ms();
                let rtt = server_ts.saturating_sub(client_ts_ms).min(10_000) as u32;
                {
                    let mut inner = inner_ref.lock().expect("companion inner mutex");
                    if let Some(dev) = inner.pairing.get_device_mut(dev_id) {
                        dev.last_seen_ms = server_ts;
                        dev.latency_ms = Some(rtt);
                        dev.app_lifecycle = app_lifecycle;
                        if app_lifecycle != MobileAppLifecycle::Active && dev.camera_streaming {
                            dev.camera_streaming = false;
                            dev.state = DeviceConnectionState::PausedBackground;
                        }
                    }
                }
                let _ = tx.send(CompanionServerMessage::HeartbeatAck {
                    client_ts_ms,
                    server_ts_ms: server_ts,
                });
            }
            CompanionClientMessage::CameraFrame {
                data_base64,
                captured_at_ms: _,
                ..
            } => {
                let Some(ref dev_id) = authed_device_id else {
                    continue;
                };
                let frame_bytes = (data_base64.len() * 3) / 4;
                let _ = vision.ingest_frame(
                    &data_base64,
                    "mobile_camera",
                    Some("Phone camera frame".to_string()),
                    &settings.vision,
                    false,
                    &settings,
                );
                let hint = {
                    let mut inner = inner_ref.lock().expect("companion inner mutex");
                    let rtt = inner.pairing.get_device(dev_id).and_then(|d| d.latency_ms);
                    inner.bandwidth.record_frame(frame_bytes, rtt);
                    let lifecycle = inner
                        .pairing
                        .get_device(dev_id)
                        .map(|d| d.app_lifecycle)
                        .unwrap_or(MobileAppLifecycle::Active);
                    let alloc = inner.bandwidth.compute_allocation(lifecycle);
                    let est_kbps = inner.bandwidth.current_bitrate_kbps(alloc.target_fps);
                    if let Some(dev) = inner.pairing.get_device_mut(dev_id) {
                        dev.frames_received += 1;
                        dev.bandwidth_kbps = Some(est_kbps);
                        dev.target_fps = Some(alloc.target_fps);
                        dev.camera_streaming = true;
                        dev.state = DeviceConnectionState::StreamingCamera;
                    }
                    alloc
                };
                let _ = tx.send(CompanionServerMessage::BandwidthHint { allocation: hint });
            }
            CompanionClientMessage::CameraStill {
                data_base64,
                label,
                ..
            } => {
                let Some(ref dev_id) = authed_device_id else {
                    continue;
                };
                let _ = vision.ingest_frame(
                    &data_base64,
                    "mobile_camera",
                    label.or_else(|| Some("Phone camera photo".to_string())),
                    &settings.vision,
                    true,
                    &settings,
                );
                {
                    let mut inner = inner_ref.lock().expect("companion inner mutex");
                    if let Some(dev) = inner.pairing.get_device_mut(dev_id) {
                        dev.frames_received += 1;
                        dev.last_seen_ms = now_unix_ms();
                    }
                }
                on_update(&snapshot_from_inner(&inner_ref, &cert_fp));
            }
            CompanionClientMessage::CameraState {
                streaming,
                app_lifecycle,
                ..
            } => {
                let Some(ref dev_id) = authed_device_id else {
                    continue;
                };
                {
                    let mut inner = inner_ref.lock().expect("companion inner mutex");
                    if let Some(dev) = inner.pairing.get_device_mut(dev_id) {
                        dev.app_lifecycle = app_lifecycle;
                        dev.camera_streaming = streaming && app_lifecycle == MobileAppLifecycle::Active;
                        dev.state = if app_lifecycle != MobileAppLifecycle::Active {
                            DeviceConnectionState::PausedBackground
                        } else if dev.camera_streaming {
                            DeviceConnectionState::StreamingCamera
                        } else {
                            DeviceConnectionState::Connected
                        };
                    }
                }
                on_update(&snapshot_from_inner(&inner_ref, &cert_fp));
            }
            CompanionClientMessage::VoiceAudio { .. } => {
                if !prefs.allow_voice_input {
                    let _ = tx.send(CompanionServerMessage::VoiceReply {
                        text: "Voice input from mobile companion is disabled in Desktop Settings.".to_string(),
                        state: "error".to_string(),
                    });
                } else {
                    let _ = tx.send(CompanionServerMessage::VoiceReply {
                        text: "Voice audio received by AURA Desktop gateway.".to_string(),
                        state: "processing".to_string(),
                    });
                }
            }
            CompanionClientMessage::VoiceInterrupt
            | CompanionClientMessage::TaskApproval { .. }
            | CompanionClientMessage::EmergencyStop => {
                // Forwarded via desktop command bridge when integrated with VoiceEngine/ComputerUseEngine.
            }
            CompanionClientMessage::Disconnect { revoke } => {
                if let Some(ref dev_id) = authed_device_id {
                    let mut inner = inner_ref.lock().expect("companion inner mutex");
                    if revoke {
                        let _ = inner.pairing.revoke_device(dev_id);
                    } else {
                        inner.pairing.mark_disconnected(dev_id);
                    }
                    inner.clients.remove(dev_id);
                    if inner.active_camera_device_id.as_deref() == Some(dev_id.as_str()) {
                        inner.active_camera_device_id = None;
                    }
                }
                break;
            }
        }
    }

    if let Some(dev_id) = authed_device_id {
        let mut inner = inner_ref.lock().expect("companion inner mutex");
        inner.clients.remove(&dev_id);
        inner.pairing.mark_disconnected(&dev_id);
        if inner.active_camera_device_id.as_deref() == Some(dev_id.as_str()) {
            inner.active_camera_device_id = None;
        }
        drop(inner);
        on_update(&snapshot_from_inner(&inner_ref, &cert_fp));
    }
    writer.abort();
}
