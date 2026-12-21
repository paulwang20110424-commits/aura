import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, SafeAreaView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import type {
  BandwidthAllocation,
  MobileAppLifecycle,
  PairingPayload,
} from './src/protocol/types';
import { loadSession, type StoredCompanionSession } from './src/services/sessionStore';
import { observeAppLifecycle } from './src/services/backgroundGuard';
import {
  CompanionClient,
  type ConnectionStatus,
  type TaskNotificationItem,
} from './src/services/companionClient';
import { PairingScreen } from './src/screens/PairingScreen';
import { CameraScreen } from './src/screens/CameraScreen';
import { VoiceScreen } from './src/screens/VoiceScreen';
import { TasksScreen } from './src/screens/TasksScreen';
import { StatusScreen } from './src/screens/StatusScreen';

type TabId = 'pair' | 'camera' | 'voice' | 'tasks' | 'status';

const DEFAULT_ALLOC: BandwidthAllocation = {
  target_fps: 1.5,
  max_dimension_px: 1024,
  jpeg_quality: 78,
  max_kbps: 450,
  reason: 'Balanced local Wi-Fi quality',
};

export default function App() {
  const [tab, setTab] = useState<TabId>('pair');
  const [session, setSession] = useState<StoredCompanionSession | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>('disconnected');
  const [statusError, setStatusError] = useState<string | null>(null);
  const [lifecycle, setLifecycle] = useState<MobileAppLifecycle>('active');
  const [streaming, setStreaming] = useState(false);
  const [allocation, setAllocation] = useState<BandwidthAllocation>(DEFAULT_ALLOC);
  const [latencyMs, setLatencyMs] = useState(0);
  const [voiceReplies, setVoiceReplies] = useState<
    Array<{ id: string; text: string; state: string }>
  >([]);
  const [notifications, setNotifications] = useState<TaskNotificationItem[]>([]);

  const clientRef = useRef<CompanionClient | null>(null);

  const client = useMemo(() => {
    const c = new CompanionClient({
      onStatusChange: (nextStatus, err) => {
        setStatus(nextStatus);
        setStatusError(err ?? null);
        if (nextStatus === 'paired') {
          setTab((prev) => (prev === 'pair' ? 'camera' : prev));
        }
      },
      onSessionUpdate: (nextSession) => setSession(nextSession),
      onBandwidthUpdate: (alloc) => setAllocation(alloc),
      onCameraCommand: (action) => {
        if (action === 'start_stream') setStreaming(true);
        if (action === 'stop_stream') setStreaming(false);
      },
      onVoiceReply: (text, state) => {
        setVoiceReplies((prev) => [
          ...prev,
          { id: `vr-${Date.now()}`, text, state },
        ]);
      },
      onTaskNotification: (item) => {
        setNotifications((prev) => [item, ...prev.slice(0, 29)]);
      },
      onLatencyUpdate: (rtt) => setLatencyMs(rtt),
    });
    return c;
  }, []);

  useEffect(() => {
    clientRef.current = client;
    void loadSession().then((saved) => {
      if (saved) {
        setSession(saved);
        client.connectWithSession(saved);
        setTab('camera');
      }
    });
    const stopLifecycle = observeAppLifecycle((next) => {
      setLifecycle(next);
      client.setLifecycle(next);
    });
    return () => {
      stopLifecycle();
      client.disconnect();
    };
  }, [client]);

  const handlePair = async (payload: PairingPayload, deviceName: string) => {
    const platform =
      Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'unknown';
    await client.pairWithOffer(payload, deviceName, platform);
  };

  const tabs: Array<{ id: TabId; label: string }> = [
    { id: 'pair', label: 'Pair' },
    { id: 'camera', label: 'Camera' },
    { id: 'voice', label: 'Voice' },
    { id: 'tasks', label: 'Tasks' },
    { id: 'status', label: 'Status' },
  ];

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="light" />
      <View style={styles.header}>
        <Text style={styles.brand}>AURA Companion</Text>
        <Text style={styles.badge}>
          {status === 'paired' ? 'CONNECTED' : status.toUpperCase()}
        </Text>
      </View>

      <View style={styles.body}>
        {tab === 'pair' && (
          <PairingScreen onPair={handlePair} statusError={statusError} />
        )}
        {tab === 'camera' && (
          <CameraScreen
            connected={status === 'paired'}
            appLifecycle={lifecycle}
            streaming={streaming}
            allocation={allocation}
            latencyMs={latencyMs}
            onToggleStreaming={(next) => {
              setStreaming(next);
              client.sendCameraState(next, null);
            }}
            onCaptureStill={(b64) => client.sendCameraStill(b64)}
            onSendFrame={(b64, w, h) => client.sendCameraFrame(b64, w, h)}
          />
        )}
        {tab === 'voice' && (
          <VoiceScreen
            connected={status === 'paired'}
            replies={voiceReplies}
            onSendAudio={(b64, mime) => client.sendVoiceAudio(b64, mime)}
            onInterrupt={() => client.sendVoiceInterrupt()}
          />
        )}
        {tab === 'tasks' && (
          <TasksScreen
            connected={status === 'paired'}
            notifications={notifications}
            onApprove={(id, dec) => client.sendTaskApproval(id, dec)}
            onEmergencyStop={() => client.sendEmergencyStop()}
          />
        )}
        {tab === 'status' && (
          <StatusScreen
            status={status}
            statusError={statusError}
            session={session}
            latencyMs={latencyMs}
            onDisconnect={() => client.disconnect()}
            onRevoke={() => client.disconnectAndRevoke()}
            onReconnect={() => {
              if (session) client.connectWithSession(session);
            }}
          />
        )}
      </View>

      <View style={styles.tabBar}>
        {tabs.map((item) => (
          <TouchableOpacity
            key={item.id}
            style={[styles.tabBtn, tab === item.id && styles.tabBtnActive]}
            onPress={() => setTab(item.id)}
          >
            <Text style={[styles.tabText, tab === item.id && styles.tabTextActive]}>
              {item.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#09090b' },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#27272a',
  },
  brand: { color: '#f5f5f7', fontSize: 16, fontWeight: '700' },
  badge: {
    color: '#4da3ff',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  body: { flex: 1, padding: 18 },
  tabBar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: '#27272a',
    backgroundColor: '#111114',
    paddingBottom: Platform.OS === 'ios' ? 6 : 10,
    paddingTop: 8,
    paddingHorizontal: 8,
  },
  tabBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 10,
  },
  tabBtnActive: { backgroundColor: 'rgba(77,163,255,0.16)' },
  tabText: { color: '#a1a1aa', fontSize: 12, fontWeight: '500' },
  tabTextActive: { color: '#4da3ff', fontWeight: '700' },
});
