import fs from 'fs';
import { Router } from 'express';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  auditLogs,
  categories,
  documents,
  folders,
  notifications,
  payments,
  profiles,
  storageUsage,
  subscriptionPlans,
  subscriptions,
  tenants,
  userRoles,
} from '../../db/schema.ts';
import { provisionDefaultCategories } from '../../db/seed.ts';
import { AuthedRequest, requireAuth, requireSuperAdmin } from '../auth-middleware.ts';
import {
  createSignedStorageUrl,
  ensureTenantStorageDir,
  generateRandomToken,
  hashPassword,
} from '../security.ts';
import { computeTenantStorageTrends } from '../storage-trends.ts';
import { ALL_CUSTOMER_MENU_IDS, normalizeHiddenMenus } from '../../lib/customerMenus.ts';

const router = Router();

router.use(requireAuth, requireSuperAdmin);

// Overview KPIs, real-time analytics series (user growth & monthly revenue), recent feeds
router.get('/overview', async (_req: AuthedRequest, res) => {
  try {
    const allTenants = await db.select().from(tenants).orderBy(desc(tenants.createdAt));
    const allSubs = await db.select().from(subscriptions).orderBy(desc(subscriptions.createdAt));
    const allPayments = await db.select().from(payments).orderBy(desc(payments.paidAt));
    const allUsage = await db.select().from(storageUsage);

    const latestSubByTenant = new Map<number, typeof subscriptions.$inferSelect>();
    for (const s of allSubs) {
      if (!latestSubByTenant.has(s.tenantId)) {
        latestSubByTenant.set(s.tenantId, s);
      }
    }

    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfYear = new Date(now.getFullYear(), 0, 1);

    let activeCustomers = 0;
    let suspendedCustomers = 0;
    let blockedCustomers = 0;
    let expiredSubscriptions = 0;
    let overduePaymentsCount = 0;
    let totalCapacityBytes = 0;

    for (const t of allTenants) {
      totalCapacityBytes += Number(t.storageLimitBytes || 0);
      if (t.accountStatus === 'active') activeCustomers++;
      else if (t.accountStatus === 'suspended') suspendedCustomers++;
      else if (t.accountStatus === 'blocked') blockedCustomers++;

      const sub = latestSubByTenant.get(t.id);
      if (sub) {
        if (sub.status === 'expired' || new Date(sub.expirationDate) < now) {
          expiredSubscriptions++;
        }
        if (sub.status === 'overdue') {
          overduePaymentsCount++;
        }
      }
    }

    const overdueInvoices = allPayments.filter((p) => p.status === 'overdue').length;
    if (overdueInvoices > overduePaymentsCount) {
      overduePaymentsCount = overdueInvoices;
    }

    let totalUsedBytes = 0;
    let totalDocuments = 0;
    for (const u of allUsage) {
      totalUsedBytes += Number(u.usedBytes || 0);
      totalDocuments += Number(u.documentCount || 0);
    }

    const usageMap = new Map(allUsage.map((u) => [u.tenantId, u]));
    const tenantStorage = allTenants
      .map((t) => {
        const u = usageMap.get(t.id);
        const usedBytes = Number(u?.usedBytes || 0);
        const storageLimitBytes = Number(t.storageLimitBytes || 0);
        const remainingBytes = Math.max(0, storageLimitBytes - usedBytes);
        const documentCount = Number(u?.documentCount || 0);
        return {
          tenantId: t.id,
          officeName: t.officeName,
          ownerName: t.ownerName,
          username: t.username,
          accountStatus: t.accountStatus,
          usedBytes,
          storageLimitBytes,
          remainingBytes,
          documentCount,
        };
      })
      .sort((a, b) => b.usedBytes - a.usedBytes || b.storageLimitBytes - a.storageLimitBytes);

    let monthlyRevenueCents = 0;
    let yearlyRevenueCents = 0;
    for (const p of allPayments) {
      if (p.status !== 'confirmed') continue;
      const paidDate = new Date(p.paidAt);
      if (paidDate >= startOfMonth) {
        monthlyRevenueCents += p.amountCents;
      }
      if (paidDate >= startOfYear) {
        yearlyRevenueCents += p.amountCents;
      }
    }

    // Build 6-month real-time analytics series for User Growth & Monthly Revenue Tracking
    const monthLabels: Array<{
      key: string;
      label: string;
      year: number;
      month: number;
      newCustomers: number;
      cumulativeCustomers: number;
      revenueCents: number;
      confirmedPayments: number;
    }> = [];

    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const y = d.getFullYear();
      const m = d.getMonth();
      const label = d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
      const key = `${y}-${String(m + 1).padStart(2, '0')}`;

      const monthEnd = new Date(y, m + 1, 0, 23, 59, 59, 999);
      const newCust = allTenants.filter((t) => {
        const c = new Date(t.createdAt);
        return c.getFullYear() === y && c.getMonth() === m;
      }).length;
      const cumCust = allTenants.filter((t) => new Date(t.createdAt) <= monthEnd).length;

      const monthPays = allPayments.filter((p) => {
        if (p.status !== 'confirmed') return false;
        const pd = new Date(p.paidAt);
        return pd.getFullYear() === y && pd.getMonth() === m;
      });
      const rev = monthPays.reduce((acc, p) => acc + p.amountCents, 0);

      monthLabels.push({
        key,
        label,
        year: y,
        month: m,
        newCustomers: newCust,
        cumulativeCustomers: cumCust,
        revenueCents: rev,
        confirmedPayments: monthPays.length,
      });
    }

    const recentActivity = await db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.createdAt))
      .limit(12);

    const recentUploads = await db
      .select({
        id: documents.id,
        name: documents.name,
        extension: documents.extension,
        sizeBytes: documents.sizeBytes,
        status: documents.status,
        createdAt: documents.createdAt,
        tenantId: documents.tenantId,
        officeName: tenants.officeName,
      })
      .from(documents)
      .innerJoin(tenants, eq(documents.tenantId, tenants.id))
      .orderBy(desc(documents.createdAt))
      .limit(10);

    const recentPayments = await db
      .select({
        id: payments.id,
        amountCents: payments.amountCents,
        currency: payments.currency,
        paymentMethod: payments.paymentMethod,
        referenceNumber: payments.referenceNumber,
        status: payments.status,
        paidAt: payments.paidAt,
        tenantId: payments.tenantId,
        officeName: tenants.officeName,
      })
      .from(payments)
      .innerJoin(tenants, eq(payments.tenantId, tenants.id))
      .orderBy(desc(payments.paidAt))
      .limit(10);

    res.json({
      kpis: {
        totalCustomers: allTenants.length,
        activeCustomers,
        suspendedCustomers,
        blockedCustomers,
        expiredSubscriptions,
        overduePayments: overduePaymentsCount,
        totalDocuments,
        totalUsedBytes,
        totalCapacityBytes,
        monthlyRevenueCents,
        yearlyRevenueCents,
      },
      analytics: {
        series: monthLabels,
      },
      tenantStorage,
      recentActivity,
      recentUploads,
      recentPayments,
    });
  } catch (err) {
    console.error('Admin overview error:', err);
    res.status(500).json({ error: 'Failed to load platform overview.' });
  }
});

