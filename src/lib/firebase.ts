import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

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
  await signOut(auth);
}

export async function getCurrentIdToken(forceRefresh = false): Promise<string | null> {
  const user = auth.currentUser;
  if (!user) return null;
  try {
    return await user.getIdToken(forceRefresh);
  } catch {
    return null;
  }
}
