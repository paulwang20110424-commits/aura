import * as Notifications from 'expo-notifications';
import type {
  BandwidthAllocation,
  CompanionClientMessage,
  CompanionServerMessage,
  DevicePlatform,
  MobileAppLifecycle,
  PairingPayload,
} from '../protocol/types';
import {
  clearSession,
  saveSession,
  type StoredCompanionSession,
} from './sessionStore';

export type ConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'paired'
  | 'revoked'
  | 'error';

export interface TaskNotificationItem {
  id: string;
  taskId: string | null;
  goal: string | null;
  status: string;
  operation: string | null;
  approvalId: string | null;
  approvalSummary: string | null;
  timestampMs: number;
}

export interface CompanionClientCallbacks {
  onStatusChange: (status: ConnectionStatus, error?: string | null) => void;
  onSessionUpdate: (session: StoredCompanionSession | null) => void;
  onBandwidthUpdate: (allocation: BandwidthAllocation) => void;
  onCameraCommand: (action: 'start_stream' | 'stop_stream' | 'capture_still') => void;
  onVoiceReply: (text: string, state: string) => void;
  onTaskNotification: (item: TaskNotificationItem) => void;
  onLatencyUpdate: (rttMs: number) => void;
}

/**
 * Manages the encrypted `wss://<host>:<port>` WebSocket session to AURA Desktop
 * with single-use pairing exchange, token auth, heartbeat RTT, single-in-flight
 * frame backpressure, exponential backoff reconnect, and immediate revocation wipe.
 */
export class CompanionClient {
  private ws: WebSocket | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private manualClose = false;
  private frameInFlight = false;
  private session: StoredCompanionSession | null = null;
  private lifecycle: MobileAppLifecycle = 'active';
  private callbacks: CompanionClientCallbacks;

  constructor(callbacks: CompanionClientCallbacks) {
    this.callbacks = callbacks;
  }

  setLifecycle(lifecycle: MobileAppLifecycle): void {
    this.lifecycle = lifecycle;
    if (lifecycle !== 'active') {
      this.send({
        type: 'camera_state',
        streaming: false,
        app_lifecycle: lifecycle,
        reason: 'App moved to background — streaming paused.',
      });
    }
  }

  async pairWithOffer(
    payload: PairingPayload,
    deviceName: string,
    platform: DevicePlatform,
  ): Promise<void> {
    this.manualClose = false;
    this.openSocket(payload.wssUrl, () => {
      this.send({
        type: 'pair_request',
        pairing_id: payload.pairingId,
        pairing_secret: payload.pairingSecret,
        device_name: deviceName,
        platform,
      });
    }, payload);
  }

  connectWithSession(session: StoredCompanionSession): void {
    this.manualClose = false;
    this.session = session;
    const url = `wss://${session.host}:${session.port}`;
    this.openSocket(url, () => {
      this.send({
        type: 'auth',
        device_id: session.deviceId,
        session_token: session.sessionToken,
      });
    });
  }

  sendCameraFrame(dataBase64: string, width: number, height: number): boolean {
    if (this.lifecycle !== 'active' || this.frameInFlight || !this.isOpen()) {
      return false;
    }
    this.frameInFlight = true;
    this.send({
      type: 'camera_frame',
      data_base64: dataBase64,
      width,
      height,
      captured_at_ms: Date.now(),
    });
    // Release backpressure guard shortly after handoff to avoid stalling
    setTimeout(() => {
      this.frameInFlight = false;
    }, 120);
    return true;
  }

  sendCameraStill(dataBase64: string, label: string | null = 'Phone photo'): void {
    this.send({
      type: 'camera_still',
      data_base64: dataBase64,
      label,
      captured_at_ms: Date.now(),
    });
  }

  sendCameraState(streaming: boolean, reason: string | null = null): void {
    this.send({
      type: 'camera_state',
      streaming: streaming && this.lifecycle === 'active',
      app_lifecycle: this.lifecycle,
      reason,
    });
  }

  sendVoiceAudio(dataBase64: string, mimeType = 'audio/m4a'): void {
    this.send({
      type: 'voice_audio',
      data_base64: dataBase64,
      mime_type: mimeType,
      transcript_hint: null,
    });
  }

  sendVoiceInterrupt(): void {
    this.send({ type: 'voice_interrupt' });
  }

  sendTaskApproval(approvalId: string, decision: 'approve_once' | 'deny'): void {
    this.send({
      type: 'task_approval',
      approval_id: approvalId,
      decision,
    });
  }

  sendEmergencyStop(): void {
    this.send({ type: 'emergency_stop' });
  }

  disconnect(): void {
    this.manualClose = true;
    this.clearTimers();
    if (this.isOpen()) {
      this.send({ type: 'disconnect', revoke: false });
      this.ws?.close();
    }
    this.ws = null;
    this.callbacks.onStatusChange('disconnected', null);
  }