// List subscription plans
router.get('/plans', async (_req, res) => {
  try {
    const plans = await db.select().from(subscriptionPlans).orderBy(subscriptionPlans.priceCents);
    res.json({ plans });
  } catch (err) {
    console.error('List plans error:', err);
    res.status(500).json({ error: 'Failed to fetch subscription plans.' });
  }
});

// List all customers with usage & latest subscription
router.get('/customers', async (req, res) => {
  try {
    const search = String(req.query.search || '').trim().toLowerCase();
    const statusFilter = String(req.query.status || 'all');

    const allTenants = await db.select().from(tenants).orderBy(desc(tenants.createdAt));
    const allSubs = await db.select().from(subscriptions).orderBy(desc(subscriptions.createdAt));
    const allUsage = await db.select().from(storageUsage);

    const subMap = new Map<number, typeof subscriptions.$inferSelect>();
    for (const s of allSubs) {
      if (!subMap.has(s.tenantId)) subMap.set(s.tenantId, s);
    }
    const usageMap = new Map(allUsage.map((u) => [u.tenantId, u]));

    const enriched = allTenants
      .map((t) => {
        const sub = subMap.get(t.id) || null;
        const usage = usageMap.get(t.id) || { usedBytes: 0, documentCount: 0 };
        return {
          ...t,
          hiddenMenus: normalizeHiddenMenus(t.hiddenMenus),
          subscription: sub,
          usedBytes: Number(usage.usedBytes || 0),
          documentCount: Number(usage.documentCount || 0),
        };
      })
      .filter((item) => {
        if (search) {
          const hit =
            item.officeName.toLowerCase().includes(search) ||
            item.ownerName.toLowerCase().includes(search) ||
            item.email.toLowerCase().includes(search) ||
            item.username.toLowerCase().includes(search);
          if (!hit) return false;
        }
        if (statusFilter !== 'all') {
          if (statusFilter === 'overdue') {
            return item.subscription?.status === 'overdue' || item.subscription?.status === 'expired';
          }
          return item.accountStatus === statusFilter;
        }
        return true;
      });

    res.json({ customers: enriched });
  } catch (err) {
    console.error('List customers error:', err);
    res.status(500).json({ error: 'Failed to load customers.' });
  }
});

