import * as SecureStore from 'expo-secure-store';

const SESSION_KEY = 'aura.companion.session.v1';

export interface StoredCompanionSession {
  deviceId: string;
  deviceName: string;
  sessionToken: string;
  host: string;
  port: number;
  certSha256: string;
  expiresAtMs: number;
}

/**
 * Stores the paired desktop session token strictly inside iOS Keychain /
 * Android Keystore via `expo-secure-store`.
 */
export async function saveSession(session: StoredCompanionSession): Promise<void> {
  await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session), {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

export async function loadSession(): Promise<StoredCompanionSession | null> {
  const raw = await SecureStore.getItemAsync(SESSION_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as StoredCompanionSession;
    if (!parsed.deviceId || !parsed.sessionToken || !parsed.host || !parsed.port) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function clearSession(): Promise<void> {
  await SecureStore.deleteItemAsync(SESSION_KEY);
}
