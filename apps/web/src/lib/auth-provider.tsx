'use client';

import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { getFirebaseAuth, isEmulatorMode, isFirebaseAuthConfigured } from '@/lib/firebase';

const DEV_UID_STORAGE_KEY = 'bookself.dev.uid';

export type AuthMode = 'firebase' | 'dev' | 'demo';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  authMode: AuthMode;
  firebaseConfigured: boolean;
  emulatorMode: boolean;
  devUid: string;
  setDevUid: (uid: string) => void;
  getToken: () => Promise<string | null>;
  signInEmail: (email: string, password: string) => Promise<void>;
  signUpEmail: (email: string, password: string) => Promise<void>;
  signInGoogle: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [devUid, setDevUidState] = useState('');
  const [firebaseConfigured, setFirebaseConfigured] = useState(false);
  const [emulatorMode, setEmulatorMode] = useState(false);

  useEffect(() => {
    setFirebaseConfigured(isFirebaseAuthConfigured());
    setEmulatorMode(isEmulatorMode());

    try {
      const savedUid = window.localStorage.getItem(DEV_UID_STORAGE_KEY);
      if (savedUid && savedUid.trim()) {
        setDevUidState(savedUid.trim());
      }
    } catch {
      // Ignora erro de localStorage
    }

    const auth = getFirebaseAuth();
    if (!auth) {
      setLoading(false);
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

  const setDevUid = useCallback((uid: string) => {
    const cleaned = uid.trim();
    setDevUidState(cleaned);
    try {
      window.localStorage.setItem(DEV_UID_STORAGE_KEY, cleaned);
    } catch {
      // Ignora erro de localStorage
    }
  }, []);

  const authMode: AuthMode = user ? 'firebase' : !firebaseConfigured && devUid ? 'dev' : 'demo';

  const getToken = useCallback(async (): Promise<string | null> => {
    if (user) {
      const auth = getFirebaseAuth();
      const assertCurrentUser = () => {
        if (auth?.currentUser !== user) {
          throw new DOMException('A sessão mudou.', 'AbortError');
        }
      };
      assertCurrentUser();
      const token = await user.getIdToken();
      assertCurrentUser();
      return token;
    }
    return authMode === 'dev' ? `dev:${devUid}` : null;
  }, [authMode, devUid, user]);

  const signInEmail = useCallback(async (email: string, password: string) => {
    const auth = getFirebaseAuth();
    if (!auth) {
      throw new Error('Firebase Auth não está configurado neste ambiente.');
    }
    await signInWithEmailAndPassword(auth, email, password);
  }, []);

  const signUpEmail = useCallback(async (email: string, password: string) => {
    const auth = getFirebaseAuth();
    if (!auth) {
      throw new Error('Firebase Auth não está configurado neste ambiente.');
    }
    await createUserWithEmailAndPassword(auth, email, password);
  }, []);

  const signInGoogle = useCallback(async () => {
    const auth = getFirebaseAuth();
    if (!auth) {
      throw new Error('Firebase Auth não está configurado neste ambiente.');
    }
    const provider = new GoogleAuthProvider();
    await signInWithPopup(auth, provider);
  }, []);

  const logout = useCallback(async () => {
    const auth = getFirebaseAuth();
    if (auth && user) {
      await signOut(auth);
    }
  }, [user]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      authMode,
      firebaseConfigured,
      emulatorMode,
      devUid,
      setDevUid,
      getToken,
      signInEmail,
      signUpEmail,
      signInGoogle,
      logout,
    }),
    [
      authMode,
      devUid,
      emulatorMode,
      firebaseConfigured,
      getToken,
      loading,
      logout,
      setDevUid,
      signInEmail,
      signInGoogle,
      signUpEmail,
      user,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