// Create new customer office account
router.post('/customers', async (req: AuthedRequest, res) => {
  try {
    const {
      officeName,
      ownerName,
      email,
      phone,
      username,
      officeAddress,
      planId,
      customPlanName,
      billingCycle,
      customPriceCents,
      storageLimitGb,
      initialPassword,
      markInitialPaymentConfirmed,
      paymentMethod,
      paymentReference,
    } = req.body as {
      officeName?: string;
      ownerName?: string;
      email?: string;
      phone?: string;
      username?: string;
      officeAddress?: string;
      planId?: number;
      customPlanName?: string;
      billingCycle?: string;
      customPriceCents?: number;
      storageLimitGb?: number;
      initialPassword?: string;
      markInitialPaymentConfirmed?: boolean;
      paymentMethod?: string;
      paymentReference?: string;
    };

    if (!officeName || !ownerName || !email || !phone || !username) {
      return res.status(400).json({
        error: 'Office name, owner name, email, phone, and username are required.',
      });
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanUsername = username.trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '');

    if (!cleanUsername) {
      return res.status(400).json({ error: 'Username must contain alphanumeric characters.' });
    }

    let selectedPlan: typeof subscriptionPlans.$inferSelect | undefined;
    if (planId) {
      const [p] = await db
        .select()
        .from(subscriptionPlans)
        .where(eq(subscriptionPlans.id, Number(planId)))
        .limit(1);
      selectedPlan = p;
    }

    const storageLimitBytes =
      storageLimitGb && Number(storageLimitGb) > 0
        ? Math.round(Number(storageLimitGb) * 1024 * 1024 * 1024)
        : selectedPlan?.storageLimitBytes || 5 * 1024 * 1024 * 1024;

    const priceCents =
      customPriceCents !== undefined && Number(customPriceCents) >= 0
        ? Math.round(Number(customPriceCents))
        : selectedPlan?.priceCents || 2900;

    const cycle = billingCycle || selectedPlan?.billingCycle || 'monthly';
    const planName = customPlanName?.trim() || selectedPlan?.name || 'Custom Plan';

    const [tenant] = await db
      .insert(tenants)
      .values({
        officeName: officeName.trim(),
        ownerName: ownerName.trim(),
        email: cleanEmail,
        phone: phone.trim(),
        username: cleanUsername,
        officeAddress: (officeAddress || '').trim(),
        accountStatus: 'active',
        storageLimitBytes,
      })
      .returning();

    const inviteToken = generateRandomToken();
    const inviteExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const [profile] = await db
      .insert(profiles)
      .values({
        tenantId: tenant.id,
        email: cleanEmail,
        username: cleanUsername,
        fullName: ownerName.trim(),
        phone: phone.trim(),
        passwordHash: initialPassword && initialPassword.length >= 8 ? hashPassword(initialPassword) : null,
        role: 'office_owner',
        inviteToken: initialPassword ? null : inviteToken,
        inviteExpiresAt: initialPassword ? null : inviteExpiresAt,
      })
      .returning();

    await db.insert(userRoles).values({
      profileId: profile.id,
      tenantId: tenant.id,
      role: 'office_owner',
      assignedBy: req.auth!.profile.id,
    });

    await db.insert(storageUsage).values({
      tenantId: tenant.id,
      usedBytes: 0,
      documentCount: 0,
    });

    await provisionDefaultCategories(tenant.id);

    // Create starter folders
    await db.insert(folders).values([
      { tenantId: tenant.id, name: 'Land Deeds & Transfers', color: '#0B192C', createdBy: profile.id },
      { tenantId: tenant.id, name: 'Agreements & Wakaalad', color: '#C59B38', createdBy: profile.id },
    ]);

    ensureTenantStorageDir(tenant.id);

    const startDate = new Date();
    const expirationDate = new Date(startDate);
    if (cycle === 'yearly') expirationDate.setFullYear(expirationDate.getFullYear() + 1);
    else expirationDate.setMonth(expirationDate.getMonth() + 1);

    const [sub] = await db
      .insert(subscriptions)
      .values({
        tenantId: tenant.id,
        planId: selectedPlan?.id ?? null,
        planName,
        billingCycle: cycle,
        priceCents,
        storageLimitBytes,
        status: markInitialPaymentConfirmed ? 'active' : 'active',
        startDate,
        expirationDate,
      })
      .returning();

    if (markInitialPaymentConfirmed) {
      await db.insert(payments).values({
        tenantId: tenant.id,
        subscriptionId: sub.id,
        amountCents: priceCents,
        currency: 'USD',
        paymentMethod: paymentMethod || 'manual_bank',
        referenceNumber: paymentReference || `NTY-${tenant.id}-${Date.now().toString().slice(-5)}`,
        status: 'confirmed',
        confirmedBy: req.auth!.profile.id,
        notes: 'Initial subscription activation payment',
      });
    }

    await db.insert(auditLogs).values({
      tenantId: tenant.id,
      actorProfileId: req.auth!.profile.id,
      actorName: req.auth!.profile.fullName,
      actorRole: req.auth!.profile.role,
      action: 'CUSTOMER_CREATED',
      targetType: 'tenant',
      targetId: String(tenant.id),
      metadata: { officeName: tenant.officeName, planName },
      ipAddress: req.ip || '',
    });

    res.status(201).json({
      customer: tenant,
      subscription: sub,
      inviteToken: initialPassword ? null : inviteToken,
    });
  } catch (err: unknown) {
    console.error('Create customer error:', err);
    const pgCode = (err as { code?: string })?.code;
    if (pgCode === '23505') {
      return res.status(409).json({
        error: 'A customer with this email or username already exists.',
      });
    }
    res.status(500).json({ error: 'Failed to create customer account.' });
  }
});

// Get full single customer profile, documents, subscriptions, payments, notifications
router.get('/customers/:id', async (req, res) => {
  try {
    const tenantId = Number(req.params.id);
    if (!Number.isFinite(tenantId)) {
      return res.status(400).json({ error: 'Invalid customer ID.' });
    }

    const [tenant] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
    if (!tenant) {
      return res.status(404).json({ error: 'Customer not found.' });
    }

    const officeProfiles = await db
      .select({
        id: profiles.id,
        email: profiles.email,
        username: profiles.username,
        fullName: profiles.fullName,
        phone: profiles.phone,
        role: profiles.role,
        passwordHash: profiles.passwordHash,
        inviteToken: profiles.inviteToken,
        lastLoginAt: profiles.lastLoginAt,
      })
      .from(profiles)
      .where(eq(profiles.tenantId, tenantId))
      .orderBy(asc(profiles.id));

    const users = officeProfiles.map((u) => ({
      id: u.id,
      email: u.email,
      username: u.username,
      fullName: u.fullName,
      phone: u.phone,
      role: u.role,
      hasPassword: Boolean(u.passwordHash),
      inviteToken: u.inviteToken,
      lastLoginAt: u.lastLoginAt,
    }));

    const ownerProfile = users.find((u) => u.role === 'office_owner') ?? users[0] ?? null;

    const [usage] = await db
      .select()
      .from(storageUsage)
      .where(eq(storageUsage.tenantId, tenantId))
      .limit(1);

    const subHistory = await db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.tenantId, tenantId))
      .orderBy(desc(subscriptions.createdAt));

    const payHistory = await db
      .select()
      .from(payments)
      .where(eq(payments.tenantId, tenantId))
      .orderBy(desc(payments.paidAt));

    const docs = await db
      .select({
        id: documents.id,
        name: documents.name,
        originalFilename: documents.originalFilename,
        extension: documents.extension,
        mimeType: documents.mimeType,
        sizeBytes: documents.sizeBytes,
        status: documents.status,
        referenceNumber: documents.referenceNumber,
        isTrashed: documents.isTrashed,
        isArchived: documents.isArchived,
        createdAt: documents.createdAt,
        categoryName: categories.name,
      })
      .from(documents)
      .leftJoin(categories, eq(documents.categoryId, categories.id))
      .where(eq(documents.tenantId, tenantId))
      .orderBy(desc(documents.createdAt));

    const docsWithUrls = docs.map((d) => ({
      ...d,
      downloadUrl: createSignedStorageUrl(d.id, tenantId, 'attachment').url,
    }));

    const notifHistory = await db
      .select()
      .from(notifications)
      .where(eq(notifications.tenantId, tenantId))
      .orderBy(desc(notifications.createdAt))
      .limit(10);

    res.json({
      customer: {
        ...tenant,
        hiddenMenus: normalizeHiddenMenus(tenant.hiddenMenus),
      },
      ownerProfile,
      users,
      storageUsage: usage ?? { usedBytes: 0, documentCount: 0 },
      subscriptions: subHistory,
      payments: payHistory,
      documents: docsWithUrls,
      notifications: notifHistory,
    });
  } catch (err) {
    console.error('Customer profile error:', err);
    res.status(500).json({ error: 'Failed to load customer profile.' });
  }
});

