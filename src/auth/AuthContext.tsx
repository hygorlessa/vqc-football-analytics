import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  GoogleAuthProvider,
  signOut as firebaseSignOut,
  updateProfile
} from 'firebase/auth';
import { initFirebaseAuth, getMissingFirebaseVars } from './firebaseClient';
import { api, clearMediaBlobCache, MediaSessionLogoutResult } from '../api/client';

export interface SignOutExecutionResult {
  firebaseSignedOut: boolean;
  remoteMediaRevoked: boolean;
  revocationPersisted: boolean;
  remoteLogoutStatus: MediaSessionLogoutResult['status'];
  warning: string | null;
}

/**
 * Executes remote media session revocation and local Firebase sign-out with a strict `try / catch / finally`
 * guarantee:
 * 1. Always clears the local media blob cache and executes `firebaseSignOut(auth)` in `finally`,
 *    even if `/api/auth/logout` rejects due to a network error, backend outage, or persistence failure.
 * 2. Explicitly preserves and reports remote revocation or persistence failure (`remoteMediaRevoked: false`,
 *    `revocationPersisted: false`, `remoteLogoutStatus: 'PERSISTENCE_FAILED' | 'REMOTE_LOGOUT_FAILED'`, non-null `warning`)
 *    without ever claiming that a server-side media session was revoked when persistence was not confirmed.
 */
export async function executeSignOutWithMediaCleanup(deps?: {
  logoutMediaSession?: () => Promise<MediaSessionLogoutResult>;
  getAuthInstance?: () => Promise<any>;
  runFirebaseSignOut?: (authInstance: any) => Promise<void>;
  clearLocalMediaCache?: () => void;
}): Promise<SignOutExecutionResult> {
  const logoutFn = deps?.logoutMediaSession ?? api.logoutMediaSession;
  const getAuthFn = deps?.getAuthInstance ?? initFirebaseAuth;
  const firebaseSignOutFn =
    deps?.runFirebaseSignOut ?? ((authInstance: any) => firebaseSignOut(authInstance));
  const clearCacheFn = deps?.clearLocalMediaCache ?? clearMediaBlobCache;

  let logoutResult: MediaSessionLogoutResult = {
    remoteRevoked: false,
    revocationPersisted: false,
    cookieCleared: false,
    status: 'REMOTE_LOGOUT_FAILED'
  };
  let warning: string | null = null;
  let firebaseSignedOut = false;

  try {
    logoutResult = await logoutFn();
    if (
      logoutResult.status === 'REMOTE_LOGOUT_FAILED' ||
      logoutResult.status === 'PERSISTENCE_FAILED'
    ) {
      warning =
        logoutResult.error ||
        'Local sign-out completed, but persistent remote media session revocation could not be confirmed.';
    }
  } catch (err: any) {
    logoutResult = {
      remoteRevoked: false,
      revocationPersisted: false,
      cookieCleared: false,
      status: 'REMOTE_LOGOUT_FAILED',
      error: err?.message || 'Unexpected failure during remote media session logout.'
    };
    warning =
      logoutResult.error ||
      'Local sign-out completed, but remote media session revocation failed.';
  } finally {
    clearCacheFn();
    const auth = await getAuthFn();
    if (auth) {
      await firebaseSignOutFn(auth);
      firebaseSignedOut = true;
    }
  }

  const confirmedRevoked = Boolean(
    logoutResult.remoteRevoked &&
      logoutResult.revocationPersisted &&
      logoutResult.status === 'REVOKED'
  );

  return {
    firebaseSignedOut,
    remoteMediaRevoked: confirmedRevoked,
    revocationPersisted: Boolean(logoutResult.revocationPersisted && confirmedRevoked),
    remoteLogoutStatus: logoutResult.status,
    warning
  };
}

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  isConfigured: boolean;
  missingVars: string[];
  error: string | null;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (email: string, password: string, displayName?: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [isConfigured, setIsConfigured] = useState<boolean>(false);
  const [missingVars, setMissingVars] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;

    if (
      typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
      !window.location.hostname.includes('run.app') &&
      !window.location.hostname.includes('firebaseapp.com') &&
      import.meta.env.VITE_VQC_ENVIRONMENT !== 'production' &&
      import.meta.env.VITE_VQC_ENVIRONMENT !== 'staging'
    ) {
      const testToken = window.localStorage.getItem('vqc_test_token');
      if (testToken) {
        const testUid = testToken.startsWith('TEST_TOKEN_')
          ? testToken.replace('TEST_TOKEN_', '').trim()
          : 'coach-e2e-isolated';
        setIsConfigured(true);
        setUser({
          uid: testUid,
          email: `${testUid}@vqc.local`,
          displayName: `Coach ${testUid}`,
          getIdToken: async () => testToken
        } as any);
        setLoading(false);
        return;
      }
    }

    initFirebaseAuth()
      .then((auth) => {
        if (!auth) {
          setIsConfigured(false);
          setMissingVars(getMissingFirebaseVars());
          setLoading(false);
          return;
        }
        setIsConfigured(true);
        unsubscribe = onAuthStateChanged(auth, (currentUser) => {
          if (!currentUser) {
            clearMediaBlobCache();
          }
          setUser(currentUser);
          setLoading(false);
        });
      })
      .catch((err: any) => {
        setError(err.message || 'Failed to initialize Firebase Authentication');
        setLoading(false);
      });

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, []);

  const signInWithEmail = async (email: string, password: string) => {
    setError(null);
    const auth = await initFirebaseAuth();
    if (!auth) throw new Error('Firebase Authentication is not configured.');
    await signInWithEmailAndPassword(auth, email, password);
  };

  const signUpWithEmail = async (email: string, password: string, displayName?: string) => {
    setError(null);
    const auth = await initFirebaseAuth();
    if (!auth) throw new Error('Firebase Authentication is not configured.');
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    if (displayName && cred.user) {
      await updateProfile(cred.user, { displayName });
    }
  };

  const signInWithGoogle = async () => {
    setError(null);
    const auth = await initFirebaseAuth();
    if (!auth) throw new Error('Firebase Authentication is not configured.');
    const provider = new GoogleAuthProvider();
    await signInWithPopup(auth, provider);
  };

  const signOut = async () => {
    setError(null);
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem('vqc_test_token');
    }
    const result = await executeSignOutWithMediaCleanup();
    if (result.warning) {
      setError(result.warning);
    }
  };

  const getIdToken = async () => {
    if (!user) return null;
    return user.getIdToken();
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isConfigured,
        missingVars,
        error,
        signInWithEmail,
        signUpWithEmail,
        signInWithGoogle,
        signOut,
        getIdToken
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
