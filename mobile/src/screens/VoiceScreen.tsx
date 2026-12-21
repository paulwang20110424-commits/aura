import React, { useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Audio } from 'expo-av';

interface VoiceScreenProps {
  connected: boolean;
  replies: Array<{ id: string; text: string; state: string }>;
  onSendAudio: (base64: string, mimeType: string) => void;
  onInterrupt: () => void;
}

export function VoiceScreen({
  connected,
  replies,
  onSendAudio,
  onInterrupt,
}: VoiceScreenProps) {
  const recordingRef = useRef<Audio.Recording | null>(null);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const startRecording = async () => {
    setError(null);
    try {
      const perm = await Audio.requestPermissionsAsync();
      if (!perm.granted) {
        setError('Microphone permission is required for voice communication.');
        return;
      }
      await Audio.setAudioModeAsync({
        allowsRecordingIOS: true,
        playsInSilentModeIOS: true,
      });
      const rec = new Audio.Recording();
      await rec.prepareToRecordAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY);
      await rec.startAsync();
      recordingRef.current = rec;
      setRecording(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const stopAndSend = async () => {
    const rec = recordingRef.current;
    recordingRef.current = null;
    setRecording(false);
    if (!rec) return;
    try {
      await rec.stopAndUnloadAsync();
      const uri = rec.getURI();
      if (!uri) return;
      const resp = await fetch(uri);
      const blob = await resp.blob();
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = String(reader.result ?? '');
        const b64 = result.includes(',') ? result.split(',')[1] : result;
        if (b64) {
          onSendAudio(b64, 'audio/m4a');
        }
      };
      reader.readAsDataURL(blob);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Voice Companion</Text>
      <Text style={styles.subtitle}>
        Press and hold or tap to send voice audio directly to AURA Desktop.
      </Text>

      <View style={styles.orbWrap}>
        <TouchableOpacity
          style={[styles.micBtn, recording && styles.micBtnActive]}
          disabled={!connected}
          onPress={() => void (recording ? stopAndSend() : startRecording())}
        >
          <Text style={styles.micLabel}>{recording ? 'Stop & Send' : 'Speak'}</Text>
        </TouchableOpacity>
      </View>

      <TouchableOpacity style={styles.interruptBtn} disabled={!connected} onPress={onInterrupt}>
        <Text style={styles.btnText}>Interrupt Desktop Speech</Text>
      </TouchableOpacity>

      <View style={styles.logCard}>
        <Text style={styles.logTitle}>Desktop Replies</Text>
        {replies.length === 0 ? (
          <Text style={styles.empty}>No voice exchanges yet.</Text>
        ) : (
          replies.slice(-5).map((r) => (
            <Text key={r.id} style={styles.replyItem}>
              [{r.state}] {r.text}
            </Text>
          ))
        )}
      </View>

      {error && <Text style={styles.errorText}>{error}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, gap: 14 },
  title: { fontSize: 22, fontWeight: '700', color: '#f5f5f7' },
  subtitle: { fontSize: 13.5, color: '#a1a1aa', lineHeight: 20 },
  orbWrap: { alignItems: 'center', justifyContent: 'center', paddingVertical: 26 },
  micBtn: {
    width: 148,
    height: 148,
    borderRadius: 74,
    backgroundColor: '#2563eb',
    alignItems: 'center',
    justifyContent: 'center',
  },
  micBtnActive: { backgroundColor: '#e11d48' },
  micLabel: { color: '#ffffff', fontSize: 16, fontWeight: '700' },
  interruptBtn: {
    backgroundColor: '#27272a',
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
  btnText: { color: '#f4f4f5', fontWeight: '600', fontSize: 13.5 },
  logCard: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#27272a',
    backgroundColor: '#18181b',
    padding: 12,
    gap: 6,
  },
  logTitle: { color: '#e4e4e7', fontWeight: '600', fontSize: 13 },
  empty: { color: '#71717a', fontSize: 12 },
  replyItem: { color: '#d4d4d8', fontSize: 12 },
  errorText: { color: '#fb7185', fontSize: 12 },
});