// Individual tenant storage consumption trends for Super Admin
router.get('/customers/:id/storage-trends', async (req: AuthedRequest, res) => {
  try {
    const tenantId = Number(req.params.id);
    const rawRange = String(req.query.range || '30d');
    const range = (['30d', '90d', '6m', 'all'].includes(rawRange)
      ? rawRange
      : '30d') as '30d' | '90d' | '6m' | 'all';

    const trends = await computeTenantStorageTrends(tenantId, range);
    res.json(trends);
  } catch (err) {
    console.error('Customer storage trends error:', err);
    res.status(500).json({ error: 'Failed to compute customer storage trends.' });
  }
});

// Edit customer details & storage limit
router.patch('/customers/:id', async (req: AuthedRequest, res) => {
  try {
    const tenantId = Number(req.params.id);
    const {
      officeName,
      ownerName,
      email,
      phone,
      officeAddress,
      storageLimitGb,
      allowDownloadWhenBlocked,
    } = req.body as {
      officeName?: string;
      ownerName?: string;
      email?: string;
      phone?: string;
      officeAddress?: string;
      storageLimitGb?: number;
      allowDownloadWhenBlocked?: boolean;
    };

    const [existing] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
    if (!existing) {
      return res.status(404).json({ error: 'Customer not found.' });
    }

    const nextLimitBytes =
      storageLimitGb !== undefined && Number(storageLimitGb) > 0
        ? Math.round(Number(storageLimitGb) * 1024 * 1024 * 1024)
        : existing.storageLimitBytes;

    const [updated] = await db
      .update(tenants)
      .set({
        officeName: officeName?.trim() || existing.officeName,
        ownerName: ownerName?.trim() || existing.ownerName,
        email: email?.trim().toLowerCase() || existing.email,
        phone: phone?.trim() || existing.phone,
        officeAddress: officeAddress !== undefined ? officeAddress.trim() : existing.officeAddress,
        storageLimitBytes: nextLimitBytes,
        allowDownloadWhenBlocked:
          allowDownloadWhenBlocked !== undefined
            ? Boolean(allowDownloadWhenBlocked)
            : existing.allowDownloadWhenBlocked,
        updatedAt: new Date(),
      })
      .where(eq(tenants.id, tenantId))
      .returning();

    if (ownerName || email || phone) {
      await db
        .update(profiles)
        .set({
          fullName: ownerName?.trim() || existing.ownerName,
          email: email?.trim().toLowerCase() || existing.email,
          phone: phone?.trim() || existing.phone,
          updatedAt: new Date(),
        })
        .where(and(eq(profiles.tenantId, tenantId), eq(profiles.role, 'office_owner')));
    }

    await db.insert(auditLogs).values({
      tenantId,
      actorProfileId: req.auth!.profile.id,
      actorName: req.auth!.profile.fullName,
      actorRole: req.auth!.profile.role,
      action: 'CUSTOMER_UPDATED',
      targetType: 'tenant',
      targetId: String(tenantId),
      metadata: { storageLimitBytes: nextLimitBytes },
      ipAddress: req.ip || '',
    });

    res.json({ customer: { ...updated, hiddenMenus: normalizeHiddenMenus(updated.hiddenMenus) } });
  } catch (err) {
    console.error('Update customer error:', err);
    res.status(500).json({ error: 'Failed to update customer details.' });
  }
});

// Hide or show individual customer menus (or hide/show all at once)
router.patch('/customers/:id/menus', async (req: AuthedRequest, res) => {
  try {
    const tenantId = Number(req.params.id);
    if (!Number.isFinite(tenantId)) {
      return res.status(400).json({ error: 'Invalid customer ID.' });
    }

    const { hiddenMenus, action } = req.body as {
      hiddenMenus?: unknown;
      action?: unknown;
    };

    const [existing] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
    if (!existing) {
      return res.status(404).json({ error: 'Customer not found.' });
    }

    let nextHidden: string[];
    if (action === 'hide_all') {
      nextHidden = [...ALL_CUSTOMER_MENU_IDS];
    } else if (action === 'show_all') {
      nextHidden = [];
    } else {
      if (!Array.isArray(hiddenMenus)) {
        return res.status(400).json({ error: 'hiddenMenus must be an array of menu IDs.' });
      }
      nextHidden = normalizeHiddenMenus(hiddenMenus);
    }

    const [updated] = await db
      .update(tenants)
      .set({
        hiddenMenus: nextHidden,
        updatedAt: new Date(),
      })
      .where(eq(tenants.id, tenantId))
      .returning();

    await db.insert(auditLogs).values({
      tenantId,
      actorProfileId: req.auth!.profile.id,
      actorName: req.auth!.profile.fullName,
      actorRole: req.auth!.profile.role,
      action:
        action === 'hide_all'
          ? 'CUSTOMER_ALL_MENUS_HIDDEN'
          : action === 'show_all'
            ? 'CUSTOMER_ALL_MENUS_SHOWN'
            : 'CUSTOMER_MENUS_UPDATED',
      targetType: 'tenant',
      targetId: String(tenantId),
      metadata: { hiddenMenus: nextHidden, hiddenCount: nextHidden.length },
      ipAddress: req.ip || '',
    });

    res.json({
      customer: {
        ...updated,
        hiddenMenus: normalizeHiddenMenus(updated.hiddenMenus),
      },
      hiddenMenus: normalizeHiddenMenus(updated.hiddenMenus),
    });
  } catch (err) {
    console.error('Update customer menus error:', err);
    res.status(500).json({ error: 'Failed to update customer menu visibility.' });
  }
});

