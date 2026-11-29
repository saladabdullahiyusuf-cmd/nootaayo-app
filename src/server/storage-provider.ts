import dotenv from 'dotenv';
if (!process.env.VERCEL) {
  dotenv.config({ override: true });
}
import fs from 'fs';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { resolveTenantFilePath } from './security.ts';

function getStorageEnv() {
  return {
    url: process.env.SUPABASE_URL?.trim() || '',
    serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '',
    bucketName: process.env.SUPABASE_STORAGE_BUCKET?.trim() || 'nootaayo-vault',
  };
}

let supabaseAdmin: SupabaseClient | null = null;
let bucketReadyPromise: Promise<void> | null = null;

export function isSupabaseStorageEnabled(): boolean {
  if (process.env.SQL_HOST && !process.env.VERCEL) {
    return false;
  }
  const { url, serviceKey } = getStorageEnv();
  return Boolean(url && serviceKey);
}

function getSupabaseAdmin(): SupabaseClient {
  if (!supabaseAdmin) {
    const { url, serviceKey } = getStorageEnv();
    supabaseAdmin = createClient(url, serviceKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }
  return supabaseAdmin;
}

async function ensurePrivateBucket(): Promise<void> {
  if (!isSupabaseStorageEnabled()) return;
  if (!bucketReadyPromise) {
    bucketReadyPromise = (async () => {
      const client = getSupabaseAdmin();
      const { data: buckets, error: listErr } = await client.storage.listBuckets();
      if (listErr) {
        throw new Error(`Supabase storage listBuckets failed: ${listErr.message}`);
      }
      const exists = buckets?.some((b) => b.name === getStorageEnv().bucketName);
      if (!exists) {
        const { error: createErr } = await client.storage.createBucket(getStorageEnv().bucketName, {
          public: false,
          fileSizeLimit: 52428800, // 50 MB
        });
        if (createErr && !/already exists/i.test(createErr.message)) {
          throw new Error(`Supabase createBucket failed: ${createErr.message}`);
        }
      }
    })().catch((err) => {
      bucketReadyPromise = null;
      throw err;
    });
  }
  return bucketReadyPromise;
}

function buildTenantObjectKey(tenantId: number, storageKey: string): string {
  const safeTenantId = Math.floor(Number(tenantId));
  if (!Number.isFinite(safeTenantId) || safeTenantId <= 0) {
    throw new Error('Invalid tenant ID for storage path.');
  }
  if (!storageKey || storageKey.includes('..') || storageKey.includes('/') || storageKey.includes('\\')) {
    throw new Error('Invalid storage object key.');
  }
  return `tenants/${safeTenantId}/${storageKey}`;
}

export async function uploadTenantObject(
  tenantId: number,
  storageKey: string,
  buffer: Buffer,
  contentType = 'application/octet-stream',
): Promise<void> {
  if (isSupabaseStorageEnabled()) {
    await ensurePrivateBucket();
    const client = getSupabaseAdmin();
    const objectKey = buildTenantObjectKey(tenantId, storageKey);
    const { error } = await client.storage.from(getStorageEnv().bucketName).upload(objectKey, buffer, {
      contentType,
      upsert: true,
    });
    if (error) {
      throw new Error(`Supabase storage upload failed: ${error.message}`);
    }
    return;
  }

  const destPath = resolveTenantFilePath(tenantId, storageKey);
  fs.writeFileSync(destPath, buffer);
}

export async function downloadTenantObjectBuffer(
  tenantId: number,
  storageKey: string,
): Promise<Buffer | null> {
  if (isSupabaseStorageEnabled()) {
    await ensurePrivateBucket();
    const client = getSupabaseAdmin();
    const objectKey = buildTenantObjectKey(tenantId, storageKey);
    const { data, error } = await client.storage.from(getStorageEnv().bucketName).download(objectKey);
    if (!error && data) {
      return Buffer.from(await data.arrayBuffer());
    }
  }

  // Fallback to legacy local disk path if object was stored prior to Supabase Storage activation
  const diskPath = resolveTenantFilePath(tenantId, storageKey);
  if (fs.existsSync(diskPath)) {
    const buf = fs.readFileSync(diskPath);
    // Lazily migrate legacy local file into Supabase Storage when accessed
    if (isSupabaseStorageEnabled()) {
      try {
        await uploadTenantObject(tenantId, storageKey, buf);
      } catch {
        // non-fatal lazy sync
      }
    }
    return buf;
  }

  return null;
}

export async function copyTenantObject(
  tenantId: number,
  srcStorageKey: string,
  destStorageKey: string,
  contentType = 'application/octet-stream',
): Promise<boolean> {
  if (isSupabaseStorageEnabled()) {
    const buf = await downloadTenantObjectBuffer(tenantId, srcStorageKey);
    if (!buf) return false;
    await uploadTenantObject(tenantId, destStorageKey, buf, contentType);
    return true;
  }

  const srcPath = resolveTenantFilePath(tenantId, srcStorageKey);
  if (!fs.existsSync(srcPath)) return false;
  const destPath = resolveTenantFilePath(tenantId, destStorageKey);
  fs.copyFileSync(srcPath, destPath);
  return true;
}

export async function deleteTenantObject(tenantId: number, storageKey: string): Promise<void> {
  if (isSupabaseStorageEnabled()) {
    try {
      await ensurePrivateBucket();
      const client = getSupabaseAdmin();
      const objectKey = buildTenantObjectKey(tenantId, storageKey);
      await client.storage.from(getStorageEnv().bucketName).remove([objectKey]);
    } catch (err) {
      console.error('Supabase storage delete error:', err);
    }
  }

  try {
    const diskPath = resolveTenantFilePath(tenantId, storageKey);
    if (fs.existsSync(diskPath)) {
      fs.unlinkSync(diskPath);
    }
  } catch {
    // ignore local cleanup error
  }
}
