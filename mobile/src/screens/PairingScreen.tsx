import React, { useState } from 'react';
import {
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { parsePairingUri, type PairingPayload } from '../protocol/types';

interface PairingScreenProps {
  onPair: (payload: PairingPayload, deviceName: string) => Promise<void>;
  statusError?: string | null;
}

export function PairingScreen({ onPair, statusError }: PairingScreenProps) {
  const [permission, requestPermission] = useCameraPermissions();
  const [scannerOpen, setScannerOpen] = useState(false);
  const [manualUri, setManualUri] = useState('');
  const [deviceName, setDeviceName] = useState(
    Platform.OS === 'ios' ? 'iPhone Companion' : 'Android Companion',
  );
  const [parsed, setParsed] = useState<PairingPayload | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleUri = (raw: string) => {
    setManualUri(raw);
    setLocalError(null);
    const result = parsePairingUri(raw);
    if (!result.ok) {
      setParsed(null);
      setLocalError(result.error);
      return;
    }
    setParsed(result.payload);
    setScannerOpen(false);
  };

  const confirmPair = async () => {
    if (!parsed) return;
    setLocalError(null);
    setSubmitting(true);
    try {
      await onPair(parsed, deviceName.trim() || 'AURA Mobile');
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const openScanner = async () => {
    if (!permission?.granted) {
      const res = await requestPermission();
      if (!res.granted) {
        setLocalError('Camera permission is required to scan the Desktop QR code.');
        return;
      }
    }
    setLocalError(null);
    setScannerOpen(true);
  };

  const remainingSecs = parsed
    ? Math.max(0, Math.ceil((parsed.expiresAtMs - Date.now()) / 1000))
    : 0;

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Pair with AURA Desktop</Text>
      <Text style={styles.subtitle}>
        Open Settings → Mobile Companion on AURA Desktop and scan the single-use QR code.
      </Text>

      {scannerOpen ? (
        <View style={styles.scannerBox}>
          <CameraView
            style={StyleSheet.absoluteFill}
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={({ data }) => handleUri(data)}
          />
          <TouchableOpacity
            style={styles.cancelScanBtn}
            onPress={() => setScannerOpen(false)}
          >
            <Text style={styles.btnText}>Cancel Scan</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <TouchableOpacity style={styles.primaryBtn} onPress={() => void openScanner()}>
          <Text style={styles.btnText}>Scan Desktop QR Code</Text>
        </TouchableOpacity>
      )}

      <Text style={styles.label}>Device name</Text>
      <TextInput
        style={styles.input}
        value={deviceName}
        onChangeText={setDeviceName}
        placeholder="My Phone"
        placeholderTextColor="#737373"
      />

      <Text style={styles.label}>Manual pairing URI fallback</Text>
      <TextInput
        style={styles.input}
        value={manualUri}
        onChangeText={setManualUri}
        onBlur={() => {
          if (manualUri.trim()) handleUri(manualUri);
        }}
        placeholder="aura-pair://v1?..."
        placeholderTextColor="#737373"
        autoCapitalize="none"
        autoCorrect={false}
      />

      {parsed && (
        <View style={styles.previewCard}>
          <Text style={styles.previewTitle}>Verified Pairing Offer</Text>
          <Text style={styles.previewMeta}>Endpoint: {parsed.wssUrl}</Text>
          <Text style={styles.previewMeta}>
            Pinned TLS SHA-256: {parsed.certSha256.slice(0, 16)}…
          </Text>
          <Text style={styles.previewMeta}>Expires in: {remainingSecs}s</Text>
          <TouchableOpacity
            style={styles.primaryBtn}
            disabled={submitting || remainingSecs <= 0}
            onPress={() => void confirmPair()}
          >
            <Text style={styles.btnText}>
              {submitting ? 'Pairing…' : 'Confirm & Pair Securely'}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {(localError || statusError) && (
        <Text style={styles.errorText}>{localError ?? statusError}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, gap: 12 },
  title: { fontSize: 22, fontWeight: '700', color: '#f5f5f7' },
  subtitle: { fontSize: 13.5, color: '#a1a1aa', lineHeight: 20 },
  label: { fontSize: 12, fontWeight: '600', color: '#d4d4d8', marginTop: 4 },
  input: {
    borderWidth: 1,
    borderColor: '#3f3f46',
    borderRadius: 10,
    backgroundColor: '#18181b',
    color: '#f4f4f5',
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
  },
  scannerBox: {
    height: 240,
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#3f3f46',
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingBottom: 14,
  },
  cancelScanBtn: {
    backgroundColor: 'rgba(24,24,27,0.85)',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
  },
  primaryBtn: {
    backgroundColor: '#4da3ff',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 12,
    alignItems: 'center',
  },
  btnText: { color: '#ffffff', fontWeight: '600', fontSize: 14 },
  previewCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#2563eb',
    backgroundColor: 'rgba(37,99,235,0.12)',
    padding: 14,
    gap: 6,
  },
  previewTitle: { fontSize: 14, fontWeight: '700', color: '#93c5fd' },
  previewMeta: { fontSize: 12, color: '#e4e4e7', fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },
  errorText: { fontSize: 12.5, color: '#fb7185' },
});