// Activate, Suspend, Block, or Unblock customer
router.post('/customers/:id/status', async (req: AuthedRequest, res) => {
  try {
    const tenantId = Number(req.params.id);
    const { status, reason } = req.body as { status?: string; reason?: string };
    if (!status || !['active', 'suspended', 'blocked'].includes(status)) {
      return res.status(400).json({ error: 'Invalid account status.' });
    }

    const [updated] = await db
      .update(tenants)
      .set({ accountStatus: status, updatedAt: new Date() })
      .where(eq(tenants.id, tenantId))
      .returning();

    if (!updated) {
      return res.status(404).json({ error: 'Customer not found.' });
    }

    if (status === 'active') {
      // Also restore overdue/suspended latest subscription if reactivating manually
      const [latestSub] = await db
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.tenantId, tenantId))
        .orderBy(desc(subscriptions.createdAt))
        .limit(1);

      if (latestSub && (latestSub.status === 'suspended' || latestSub.status === 'overdue')) {
        await db
          .update(subscriptions)
          .set({ status: 'active', updatedAt: new Date() })
          .where(eq(subscriptions.id, latestSub.id));
      }
    }

    await db.insert(notifications).values({
      tenantId,
      type: status === 'active' ? 'account_reactivated' : 'account_blocked',
      title:
        status === 'active'
          ? 'Account Reactivated'
          : status === 'suspended'
            ? 'Account Suspended'
            : 'Account Access Restricted',
      message:
        reason?.trim() ||
        (status === 'active'
          ? 'Your NOOTAAYO office workspace and file upload permissions have been restored.'
          : 'New uploads are paused. Existing documents remain preserved in your vault.'),
    });

    await db.insert(auditLogs).values({
      tenantId,
      actorProfileId: req.auth!.profile.id,
      actorName: req.auth!.profile.fullName,
      actorRole: req.auth!.profile.role,
      action: `CUSTOMER_${status.toUpperCase()}`,
      targetType: 'tenant',
      targetId: String(tenantId),
      metadata: { reason: reason || '' },
      ipAddress: req.ip || '',
    });

    res.json({ customer: updated });
  } catch (err) {
    console.error('Status change error:', err);
    res.status(500).json({ error: 'Failed to update customer status.' });
  }
});

// Regenerate invite link or set password for customer owner
router.post('/customers/:id/invite', async (req: AuthedRequest, res) => {
  try {
    const tenantId = Number(req.params.id);
    if (!Number.isFinite(tenantId)) {
      return res.status(400).json({ error: 'Invalid customer ID.' });
    }
    const { newPassword } = req.body as { newPassword?: unknown };
    const [profile] = await db
      .select()
      .from(profiles)
      .where(and(eq(profiles.tenantId, tenantId), eq(profiles.role, 'office_owner')))
      .limit(1);

    if (!profile) {
      return res.status(404).json({ error: 'Owner profile not found.' });
    }

    if (newPassword !== undefined) {
      if (typeof newPassword !== 'string' || newPassword.length < 8) {
        return res.status(400).json({ error: 'New password must be at least 8 characters.' });
      }
      await db
        .update(profiles)
        .set({
          passwordHash: hashPassword(newPassword),
          inviteToken: null,
          inviteExpiresAt: null,
          resetToken: null,
          resetExpiresAt: null,
          updatedAt: new Date(),
        })
        .where(eq(profiles.id, profile.id));

      await db.insert(auditLogs).values({
        tenantId,
        actorProfileId: req.auth!.profile.id,
        actorName: req.auth!.profile.fullName,
        actorRole: req.auth!.profile.role,
        action: 'ADMIN_USER_PASSWORD_CHANGED',
        targetType: 'profile',
        targetId: String(profile.id),
        metadata: { targetEmail: profile.email },
        ipAddress: req.ip || '',
      });
      return res.json({ message: 'Customer password set successfully.' });
    }

    const token = generateRandomToken();
    const expires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await db
      .update(profiles)
      .set({ inviteToken: token, inviteExpiresAt: expires, updatedAt: new Date() })
      .where(eq(profiles.id, profile.id));

    res.json({ inviteToken: token, expiresAt: expires });
  } catch (err) {
    console.error('Invite regen error:', err);
    res.status(500).json({ error: 'Failed to issue customer credentials.' });
  }
});

