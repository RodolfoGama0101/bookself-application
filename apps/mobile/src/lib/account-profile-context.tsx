import type { components } from '@bookself/api-client';
import {
  extractApiErrorMessage,
  generateIdempotencyKey,
  normalizeThemePreference,
  normalizeUserPreferences,
} from '@bookself/shared';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createMobileApiClient } from './api';
import { useMobileAuth } from './auth-context';
import { syncMobileReminderNotifications } from './reminders';
import { MOBILE_THEME_STORAGE_KEY, useMobileTheme } from './theme-provider';

type UserProfile = components['schemas']['UserProfile'];
type UpdateUserProfileRequest = components['schemas']['UpdateUserProfileRequest'];

interface MobileAccountProfileContextValue {
  profile: UserProfile | null;
  loading: boolean;
  error: string | null;
  refreshProfile: () => Promise<UserProfile | null>;
  updateProfile: (input: UpdateUserProfileRequest) => Promise<UserProfile>;
  clearProfile: () => void;
}

const MobileAccountProfileContext = createContext<MobileAccountProfileContextValue | null>(null);

function hasStoredThemeSync(): boolean {
  try {
    const storage = (globalThis as { localStorage?: Storage }).localStorage;
    const raw = storage?.getItem(MOBILE_THEME_STORAGE_KEY);
    return raw === 'light' || raw === 'dark' || raw === 'system';
  } catch {
    return false;
  }
}

export function MobileAccountProfileProvider({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const { authMode, user, getAuthToken } = useMobileAuth();
  const { setMode, setComfortableReading, setShowHomeStreak } = useMobileTheme();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestSeqRef = useRef(0);

  const applySyncedPreferences = useCallback(
    (nextProfile: UserProfile, options: { syncTheme: boolean }) => {
      const normalized = normalizeUserPreferences(nextProfile.preferences);
      setComfortableReading(normalized.comfortableReading);
      setShowHomeStreak(normalized.showHomeStreak);
      if (options.syncTheme) {
        setMode(normalizeThemePreference(normalized.theme));
      }
      return normalized;
    },
    [setComfortableReading, setMode, setShowHomeStreak],
  );

  const refreshProfile = useCallback(async (): Promise<UserProfile | null> => {
    const seq = ++requestSeqRef.current;
    if (authMode !== 'firebase' || !user) {
      setProfile(null);
      setError(null);
      setLoading(false);
      return null;
    }

    setLoading(true);
    setError(null);
    try {
      const client = createMobileApiClient(() => getAuthToken());
      const res = await client.GET('/v1/me');
      if (seq !== requestSeqRef.current) return null;
      if (res.error || !res.data) {
        throw new Error(
          extractApiErrorMessage(res.error, 'Não foi possível carregar os dados da conta.'),
        );
      }
      setProfile(res.data);
      const normalized = applySyncedPreferences(res.data, {
        syncTheme: Boolean(res.data.updatedAt) && !hasStoredThemeSync(),
      });
      void syncMobileReminderNotifications(normalized, { requestPermission: false });
      return res.data;
    } catch (err) {
      if (seq !== requestSeqRef.current) return null;
      setError(err instanceof Error ? err.message : 'Não foi possível carregar os dados da conta.');
      return null;
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [applySyncedPreferences, authMode, getAuthToken, user]);

  useEffect(() => {
    void refreshProfile();
  }, [refreshProfile, user?.uid, authMode]);

  const updateProfile = useCallback(
    async (input: UpdateUserProfileRequest): Promise<UserProfile> => {
      const client = createMobileApiClient(() => getAuthToken());
      const res = await client.PATCH('/v1/me', {
        params: {
          header: { 'Idempotency-Key': generateIdempotencyKey() },
        },
        body: input,
      });
      if (res.error || !res.data) {
        throw new Error(extractApiErrorMessage(res.error, 'Não foi possível salvar o perfil.'));
      }
      setProfile(res.data);
      setError(null);
      applySyncedPreferences(res.data, {
        syncTheme: input.preferences?.theme !== undefined,
      });
      return res.data;
    },
    [applySyncedPreferences, getAuthToken],
  );

  const clearProfile = useCallback(() => {
    requestSeqRef.current += 1;
    setProfile(null);
    setError(null);
    setLoading(false);
    setComfortableReading(false);
    setShowHomeStreak(true);
  }, [setComfortableReading, setShowHomeStreak]);

  const value = useMemo<MobileAccountProfileContextValue>(
    () => ({
      profile,
      loading,
      error,
      refreshProfile,
      updateProfile,
      clearProfile,
    }),
    [clearProfile, error, loading, profile, refreshProfile, updateProfile],
  );

  return (
    <MobileAccountProfileContext.Provider value={value}>
      {children}
    </MobileAccountProfileContext.Provider>
  );
}

export function useMobileAccountProfile(): MobileAccountProfileContextValue {
  const ctx = useContext(MobileAccountProfileContext);
  if (!ctx) {
    throw new Error('useMobileAccountProfile must be used inside MobileAccountProfileProvider');
  }
  return ctx;
}
