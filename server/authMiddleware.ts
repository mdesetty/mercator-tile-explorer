import type express from 'express';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { resolveFirebaseProjectId } from './firebaseConfig.js';

function ensureAdminApp(): boolean {
  if (getApps().length > 0) return true;
  const projectId = resolveFirebaseProjectId();
  if (!projectId) {
    return false;
  }
  initializeApp({ projectId });
  return true;
}

export interface AuthenticatedRequest extends express.Request {
  user?: DecodedIdToken;
}

export async function requireAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction,
): Promise<void> {
  if (!ensureAdminApp()) {
    res.status(503).json({
      error: 'Authentication is not configured. Set FIREBASE_PROJECT_ID or FIREBASE_WEB_CONFIG_JSON.',
    });
    return;
  }

  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Missing bearer token' });
    return;
  }

  try {
    const decoded = await getAuth().verifyIdToken(token);
    (req as AuthenticatedRequest).user = decoded;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired session token' });
  }
}
