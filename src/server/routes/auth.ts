import { Router, type Request, type Response } from 'express';
import { and, eq, or } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { auditLogs, notifications, profiles, storageUsage, tenants } from '../../db/schema.ts';
import { type AuthedRequest, PLATFORM_OWNER_EMAIL, requireAuth } from '../auth-middleware.ts';
import {
  clearSessionCookie,
  createSessionToken,
  generateRandomToken,
  getSessionTtlSeconds,
  hashPassword,
  MAX_ACTIVE_TIMEOUT_SECONDS,
  MIN_ACTIVE_TIMEOUT_SECONDS,
  normalizeSessionTimeoutSeconds,
  setSessionCookie,
  verifyPassword,
} from '../security.ts';
import { normalizeHiddenMenus } from '../../lib/customerMenus.ts';

const router = Router();

function sanitizeTenant(t: typeof tenants.$inferSelect | null) {
  if (!t) return null;
  return {
    ...t,
    hiddenMenus: normalizeHiddenMenus(t.hiddenMenus),
  };
}

function sanitizeProfile(p: typeof profiles.$inferSelect) {
  return {
    id: p.id,
    uid: p.uid,
    tenantId: p.tenantId,
    email: p.email,
    username: p.username,
    fullName: p.fullName,
    phone: p.phone,
    role: p.role,
    avatarUrl: p.avatarUrl,
    language: p.language,
    sessionTimeoutSeconds: p.sessionTimeoutSeconds ?? 1800,
    lastLoginAt: p.lastLoginAt,
    createdAt: p.createdAt,
  };
}

function issueSessionForProfile(
  req: Request,
  res: Response,
  profile: typeof profiles.$inferSelect,
) {
  const ttlSeconds = getSessionTtlSeconds(profile.sessionTimeoutSeconds);
  const token = createSessionToken(
    {
      profileId: profile.id,
      role: profile.role,
      tenantId: profile.tenantId,
    },
    ttlSeconds,
  );
  setSessionCookie(res, req, token, ttlSeconds);
  return {
    token,
    ttlSeconds,
    expiresAt: Date.now() + ttlSeconds * 1000,
  };
}

// Public bootstrap check so login screen knows if first-run admin password claim is available
router.get('/bootstrap-status', async (_req, res) => {
  try {
    const [admin] = await db
      .select({
        id: profiles.id,
        email: profiles.email,
        passwordHash: profiles.passwordHash,
      })
      .from(profiles)
      .where(eq(profiles.role, 'super_admin'))
      .limit(1);

    const isDev = process.env.NODE_ENV !== 'production';
    let demoOffices: Array<{ officeName: string; username: string; email: string; status: string }> = [];
    if (isDev) {
      const list = await db
        .select({
          officeName: tenants.officeName,
          username: tenants.username,
          email: tenants.email,
          status: tenants.accountStatus,
        })
        .from(tenants)
        .limit(5);
      demoOffices = list;
    }

    res.json({
      hasClaimedAdminPassword: Boolean(admin?.passwordHash),
      ownerEmailHint: PLATFORM_OWNER_EMAIL,
      isDev,
      demoOffices,
    });
  } catch (err) {
    console.error('Bootstrap status error:', err);
    res.status(500).json({ error: 'Unable to check authentication status.' });
  }
});

