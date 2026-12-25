import {
  type Auth,
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Platform } from 'react-native';
import { mobilePersistence } from './async-storage';
import {
  formatFirebaseAuthError,
  isMobileGoogleAuthConfigured,
  MobileAuthError,
  type MobileAuthMode,
  type MobileAuthPersistenceKind,
  resolveMobileGoogleAuthConfig,
} from './auth-helpers';
import {
  getMobileAuthPersistenceKind,
  getMobileFirebaseAuth,
  isMobileEmulatorMode,
  isMobileFirebaseConfigured,
} from './firebase';
import { cancelAllBookselfReminders } from './reminders';
import { getMobileStorageKeys } from './storage';

export interface MobileSessionNotice {
  tone: 'info' | 'warning' | 'error';
  message: string;
}

interface MobileAuthContextValue {
  user: User | null;
  authReady: boolean;
  authMode: MobileAuthMode;
  firebaseConfigured: boolean;
  googleAuthConfigured: boolean;
  emulatorMode: boolean;
  persistenceKind: MobileAuthPersistenceKind;
  authInitError: string | null;
  sessionNotice: MobileSessionNotice | null;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (email: string, password: string) => Promise<void>;
  signInWithGoogleCredential: (idToken: string) => Promise<void>;
  signInWithGooglePopup: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  sendVerificationEmail: () => Promise<void>;
  refreshAuthUser: () => Promise<boolean>;
  reauthenticateWithPassword: (password: string) => Promise<void>;
  reauthenticateWithGoogleCredential: (idToken: string) => Promise<void>;
  reauthenticateWithGooglePopup: () => Promise<void>;
  completeAccountDeletionCleanup: (uid: string) => Promise<void>;
  signOutAccount: (options?: { notice?: MobileSessionNotice }) => Promise<void>;
  reauthenticateExpiredSession: () => Promise<void>;
  clearSessionNotice: () => void;
  getAuthToken: (forceRefresh?: boolean) => Promise<string>;
}

const MobileAuthContext = createContext<MobileAuthContextValue | null>(null);

function extractCode(err: unknown): string | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const code = (err as { code?: unknown }).code;
  return typeof code === 'string' ? code.trim() : undefined;
}

