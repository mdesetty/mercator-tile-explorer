import { initializeApp, type FirebaseOptions } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

let authInstance: Auth | null = null;
let initPromise: Promise<Auth> | null = null;

async function fetchRuntimeFirebaseConfig(): Promise<FirebaseOptions> {
  const res = await fetch('/api/public-config', { cache: 'no-store' });
  const payload = (await res.json().catch(() => ({}))) as {
    firebase?: FirebaseOptions;
    error?: string;
  };
  if (!res.ok || !payload.firebase) {
    throw new Error(payload.error || 'Authentication configuration is unavailable.');
  }
  return payload.firebase;
}

export function initFirebaseAuth(): Promise<Auth> {
  if (authInstance) return Promise.resolve(authInstance);
  if (!initPromise) {
    initPromise = fetchRuntimeFirebaseConfig()
      .then((firebaseConfig) => {
        const app = initializeApp(firebaseConfig);
        authInstance = getAuth(app);
        return authInstance;
      })
      .catch((err) => {
        initPromise = null;
        throw err;
      });
  }
  return initPromise;
}

export function getStandaloneSignInUrl(): string {
  const url = new URL(window.location.href);
  if (url.hostname === '127.0.0.1') {
    url.hostname = 'localhost';
  }
  return url.toString();
}

export function isEmbeddedPreview(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export interface SignInResult {
  user?: User;
  error?: string;
  needsExternalBrowser?: boolean;
}

const FALLBACK_CODES = new Set([
  'auth/popup-blocked',
  'auth/popup-closed-by-user',
  'auth/cancelled-popup-request',
  'auth/unauthorized-domain',
]);

export async function signInWithGoogle(): Promise<SignInResult> {
  // Normalize 127.0.0.1 -> localhost because Firebase Auth authorizes localhost, not numeric IPv4
  if (window.location.hostname === '127.0.0.1') {
    window.location.replace(getStandaloneSignInUrl());
    return {};
  }

  try {
    const auth = await initFirebaseAuth();
    const credential = await signInWithPopup(auth, googleProvider);
    return { user: credential.user };
  } catch (err) {
    const code = (err as { code?: string })?.code ?? '';
    const needsExternalBrowser = FALLBACK_CODES.has(code) || isEmbeddedPreview();

    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return {
        error: 'Sign-in window was closed before finishing. Try again or open in a browser tab.',
        needsExternalBrowser,
      };
    }
    if (code === 'auth/popup-blocked') {
      return {
        error: 'Pop-up blocked by your browser. Allow pop-ups or open in a new tab to sign in.',
        needsExternalBrowser: true,
      };
    }
    if (code === 'auth/unauthorized-domain') {
      return {
        error:
          'This domain is still propagating in Firebase Auth. Wait a moment and reload, or open the live site directly.',
        needsExternalBrowser: true,
      };
    }
    return {
      error: err instanceof Error ? err.message : 'Unable to sign in with Google right now.',
      needsExternalBrowser,
    };
  }
}

export async function signOutUser(): Promise<void> {
  const auth = await initFirebaseAuth();
  await signOut(auth);
}

export async function getCurrentIdToken(forceRefresh = false): Promise<string | null> {
  const user = authInstance?.currentUser;
  if (!user) return null;
  try {
    return await user.getIdToken(forceRefresh);
  } catch {
    return null;
  }
}
