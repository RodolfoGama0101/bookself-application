'use client';

import { type AccountAuthErrorContext, translateFirebaseAuthError } from '@bookself/shared';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { getFirebaseAuth, isEmulatorMode, isFirebaseAuthConfigured } from '@/lib/firebase';
import { clearPersistedSession, getWebStorageKeys } from '@/lib/sync-storage';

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
  getToken: (forceRefresh?: boolean) => Promise<string | null>;
  signInEmail: (email: string, password: string) => Promise<void>;
  signUpEmail: (email: string, password: string) => Promise<void>;
  signInGoogle: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  sendVerificationEmail: () => Promise<void>;
  refreshAuthUser: () => Promise<boolean>;
  reauthenticateWithPassword: (password: string) => Promise<void>;
  reauthenticateWithGoogle: () => Promise<void>;
  completeAccountDeletionCleanup: (uid: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function extractCode(err: unknown): string | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const code = (err as { code?: unknown }).code;
  return typeof code === 'string' ? code.trim() : undefined;
}

function toSafeAuthError(err: unknown, context: AccountAuthErrorContext): Error {
  return new Error(translateFirebaseAuthError(err, context).message);
}

export function AuthProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  const [userState, setUserState] = useState<{ user: User | null; rev: number }>({
    user: null,
    rev: 0,
  });
  const user = userState.user;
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
      setUserState((prev) => ({ user: nextUser, rev: prev.rev + 1 }));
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

  const getToken = useCallback(
    async (forceRefresh = false): Promise<string | null> => {
      if (user) {
        const auth = getFirebaseAuth();
        const assertCurrentUser = () => {
          if (auth?.currentUser !== user) {
            throw new DOMException('A sessão mudou.', 'AbortError');
          }
        };
        assertCurrentUser();
        const token = await user.getIdToken(forceRefresh);
        assertCurrentUser();
        return token;
      }
      return authMode === 'dev' ? `dev:${devUid}` : null;
    },
    [authMode, devUid, user],
  );

  const signInEmail = useCallback(async (email: string, password: string) => {
    const auth = getFirebaseAuth();
    if (!auth) {
      throw new Error('O serviço de autenticação não está configurado neste ambiente.');
    }
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (err) {
      throw toSafeAuthError(err, 'sign_in');
    }
  }, []);

  const signUpEmail = useCallback(async (email: string, password: string) => {
    const auth = getFirebaseAuth();
    if (!auth) {
      throw new Error('O serviço de autenticação não está configurado neste ambiente.');
    }
    try {
      const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
      await sendEmailVerification(credential.user).catch(() => {
        // E-mail de verificação opcional na criação não bloqueia a conta
      });
    } catch (err) {
      throw toSafeAuthError(err, 'sign_up');
    }
  }, []);

  const signInGoogle = useCallback(async () => {
    const auth = getFirebaseAuth();
    if (!auth) {
      throw new Error('O serviço de autenticação não está configurado neste ambiente.');
    }
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
    } catch (err) {
      throw toSafeAuthError(err, 'sign_in');
    }
  }, []);

  const sendPasswordReset = useCallback(async (email: string) => {
    const auth = getFirebaseAuth();
    if (!auth) {
      throw new Error('O serviço de autenticação não está configurado neste ambiente.');
    }
    const cleaned = email.trim();
    if (!cleaned) {
      throw new Error('Informe seu endereço de e-mail para recuperar o acesso.');
    }
    try {
      await sendPasswordResetEmail(auth, cleaned);
    } catch (err) {
      // Evita enumerar contas existentes quando o e-mail não está cadastrado
      if (extractCode(err) === 'auth/user-not-found') {
        return;
      }
      throw toSafeAuthError(err, 'password_reset');
    }
  }, []);

  const sendVerificationEmail = useCallback(async () => {
    const auth = getFirebaseAuth();
    const current = auth?.currentUser;
    if (!current) {
      throw new Error('Entre na sua conta antes de solicitar a verificação de e-mail.');
    }
    try {
      await sendEmailVerification(current);
    } catch (err) {
      throw toSafeAuthError(err, 'email_verification');
    }
  }, []);

  const refreshAuthUser = useCallback(async (): Promise<boolean> => {
    const auth = getFirebaseAuth();
    const current = auth?.currentUser;
    if (!current) {
      return false;
    }
    try {
      await reload(current);
      await current.getIdToken(true);
      setUserState((prev) => ({ user: auth.currentUser, rev: prev.rev + 1 }));
      return Boolean(auth.currentUser?.emailVerified);
    } catch (err) {
      throw toSafeAuthError(err, 'email_verification');
    }
  }, []);

  const reauthenticateWithPassword = useCallback(async (password: string) => {
    const auth = getFirebaseAuth();
    const current = auth?.currentUser;
    if (!current || !current.email) {
      throw new Error('Entre novamente na conta para confirmar sua identidade.');
    }
    try {
      const credential = EmailAuthProvider.credential(current.email, password);
      await reauthenticateWithCredential(current, credential);
      await current.getIdToken(true);
      setUserState((prev) => ({ user: auth.currentUser ?? current, rev: prev.rev + 1 }));
    } catch (err) {
      throw toSafeAuthError(err, 'reauthenticate');
    }
  }, []);

  const reauthenticateWithGoogle = useCallback(async () => {
    const auth = getFirebaseAuth();
    const current = auth?.currentUser;
    if (!current) {
      throw new Error('Entre novamente na conta para confirmar sua identidade.');
    }
    try {
      const provider = new GoogleAuthProvider();
      await reauthenticateWithPopup(current, provider);
      await current.getIdToken(true);
      setUserState((prev) => ({ user: auth.currentUser ?? current, rev: prev.rev + 1 }));
    } catch (err) {
      throw toSafeAuthError(err, 'reauthenticate');
    }
  }, []);

  const completeAccountDeletionCleanup = useCallback(async (uid: string) => {
    if (typeof window !== 'undefined') {
      const { libraryKey, queueKey } = getWebStorageKeys('firebase', uid);
      clearPersistedSession(window.localStorage, libraryKey, queueKey);
    }
    const auth = getFirebaseAuth();
    if (auth?.currentUser) {
      await signOut(auth).catch(() => {
        // O usuário pode já ter sido removido no servidor
      });
    }
    setUserState((prev) => ({ user: null, rev: prev.rev + 1 }));
  }, []);

  const logout = useCallback(async () => {
    const auth = getFirebaseAuth();
    if (auth && user) {
      await signOut(auth);
    }
  }, [user]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user: userState.user,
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
      sendPasswordReset,
      sendVerificationEmail,
      refreshAuthUser,
      reauthenticateWithPassword,
      reauthenticateWithGoogle,
      completeAccountDeletionCleanup,
      logout,
    }),
    [
      authMode,
      completeAccountDeletionCleanup,
      devUid,
      emulatorMode,
      firebaseConfigured,
      getToken,
      loading,
      logout,
      reauthenticateWithGoogle,
      reauthenticateWithPassword,
      refreshAuthUser,
      sendPasswordReset,
      sendVerificationEmail,
      setDevUid,
      signInEmail,
      signInGoogle,
      signUpEmail,
      userState,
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
