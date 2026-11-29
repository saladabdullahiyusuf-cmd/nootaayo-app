import type { NextFunction, Request, Response } from 'express';
import { desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { profiles, subscriptions, tenants } from '../db/schema.ts';
import {
  clearSessionCookie,
  parseCookies,
  SESSION_COOKIE_NAME,
  verifyCookieMutationCsrf,
  verifySessionToken,
} from './security.ts';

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
  let token = '';
  let usedCookieAuth = false;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice('Bearer '.length).trim();
  } else {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies[SESSION_COOKIE_NAME]) {
      token = cookies[SESSION_COOKIE_NAME];
      usedCookieAuth = true;
    }
  }

  if (!token) {
    return res.status(401).json({ error: 'Authentication required.' });
  }

  if (usedCookieAuth && !verifyCookieMutationCsrf(req)) {
    return res.status(403).json({ error: 'Cross-site request rejected.' });
  }

  try {
    if (!token.startsWith('nty.')) {
      if (usedCookieAuth) clearSessionCookie(res, req);
      return res.status(401).json({
        error: 'Invalid or expired session token. Please sign in again.',
        code: 'SESSION_EXPIRED',
      });
    }

    const payload = verifySessionToken(token);
    if (!payload) {
      if (usedCookieAuth) clearSessionCookie(res, req);
      return res.status(401).json({
        error: 'Session expired or timed out. Please sign in again.',
        code: 'SESSION_EXPIRED',
      });
    }

    const [profile] = await db
      .select()
      .from(profiles)
      .where(eq(profiles.id, payload.profileId))
      .limit(1);

    if (!profile) {
      if (usedCookieAuth) clearSessionCookie(res, req);
      return res.status(401).json({ error: 'Account profile not found.' });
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
