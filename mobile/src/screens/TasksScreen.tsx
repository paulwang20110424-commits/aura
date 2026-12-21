import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { TaskNotificationItem } from '../services/companionClient';

interface TasksScreenProps {
  connected: boolean;
  notifications: TaskNotificationItem[];
  onApprove: (approvalId: string, decision: 'approve_once' | 'deny') => void;
  onEmergencyStop: () => void;
}

export function TasksScreen({
  connected,
  notifications,
  onApprove,
  onEmergencyStop,
}: TasksScreenProps) {
  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Text style={styles.title}>Desktop Tasks</Text>
        <TouchableOpacity
          style={styles.stopBtn}
          disabled={!connected}
          onPress={onEmergencyStop}
        >
          <Text style={styles.btnText}>Emergency Stop</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.list}>
        {notifications.length === 0 ? (
          <Text style={styles.empty}>
            Remote task notifications and approval requests from AURA Desktop appear here.
          </Text>
        ) : (
          notifications.map((n) => (
            <View key={n.id} style={styles.card}>
              <Text style={styles.cardTitle}>
                {n.goal ?? 'Desktop Task'} ({n.status})
              </Text>
              {n.operation && <Text style={styles.meta}>{n.operation}</Text>}
              {n.approvalId && (
                <View style={styles.approvalBox}>
                  <Text style={styles.approvalText}>
                    Approval needed: {n.approvalSummary ?? 'High-risk action'}
                  </Text>
                  <View style={styles.row}>
                    <TouchableOpacity
                      style={styles.approveBtn}
                      onPress={() => onApprove(n.approvalId!, 'approve_once')}
                    >
                      <Text style={styles.btnText}>Approve Once</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.denyBtn}
                      onPress={() => onApprove(n.approvalId!, 'deny')}
                    >
                      <Text style={styles.btnText}>Deny</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, gap: 12 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 22, fontWeight: '700', color: '#f5f5f7' },
  stopBtn: {
    backgroundColor: '#e11d48',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  list: { gap: 10, paddingBottom: 20 },
  empty: { color: '#71717a', fontSize: 13 },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#27272a',
    backgroundColor: '#18181b',
    padding: 12,
    gap: 6,
  },
  cardTitle: { color: '#f4f4f5', fontWeight: '600', fontSize: 14 },
  meta: { color: '#a1a1aa', fontSize: 12 },
  approvalBox: {
    marginTop: 6,
    borderRadius: 10,
    backgroundColor: 'rgba(245,158,11,0.12)',
    borderWidth: 1,
    borderColor: '#f59e0b',
    padding: 10,
    gap: 8,
  },
  approvalText: { color: '#fde68a', fontSize: 12.5 },
  row: { flexDirection: 'row', gap: 8 },
  approveBtn: {
    flex: 1,
    backgroundColor: '#059669',
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
  },
  denyBtn: {
    flex: 1,
    backgroundColor: '#e11d48',
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
  },
  btnText: { color: '#ffffff', fontWeight: '600', fontSize: 12.5 },
});
