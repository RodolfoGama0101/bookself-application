'use client';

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
import { createWebApiClient } from '@/lib/api';
import { useAuth } from '@/lib/auth-provider';
import { useTheme, WEB_THEME_STORAGE_KEY } from '@/lib/theme-provider';

type UserProfile = components['schemas']['UserProfile'];
type UpdateUserProfileRequest = components['schemas']['UpdateUserProfileRequest'];

interface AccountProfileContextValue {
  profile: UserProfile | null;
  loading: boolean;
  error: string | null;
  refreshProfile: () => Promise<UserProfile | null>;
  updateProfile: (input: UpdateUserProfileRequest) => Promise<UserProfile>;
  clearProfile: () => void;
}

const AccountProfileContext = createContext<AccountProfileContextValue | null>(null);

function hasStoredWebTheme(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage.getItem(WEB_THEME_STORAGE_KEY);
    return raw === 'light' || raw === 'dark' || raw === 'system';
  } catch {
    return false;
  }
}

export function AccountProfileProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  const { authMode, user, devUid, getToken } = useAuth();
  const { setTheme, setComfortableReading, setShowHomeStreak } = useTheme();
  const isAuthenticated = authMode === 'firebase' || authMode === 'dev';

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
        setTheme(normalizeThemePreference(normalized.theme));
      }
    },
    [setComfortableReading, setShowHomeStreak, setTheme],
  );

  const refreshProfile = useCallback(async (): Promise<UserProfile | null> => {
    const seq = ++requestSeqRef.current;
    if (!isAuthenticated) {
      setProfile(null);
      setError(null);
      setLoading(false);
      return null;
    }

    setLoading(true);
    setError(null);
    try {
      const client = createWebApiClient(() => getToken());
      const res = await client.GET('/v1/me');
      if (seq !== requestSeqRef.current) return null;
      if (res.error || !res.data) {
        throw new Error(
          extractApiErrorMessage(res.error, 'Não foi possível carregar os dados do perfil.'),
        );
      }
      setProfile(res.data);
      applySyncedPreferences(res.data, {
        syncTheme: Boolean(res.data.updatedAt) && !hasStoredWebTheme(),
      });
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
  }, [applySyncedPreferences, getToken, isAuthenticated]);

  useEffect(() => {
    void refreshProfile();
  }, [refreshProfile, user?.uid, devUid, authMode]);

  const updateProfile = useCallback(
    async (input: UpdateUserProfileRequest): Promise<UserProfile> => {
      const client = createWebApiClient(() => getToken());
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
    [applySyncedPreferences, getToken],
  );

  const clearProfile = useCallback(() => {
    requestSeqRef.current += 1;
    setProfile(null);
    setError(null);
    setLoading(false);
    setComfortableReading(false);
    setShowHomeStreak(true);
  }, [setComfortableReading, setShowHomeStreak]);

  const value = useMemo<AccountProfileContextValue>(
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

  return <AccountProfileContext.Provider value={value}>{children}</AccountProfileContext.Provider>;
}

export function useAccountProfile(): AccountProfileContextValue {
  const ctx = useContext(AccountProfileContext);
  if (!ctx) {
    throw new Error('useAccountProfile must be used inside AccountProfileProvider');
  }
  return ctx;
}