// First-run atomic Super Admin password claim (locks itself once claimed)
router.post('/claim-admin', async (req, res) => {
  try {
    const { password, fullName } = req.body as { password?: string; fullName?: string };
    if (!password || typeof password !== 'string' || password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    }

    const [admin] = await db
      .select()
      .from(profiles)
      .where(eq(profiles.role, 'super_admin'))
      .limit(1);

    if (admin && admin.passwordHash) {
      return res.status(409).json({
        error: 'Super Admin password has already been claimed. Please sign in normally.',
      });
    }

    const hashed = hashPassword(password);
    let updatedAdmin: typeof profiles.$inferSelect;

    if (admin) {
      const [u] = await db
        .update(profiles)
        .set({
          passwordHash: hashed,
          fullName: fullName?.trim() || admin.fullName,
          lastLoginAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(profiles.id, admin.id))
        .returning();
      updatedAdmin = u;
    } else {
      const [created] = await db
        .insert(profiles)
        .values({
          email: PLATFORM_OWNER_EMAIL,
          username: 'superadmin',
          fullName: fullName?.trim() || 'NOOTAAYO Platform Owner',
          passwordHash: hashed,
          role: 'super_admin',
          lastLoginAt: new Date(),
        })
        .returning();
      updatedAdmin = created;
    }

    const { token, expiresAt } = issueSessionForProfile(req, res, updatedAdmin);

    await db.insert(auditLogs).values({
      actorProfileId: updatedAdmin.id,
      actorName: updatedAdmin.fullName,
      actorRole: updatedAdmin.role,
      action: 'ADMIN_PASSWORD_CLAIMED',
      targetType: 'profile',
      targetId: String(updatedAdmin.id),
      ipAddress: req.ip || '',
    });

    res.json({
      token,
      expiresAt,
      profile: sanitizeProfile(updatedAdmin),
      tenant: null,
    });
  } catch (err) {
    console.error('Claim admin error:', err);
    res.status(500).json({ error: 'Failed to claim Super Admin account.' });
  }
});

// Username or Email + Password login (for both Super Admin & Customer Offices)
router.post('/login', async (req, res) => {
  try {
    const { identifier, password } = req.body as { identifier?: string; password?: string };
    if (!identifier || !password) {
      return res.status(400).json({ error: 'Email or username and password are required.' });
    }

    const cleanId = identifier.trim().toLowerCase();
    let [profile] = await db
      .select()
      .from(profiles)
      .where(or(eq(profiles.email, cleanId), eq(profiles.username, cleanId)))
      .limit(1);

    if (!profile) {
      const strippedUsername = cleanId.replace(/[^a-z0-9_.-]/g, '');
      const underscoredUsername = cleanId.replace(/[^a-z0-9_.-]/g, '_');
      const candidates = Array.from(
        new Set([strippedUsername, underscoredUsername].filter((v) => v && v !== cleanId)),
      );
      if (candidates.length > 0) {
        const [fallbackProfile] = await db
          .select()
          .from(profiles)
          .where(
            candidates.length === 1
              ? eq(profiles.username, candidates[0])
              : or(eq(profiles.username, candidates[0]), eq(profiles.username, candidates[1])),
          )
          .limit(1);
        profile = fallbackProfile;
      }
    }

    if (!profile || !verifyPassword(password, profile.passwordHash)) {
      return res.status(401).json({ error: 'Invalid credentials. Please verify your email/username and password.' });
    }

    await db
      .update(profiles)
      .set({ lastLoginAt: new Date(), updatedAt: new Date() })
      .where(eq(profiles.id, profile.id));

    let tenant = null;
    if (profile.tenantId) {
      const [t] = await db.select().from(tenants).where(eq(tenants.id, profile.tenantId)).limit(1);
      tenant = t ?? null;
    }

    const { token, expiresAt } = issueSessionForProfile(req, res, profile);

    await db.insert(auditLogs).values({
      tenantId: profile.tenantId,
      actorProfileId: profile.id,
      actorName: profile.fullName,
      actorRole: profile.role,
      action: 'USER_LOGIN',
      targetType: 'profile',
      targetId: String(profile.id),
      ipAddress: req.ip || '',
    });

    res.json({
      token,
      expiresAt,
      profile: sanitizeProfile(profile),
      tenant: sanitizeTenant(tenant),
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({
      error: 'Unable to complete sign-in. Please try again.',
      detail: err instanceof Error ? err.message : String(err),
    });
  }
});

// Validate invitation token
router.get('/invite/:token', async (req, res) => {
  try {
    const { token } = req.params;
    const [profile] = await db
      .select()
      .from(profiles)
      .where(eq(profiles.inviteToken, token))
      .limit(1);

    if (!profile || !profile.inviteExpiresAt || new Date(profile.inviteExpiresAt) < new Date()) {
      return res.status(404).json({ error: 'Invitation link is invalid or has expired.' });
    }

    let officeName = '';
    if (profile.tenantId) {
      const [t] = await db.select().from(tenants).where(eq(tenants.id, profile.tenantId)).limit(1);
      officeName = t?.officeName || '';
    }

    res.json({
      email: profile.email,
      username: profile.username,
      fullName: profile.fullName,
      officeName,
    });
  } catch (err) {
    console.error('Validate invite error:', err);
    res.status(500).json({ error: 'Failed to validate invitation.' });
  }
});

// Accept invitation & set password
router.post('/accept-invite', async (req, res) => {
  try {
    const { token, password, fullName } = req.body as {
      token?: string;
      password?: string;
      fullName?: string;
    };

    if (!token || !password || password.length < 8) {
      return res.status(400).json({ error: 'Valid invitation token and password (8+ chars) required.' });
    }

    const [profile] = await db
      .select()
      .from(profiles)
      .where(eq(profiles.inviteToken, token))
      .limit(1);

    if (!profile || !profile.inviteExpiresAt || new Date(profile.inviteExpiresAt) < new Date()) {
      return res.status(400).json({ error: 'Invitation link is invalid or expired.' });
    }

    const [updated] = await db
      .update(profiles)
      .set({
        passwordHash: hashPassword(password),
        fullName: fullName?.trim() || profile.fullName,
        inviteToken: null,
        inviteExpiresAt: null,
        lastLoginAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(profiles.id, profile.id))
      .returning();

    const { token: sessionToken, expiresAt } = issueSessionForProfile(req, res, updated);

    await db.insert(auditLogs).values({
      tenantId: updated.tenantId,
      actorProfileId: updated.id,
      actorName: updated.fullName,
      actorRole: updated.role,
      action: 'INVITATION_ACCEPTED',
      targetType: 'profile',
      targetId: String(updated.id),
      ipAddress: req.ip || '',
    });

    res.json({
      token: sessionToken,
      expiresAt,
      profile: sanitizeProfile(updated),
    });
  } catch (err) {
    console.error('Accept invite error:', err);
    res.status(500).json({ error: 'Failed to accept invitation.' });
  }
});

// Request password reset token (generates secure reset token; in dev or admin-assisted environments returns confirmation)
router.post('/request-reset', async (req, res) => {
  try {
    const { email } = req.body as { email?: string };
    if (!email) {
      return res.status(400).json({ error: 'Email address is required.' });
    }

    const cleanEmail = email.trim().toLowerCase();
    const [profile] = await db
      .select()
      .from(profiles)
      .where(eq(profiles.email, cleanEmail))
      .limit(1);

    if (!profile) {
      // Do not reveal account existence
      return res.json({
        message: 'If an office account matches that email, password reset instructions have been issued.',
      });
    }

    const resetToken = generateRandomToken();
    const expires = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    await db
      .update(profiles)
      .set({ resetToken, resetExpiresAt: expires, updatedAt: new Date() })
      .where(eq(profiles.id, profile.id));

    await db.insert(auditLogs).values({
      tenantId: profile.tenantId,
      actorProfileId: profile.id,
      actorName: profile.fullName,
      actorRole: profile.role,
      action: 'PASSWORD_RESET_REQUESTED',
      targetType: 'profile',
      targetId: String(profile.id),
      ipAddress: req.ip || '',
    });

    res.json({
      message: 'If an office account matches that email, password reset instructions have been issued.',
      // Expose token only in local dev for testing password reset without SMTP
      devResetToken: process.env.NODE_ENV !== 'production' ? resetToken : undefined,
    });
  } catch (err) {
    console.error('Request reset error:', err);
    res.status(500).json({ error: 'Unable to process password reset request.' });
  }
});

router.post('/reset-password', async (req, res) => {
  try {
    const { token, newPassword } = req.body as { token?: string; newPassword?: string };
    if (!token || !newPassword || newPassword.length < 8) {
      return res.status(400).json({ error: 'Valid reset token and new password (8+ chars) required.' });
    }

    const [profile] = await db
      .select()
      .from(profiles)
      .where(eq(profiles.resetToken, token))
      .limit(1);

    if (!profile || !profile.resetExpiresAt || new Date(profile.resetExpiresAt) < new Date()) {
      return res.status(400).json({ error: 'Password reset token is invalid or expired.' });
    }

    await db
      .update(profiles)
      .set({
        passwordHash: hashPassword(newPassword),
        resetToken: null,
        resetExpiresAt: null,
        updatedAt: new Date(),
      })
      .where(eq(profiles.id, profile.id));

    res.json({ message: 'Password updated successfully. You may now sign in.' });
  } catch (err) {
    console.error('Reset password error:', err);
    res.status(500).json({ error: 'Failed to reset password.' });
  }
});

// Get current authenticated session details (also refreshes sliding session cookie)
router.get('/me', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const { profile, tenant, subscription, isWriteBlocked, blockReason } = req.auth!;
    const { expiresAt } = issueSessionForProfile(req, res, profile);

    let usage = null;
    let unreadNotifications = 0;

    if (tenant) {
      const [u] = await db
        .select()
        .from(storageUsage)
        .where(eq(storageUsage.tenantId, tenant.id))
        .limit(1);
      usage = u ?? { usedBytes: 0, documentCount: 0 };

      const unreadList = await db
        .select({ id: notifications.id })
        .from(notifications)
        .where(and(eq(notifications.tenantId, tenant.id), eq(notifications.isRead, false)));
      unreadNotifications = unreadList.length;
    }

    res.json({
      profile: sanitizeProfile(profile),
      tenant: sanitizeTenant(tenant),
      subscription,
      storageUsage: usage,
      isWriteBlocked,
      blockReason,
      unreadNotifications,
      expiresAt,
    });
  } catch (err) {
    console.error('Get /me error:', err);
    res.status(500).json({ error: 'Failed to load account context.' });
  }
});

// Sliding activity heartbeat to keep session alive while user is active
router.post('/heartbeat', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const { profile } = req.auth!;
    const { token, expiresAt } = issueSessionForProfile(req, res, profile);
    res.json({
      ok: true,
      token,
      expiresAt,
      sessionTimeoutSeconds: profile.sessionTimeoutSeconds ?? 1800,
    });
  } catch (err) {
    console.error('Heartbeat error:', err);
    res.status(500).json({ error: 'Failed to refresh session.' });
  }
});

