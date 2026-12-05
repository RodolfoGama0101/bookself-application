import { getApp, getApps, initializeApp } from 'firebase/app';
import { type Auth, connectAuthEmulator, getAuth } from 'firebase/auth';

const DEFAULT_EMULATOR_URL = 'http://127.0.0.1:9099';

let emulatorConnected = false;

export function isMobileEmulatorMode(): boolean {
  return process.env.EXPO_PUBLIC_USE_FIREBASE_EMULATORS === 'true';
}

export function isMobileFirebaseConfigured(): boolean {
  if (isMobileEmulatorMode()) {
    return true;
  }
  return Boolean(
    process.env.EXPO_PUBLIC_FIREBASE_API_KEY &&
    process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN &&
    process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
  );
}

export function getMobileFirebaseAuth(): Auth | null {
  if (!isMobileFirebaseConfigured()) {
    return null;
  }

  const storageBucket = process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET?.trim();
  const messagingSenderId = process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID?.trim();
  const appId = process.env.EXPO_PUBLIC_FIREBASE_APP_ID?.trim();

  const firebaseConfig = {
    apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY || 'demo-api-key',
    authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN || 'bookself-local.firebaseapp.com',
    projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID || 'bookself-local',
    ...(storageBucket ? { storageBucket } : {}),
    ...(messagingSenderId ? { messagingSenderId } : {}),
    ...(appId ? { appId } : {}),
  };

  const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  const auth = getAuth(app);

  if (isMobileEmulatorMode() && !emulatorConnected) {
    const emulatorUrl = process.env.EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_URL || DEFAULT_EMULATOR_URL;
    connectAuthEmulator(auth, emulatorUrl, { disableWarnings: true });
    emulatorConnected = true;
  }

  return auth;
}

export async function getMobileAuthToken(fallbackDevUid = 'demo-user'): Promise<string> {
  const auth = getMobileFirebaseAuth();
  const currentUser = auth?.currentUser;
  if (currentUser) {
    return currentUser.getIdToken();
  }
  return `dev:${fallbackDevUid}`;
}
