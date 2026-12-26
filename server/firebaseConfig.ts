import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR =
  path.basename(__dirname) === 'server' && path.basename(path.dirname(__dirname)) === 'dist-server'
    ? path.resolve(__dirname, '..', '..')
    : path.resolve(__dirname, '..');

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId: string;
}

function readLocalFallbackFile(): Partial<FirebaseWebConfig> {
  const configPath = path.join(ROOT_DIR, 'firebase-applet-config.json');
  try {
    if (!fs.existsSync(configPath)) return {};
    const raw = fs.readFileSync(configPath, 'utf-8');
    return JSON.parse(raw) as Partial<FirebaseWebConfig>;
  } catch {
    return {};
  }
}

function readEnvJsonConfig(): Partial<FirebaseWebConfig> {
  const raw = process.env.FIREBASE_WEB_CONFIG_JSON?.trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Partial<FirebaseWebConfig>;
  } catch (err) {
    console.warn('[firebase-config] Failed to parse FIREBASE_WEB_CONFIG_JSON:', (err as Error).message);
    return {};
  }
}

function pick(...values: Array<string | undefined>): string | undefined {
  for (const val of values) {
    const trimmed = val?.trim();
    if (trimmed) return trimmed;
  }
  return undefined;
}

export function resolveFirebaseWebConfig(): FirebaseWebConfig | null {
  const fromJson = readEnvJsonConfig();
  const fromFile = readLocalFallbackFile();

  const apiKey = pick(
    process.env.FIREBASE_API_KEY,
    process.env.VITE_FIREBASE_API_KEY,
    fromJson.apiKey,
    fromFile.apiKey,
  );
  const authDomain = pick(
    process.env.FIREBASE_AUTH_DOMAIN,
    process.env.VITE_FIREBASE_AUTH_DOMAIN,
    fromJson.authDomain,
    fromFile.authDomain,
  );
  const projectId = pick(
    process.env.FIREBASE_PROJECT_ID,
    process.env.VITE_FIREBASE_PROJECT_ID,
    process.env.GOOGLE_CLOUD_PROJECT,
    fromJson.projectId,
    fromFile.projectId,
  );
  const appId = pick(
    process.env.FIREBASE_APP_ID,
    process.env.VITE_FIREBASE_APP_ID,
    fromJson.appId,
    fromFile.appId,
  );

  if (!apiKey || !authDomain || !projectId || !appId) {
    return null;
  }

  return {
    apiKey,
    authDomain,
    projectId,
    storageBucket: pick(
      process.env.FIREBASE_STORAGE_BUCKET,
      process.env.VITE_FIREBASE_STORAGE_BUCKET,
      fromJson.storageBucket,
      fromFile.storageBucket,
    ),
    messagingSenderId: pick(
      process.env.FIREBASE_MESSAGING_SENDER_ID,
      process.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
      fromJson.messagingSenderId,
      fromFile.messagingSenderId,
    ),
    appId,
  };
}

export function resolveFirebaseProjectId(): string | null {
  const fromJson = readEnvJsonConfig();
  const fromFile = readLocalFallbackFile();
  return (
    pick(
      process.env.FIREBASE_PROJECT_ID,
      process.env.VITE_FIREBASE_PROJECT_ID,
      process.env.GOOGLE_CLOUD_PROJECT,
      fromJson.projectId,
      fromFile.projectId,
    ) ?? null
  );
}
