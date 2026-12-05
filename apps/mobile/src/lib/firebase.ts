import AsyncStorage from '@react-native-async-storage/async-storage';
import { getApp, getApps, initializeApp } from 'firebase/app';
import * as FirebaseAuth from 'firebase/auth';
import type { Auth, Persistence } from 'firebase/auth';
import { Platform } from 'react-native';
import { type MobileAuthPersistenceKind, resolveFirebaseAuthInitialization } from './auth-helpers';

const DEFAULT_EMULATOR_URL = 'http://127.0.0.1:9099';

let authInstance: Auth | null = null;
let authPersistenceKind: MobileAuthPersistenceKind =
  Platform.OS === 'web' ? 'browser-local' : 'memory';
let emulatorConnected = false;

type ReactNativePersistenceFactory = (storage: typeof AsyncStorage) => Persistence;

function readReactNativePersistenceFactory(): ReactNativePersistenceFactory | undefined {
  const candidate = (FirebaseAuth as unknown as { getReactNativePersistence?: unknown })
    .getReactNativePersistence;
  if (typeof candidate === 'function') {
    return candidate as ReactNativePersistenceFactory;
  }
  return undefined;
}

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

export function getMobileAuthPersistenceKind(): MobileAuthPersistenceKind {
  return authPersistenceKind;
}

export function getMobileFirebaseAuth(): Auth | null {
  if (!isMobileFirebaseConfigured()) {
    return null;
  }

  if (authInstance) {
    return authInstance;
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
  const initialized = resolveFirebaseAuthInitialization({
    platformOS: Platform.OS,
    app,
    storage: AsyncStorage,
    getAuth: FirebaseAuth.getAuth,
    initializeAuth: FirebaseAuth.initializeAuth,
    getReactNativePersistence: readReactNativePersistenceFactory(),
  });

  authInstance = initialized.auth;
  authPersistenceKind = initialized.persistenceKind;

  if (isMobileEmulatorMode() && !emulatorConnected) {
    const emulatorUrl = process.env.EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_URL || DEFAULT_EMULATOR_URL;
    FirebaseAuth.connectAuthEmulator(authInstance, emulatorUrl, { disableWarnings: true });
    emulatorConnected = true;
  }

  return authInstance;
}

export async function getMobileAuthToken(forceRefresh = false): Promise<string | null> {
  const auth = getMobileFirebaseAuth();
  const currentUser = auth?.currentUser;
  if (!currentUser) {
    return null;
  }
  return currentUser.getIdToken(forceRefresh);
}