// Super Admin directly sets or changes a customer owner's password
router.post('/customers/:id/password', async (req: AuthedRequest, res) => {
  try {
    const tenantId = Number(req.params.id);
    if (!Number.isFinite(tenantId)) {
      return res.status(400).json({ error: 'Invalid customer ID.' });
    }

    const { newPassword, confirmPassword, profileId } = req.body as {
      newPassword?: unknown;
      confirmPassword?: unknown;
      profileId?: unknown;
    };

    if (typeof newPassword !== 'string' || newPassword.length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters.' });
    }
    if (confirmPassword !== undefined && (typeof confirmPassword !== 'string' || newPassword !== confirmPassword)) {
      return res.status(400).json({ error: 'New password and confirmation do not match.' });
    }

    let targetProfile: typeof profiles.$inferSelect | undefined;
    if (profileId !== undefined && Number.isFinite(Number(profileId))) {
      const [found] = await db
        .select()
        .from(profiles)
        .where(and(eq(profiles.id, Number(profileId)), eq(profiles.tenantId, tenantId)))
        .limit(1);
      targetProfile = found;
    } else {
      const officeUsers = await db
        .select()
        .from(profiles)
        .where(eq(profiles.tenantId, tenantId))
        .orderBy(asc(profiles.id));
      targetProfile = officeUsers.find((u) => u.role === 'office_owner') ?? officeUsers[0];
    }

    if (!targetProfile) {
      return res.status(404).json({ error: 'Customer user profile not found.' });
    }

    await db
      .update(profiles)
      .set({
        passwordHash: hashPassword(newPassword),
        inviteToken: null,
        inviteExpiresAt: null,
        resetToken: null,
        resetExpiresAt: null,
        updatedAt: new Date(),
      })
      .where(eq(profiles.id, targetProfile.id));

    await db.insert(auditLogs).values({
      tenantId,
      actorProfileId: req.auth!.profile.id,
      actorName: req.auth!.profile.fullName,
      actorRole: req.auth!.profile.role,
      action: 'ADMIN_USER_PASSWORD_CHANGED',
      targetType: 'profile',
      targetId: String(targetProfile.id),
      metadata: { targetEmail: targetProfile.email, targetRole: targetProfile.role },
      ipAddress: req.ip || '',
    });

    res.json({ message: `Password updated for ${targetProfile.email}.` });
  } catch (err) {
    console.error('Admin change customer password error:', err);
    res.status(500).json({ error: 'Failed to update customer password.' });
  }
});

// Super Admin directly sets or changes any user profile's password
router.post('/users/:profileId/password', async (req: AuthedRequest, res) => {
  try {
    const profileId = Number(req.params.profileId);
    if (!Number.isFinite(profileId)) {
      return res.status(400).json({ error: 'Invalid user ID.' });
    }

    const { newPassword, confirmPassword } = req.body as {
      newPassword?: unknown;
      confirmPassword?: unknown;
    };

    if (typeof newPassword !== 'string' || newPassword.length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters.' });
    }
    if (confirmPassword !== undefined && (typeof confirmPassword !== 'string' || newPassword !== confirmPassword)) {
      return res.status(400).json({ error: 'New password and confirmation do not match.' });
    }

    const [target] = await db
      .select()
      .from(profiles)
      .where(eq(profiles.id, profileId))
      .limit(1);

    if (!target) {
      return res.status(404).json({ error: 'User profile not found.' });
    }

    await db
      .update(profiles)
      .set({
        passwordHash: hashPassword(newPassword),
        inviteToken: null,
        inviteExpiresAt: null,
        resetToken: null,
        resetExpiresAt: null,
        updatedAt: new Date(),
      })
      .where(eq(profiles.id, target.id));

    await db.insert(auditLogs).values({
      tenantId: target.tenantId,
      actorProfileId: req.auth!.profile.id,
      actorName: req.auth!.profile.fullName,
      actorRole: req.auth!.profile.role,
      action: 'ADMIN_USER_PASSWORD_CHANGED',
      targetType: 'profile',
      targetId: String(target.id),
      metadata: { targetEmail: target.email, targetRole: target.role },
      ipAddress: req.ip || '',
    });

    res.json({ message: `Password updated for ${target.fullName} (${target.email}).` });
  } catch (err) {
    console.error('Admin change user password error:', err);
    res.status(500).json({ error: 'Failed to update user password.' });
  }
});

// Safe delete customer account (requires exact office name confirmation)
router.delete('/customers/:id', async (req: AuthedRequest, res) => {
  try {
    const tenantId = Number(req.params.id);
    const { confirmOfficeName } = req.body as { confirmOfficeName?: string };

    const [tenant] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
    if (!tenant) {
      return res.status(404).json({ error: 'Customer not found.' });
    }

    if (!confirmOfficeName || confirmOfficeName.trim() !== tenant.officeName) {
      return res.status(400).json({
        error: `Safeguard check failed: Please type "${tenant.officeName}" exactly to confirm permanent deletion.`,
      });
    }

    // Remove private storage directory on disk
    const tenantDir = ensureTenantStorageDir(tenantId);
    if (fs.existsSync(tenantDir)) {
      fs.rmSync(tenantDir, { recursive: true, force: true });
    }

    await db.delete(tenants).where(eq(tenants.id, tenantId));

    await db.insert(auditLogs).values({
      actorProfileId: req.auth!.profile.id,
      actorName: req.auth!.profile.fullName,
      actorRole: req.auth!.profile.role,
      action: 'CUSTOMER_DELETED',
      targetType: 'tenant',
      targetId: String(tenantId),
      metadata: { officeName: tenant.officeName },
      ipAddress: req.ip || '',
    });

    res.json({ message: `${tenant.officeName} deleted permanently.` });
  } catch (err) {
    console.error('Delete customer error:', err);
    res.status(500).json({ error: 'Failed to delete customer account.' });
  }
});

