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
import { api, clearMediaBlobCache } from '../api/client';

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

  const signInWithGoogle = async ( ) => {
    setError(null);
    const auth = await initFirebaseAuth();
    if (!auth) throw new Error('Firebase Authentication is not configured.');
    const provider = new GoogleAuthProvider();
    await signInWithPopup(auth, provider);
  };

  const signOut = async () => {
    await api.logoutMediaSession();
    const auth = await initFirebaseAuth();
    if (auth) {
      await firebaseSignOut(auth);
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