export function MobileAuthProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  const [userState, setUserState] = useState<{ user: User | null; rev: number }>({
    user: null,
    rev: 0,
  });
  const user = userState.user;
  const [authReady, setAuthReady] = useState(false);
  const [authInitError, setAuthInitError] = useState<string | null>(null);
  const [sessionNotice, setSessionNotice] = useState<MobileSessionNotice | null>(null);
  const [persistenceKind, setPersistenceKind] = useState<MobileAuthPersistenceKind>(() =>
    getMobileAuthPersistenceKind(),
  );

  const firebaseConfigured = isMobileFirebaseConfigured();
  const emulatorMode = isMobileEmulatorMode();
  const googleAuthConfigured =
    firebaseConfigured &&
    isMobileGoogleAuthConfigured(Platform.OS, resolveMobileGoogleAuthConfig());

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
        setUserState((prev) => ({ user: nextUser, rev: prev.rev + 1 }));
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

  const authMode: MobileAuthMode = user ? 'firebase' : 'unauthenticated';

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
      const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
      await sendEmailVerification(credential.user).catch(() => {
        // Verificação opcional na criação não bloqueia o acesso inicial
      });
      setSessionNotice(null);
      setAuthInitError(null);
    } catch (err) {
      throw formatFirebaseAuthError(err, 'sign_up');
    }
  }, []);

  const signInWithGoogleCredential = useCallback(async (idToken: string) => {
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
      const credential = GoogleAuthProvider.credential(idToken);
      await signInWithCredential(auth, credential);
      setSessionNotice(null);
      setAuthInitError(null);
    } catch (err) {
      throw formatFirebaseAuthError(err, 'sign_in');
    }
  }, []);

  const signInWithGooglePopup = useCallback(async () => {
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
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
      setSessionNotice(null);
      setAuthInitError(null);
    } catch (err) {
      throw formatFirebaseAuthError(err, 'sign_in');
    }
  }, []);

  const sendPasswordReset = useCallback(async (email: string) => {
    let auth: Auth | null = null;
    try {
      auth = getMobileFirebaseAuth();
    } catch (err) {
      throw formatFirebaseAuthError(err, 'password_reset');
    }

    if (!auth) {
      throw formatFirebaseAuthError({ code: 'auth/not-configured' }, 'password_reset');
    }

    try {
      await sendPasswordResetEmail(auth, email.trim());
    } catch (err) {
      if (extractCode(err) === 'auth/user-not-found') {
        return;
      }
      throw formatFirebaseAuthError(err, 'password_reset');
    }
  }, []);

  const sendVerificationEmail = useCallback(async () => {
    const auth = getMobileFirebaseAuth();
    const current = auth?.currentUser;
    if (!current) {
      throw formatFirebaseAuthError({ code: 'auth/no-current-user' }, 'email_verification');
    }
    try {
      await sendEmailVerification(current);
    } catch (err) {
      throw formatFirebaseAuthError(err, 'email_verification');
    }
  }, []);

  const refreshAuthUser = useCallback(async (): Promise<boolean> => {
    const auth = getMobileFirebaseAuth();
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
      throw formatFirebaseAuthError(err, 'email_verification');
    }
  }, []);

  const reauthenticateWithPassword = useCallback(async (password: string) => {
    const auth = getMobileFirebaseAuth();
    const current = auth?.currentUser;
    if (!current || !current.email) {
      throw formatFirebaseAuthError({ code: 'auth/no-current-user' }, 'reauthenticate');
    }
    try {
      const credential = EmailAuthProvider.credential(current.email, password);
      await reauthenticateWithCredential(current, credential);
      await current.getIdToken(true);
      setUserState((prev) => ({ user: auth.currentUser ?? current, rev: prev.rev + 1 }));
    } catch (err) {
      throw formatFirebaseAuthError(err, 'reauthenticate');
    }
  }, []);

  const reauthenticateWithGoogleCredential = useCallback(async (idToken: string) => {
    const auth = getMobileFirebaseAuth();
    const current = auth?.currentUser;
    if (!current) {
      throw formatFirebaseAuthError({ code: 'auth/no-current-user' }, 'reauthenticate');
    }
    try {
      const credential = GoogleAuthProvider.credential(idToken);
      await reauthenticateWithCredential(current, credential);
      await current.getIdToken(true);
      setUserState((prev) => ({ user: auth.currentUser ?? current, rev: prev.rev + 1 }));
    } catch (err) {
      throw formatFirebaseAuthError(err, 'reauthenticate');
    }
  }, []);

  const reauthenticateWithGooglePopup = useCallback(async () => {
    const auth = getMobileFirebaseAuth();
    const current = auth?.currentUser;
    if (!current) {
      throw formatFirebaseAuthError({ code: 'auth/no-current-user' }, 'reauthenticate');
    }
    try {
      const provider = new GoogleAuthProvider();
      await reauthenticateWithPopup(current, provider);
      await current.getIdToken(true);
      setUserState((prev) => ({ user: auth.currentUser ?? current, rev: prev.rev + 1 }));
    } catch (err) {
      throw formatFirebaseAuthError(err, 'reauthenticate');
    }
  }, []);

  const completeAccountDeletionCleanup = useCallback(async (uid: string) => {
    await cancelAllBookselfReminders().catch(() => {
      // Ignore reminder cancellation errors during account deletion cleanup
    });
    if (uid) {
      const { libraryKey, queueKey } = getMobileStorageKeys('firebase', uid);
      await mobilePersistence.clearSession(libraryKey, queueKey);
    }
    const auth = getMobileFirebaseAuth();
    if (auth?.currentUser) {
      await signOut(auth).catch(() => {
        // Usuário já removido no servidor
      });
    }
    setUserState((prev) => ({ user: null, rev: prev.rev + 1 }));
    setSessionNotice({
      tone: 'info',
      message: 'Sua conta e todos os dados associados foram excluídos permanentemente.',
    });
  }, []);

  const signOutAccount = useCallback(
    async (options?: { notice?: MobileSessionNotice }) => {
      const auth = getMobileFirebaseAuth();
      const uid = auth?.currentUser?.uid ?? user?.uid ?? null;

      await cancelAllBookselfReminders().catch(() => {
        // Ignore reminder cancellation errors during sign-out
      });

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

      setSessionNotice(
        options?.notice ?? {
          tone: 'info',
          message: 'Você saiu da sua conta e os dados locais foram limpos deste aparelho.',
        },
      );
    },
    [user?.uid],
  );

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
      user: userState.user,
      authReady,
      authMode,
      firebaseConfigured,
      googleAuthConfigured,
      emulatorMode,
      persistenceKind,
      authInitError,
      sessionNotice,
      signInWithEmail,
      signUpWithEmail,
      signInWithGoogleCredential,
      signInWithGooglePopup,
      sendPasswordReset,
      sendVerificationEmail,
      refreshAuthUser,
      reauthenticateWithPassword,
      reauthenticateWithGoogleCredential,
      reauthenticateWithGooglePopup,
      completeAccountDeletionCleanup,
      signOutAccount,
      reauthenticateExpiredSession,
      clearSessionNotice,
      getAuthToken,
    }),
    [
      authInitError,
      authMode,
      authReady,
      clearSessionNotice,
      completeAccountDeletionCleanup,
      emulatorMode,
      firebaseConfigured,
      getAuthToken,
      googleAuthConfigured,
      persistenceKind,
      reauthenticateExpiredSession,
      reauthenticateWithGoogleCredential,
      reauthenticateWithGooglePopup,
      reauthenticateWithPassword,
      refreshAuthUser,
      sendPasswordReset,
      sendVerificationEmail,
      sessionNotice,
      signInWithEmail,
      signInWithGoogleCredential,
      signInWithGooglePopup,
      signOutAccount,
      signUpWithEmail,
      userState,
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
