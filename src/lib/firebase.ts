import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  type Auth,
  type User,
} from 'firebase/auth';
import type { CloudUser } from '../types';

export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId: string;
}

const TOKEN_STORAGE_KEY = 'inote_gdrive_access_token';
const TOKEN_EXP_KEY = 'inote_gdrive_token_exp';

const appCache = new Map<string, FirebaseApp>();
const authCache = new Map<string, Auth>();

export function resolveFirebaseConfig(override?: FirebaseWebConfig): FirebaseWebConfig | null {
  if (override?.apiKey && override?.authDomain && override?.projectId && override?.appId) {
    return override;
  }
  const env = import.meta.env;
  if (env.VITE_FIREBASE_API_KEY && env.VITE_FIREBASE_AUTH_DOMAIN && env.VITE_FIREBASE_PROJECT_ID && env.VITE_FIREBASE_APP_ID) {
    return {
      apiKey: env.VITE_FIREBASE_API_KEY,
      authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
      projectId: env.VITE_FIREBASE_PROJECT_ID,
      storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
      messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
      appId: env.VITE_FIREBASE_APP_ID,
    };
  }
  return null;
}

/**
 * Use named Firebase app instances keyed by config so runtime config changes
 * never race with an unawaited deleteApp().
 */
export function getFirebaseAuth(override?: FirebaseWebConfig): Auth | null {
  const cfg = resolveFirebaseConfig(override);
  if (!cfg) return null;

  const key = `inote_${cfg.projectId}_${cfg.apiKey.slice(-8)}`;
  const cachedAuth = authCache.get(key);
  if (cachedAuth) return cachedAuth;

  let app = appCache.get(key) ?? getApps().find((a) => a.name === key);
  if (!app) {
    app = initializeApp(cfg, key);
  }
  appCache.set(key, app);
  const auth = getAuth(app);
  authCache.set(key, auth);
  return auth;
}

export function saveAccessToken(token: string, expiresInSec = 3500) {
  sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
  sessionStorage.setItem(TOKEN_EXP_KEY, String(Date.now() + expiresInSec * 1000));
}

export function getCachedAccessToken(): string | null {
  const token = sessionStorage.getItem(TOKEN_STORAGE_KEY);
  const exp = Number(sessionStorage.getItem(TOKEN_EXP_KEY) || '0');
  if (!token || Date.now() > exp - 60_000) return null;
  return token;
}

export function clearAccessToken() {
  sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  sessionStorage.removeItem(TOKEN_EXP_KEY);
}

export async function signInWithFirebaseGoogle(override?: FirebaseWebConfig): Promise<{
  user: CloudUser;
  accessToken: string;
}> {
  const auth = getFirebaseAuth(override);
  if (!auth) {
    throw new Error('Firebase Web App config is missing. Add VITE_FIREBASE_* env variables or paste your Firebase config in Settings.');
  }
  const provider = new GoogleAuthProvider();
  provider.addScope(DRIVE_FILE_SCOPE);
  provider.setCustomParameters({ prompt: 'select_account' });

  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken;
  if (!accessToken) {
    throw new Error('Google Sign-In succeeded but no Drive access token was returned. Ensure Google Drive API is enabled for this project.');
  }
  saveAccessToken(accessToken);

  return {
    user: mapFirebaseUser(result.user),
    accessToken,
  };
}

export function mapFirebaseUser(u: User): CloudUser {
  return {
    uid: u.uid,
    email: u.email || '',
    displayName: u.displayName || u.email || 'Google User',
    photoURL: u.photoURL || undefined,
    provider: 'firebase',
  };
}

export function listenToFirebaseAuth(
  override: FirebaseWebConfig | undefined,
  callback: (user: CloudUser | null) => void
): () => void {
  const auth = getFirebaseAuth(override);
  if (!auth) return () => {};
  return onAuthStateChanged(auth, (u) => {
    callback(u ? mapFirebaseUser(u) : null);
  });
}

export async function signOutFirebase(override?: FirebaseWebConfig) {
  clearAccessToken();
  const auth = getFirebaseAuth(override);
  if (auth) await signOut(auth);
}
