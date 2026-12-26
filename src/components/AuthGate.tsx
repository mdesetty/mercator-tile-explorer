import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  initFirebaseAuth,
  isEmbeddedPreview,
  signInWithGoogle,
  signOutUser,
} from '../lib/firebase';
import { LandingPage } from './LandingPage';

interface AuthContextValue {
  user: User;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthGate');
  }
  return ctx;
}

export function AuthGate({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [needsExternalBrowser, setNeedsExternalBrowser] = useState<boolean>(() =>
    isEmbeddedPreview(),
  );

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;

    initFirebaseAuth()
      .then((auth) => {
        if (!active) return;
        unsubscribe = onAuthStateChanged(auth, (nextUser) => {
          setUser(nextUser);
          setLoading(false);
          if (nextUser) {
            setAuthError(null);
          }
        });
      })
      .catch((err) => {
        if (!active) return;
        setAuthError(
          err instanceof Error
            ? err.message
            : 'Unable to initialize sign-in configuration.',
        );
        setLoading(false);
      });

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  const handleSignIn = useCallback(async () => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      const result = await signInWithGoogle();
      if (result.error) {
        setAuthError(result.error);
      }
      if (result.needsExternalBrowser) {
        setNeedsExternalBrowser(true);
      }
    } finally {
      setIsSigningIn(false);
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    await signOutUser();
  }, []);

  if (loading) {
    return (
      <div className="auth-loading-shell" role="status" aria-live="polite">
        <div className="auth-loading-dot" aria-hidden="true" />
        <span>AeroDispatch</span>
      </div>
    );
  }

  if (!user) {
    return (
      <LandingPage
        onSignIn={() => void handleSignIn()}
        isSigningIn={isSigningIn}
        authError={authError}
        needsExternalBrowser={needsExternalBrowser}
      />
    );
  }

  return (
    <AuthContext.Provider value={{ user, signOut: handleSignOut }}>
      {children}
    </AuthContext.Provider>
  );
}