  async disconnectAndRevoke(): Promise<void> {
    this.manualClose = true;
    this.clearTimers();
    if (this.isOpen()) {
      this.send({ type: 'disconnect', revoke: true });
      this.ws?.close();
    }
    this.ws = null;
    this.session = null;
    await clearSession();
    this.callbacks.onSessionUpdate(null);
    this.callbacks.onStatusChange('revoked', 'Pairing revoked and local session token wiped.');
  }

  private isOpen(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  private send(msg: CompanionClientMessage): void {
    if (this.isOpen()) {
      this.ws?.send(JSON.stringify(msg));
    }
  }

  private openSocket(
    url: string,
    onOpen: () => void,
    pendingOffer?: PairingPayload,
  ): void {
    this.clearTimers();
    this.ws?.close();
    this.callbacks.onStatusChange('connecting', null);

    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.reconnectAttempt = 0;
      onOpen();
      this.heartbeatTimer = setInterval(() => {
        this.send({
          type: 'heartbeat',
          client_ts_ms: Date.now(),
          app_lifecycle: this.lifecycle,
        });
      }, 10_000);
    };

    ws.onmessage = (event) => {
      if (typeof event.data !== 'string') return;
      let msg: CompanionServerMessage;
      try {
        msg = JSON.parse(event.data) as CompanionServerMessage;
      } catch {
        return;
      }
      void this.handleMessage(msg, pendingOffer);
    };

    ws.onerror = () => {
      this.callbacks.onStatusChange(
        'error',
        'TLS connection failed. Confirm Desktop Companion Gateway is running on the same Wi-Fi and certificate fingerprint matches.',
      );
    };

    ws.onclose = () => {
      this.clearHeartbeat();
      if (!this.manualClose && this.session) {
        const delayMs = Math.min(15_000, 1000 * 2 ** this.reconnectAttempt);
        this.reconnectAttempt += 1;
        this.callbacks.onStatusChange('disconnected', `Reconnecting in ${Math.round(delayMs / 1000)}s…`);
        this.reconnectTimer = setTimeout(() => {
          if (this.session) {
            this.connectWithSession(this.session);
          }
        }, delayMs);
      }
    };
  }

  private async handleMessage(
    msg: CompanionServerMessage,
    pendingOffer?: PairingPayload,
  ): Promise<void> {
    switch (msg.type) {
      case 'pair_result': {
        if (msg.ok && msg.device && msg.session_token && pendingOffer) {
          const nextSession: StoredCompanionSession = {
            deviceId: msg.device.device_id,
            deviceName: msg.device.device_name,
            sessionToken: msg.session_token,
            host: pendingOffer.host,
            port: pendingOffer.port,
            certSha256: pendingOffer.certSha256,
            expiresAtMs: msg.device.expires_at_ms,
          };
          this.session = nextSession;
          await saveSession(nextSession);
          this.callbacks.onSessionUpdate(nextSession);
          this.callbacks.onStatusChange('paired', null);
        } else {
          this.callbacks.onStatusChange('error', msg.error ?? 'Pairing rejected by Desktop.');
        }
        break;
      }
      case 'auth_result': {
        if (msg.ok) {
          this.callbacks.onStatusChange('paired', null);
          if (msg.allocation) {
            this.callbacks.onBandwidthUpdate(msg.allocation);
          }
        } else {
          this.manualClose = true;
          this.callbacks.onStatusChange('revoked', msg.error ?? 'Session rejected.');
        }
        break;
      }
      case 'heartbeat_ack': {
        const rtt = Math.max(0, Date.now() - msg.client_ts_ms);
        this.callbacks.onLatencyUpdate(rtt);
        break;
      }
      case 'camera_command': {
        if (msg.allocation) {
          this.callbacks.onBandwidthUpdate(msg.allocation);
        }
        this.callbacks.onCameraCommand(msg.action);
        break;
      }
      case 'bandwidth_hint': {
        this.frameInFlight = false;
        this.callbacks.onBandwidthUpdate(msg.allocation);
        break;
      }
      case 'voice_reply': {
        this.callbacks.onVoiceReply(msg.text, msg.state);
        break;
      }
      case 'task_notification': {
        const item: TaskNotificationItem = {
          id: `notif-${msg.timestamp_ms}`,
          taskId: msg.task_id,
          goal: msg.goal,
          status: msg.status,
          operation: msg.operation,
          approvalId: msg.approval_id,
          approvalSummary: msg.approval_summary,
          timestampMs: msg.timestamp_ms,
        };
        this.callbacks.onTaskNotification(item);
        await Notifications.scheduleNotificationAsync({
          content: {
            title: msg.approval_id ? 'AURA Approval Required' : `AURA Task: ${msg.status}`,
            body: msg.approval_summary ?? msg.operation ?? msg.goal ?? 'Task updated.',
          },
          trigger: null,
        }).catch(() => {});
        break;
      }
      case 'revoked': {
        this.manualClose = true;
        this.clearTimers();
        this.session = null;
        await clearSession();
        this.callbacks.onSessionUpdate(null);
        this.callbacks.onStatusChange('revoked', msg.reason);
        this.ws?.close();
        break;
      }
    }
  }

  private clearHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private clearTimers(): void {
    this.clearHeartbeat();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}
