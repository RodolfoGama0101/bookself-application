import AsyncStorage from '@react-native-async-storage/async-storage';

export const MOBILE_ONBOARDING_STORAGE_KEY = 'bookself.mobile.onboarding.v1';

interface KeyValueStorage {
  getItem: (key: string) => Promise<string | null> | string | null;
  setItem: (key: string, value: string) => Promise<void> | void;
  removeItem: (key: string) => Promise<void> | void;
}

function getWebLocalStorage(): Storage | undefined {
  return (globalThis as { localStorage?: Storage }).localStorage;
}

export function readSyncOnboardingSeen(
  webStorage: Storage | undefined = getWebLocalStorage(),
): boolean | null {
  try {
    const raw = webStorage?.getItem(MOBILE_ONBOARDING_STORAGE_KEY);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return null;
  } catch {
    return null;
  }
}

export async function readOnboardingSeen(
  storage: KeyValueStorage = AsyncStorage,
  webStorage: Storage | undefined = getWebLocalStorage(),
): Promise<boolean> {
  try {
    const value = await storage.getItem(MOBILE_ONBOARDING_STORAGE_KEY);
    if (value === 'true') return true;
    if (value === 'false') return false;
  } catch {
    // Fall back to web localStorage when AsyncStorage is unavailable.
  }
  return readSyncOnboardingSeen(webStorage) === true;
}

export async function markOnboardingSeen(
  storage: KeyValueStorage = AsyncStorage,
  webStorage: Storage | undefined = getWebLocalStorage(),
): Promise<void> {
  try {
    await storage.setItem(MOBILE_ONBOARDING_STORAGE_KEY, 'true');
  } catch {
    // Ignore native storage errors and still try web fallback.
  }
  try {
    webStorage?.setItem(MOBILE_ONBOARDING_STORAGE_KEY, 'true');
  } catch {
    // Ignore restricted runtime errors.
  }
}

export async function resetOnboardingSeen(
  storage: KeyValueStorage = AsyncStorage,
  webStorage: Storage | undefined = getWebLocalStorage(),
): Promise<void> {
  try {
    await storage.removeItem(MOBILE_ONBOARDING_STORAGE_KEY);
  } catch {
    // Ignore native storage errors and still try web fallback.
  }
  try {
    webStorage?.removeItem(MOBILE_ONBOARDING_STORAGE_KEY);
  } catch {
    // Ignore restricted runtime errors.
  }
}