// Allow any authenticated user (Super Admin, Office Owner, or Staff) to set their own custom timeout (seconds & minutes)
router.patch('/timeout', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const { profile } = req.auth!;
    const body = req.body as {
      sessionTimeoutSeconds?: unknown;
      minutes?: unknown;
      seconds?: unknown;
    };

    let candidate: unknown = body.sessionTimeoutSeconds;
    if (candidate === undefined && (body.minutes !== undefined || body.seconds !== undefined)) {
      const mins = Number(body.minutes ?? 0);
      const secs = Number(body.seconds ?? 0);
      if (
        !Number.isFinite(mins) ||
        !Number.isFinite(secs) ||
        !Number.isInteger(mins) ||
        !Number.isInteger(secs) ||
        mins < 0 ||
        secs < 0
      ) {
        return res.status(400).json({ error: 'Minutes and seconds must be non-negative whole numbers.' });
      }
      candidate = mins * 60 + secs;
    }

    const normalized = normalizeSessionTimeoutSeconds(candidate);
    if (normalized === null) {
      return res.status(400).json({
        error: `Session timeout must be 0 (stay signed in) or between ${MIN_ACTIVE_TIMEOUT_SECONDS} seconds and ${MAX_ACTIVE_TIMEOUT_SECONDS / 60} minutes.`,
      });
    }

    const [updated] = await db
      .update(profiles)
      .set({
        sessionTimeoutSeconds: normalized,
        updatedAt: new Date(),
      })
      .where(eq(profiles.id, profile.id))
      .returning();

    const { token, expiresAt } = issueSessionForProfile(req, res, updated);

    await db.insert(auditLogs).values({
      tenantId: updated.tenantId,
      actorProfileId: updated.id,
      actorName: updated.fullName,
      actorRole: updated.role,
      action: 'SESSION_TIMEOUT_UPDATED',
      targetType: 'profile',
      targetId: String(updated.id),
      metadata: { sessionTimeoutSeconds: normalized },
      ipAddress: req.ip || '',
    });

    res.json({
      profile: sanitizeProfile(updated),
      token,
      expiresAt,
    });
  } catch (err) {
    console.error('Update session timeout error:', err);
    res.status(500).json({ error: 'Failed to update session timeout.' });
  }
});