// List all subscriptions
router.get('/subscriptions', async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: subscriptions.id,
        tenantId: subscriptions.tenantId,
        officeName: tenants.officeName,
        ownerName: tenants.ownerName,
        accountStatus: tenants.accountStatus,
        planName: subscriptions.planName,
        billingCycle: subscriptions.billingCycle,
        priceCents: subscriptions.priceCents,
        storageLimitBytes: subscriptions.storageLimitBytes,
        status: subscriptions.status,
        startDate: subscriptions.startDate,
        expirationDate: subscriptions.expirationDate,
        autoRenew: subscriptions.autoRenew,
        reminderSentAt: subscriptions.reminderSentAt,
      })
      .from(subscriptions)
      .innerJoin(tenants, eq(subscriptions.tenantId, tenants.id))
      .orderBy(desc(subscriptions.createdAt));

    res.json({ subscriptions: rows });
  } catch (err) {
    console.error('List subscriptions error:', err);
    res.status(500).json({ error: 'Failed to load subscriptions.' });
  }
});

// Create, renew, or customize a subscription for a tenant
router.post('/subscriptions', async (req: AuthedRequest, res) => {
  try {
    const {
      tenantId,
      planId,
      planName,
      billingCycle,
      priceCents,
      storageLimitGb,
      startDate,
      expirationDate,
      status,
    } = req.body as {
      tenantId?: number;
      planId?: number;
      planName?: string;
      billingCycle?: string;
      priceCents?: number;
      storageLimitGb?: number;
      startDate?: string;
      expirationDate?: string;
      status?: string;
    };

    if (!tenantId) {
      return res.status(400).json({ error: 'Customer tenantId is required.' });
    }

    const storageLimitBytes = Math.round(Number(storageLimitGb || 5) * 1024 * 1024 * 1024);
    const start = startDate ? new Date(startDate) : new Date();
    let exp = expirationDate ? new Date(expirationDate) : new Date(start);
    if (!expirationDate) {
      if (billingCycle === 'yearly') exp.setFullYear(exp.getFullYear() + 1);
      else exp.setMonth(exp.getMonth() + 1);
    }

    const nextStatus = status || 'active';

    const [sub] = await db
      .insert(subscriptions)
      .values({
        tenantId: Number(tenantId),
        planId: planId ? Number(planId) : null,
        planName: planName?.trim() || 'Custom Plan',
        billingCycle: billingCycle || 'monthly',
        priceCents: Math.round(Number(priceCents || 0)),
        storageLimitBytes,
        status: nextStatus,
        startDate: start,
        expirationDate: exp,
      })
      .returning();

    // Update tenant storage limit & reactivate if subscription is active
    await db
      .update(tenants)
      .set({
        storageLimitBytes,
        accountStatus: nextStatus === 'active' ? 'active' : undefined,
        updatedAt: new Date(),
      })
      .where(eq(tenants.id, Number(tenantId)));

    await db.insert(auditLogs).values({
      tenantId: Number(tenantId),
      actorProfileId: req.auth!.profile.id,
      actorName: req.auth!.profile.fullName,
      actorRole: req.auth!.profile.role,
      action: 'SUBSCRIPTION_UPDATED',
      targetType: 'subscription',
      targetId: String(sub.id),
      metadata: { planName: sub.planName, status: sub.status, storageLimitBytes },
      ipAddress: req.ip || '',
    });

    res.status(201).json({ subscription: sub });
  } catch (err) {
    console.error('Create subscription error:', err);
    res.status(500).json({ error: 'Failed to update subscription.' });
  }
});

// List all payments
router.get('/payments', async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: payments.id,
        tenantId: payments.tenantId,
        officeName: tenants.officeName,
        subscriptionId: payments.subscriptionId,
        amountCents: payments.amountCents,
        currency: payments.currency,
        paymentMethod: payments.paymentMethod,
        referenceNumber: payments.referenceNumber,
        status: payments.status,
        paidAt: payments.paidAt,
        notes: payments.notes,
      })
      .from(payments)
      .innerJoin(tenants, eq(payments.tenantId, tenants.id))
      .orderBy(desc(payments.paidAt));

    res.json({ payments: rows });
  } catch (err) {
    console.error('List payments error:', err);
    res.status(500).json({ error: 'Failed to load payments.' });
  }
});

