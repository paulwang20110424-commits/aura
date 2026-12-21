import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { ConnectionStatus } from '../services/companionClient';
import type { StoredCompanionSession } from '../services/sessionStore';

interface StatusScreenProps {
  status: ConnectionStatus;
  statusError: string | null;
  session: StoredCompanionSession | null;
  latencyMs: number;
  onDisconnect: () => void;
  onRevoke: () => Promise<void>;
  onReconnect: () => void;
}

export function StatusScreen({
  status,
  statusError,
  session,
  latencyMs,
  onDisconnect,
  onRevoke,
  onReconnect,
}: StatusScreenProps) {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Connection &amp; Security</Text>

      <View style={styles.card}>
        <Text style={styles.rowText}>Status: {status.toUpperCase()}</Text>
        <Text style={styles.rowText}>
          Desktop: {session ? `wss://${session.host}:${session.port}` : 'Not paired'}
        </Text>
        <Text style={styles.rowText}>RTT: {latencyMs > 0 ? `${latencyMs} ms` : '—'}</Text>
        <Text style={styles.mono}>
          Pinned TLS: {session ? `${session.certSha256.slice(0, 20)}…` : '—'}
        </Text>
        {session && (
          <Text style={styles.rowText}>
            Session expires: {new Date(session.expiresAtMs).toLocaleDateString()}
          </Text>
        )}
      </View>

      {statusError && <Text style={styles.errorText}>{statusError}</Text>}

      {session && (
        <View style={styles.actions}>
          {status !== 'paired' && (
            <TouchableOpacity style={styles.primaryBtn} onPress={onReconnect}>
              <Text style={styles.btnText}>Reconnect</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity style={styles.secondaryBtn} onPress={onDisconnect}>
            <Text style={styles.btnText}>Disconnect</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.dangerBtn} onPress={() => void onRevoke()}>
            <Text style={styles.btnText}>Revoke Pairing &amp; Wipe Token</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, gap: 14 },
  title: { fontSize: 22, fontWeight: '700', color: '#f5f5f7' },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#27272a',
    backgroundColor: '#18181b',
    padding: 14,
    gap: 8,
  },
  rowText: { color: '#e4e4e7', fontSize: 13.5 },
  mono: { color: '#a1a1aa', fontSize: 12 },
  actions: { gap: 10 },
  primaryBtn: {
    backgroundColor: '#4da3ff',
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
  secondaryBtn: {
    backgroundColor: '#27272a',
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
  dangerBtn: {
    backgroundColor: '#e11d48',
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
  btnText: { color: '#ffffff', fontWeight: '600', fontSize: 13.5 },
  errorText: { color: '#fb7185', fontSize: 12.5 },
});