// Clear HttpOnly session cookie on explicit sign-out or idle timeout
router.post('/logout', (req, res) => {
  clearSessionCookie(res, req);
  res.json({ ok: true });
});

// Update profile settings & language (en | so | ar)
router.patch('/profile', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const { profile } = req.auth!;
    const { fullName, phone, language, officeName, officeAddress } = req.body as {
      fullName?: string;
      phone?: string;
      language?: string;
      officeName?: string;
      officeAddress?: string;
    };

    const allowedLangs = ['en', 'so', 'ar'];
    const nextLang = language && allowedLangs.includes(language) ? language : profile.language;

    const [updatedProfile] = await db
      .update(profiles)
      .set({
        fullName: fullName?.trim() || profile.fullName,
        phone: phone !== undefined ? phone.trim() : profile.phone,
        language: nextLang,
        updatedAt: new Date(),
      })
      .where(eq(profiles.id, profile.id))
      .returning();

    let updatedTenant = req.auth!.tenant;
    if (profile.tenantId && (officeName || officeAddress !== undefined)) {
      const [t] = await db
        .update(tenants)
        .set({
          officeName: officeName?.trim() || req.auth!.tenant!.officeName,
          officeAddress:
            officeAddress !== undefined ? officeAddress.trim() : req.auth!.tenant!.officeAddress,
          ownerName: fullName?.trim() || req.auth!.tenant!.ownerName,
          phone: phone !== undefined ? phone.trim() : req.auth!.tenant!.phone,
          updatedAt: new Date(),
        })
        .where(eq(tenants.id, profile.tenantId))
        .returning();
      updatedTenant = t;
    }

    res.json({
      profile: sanitizeProfile(updatedProfile),
      tenant: sanitizeTenant(updatedTenant),
    });
  } catch (err) {
    console.error('Update profile error:', err);
    res.status(500).json({ error: 'Failed to update profile settings.' });
  }
});

