import type { NextFunction, Request, Response } from 'express';
import { desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { profiles, subscriptions, tenants } from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import { verifySessionToken } from './security.ts';

export interface AuthContext {
  profile: typeof profiles.$inferSelect;
  tenant: typeof tenants.$inferSelect | null;
  subscription: typeof subscriptions.$inferSelect | null;
  isWriteBlocked: boolean;
  blockReason: string | null;
}

export interface AuthedRequest extends Request {
  auth?: AuthContext;
}

export const PLATFORM_OWNER_EMAIL = 'saladabdullahiyusuf@gmail.com';

async function loadTenantAndPolicy(tenantId: number | null) {
  if (!tenantId) {
    return {
      tenant: null,
      subscription: null,
      isWriteBlocked: false,
      blockReason: null,
    };
  }

  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  if (!tenant) {
    return {
      tenant: null,
      subscription: null,
      isWriteBlocked: true,
      blockReason: 'Tenant workspace not found.',
    };
  }

  const [latestSub] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.tenantId, tenant.id))
    .orderBy(desc(subscriptions.createdAt))
    .limit(1);

  let isWriteBlocked = false;
  let blockReason: string | null = null;

  const now = new Date();
  const isExpiredByDate = latestSub ? new Date(latestSub.expirationDate) < now : false;

  if (tenant.accountStatus === 'blocked') {
    isWriteBlocked = true;
    blockReason = 'Your office account has been blocked by the platform administrator.';
  } else if (tenant.accountStatus === 'suspended') {
    isWriteBlocked = true;
    blockReason = 'Your office account is currently suspended pending billing review.';
  } else if (!latestSub) {
    isWriteBlocked = true;
    blockReason = 'No active subscription plan assigned to this office.';
  } else if (latestSub.status === 'overdue') {
    isWriteBlocked = true;
    blockReason = 'Payment overdue: New uploads and document registrations are paused until payment is confirmed.';
  } else if (latestSub.status === 'expired' || isExpiredByDate) {
    isWriteBlocked = true;
    blockReason = 'Subscription expired: Existing documents remain preserved, but new uploads require renewal.';
  } else if (latestSub.status === 'suspended' || latestSub.status === 'cancelled') {
    isWriteBlocked = true;
    blockReason = 'Subscription is inactive. Please contact NOOTAAYO administration to renew.';
  }

  return {
    tenant,
    subscription: latestSub ?? null,
    isWriteBlocked,
    blockReason,
  };
}

export async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required.' });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return res.status(401).json({ error: 'Missing bearer token.' });
  }

  try {
    // 1. Check custom signed session token (nty.*)
    if (token.startsWith('nty.')) {
      const payload = verifySessionToken(token);
      if (!payload) {
        return res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
      }

      const [profile] = await db
        .select()
        .from(profiles)
        .where(eq(profiles.id, payload.profileId))
        .limit(1);

      if (!profile) {
        return res.status(401).json({ error: 'Account profile not found.' });
      }

      const policy = await loadTenantAndPolicy(profile.tenantId);
      req.auth = {
        profile,
        ...policy,
      };
      return next();
    }

    // 2. Otherwise verify Firebase ID Token
    const decoded = await adminAuth.verifyIdToken(token);
    const email = (decoded.email || '').toLowerCase();

    let [profile] = await db.select().from(profiles).where(eq(profiles.uid, decoded.uid)).limit(1);

    if (!profile && email) {
      const [byEmail] = await db.select().from(profiles).where(eq(profiles.email, email)).limit(1);
      if (byEmail) {
        const [updated] = await db
          .update(profiles)
          .set({
            uid: decoded.uid,
            avatarUrl: decoded.picture || byEmail.avatarUrl,
            lastLoginAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(profiles.id, byEmail.id))
          .returning();
        profile = updated;
      }
    }

    // Auto-provision platform owner if matching PLATFORM_OWNER_EMAIL or if no super_admin exists
    if (!profile && email) {
      const existingAdmins = await db
        .select({ id: profiles.id })
        .from(profiles)
        .where(eq(profiles.role, 'super_admin'))
        .limit(1);

      if (email === PLATFORM_OWNER_EMAIL.toLowerCase() || existingAdmins.length === 0) {
        const [created] = await db
          .insert(profiles)
          .values({
            uid: decoded.uid,
            email,
            fullName: decoded.name || 'Platform Administrator',
            role: 'super_admin',
            avatarUrl: decoded.picture || null,
            lastLoginAt: new Date(),
          })
          .onConflictDoUpdate({
            target: profiles.email,
            set: {
              uid: decoded.uid,
              lastLoginAt: new Date(),
              updatedAt: new Date(),
            },
          })
          .returning();
        profile = created;
      }
    }

    if (!profile) {
      return res.status(403).json({
        error: 'No NOOTAAYO office account is linked to this Google email. Please sign in with your office credentials or ask your administrator to invite this email.',
      });
    }

    const policy = await loadTenantAndPolicy(profile.tenantId);
    req.auth = {
      profile,
      ...policy,
    };
    return next();
  } catch (err) {
    console.error('Auth verification error:', err);
    return res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }
}

export function requireSuperAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.auth || req.auth.profile.role !== 'super_admin') {
    return res.status(403).json({ error: 'Forbidden: Super Admin privileges required.' });
  }
  return next();
}

export function requireTenantUser(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.auth || !req.auth.profile.tenantId || !req.auth.tenant) {
    return res.status(403).json({ error: 'Forbidden: Customer office workspace required.' });
  }
  return next();
}

export function requireTenantWriteAccess(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.auth || !req.auth.tenant) {
    return res.status(403).json({ error: 'Forbidden: Customer office workspace required.' });
  }
  if (req.auth.isWriteBlocked) {
    return res.status(403).json({
      error: req.auth.blockReason || 'Account uploads are currently restricted due to billing status.',
      code: 'ACCOUNT_WRITE_RESTRICTED',
    });
  }
  return next();
}
