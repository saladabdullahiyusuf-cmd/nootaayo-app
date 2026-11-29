import fs from 'fs';
import path from 'path';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

function getFirebaseProjectId(): string {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: string };
      if (parsed.projectId) return parsed.projectId;
    }
  } catch {
    // fallback below
  }
  return process.env.FIREBASE_PROJECT_ID || 'modular-mercury-fg33w';
}

if (!getApps().length) {
  initializeApp({
    projectId: getFirebaseProjectId(),
  });
}

export const adminAuth = getAuth();
