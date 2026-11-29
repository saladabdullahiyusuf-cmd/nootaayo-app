import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

// Global ephemeral fallback key per process if SESSION_SECRET is not provided in env
declare global {
  var _nootaayoSigningSecret: string | undefined;
}

export function getSigningSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  if (!global._nootaayoSigningSecret) {
    global._nootaayoSigningSecret = crypto.randomBytes(32).toString('hex');
  }
  return global._nootaayoSigningSecret;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string | null): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derived = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuf, derived);
}

export interface SessionPayload {
  profileId: number;
  role: string;
  tenantId: number | null;
  exp: number;
}

export function createSessionToken(payload: Omit<SessionPayload, 'exp'>, ttlSeconds = 86400): string {
  const fullPayload: SessionPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(`session:${encoded}`)
    .digest('base64url');
  return `nty.${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  if (!token || !token.startsWith('nty.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(`session:${encoded}`)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function createSignedStorageUrl(
  documentId: number,
  tenantId: number,
  disposition: 'inline' | 'attachment' = 'inline',
  ttlSeconds = 300,
): { url: string; expiresAt: number } {
  const expires = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = `${documentId}:${tenantId}:${disposition}:${expires}`;
  const token = crypto
    .createHmac('sha256', getSigningSecret())
    .update(`storage:${payload}`)
    .digest('base64url');
  const url = `/api/storage/signed/${documentId}?tenantId=${tenantId}&disposition=${disposition}&expires=${expires}&token=${token}`;
  return { url, expiresAt: expires * 1000 };
}

export function verifySignedStorageToken(
  token: string,
  documentId: number,
  tenantId: number,
  disposition: string,
  expires: number,
): boolean {
  if (!token || !expires || expires < Math.floor(Date.now() / 1000)) {
    return false;
  }
  if (disposition !== 'inline' && disposition !== 'attachment') {
    return false;
  }
  const payload = `${documentId}:${tenantId}:${disposition}:${expires}`;
  const expected = crypto
    .createHmac('sha256', getSigningSecret())
    .update(`storage:${payload}`)
    .digest('base64url');
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export const PRIVATE_STORAGE_ROOT = process.env.VERCEL
  ? path.resolve('/tmp', 'private_storage', 'tenants')
  : path.resolve(process.cwd(), 'private_storage', 'tenants');

export function ensureTenantStorageDir(tenantId: number): string {
  const safeTenantId = Math.floor(Number(tenantId));
  if (!Number.isFinite(safeTenantId) || safeTenantId <= 0) {
    throw new Error('Invalid tenant ID');
  }
  const dir = path.resolve(PRIVATE_STORAGE_ROOT, String(safeTenantId));
  if (!dir.startsWith(PRIVATE_STORAGE_ROOT + path.sep)) {
    throw new Error('Invalid storage path');
  }
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function resolveTenantFilePath(tenantId: number, storageKey: string): string {
  const tenantDir = ensureTenantStorageDir(tenantId);
  const cleanKey = path.basename(storageKey);
  const resolved = path.resolve(tenantDir, cleanKey);
  if (!resolved.startsWith(tenantDir + path.sep)) {
    throw new Error('Path traversal rejected');
  }
  return resolved;
}

export const ALLOWED_EXTENSIONS = new Set([
  'pdf',
  'docx',
  'doc',
  'jpg',
  'jpeg',
  'png',
  'webp',
  'xlsx',
  'xls',
  'csv',
  'txt',
]);

export const MAX_SINGLE_FILE_BYTES = 50 * 1024 * 1024; // 50 MB per file

export function sanitizeFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
}

export function generateRandomToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}
