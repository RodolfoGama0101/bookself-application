import {
  type Auth,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from 'firebase/auth';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { mobilePersistence } from './async-storage';
import {
  formatFirebaseAuthError,
  MobileAuthError,
  type MobileAuthMode,
  type MobileAuthPersistenceKind,
} from './auth-helpers';
import {
  getMobileAuthPersistenceKind,
  getMobileFirebaseAuth,
  isMobileEmulatorMode,
  isMobileFirebaseConfigured,
} from './firebase';
import { getMobileStorageKeys } from './storage';

export interface MobileSessionNotice {
  tone: 'info' | 'warning' | 'error';
  message: string;
}

interface MobileAuthContextValue {
  user: User | null;
  authReady: boolean;
  authMode: MobileAuthMode;
  demoActive: boolean;
  firebaseConfigured: boolean;
  emulatorMode: boolean;
  persistenceKind: MobileAuthPersistenceKind;
  authInitError: string | null;
  sessionNotice: MobileSessionNotice | null;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (email: string, password: string) => Promise<void>;
  signOutAccount: (options?: { notice?: MobileSessionNotice }) => Promise<void>;
  enterDemoMode: () => void;
  exitDemoMode: () => void;
  reauthenticateExpiredSession: () => Promise<void>;
  clearSessionNotice: () => void;
  getAuthToken: (forceRefresh?: boolean) => Promise<string>;
}

const MobileAuthContext = createContext<MobileAuthContextValue | null>(null);

export function MobileAuthProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [demoActive, setDemoActive] = useState(false);
  const [authInitError, setAuthInitError] = useState<string | null>(null);
  const [sessionNotice, setSessionNotice] = useState<MobileSessionNotice | null>(null);
  const [persistenceKind, setPersistenceKind] = useState<MobileAuthPersistenceKind>(() =>
    getMobileAuthPersistenceKind(),
  );

  const firebaseConfigured = isMobileFirebaseConfigured();
  const emulatorMode = isMobileEmulatorMode();

  useEffect(() => {
    let auth: Auth | null = null;
    try {
      auth = getMobileFirebaseAuth();
      setPersistenceKind(getMobileAuthPersistenceKind());
    } catch (err) {
      const formatted = formatFirebaseAuthError(err, 'sign_in');
      setAuthInitError(formatted.message);
      setAuthReady(true);
      return;
    }

    if (!auth) {
      setAuthReady(true);
      return;
    }

    const unsubscribe = onAuthStateChanged(
      auth,
      (nextUser) => {
        setUser(nextUser);
        if (nextUser) {
          setDemoActive(false);
        }
        setAuthInitError(null);
        setAuthReady(true);
      },
      (err) => {
        const formatted = formatFirebaseAuthError(err, 'sign_in');
        setAuthInitError(formatted.message);
        setAuthReady(true);
      },
    );

    return () => unsubscribe();
  }, []);

  const authMode: MobileAuthMode = user ? 'firebase' : demoActive ? 'demo' : 'unauthenticated';

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    let auth: Auth | null = null;
    try {
      auth = getMobileFirebaseAuth();
    } catch (err) {
      throw formatFirebaseAuthError(err, 'sign_in');
    }

    if (!auth) {
      throw formatFirebaseAuthError({ code: 'auth/not-configured' }, 'sign_in');
    }

    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
      setDemoActive(false);
      setSessionNotice(null);
      setAuthInitError(null);
    } catch (err) {
      throw formatFirebaseAuthError(err, 'sign_in');
    }
  }, []);

  const signUpWithEmail = useCallback(async (email: string, password: string) => {
    let auth: Auth | null = null;
    try {
      auth = getMobileFirebaseAuth();
    } catch (err) {
      throw formatFirebaseAuthError(err, 'sign_up');
    }

    if (!auth) {
      throw formatFirebaseAuthError({ code: 'auth/not-configured' }, 'sign_up');
    }

    try {
      await createUserWithEmailAndPassword(auth, email.trim(), password);
      setDemoActive(false);
      setSessionNotice(null);
      setAuthInitError(null);
    } catch (err) {
      throw formatFirebaseAuthError(err, 'sign_up');
    }
  }, []);

  const signOutAccount = useCallback(
    async (options?: { notice?: MobileSessionNotice }) => {
      const auth = getMobileFirebaseAuth();
      const uid = auth?.currentUser?.uid ?? user?.uid ?? null;

      try {
        if (auth && auth.currentUser) {
          await signOut(auth);
        }
      } catch (err) {
        throw formatFirebaseAuthError(err, 'sign_out');
      }

      if (uid) {
        const { libraryKey, queueKey } = getMobileStorageKeys('firebase', uid);
        await mobilePersistence.clearSession(libraryKey, queueKey);
      }

      setDemoActive(false);
      setSessionNotice(
        options?.notice ?? {
          tone: 'info',
          message: 'Você saiu da sua conta e os dados locais foram limpos deste aparelho.',
        },
      );
    },
    [user?.uid],
  );

  const enterDemoMode = useCallback(() => {
    if (user) {
      return;
    }
    setDemoActive(true);
    setSessionNotice(null);
  }, [user]);

  const exitDemoMode = useCallback(() => {
    setDemoActive(false);
  }, []);

  const reauthenticateExpiredSession = useCallback(async () => {
    await signOutAccount({
      notice: {
        tone: 'warning',
        message: 'Sua sessão expirou. Entre novamente para continuar sincronizando sua estante.',
      },
    });
  }, [signOutAccount]);

  const clearSessionNotice = useCallback(() => {
    setSessionNotice(null);
  }, []);

  const getAuthToken = useCallback(
    async (forceRefresh = false): Promise<string> => {
      const auth = getMobileFirebaseAuth();
      const currentUser = auth?.currentUser;
      if (!user || !currentUser || currentUser.uid !== user.uid) {
        throw Object.assign(
          new MobileAuthError({
            title: 'Sessão indisponível',
            message: 'Sua sessão expirou ou foi encerrada. Entre novamente para continuar.',
            kind: 'session',
            code: 'auth/no-current-user',
            recoverable: true,
          }),
          { code: 'auth/no-current-user' },
        );
      }
      return currentUser.getIdToken(forceRefresh);
    },
    [user],
  );

  const value = useMemo<MobileAuthContextValue>(
    () => ({
      user,
      authReady,
      authMode,
      demoActive,
      firebaseConfigured,
      emulatorMode,
      persistenceKind,
      authInitError,
      sessionNotice,
      signInWithEmail,
      signUpWithEmail,
      signOutAccount,
      enterDemoMode,
      exitDemoMode,
      reauthenticateExpiredSession,
      clearSessionNotice,
      getAuthToken,
    }),
    [
      authInitError,
      authMode,
      authReady,
      clearSessionNotice,
      demoActive,
      emulatorMode,
      enterDemoMode,
      exitDemoMode,
      firebaseConfigured,
      getAuthToken,
      persistenceKind,
      reauthenticateExpiredSession,
      sessionNotice,
      signInWithEmail,
      signOutAccount,
      signUpWithEmail,
      user,
    ],
  );

  return <MobileAuthContext.Provider value={value}>{children}</MobileAuthContext.Provider>;
}

export function useMobileAuth(): MobileAuthContextValue {
  const ctx = useContext(MobileAuthContext);
  if (!ctx) {
    throw new Error('useMobileAuth must be used inside MobileAuthProvider');
  }
  return ctx;
}