// Change password while signed in
router.post('/change-password', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const { profile } = req.auth!;
    const { currentPassword, newPassword, confirmPassword } = req.body as {
      currentPassword?: unknown;
      newPassword?: unknown;
      confirmPassword?: unknown;
    };

    if (typeof newPassword !== 'string' || newPassword.length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters.' });
    }

    if (confirmPassword !== undefined) {
      if (typeof confirmPassword !== 'string' || newPassword !== confirmPassword) {
        return res.status(400).json({ error: 'New password and confirmation do not match.' });
      }
    }

    if (profile.passwordHash) {
      if (
        typeof currentPassword !== 'string' ||
        !currentPassword ||
        !verifyPassword(currentPassword, profile.passwordHash)
      ) {
        return res.status(400).json({ error: 'Current password is incorrect.' });
      }
    }

    const [updatedProfile] = await db
      .update(profiles)
      .set({
        passwordHash: hashPassword(newPassword),
        inviteToken: null,
        inviteExpiresAt: null,
        resetToken: null,
        resetExpiresAt: null,
        updatedAt: new Date(),
      })
      .where(eq(profiles.id, profile.id))
      .returning();

    if (updatedProfile) {
      issueSessionForProfile(req, res, updatedProfile);
    }

    await db.insert(auditLogs).values({
      tenantId: profile.tenantId,
      actorProfileId: profile.id,
      actorName: profile.fullName,
      actorRole: profile.role,
      action: 'PASSWORD_CHANGED',
      targetType: 'profile',
      targetId: String(profile.id),
      ipAddress: req.ip || '',
    });

    res.json({ message: 'Password updated successfully.' });
  } catch (err) {
    console.error('Change password error:', err);
    res.status(500).json({ error: 'Failed to change password.' });
  }
});

export default router;
