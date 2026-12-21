# AURA Mobile Companion (React Native + Expo)

Native mobile companion app that pairs securely with **AURA Desktop** so your phone acts as an authorized camera sensor, microphone input, and remote task-notification client.

AURA Desktop remains the primary application.

## Setup

```bash
cd mobile
npm install
npx expo start
```

For native modules (`expo-camera`, `expo-av`, `expo-secure-store`, `expo-notifications`) with custom TLS pinning on physical devices, build a development client:

```bash
npx expo run:ios      # requires macOS + Xcode
npx expo run:android  # requires Android SDK
```

## Pairing & Security

1. Open **AURA Desktop → Settings → Mobile Companion**.
2. Start the **Companion Gateway** (`wss://<lan-ip>:48443`).
3. Click **Generate Pairing QR**.
4. In the mobile app **Pair** tab, scan the QR code (or paste the `aura-pair://v1?...` URI).
5. The app verifies the ticket expiry, pins the desktop TLS SHA-256 certificate fingerprint (`cert_sha256`), exchanges the single-use secret for a session token, and stores the session in OS Keychain / Keystore via `expo-secure-store`.

> **Self-Signed TLS Pinning Note:** Expo Go uses the OS trust store. For production custom certificate pinning against AURA Desktop's self-signed ECDSA P-256 certificate, run an Expo Dev Client / bare native build with a native TLS pinning module validating the exact `cert_sha256` embedded in the QR offer.

## Mobile OS Background Restrictions

iOS and Android automatically suspend background camera capture to protect user privacy and battery life. `src/services/backgroundGuard.ts` monitors React Native `AppState` and **immediately pauses camera streaming** when the app transitions to `inactive` or `background`, notifying Desktop AURA so its UI accurately shows **Paused (Background)**. Streaming resumes only when the app returns to the foreground.
