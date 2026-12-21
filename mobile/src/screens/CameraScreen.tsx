import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { CameraView, useCameraPermissions, type CameraType } from 'expo-camera';
import {
  computeAdaptiveFramePlan,
  type BandwidthAllocation,
  type MobileAppLifecycle,
} from '../protocol/types';

interface CameraScreenProps {
  connected: boolean;
  appLifecycle: MobileAppLifecycle;
  streaming: boolean;
  allocation: BandwidthAllocation;
  latencyMs: number;
  onToggleStreaming: (next: boolean) => void;
  onCaptureStill: (base64: string) => void;
  onSendFrame: (base64: string, width: number, height: number) => void;
}

export function CameraScreen({
  connected,
  appLifecycle,
  streaming,
  allocation,
  latencyMs,
  onToggleStreaming,
  onCaptureStill,
  onSendFrame,
}: CameraScreenProps) {
  const cameraRef = useRef<CameraView | null>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [facing, setFacing] = useState<CameraType>('back');
  const [lastFrameBytes, setLastFrameBytes] = useState(32_000);
  const [framesSent, setFramesSent] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const plan = computeAdaptiveFramePlan(
    allocation.max_kbps,
    lastFrameBytes,
    latencyMs,
    appLifecycle,
  );

  useEffect(() => {
    if (!streaming || !connected || plan.paused || !permission?.granted) {
      return;
    }
    const timer = setInterval(() => {
      const cam = cameraRef.current;
      if (!cam) return;
      void cam
        .takePictureAsync({
          base64: true,
          quality: plan.jpegQuality,
          skipProcessing: true,
          shutterSound: false,
        })
        .then((photo) => {
          if (photo?.base64) {
            const bytes = Math.round((photo.base64.length * 3) / 4);
            setLastFrameBytes(bytes);
            onSendFrame(photo.base64, photo.width ?? plan.maxDimensionPx, photo.height ?? plan.maxDimensionPx);
            setFramesSent((n) => n + 1);
          }
        })
        .catch(() => {});
    }, Math.max(500, plan.intervalMs));

    return () => clearInterval(timer);
  }, [connected, onSendFrame, permission?.granted, plan.intervalMs, plan.jpegQuality, plan.maxDimensionPx, plan.paused, streaming]);

  const handleStill = async () => {
    setError(null);
    if (!permission?.granted) {
      const res = await requestPermission();
      if (!res.granted) {
        setError('Camera permission denied.');
        return;
      }
    }
    try {
      const photo = await cameraRef.current?.takePictureAsync({
        base64: true,
        quality: plan.jpegQuality,
      });
      if (photo?.base64) {
        onCaptureStill(photo.base64);
        setFramesSent((n) => n + 1);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  if (!permission?.granted) {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>Phone Camera</Text>
        <Text style={styles.subtitle}>
          Grant camera permission to preview and share authorized frames with AURA Desktop.
        </Text>
        <TouchableOpacity
          style={styles.primaryBtn}
          onPress={() => void requestPermission()}
        >
          <Text style={styles.btnText}>Grant Camera Permission</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Phone Camera</Text>

      {appLifecycle !== 'active' && (
        <View style={styles.warningBanner}>
          <Text style={styles.warningText}>
            Stream auto-paused because iOS/Android restricts camera streaming in the background.
          </Text>
        </View>
      )}

      <View style={styles.previewFrame}>
        <CameraView ref={cameraRef} style={StyleSheet.absoluteFill} facing={facing} />
        <View style={styles.hudPill}>
          <Text style={styles.hudText}>
            {streaming && !plan.paused
              ? `LIVE · ${plan.targetFps} fps · ${Math.round(plan.jpegQuality * 100)}%`
              : 'PREVIEW ONLY'}
          </Text>
        </View>
      </View>

      <View style={styles.row}>
        <TouchableOpacity
          style={styles.secondaryBtn}
          onPress={() => setFacing((f) => (f === 'back' ? 'front' : 'back'))}
        >
          <Text style={styles.btnText}>Flip</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.secondaryBtn} onPress={() => void handleStill()}>
          <Text style={styles.btnText}>Capture Photo</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.primaryBtn, streaming && styles.stopBtn]}
          disabled={!connected}
          onPress={() => onToggleStreaming(!streaming)}
        >
          <Text style={styles.btnText}>{streaming ? 'Stop Stream' : 'Stream Live'}</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.statsCard}>
        <Text style={styles.statsLine}>Adaptive limit: {allocation.max_kbps} kbps</Text>
        <Text style={styles.statsLine}>RTT: {latencyMs} ms · Sent: {framesSent}</Text>
        <Text style={styles.statsHint}>{plan.reason}</Text>
      </View>

      {error && <Text style={styles.errorText}>{error}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, gap: 12 },
  title: { fontSize: 22, fontWeight: '700', color: '#f5f5f7' },
  subtitle: { fontSize: 13.5, color: '#a1a1aa', lineHeight: 20 },
  warningBanner: {
    borderRadius: 10,
    backgroundColor: 'rgba(245,158,11,0.18)',
    borderWidth: 1,
    borderColor: '#f59e0b',
    padding: 10,
  },
  warningText: { fontSize: 12, color: '#fde68a' },
  previewFrame: {
    flex: 1,
    minHeight: 260,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#09090b',
    borderWidth: 1,
    borderColor: '#27272a',
  },
  hudPill: {
    position: 'absolute',
    top: 12,
    left: 12,
    backgroundColor: 'rgba(0,0,0,0.68)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  hudText: { color: '#f4f4f5', fontSize: 11, fontWeight: '600' },
  row: { flexDirection: 'row', gap: 8 },
  primaryBtn: {
    flex: 1.4,
    backgroundColor: '#4da3ff',
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
  stopBtn: { backgroundColor: '#e11d48' },
  secondaryBtn: {
    flex: 1,
    backgroundColor: '#27272a',
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
  btnText: { color: '#ffffff', fontWeight: '600', fontSize: 13 },
  statsCard: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#27272a',
    backgroundColor: '#18181b',
    padding: 12,
    gap: 4,
  },
  statsLine: { color: '#e4e4e7', fontSize: 12 },
  statsHint: { color: '#a1a1aa', fontSize: 11.5 },
  errorText: { fontSize: 12, color: '#fb7185' },
});