// Record & confirm manual payment (auto-reactivates customer and extends/activates subscription)
router.post('/payments', async (req: AuthedRequest, res) => {
  try {
    const {
      tenantId,
      amountCents,
      paymentMethod,
      referenceNumber,
      status,
      notes,
      extendDays,
    } = req.body as {
      tenantId?: number;
      amountCents?: number;
      paymentMethod?: string;
      referenceNumber?: string;
      status?: string;
      notes?: string;
      extendDays?: number;
    };

    if (!tenantId || !amountCents || Number(amountCents) <= 0) {
      return res.status(400).json({ error: 'Valid customer and positive payment amount required.' });
    }

    const tId = Number(tenantId);
    const payStatus = status || 'confirmed';

    const [latestSub] = await db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.tenantId, tId))
      .orderBy(desc(subscriptions.createdAt))
      .limit(1);

    const [payment] = await db
      .insert(payments)
      .values({
        tenantId: tId,
        subscriptionId: latestSub?.id ?? null,
        amountCents: Math.round(Number(amountCents)),
        currency: 'USD',
        paymentMethod: paymentMethod || 'manual_bank',
        referenceNumber: referenceNumber?.trim() || `NTY-${tId}-${Date.now().toString().slice(-6)}`,
        status: payStatus,
        confirmedBy: payStatus === 'confirmed' ? req.auth!.profile.id : null,
        notes: (notes || '').trim(),
      })
      .returning();

    if (payStatus === 'confirmed') {
      // Reactivate customer & restore upload permissions
      await db
        .update(tenants)
        .set({ accountStatus: 'active', updatedAt: new Date() })
        .where(eq(tenants.id, tId));

      if (latestSub) {
        const baseDate =
          new Date(latestSub.expirationDate) > new Date()
            ? new Date(latestSub.expirationDate)
            : new Date();
        const days = Number(extendDays || (latestSub.billingCycle === 'yearly' ? 365 : 30));
        baseDate.setDate(baseDate.getDate() + days);

        await db
          .update(subscriptions)
          .set({
            status: 'active',
            expirationDate: baseDate,
            updatedAt: new Date(),
          })
          .where(eq(subscriptions.id, latestSub.id));
      }

      await db.insert(notifications).values({
        tenantId: tId,
        type: 'account_reactivated',
        title: 'Payment Confirmed & Account Active',
        message: `Payment ${payment.referenceNumber} has been confirmed. Full upload and archive permissions are active.`,
      });
    } else if (payStatus === 'overdue') {
      if (latestSub) {
        await db
          .update(subscriptions)
          .set({ status: 'overdue', updatedAt: new Date() })
          .where(eq(subscriptions.id, latestSub.id));
      }
      await db.insert(notifications).values({
        tenantId: tId,
        type: 'payment_reminder',
        title: 'Payment Overdue Notice',
        message:
          'Your subscription payment is overdue. New uploads are temporarily restricted while existing files remain preserved.',
      });
    }

    await db.insert(auditLogs).values({
      tenantId: tId,
      actorProfileId: req.auth!.profile.id,
      actorName: req.auth!.profile.fullName,
      actorRole: req.auth!.profile.role,
      action: `PAYMENT_${payStatus.toUpperCase()}`,
      targetType: 'payment',
      targetId: String(payment.id),
      metadata: { amountCents: payment.amountCents, referenceNumber: payment.referenceNumber },
      ipAddress: req.ip || '',
    });

    res.status(201).json({ payment });
  } catch (err) {
    console.error('Record payment error:', err);
    res.status(500).json({ error: 'Failed to record payment.' });
  }
});

// Confirm an existing pending/overdue payment
router.post('/payments/:id/confirm', async (req: AuthedRequest, res) => {
  try {
    const paymentId = Number(req.params.id);
    const [existing] = await db.select().from(payments).where(eq(payments.id, paymentId)).limit(1);
    if (!existing) {
      return res.status(404).json({ error: 'Payment record not found.' });
    }

    const [updated] = await db
      .update(payments)
      .set({
        status: 'confirmed',
        confirmedBy: req.auth!.profile.id,
        paidAt: new Date(),
      })
      .where(eq(payments.id, paymentId))
      .returning();

    await db
      .update(tenants)
      .set({ accountStatus: 'active', updatedAt: new Date() })
      .where(eq(tenants.id, existing.tenantId));

    if (existing.subscriptionId) {
      const [sub] = await db
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.id, existing.subscriptionId))
        .limit(1);
      if (sub) {
        const nextExp = new Date();
        nextExp.setDate(nextExp.getDate() + (sub.billingCycle === 'yearly' ? 365 : 30));
        await db
          .update(subscriptions)
          .set({ status: 'active', expirationDate: nextExp, updatedAt: new Date() })
          .where(eq(subscriptions.id, sub.id));
      }
    }

    await db.insert(notifications).values({
      tenantId: existing.tenantId,
      type: 'account_reactivated',
      title: 'Payment Confirmed',
      message: `Payment ${existing.referenceNumber} confirmed. Your office upload access has been restored.`,
    });

    res.json({ payment: updated });
  } catch (err) {
    console.error('Confirm payment error:', err);
    res.status(500).json({ error: 'Failed to confirm payment.' });
  }
});

// Send payment reminder or expiration notification
router.post('/notifications/remind', async (req: AuthedRequest, res) => {
  try {
    const { tenantId, type, title, message } = req.body as {
      tenantId?: number;
      type?: string;
      title?: string;
      message?: string;
    };
    if (!tenantId || !message) {
      return res.status(400).json({ error: 'Customer and message are required.' });
    }

    const tId = Number(tenantId);
    const [notif] = await db
      .insert(notifications)
      .values({
        tenantId: tId,
        type: type || 'payment_reminder',
        title: title?.trim() || 'Subscription Payment Reminder',
        message: message.trim(),
      })
      .returning();

    await db
      .update(subscriptions)
      .set({ reminderSentAt: new Date(), updatedAt: new Date() })
      .where(eq(subscriptions.tenantId, tId));

    await db.insert(auditLogs).values({
      tenantId: tId,
      actorProfileId: req.auth!.profile.id,
      actorName: req.auth!.profile.fullName,
      actorRole: req.auth!.profile.role,
      action: 'REMINDER_SENT',
      targetType: 'tenant',
      targetId: String(tId),
      metadata: { title: notif.title },
      ipAddress: req.ip || '',
    });

    res.status(201).json({ notification: notif });
  } catch (err) {
    console.error('Send reminder error:', err);
    res.status(500).json({ error: 'Failed to send notification.' });
  }
});

// Platform audit logs
router.get('/audit-logs', async (_req, res) => {
  try {
    const logs = await db
      .select({
        id: auditLogs.id,
        tenantId: auditLogs.tenantId,
        officeName: tenants.officeName,
        actorName: auditLogs.actorName,
        actorRole: auditLogs.actorRole,
        action: auditLogs.action,
        targetType: auditLogs.targetType,
        targetId: auditLogs.targetId,
        metadata: auditLogs.metadata,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .leftJoin(tenants, eq(auditLogs.tenantId, tenants.id))
      .orderBy(desc(auditLogs.createdAt))
      .limit(100);

    res.json({ logs });
  } catch (err) {
    console.error('Audit logs error:', err);
    res.status(500).json({ error: 'Failed to fetch audit logs.' });
  }
});

export default router;
