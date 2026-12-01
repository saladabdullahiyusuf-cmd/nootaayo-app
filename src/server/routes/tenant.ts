import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { ZipArchive, type ArchiverError } from 'archiver';
import { Router, type NextFunction, type Response } from 'express';
import multer from 'multer';
import { and, asc, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  auditLogs,
  categories,
  documents,
  documentStatusHistory,
  documentTags,
  favorites,
  folderFavorites,
  folders,
  notifications,
  paperDrafts,
  payments,
  profiles,
  storageUsage,
  subscriptions,
  tenantLetterheads,
  userRoles,
} from '../../db/schema.ts';
import {
  AuthedRequest,
  requireAuth,
  requireTenantUser,
  requireTenantWriteAccess,
} from '../auth-middleware.ts';
import {
  ALLOWED_EXTENSIONS,
  createSignedStorageUrl,
  generateRandomToken,
  hashPassword,
  MAX_SINGLE_FILE_BYTES,
  resolveTenantFilePath,
  sanitizeFilename,
  slugify,
} from '../security.ts';
import {
  copyTenantObject,
  deleteTenantObject,
  downloadTenantObjectBuffer,
  uploadTenantObject,
} from '../storage-provider.ts';
import { computeTenantStorageTrends } from '../storage-trends.ts';
import { type CustomerMenuId, normalizeHiddenMenus } from '../../lib/customerMenus.ts';

const router = Router();

function isTenantMenuHidden(
  tenant: { hiddenMenus?: unknown } | null | undefined,
  menuId: CustomerMenuId,
): boolean {
  return normalizeHiddenMenus(tenant?.hiddenMenus).includes(menuId);
}

function requireVisibleMenu(menuId: CustomerMenuId) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (isTenantMenuHidden(req.auth?.tenant, menuId)) {
      return res.status(403).json({
        error: 'This menu has been hidden by your administrator.',
        code: 'MENU_HIDDEN',
      });
    }
    return next();
  };
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_SINGLE_FILE_BYTES,
    files: 15,
  },
});

const chunkUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 12 * 1024 * 1024, // 12 MB max per chunk
    files: 1,
  },
});

function handleMulterFiles(req: AuthedRequest, res: Response, next: NextFunction) {
  upload.array('files', 15)(req, res, (err: unknown) => {
    if (err) {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(413).json({ error: 'File exceeds the 50 MB per-file limit.' });
        }
        return res.status(400).json({ error: `Upload error: ${err.message}` });
      }
      return res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid file upload payload.',
      });
    }
    next();
  });
}

function handleMulterChunk(req: AuthedRequest, res: Response, next: NextFunction) {
  chunkUpload.single('chunk')(req, res, (err: unknown) => {
    if (err) {
      return res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid upload chunk payload.',
      });
    }
    next();
  });
}

router.use(requireAuth, requireTenantUser);

async function syncTenantStorageUsage(tenantId: number) {
  const activeDocs = await db
    .select({ sizeBytes: documents.sizeBytes })
    .from(documents)
    .where(eq(documents.tenantId, tenantId));

  const usedBytes = activeDocs.reduce((acc, d) => acc + Number(d.sizeBytes || 0), 0);
  const documentCount = activeDocs.length;

  await db
    .insert(storageUsage)
    .values({
      tenantId,
      usedBytes,
      documentCount,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: storageUsage.tenantId,
      set: { usedBytes, documentCount, updatedAt: new Date() },
    });

  return { usedBytes, documentCount };
}

function normalizeFolderColor(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '#0B192C';
  const trimmed = raw.trim();
  if (/^#[0-9A-Fa-f]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9A-Fa-f]{3}$/.test(trimmed)) {
    const [, r, g, b] = trimmed.split('');
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return '#0B192C';
}

function collectDescendantFolderIds(
  allFolders: Array<{ id: number; parentId: number | null }>,
  rootId: number,
): number[] {
  const childrenByParent = new Map<number, number[]>();
  for (const f of allFolders) {
    if (f.parentId !== null) {
      const arr = childrenByParent.get(f.parentId) || [];
      arr.push(f.id);
      childrenByParent.set(f.parentId, arr);
    }
  }
  const visited = new Set<number>([rootId]);
  const queue = [rootId];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const childId of childrenByParent.get(curr) || []) {
      if (!visited.has(childId)) {
        visited.add(childId);
        queue.push(childId);
      }
    }
  }
  return Array.from(visited);
}

function wouldCreateFolderCycle(
  allFolders: Array<{ id: number; parentId: number | null }>,
  folderId: number,
  targetParentId: number | null,
): boolean {
  if (!targetParentId) return false;
  if (targetParentId === folderId) return true;
  const descendants = new Set(collectDescendantFolderIds(allFolders, folderId));
  return descendants.has(targetParentId);
}

async function enrichTenantFolders(tenantId: number, profileId: number) {
  const list = await db
    .select()
    .from(folders)
    .where(eq(folders.tenantId, tenantId))
    .orderBy(asc(folders.name));

  const docCounts = await db
    .select({
      folderId: documents.folderId,
      isTrashed: documents.isTrashed,
      count: sql<number>`count(*)::int`,
    })
    .from(documents)
    .where(eq(documents.tenantId, tenantId))
    .groupBy(documents.folderId, documents.isTrashed);

  const favRows = await db
    .select({ folderId: folderFavorites.folderId })
    .from(folderFavorites)
    .where(and(eq(folderFavorites.tenantId, tenantId), eq(folderFavorites.profileId, profileId)));

  const activeDocCountMap = new Map<number, number>();
  const allDocCountMap = new Map<number, number>();
  for (const row of docCounts) {
    if (row.folderId !== null) {
      const count = Number(row.count);
      allDocCountMap.set(row.folderId, (allDocCountMap.get(row.folderId) || 0) + count);
      if (!row.isTrashed) {
        activeDocCountMap.set(row.folderId, (activeDocCountMap.get(row.folderId) || 0) + count);
      }
    }
  }

  const subfolderCountMap = new Map<number, number>();
  for (const f of list) {
    if (f.parentId !== null && !f.isTrashed && !f.isArchived) {
      subfolderCountMap.set(f.parentId, (subfolderCountMap.get(f.parentId) || 0) + 1);
    }
  }

  const favSet = new Set(favRows.map((r) => r.folderId));

  return list.map((f) => ({
    ...f,
    isFavorite: favSet.has(f.id),
    documentCount: f.isTrashed ? allDocCountMap.get(f.id) || 0 : activeDocCountMap.get(f.id) || 0,
    subfolderCount: subfolderCountMap.get(f.id) || 0,
  }));
}

async function hasFolderNameConflict(
  tenantId: number,
  name: string,
  excludeFolderId?: number,
): Promise<boolean> {
  const normalized = name.trim().toLowerCase();
  const conditions = [
    eq(folders.tenantId, tenantId),
    eq(folders.isTrashed, false),
    sql`LOWER(TRIM(${folders.name})) = ${normalized}`,
  ];
  if (excludeFolderId !== undefined) {
    conditions.push(ne(folders.id, excludeFolderId));
  }
  const existing = await db
    .select({ id: folders.id })
    .from(folders)
    .where(and(...conditions))
    .limit(1);
  return existing.length > 0;
}

// Workspace dashboard overview
router.get('/dashboard', async (req: AuthedRequest, res) => {
  try {
    const tenant = req.auth!.tenant!;
    const profile = req.auth!.profile;

    const allDocs = await db
      .select()
      .from(documents)
      .where(eq(documents.tenantId, tenant.id))
      .orderBy(desc(documents.updatedAt));

    const activeDocs = allDocs.filter((d) => !d.isTrashed && !d.isArchived);
    const notStartedCount = activeDocs.filter((d) => d.status === 'not_started').length;
    const inProgressCount = activeDocs.filter((d) => d.status === 'in_progress').length;
    const completedCount = activeDocs.filter((d) => d.status === 'completed').length;
    const archivedDocsCount = allDocs.filter((d) => !d.isTrashed && d.isArchived).length;
    const trashedDocsCount = allDocs.filter((d) => d.isTrashed).length;

    const favs = await db
      .select({ documentId: favorites.documentId })
      .from(favorites)
      .where(and(eq(favorites.tenantId, tenant.id), eq(favorites.profileId, profile.id)));

    const usage = await syncTenantStorageUsage(tenant.id);
    const limitBytes = Number(tenant.storageLimitBytes);
    const usagePercent = limitBytes > 0 ? Math.min(100, Math.round((usage.usedBytes / limitBytes) * 1000) / 10) : 0;

    let storageAlertLevel: 'normal' | 'warning_80' | 'critical_90' | 'full_100' = 'normal';
    if (usage.usedBytes >= limitBytes) storageAlertLevel = 'full_100';
    else if (usagePercent >= 90) storageAlertLevel = 'critical_90';
    else if (usagePercent >= 80) storageAlertLevel = 'warning_80';

    const tenantNotifs = await db
      .select()
      .from(notifications)
      .where(eq(notifications.tenantId, tenant.id))
      .orderBy(desc(notifications.createdAt))
      .limit(10);

    const tenantCats = await db
      .select()
      .from(categories)
      .where(eq(categories.tenantId, tenant.id))
      .orderBy(asc(categories.sortOrder), asc(categories.name));

    const allFoldersEnriched = await enrichTenantFolders(tenant.id, profile.id);
    const activeFolders = allFoldersEnriched.filter((f) => !f.isTrashed && !f.isArchived);
    const archivedFoldersCount = allFoldersEnriched.filter((f) => !f.isTrashed && f.isArchived).length;
    const trashedFoldersCount = allFoldersEnriched.filter((f) => f.isTrashed).length;
    const favFoldersCount = allFoldersEnriched.filter((f) => !f.isTrashed && f.isFavorite).length;

    const catNameMap = new Map(tenantCats.map((c) => [c.id, c.name]));
    const favSet = new Set(favs.map((f) => f.documentId));

    const recentDocuments = activeDocs.slice(0, 8).map((d) => ({
      ...d,
      categoryName: d.categoryId ? catNameMap.get(d.categoryId) || 'General Documents' : 'General Documents',
      isFavorite: favSet.has(d.id),
      previewUrl: createSignedStorageUrl(d.id, tenant.id, 'inline').url,
      downloadUrl: createSignedStorageUrl(d.id, tenant.id, 'attachment').url,
    }));

    res.json({
      counts: {
        totalActive: activeDocs.length,
        notStarted: notStartedCount,
        inProgress: inProgressCount,
        completed: completedCount,
        archived: archivedDocsCount + archivedFoldersCount,
        trashed: trashedDocsCount + trashedFoldersCount,
        favorites: favs.length + favFoldersCount,
        folders: activeFolders.length,
      },
      storage: {
        usedBytes: usage.usedBytes,
        limitBytes,
        availableBytes: Math.max(0, limitBytes - usage.usedBytes),
        usagePercent,
        alertLevel: storageAlertLevel,
        documentCount: usage.documentCount,
      },
      recentDocuments,
      notifications: tenantNotifs,
      categories: tenantCats,
      folders: activeFolders,
      subscription: req.auth!.subscription,
      isWriteBlocked: req.auth!.isWriteBlocked,
      blockReason: req.auth!.blockReason,
      hiddenMenus: normalizeHiddenMenus(tenant.hiddenMenus),
    });
  } catch (err) {
    console.error('Tenant dashboard error:', err);
    res.status(500).json({ error: 'Failed to load workspace dashboard.' });
  }
});

// Search, filter, sort, and paginate documents (strictly scoped to tenantId)
router.get('/documents', async (req: AuthedRequest, res) => {
  try {
    const tenant = req.auth!.tenant!;
    const profile = req.auth!.profile;

    const queryText = String(req.query.q || '').trim().toLowerCase();
    const statusFilter = String(req.query.status || 'all');
    const categoryId = req.query.categoryId ? Number(req.query.categoryId) : null;
    const folderId = req.query.folderId ? Number(req.query.folderId) : null;
    const extension = String(req.query.extension || '').trim().toLowerCase();
    const dateFrom = String(req.query.dateFrom || '');
    const dateTo = String(req.query.dateTo || '');
    const viewMode = String(req.query.view || 'active'); // active | archived | trashed | favorites | recent
    const sortBy = String(req.query.sortBy || 'createdAt');
    const sortOrder = String(req.query.sortOrder || 'desc');
    const page = Math.max(1, Number(req.query.page || 1));
    const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize || 24)));

    if (viewMode === 'trashed' && isTenantMenuHidden(tenant, 'trash')) {
      return res.status(403).json({ error: 'Trash menu is hidden by your administrator.', code: 'MENU_HIDDEN' });
    }
    if (viewMode === 'favorites' && isTenantMenuHidden(tenant, 'favorites')) {
      return res.status(403).json({ error: 'Favorites menu is hidden by your administrator.', code: 'MENU_HIDDEN' });
    }

    const allDocs = await db
      .select()
      .from(documents)
      .where(eq(documents.tenantId, tenant.id));

    const allCats = await db.select().from(categories).where(eq(categories.tenantId, tenant.id));
    const allFolders = await db.select().from(folders).where(eq(folders.tenantId, tenant.id));
    const allTags = await db.select().from(documentTags).where(eq(documentTags.tenantId, tenant.id));
    const favRows = await db
      .select({ documentId: favorites.documentId })
      .from(favorites)
      .where(and(eq(favorites.tenantId, tenant.id), eq(favorites.profileId, profile.id)));

    const catMap = new Map(allCats.map((c) => [c.id, c.name]));
    const folderMap = new Map(allFolders.map((f) => [f.id, f.name]));
    const favSet = new Set(favRows.map((f) => f.documentId));
    const tagsByDoc = new Map<number, string[]>();
    for (const t of allTags) {
      const arr = tagsByDoc.get(t.documentId) || [];
      arr.push(t.tag);
      tagsByDoc.set(t.documentId, arr);
    }

    let filtered = allDocs.filter((d) => {
      if (viewMode === 'trashed') {
        if (!d.isTrashed) return false;
      } else if (viewMode === 'archived') {
        if (d.isTrashed || !d.isArchived) return false;
      } else if (viewMode === 'favorites') {
        if (d.isTrashed || !favSet.has(d.id)) return false;
      } else if (viewMode === 'all') {
        if (d.isTrashed) return false;
      } else {
        if (d.isTrashed || d.isArchived) return false;
      }

      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      if (categoryId && d.categoryId !== categoryId) return false;
      if (folderId !== null && !Number.isNaN(folderId)) {
        if (folderId === 0 && d.folderId !== null) return false;
        if (folderId > 0 && d.folderId !== folderId) return false;
      }
      if (extension && d.extension.toLowerCase() !== extension) return false;

      if (dateFrom) {
        const fromTime = new Date(dateFrom).getTime();
        if (new Date(d.createdAt).getTime() < fromTime) return false;
      }
      if (dateTo) {
        const toTime = new Date(dateTo + 'T23:59:59.999Z').getTime();
        if (new Date(d.createdAt).getTime() > toTime) return false;
      }

      if (queryText) {
        const docTags = tagsByDoc.get(d.id) || [];
        const haystack = [
          d.name,
          d.originalFilename,
          d.referenceNumber,
          d.description,
          catMap.get(d.categoryId || -1) || '',
          folderMap.get(d.folderId || -1) || '',
          ...docTags,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(queryText)) return false;
      }

      return true;
    });

    filtered.sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'name') cmp = a.name.localeCompare(b.name);
      else if (sortBy === 'sizeBytes') cmp = Number(a.sizeBytes) - Number(b.sizeBytes);
      else if (sortBy === 'updatedAt')
        cmp = new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime();
      else cmp = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      return sortOrder === 'asc' ? cmp : -cmp;
    });

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const sliced = filtered.slice((page - 1) * pageSize, page * pageSize);

    const items = sliced.map((d) => ({
      ...d,
      categoryName: d.categoryId ? catMap.get(d.categoryId) || 'General Documents' : 'General Documents',
      folderName: d.folderId ? folderMap.get(d.folderId) || 'Root Vault' : 'Root Vault',
      tags: tagsByDoc.get(d.id) || [],
      isFavorite: favSet.has(d.id),
      previewUrl: createSignedStorageUrl(d.id, tenant.id, 'inline').url,
      downloadUrl: createSignedStorageUrl(d.id, tenant.id, 'attachment').url,
    }));

    res.json({
      documents: items,
      pagination: { page, pageSize, total, totalPages },
    });
  } catch (err) {
    console.error('List documents error:', err);
    res.status(500).json({ error: 'Failed to load documents.' });
  }
});

// Upload one or multiple existing files into private tenant storage
router.post(
  '/documents/upload',
  requireTenantWriteAccess,
  requireVisibleMenu('upload'),
  handleMulterFiles,
  async (req: AuthedRequest, res) => {
    try {
      const tenant = req.auth!.tenant!;
      const profile = req.auth!.profile;
      const files = (req.files as Express.Multer.File[]) || [];

      if (files.length === 0) {
        return res.status(400).json({ error: 'No files provided for upload.' });
      }

      // Validate file types & sizes
      let incomingTotalBytes = 0;
      for (const f of files) {
        const ext = path.extname(f.originalname).replace('.', '').toLowerCase();
        if (!ext || !ALLOWED_EXTENSIONS.has(ext)) {
          return res.status(400).json({
            error: `Unsupported file format ".${ext || 'unknown'}". Allowed: ${Array.from(ALLOWED_EXTENSIONS).join(', ')}.`,
          });
        }
        if (f.size > MAX_SINGLE_FILE_BYTES) {
          return res.status(400).json({
            error: `File "${f.originalname}" exceeds the 50 MB per-file limit.`,
          });
        }
        incomingTotalBytes += f.size;
      }

      // Check tenant storage quota strictly
      const currentUsage = await syncTenantStorageUsage(tenant.id);
      const limitBytes = Number(tenant.storageLimitBytes);
      if (currentUsage.usedBytes + incomingTotalBytes > limitBytes) {
        return res.status(403).json({
          error: 'Storage limit reached. Delete trashed files or contact your administrator to expand storage.',
          code: 'STORAGE_QUOTA_EXCEEDED',
        });
      }

      const folderId = req.body.folderId ? Number(req.body.folderId) : null;
      const categoryId = req.body.categoryId ? Number(req.body.categoryId) : null;
      const status =
        req.body.status && ['not_started', 'in_progress', 'completed'].includes(req.body.status)
          ? String(req.body.status)
          : 'not_started';
      const description = String(req.body.description || '').trim();
      const referenceNumber = String(req.body.referenceNumber || '').trim();
      const documentDate = String(req.body.documentDate || '').trim();
      const customName = String(req.body.documentName || '').trim();
      const rawTags = String(req.body.tags || '')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      // Verify folderId & categoryId belong to this tenant if specified
      if (folderId) {
        const [f] = await db
          .select({ id: folders.id })
          .from(folders)
          .where(and(eq(folders.id, folderId), eq(folders.tenantId, tenant.id)))
          .limit(1);
        if (!f) return res.status(400).json({ error: 'Selected folder does not belong to this office.' });
      }

      let resolvedCategoryId = categoryId;
      if (resolvedCategoryId) {
        const [c] = await db
          .select({ id: categories.id })
          .from(categories)
          .where(and(eq(categories.id, resolvedCategoryId), eq(categories.tenantId, tenant.id)))
          .limit(1);
        if (!c) return res.status(400).json({ error: 'Selected category does not belong to this office.' });
      } else {
        const [defaultCat] = await db
          .select({ id: categories.id })
          .from(categories)
          .where(eq(categories.tenantId, tenant.id))
          .orderBy(asc(categories.sortOrder))
          .limit(1);
        resolvedCategoryId = defaultCat?.id ?? null;
      }

      const uploadedDocs = [];

      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const ext = path.extname(f.originalname).replace('.', '').toLowerCase();
        const safeOriginal = sanitizeFilename(f.originalname);
        const storageKey = `${crypto.randomUUID()}_${safeOriginal}`;

        // Preserve original file contents untouched inside private storage
        await uploadTenantObject(
          tenant.id,
          storageKey,
          f.buffer,
          f.mimetype || 'application/octet-stream',
        );
        const checksum = crypto.createHash('sha256').update(f.buffer).digest('hex');

        const displayName =
          files.length === 1 && customName
            ? customName
            : f.originalname.replace(/\.[^/.]+$/, '');

        const [doc] = await db
          .insert(documents)
          .values({
            tenantId: tenant.id,
            folderId,
            categoryId: resolvedCategoryId,
            name: displayName,
            originalFilename: f.originalname,
            mimeType: f.mimetype || 'application/octet-stream',
            extension: ext,
            sizeBytes: f.size,
            storageKey,
            sha256Checksum: checksum,
            description,
            referenceNumber,
            documentDate,
            status,
            uploadedBy: profile.id,
          })
          .returning();

        await db.insert(documentStatusHistory).values({
          documentId: doc.id,
          tenantId: tenant.id,
          previousStatus: null,
          newStatus: status,
          changedBy: profile.id,
          changedByName: profile.fullName,
          note: 'Initial document upload',
        });

        for (const tag of rawTags) {
          await db.insert(documentTags).values({
            documentId: doc.id,
            tenantId: tenant.id,
            tag,
          });
        }

        await db.insert(auditLogs).values({
          tenantId: tenant.id,
          actorProfileId: profile.id,
          actorName: profile.fullName,
          actorRole: profile.role,
          action: 'DOCUMENT_UPLOADED',
          targetType: 'document',
          targetId: String(doc.id),
          metadata: { name: doc.name, sizeBytes: doc.sizeBytes, extension: doc.extension },
          ipAddress: req.ip || '',
        });

        uploadedDocs.push({
          ...doc,
          previewUrl: createSignedStorageUrl(doc.id, tenant.id, 'inline').url,
          downloadUrl: createSignedStorageUrl(doc.id, tenant.id, 'attachment').url,
        });
      }

      const updatedUsage = await syncTenantStorageUsage(tenant.id);
      const nextPercent = limitBytes > 0 ? (updatedUsage.usedBytes / limitBytes) * 100 : 0;
      if (nextPercent >= 80) {
        await db.insert(notifications).values({
          tenantId: tenant.id,
          type: 'storage_warning',
          title: nextPercent >= 100 ? 'Storage Capacity Full (100%)' : `Storage Alert (${Math.round(nextPercent)}%)`,
          message:
            nextPercent >= 100
              ? 'Your office storage vault is full. Delete trashed files or request additional capacity.'
              : `Your office has used ${Math.round(nextPercent)}% of allocated cloud storage.`,
        });
      }

      res.status(201).json({ documents: uploadedDocs, storageUsage: updatedUsage });
    } catch (err) {
      console.error('Upload error:', err);
      res.status(500).json({ error: 'Failed to upload documents.' });
    }
  },
);

// Chunked upload initialization (keeps every HTTP request under Cloud Run 32MB limit)
router.post(
  '/documents/upload-chunk-init',
  requireTenantWriteAccess,
  requireVisibleMenu('upload'),
  async (req: AuthedRequest, res) => {
    try {
      const tenant = req.auth!.tenant!;
      const { filename, totalSize } = req.body as { filename?: string; totalSize?: number };
      if (!filename || !Number.isFinite(Number(totalSize)) || Number(totalSize) <= 0) {
        return res.status(400).json({ error: 'Valid filename and file size required.' });
      }
      const sizeNum = Number(totalSize);
      const ext = path.extname(filename).replace('.', '').toLowerCase();
      if (!ext || !ALLOWED_EXTENSIONS.has(ext)) {
        return res.status(400).json({
          error: `Unsupported file format ".${ext || 'unknown'}".`,
        });
      }
      if (sizeNum > MAX_SINGLE_FILE_BYTES) {
        return res.status(400).json({
          error: `File "${filename}" exceeds the 50 MB per-file limit.`,
        });
      }
      const currentUsage = await syncTenantStorageUsage(tenant.id);
      const limitBytes = Number(tenant.storageLimitBytes);
      if (currentUsage.usedBytes + sizeNum > limitBytes) {
        return res.status(403).json({
          error: 'Storage limit reached. Delete trashed files or contact your administrator to expand storage.',
          code: 'STORAGE_QUOTA_EXCEEDED',
        });
      }
      const uploadId = crypto.randomUUID().replace(/[^a-zA-Z0-9-]/g, '');
      res.json({ uploadId });
    } catch (err) {
      console.error('Chunk init error:', err);
      res.status(500).json({ error: 'Failed to initialize upload.' });
    }
  },
);

function cleanupTempChunks(tenantId: number, uploadId: string, totalChunks: number) {
  for (let i = 0; i < totalChunks; i++) {
    try {
      const chunkPath = resolveTenantFilePath(tenantId, `.tmpchunk_${uploadId}_${i}`);
      if (fs.existsSync(chunkPath)) fs.unlinkSync(chunkPath);
    } catch {
      // ignore cleanup errors
    }
  }
}

// Receive a single chunk
router.post(
  '/documents/upload-chunk',
  requireTenantWriteAccess,
  requireVisibleMenu('upload'),
  handleMulterChunk,
  async (req: AuthedRequest, res) => {
    try {
      const tenant = req.auth!.tenant!;
      const file = req.file;
      const uploadId = String(req.body.uploadId || '').replace(/[^a-zA-Z0-9-]/g, '');
      const chunkIndex = Number(req.body.chunkIndex);

      if (!file || !uploadId || !Number.isInteger(chunkIndex) || chunkIndex < 0 || chunkIndex >= 32) {
        return res.status(400).json({ error: 'Invalid upload chunk parameters.' });
      }

      const chunkPath = resolveTenantFilePath(tenant.id, `.tmpchunk_${uploadId}_${chunkIndex}`);
      fs.writeFileSync(chunkPath, file.buffer);
      res.json({ ok: true, chunkIndex });
    } catch (err) {
      console.error('Chunk write error:', err);
      res.status(500).json({ error: 'Failed to store upload chunk.' });
    }
  },
);

// Assemble chunks into final private document record
router.post(
  '/documents/upload-chunk-complete',
  requireTenantWriteAccess,
  requireVisibleMenu('upload'),
  async (req: AuthedRequest, res) => {
    const tenant = req.auth!.tenant!;
    const profile = req.auth!.profile;
    const uploadId = String(req.body.uploadId || '').replace(/[^a-zA-Z0-9-]/g, '');
    const totalChunks = Number(req.body.totalChunks);
    const originalFilename = String(req.body.filename || 'document.pdf');
    const mimeType = String(req.body.mimeType || 'application/octet-stream');

    try {
      if (!uploadId || !Number.isInteger(totalChunks) || totalChunks <= 0 || totalChunks > 32) {
        return res.status(400).json({ error: 'Invalid chunk completion parameters.' });
      }

      const ext = path.extname(originalFilename).replace('.', '').toLowerCase();
      if (!ext || !ALLOWED_EXTENSIONS.has(ext)) {
        cleanupTempChunks(tenant.id, uploadId, totalChunks);
        return res.status(400).json({ error: `Unsupported file format ".${ext}".` });
      }

      const folderId = req.body.folderId ? Number(req.body.folderId) : null;
      const categoryId = req.body.categoryId ? Number(req.body.categoryId) : null;
      const status =
        req.body.status && ['not_started', 'in_progress', 'completed'].includes(req.body.status)
          ? String(req.body.status)
          : 'not_started';
      const description = String(req.body.description || '').trim();
      const referenceNumber = String(req.body.referenceNumber || '').trim();
      const documentDate = String(req.body.documentDate || '').trim();
      const customName = String(req.body.documentName || '').trim();
      const rawTags = String(req.body.tags || '')
        .split(',')
        .map((t: string) => t.trim())
        .filter(Boolean);

      if (folderId) {
        const [f] = await db
          .select({ id: folders.id })
          .from(folders)
          .where(and(eq(folders.id, folderId), eq(folders.tenantId, tenant.id)))
          .limit(1);
        if (!f) {
          cleanupTempChunks(tenant.id, uploadId, totalChunks);
          return res.status(400).json({ error: 'Selected folder does not belong to this office.' });
        }
      }

      let resolvedCategoryId = categoryId;
      if (resolvedCategoryId) {
        const [c] = await db
          .select({ id: categories.id })
          .from(categories)
          .where(and(eq(categories.id, resolvedCategoryId), eq(categories.tenantId, tenant.id)))
          .limit(1);
        if (!c) {
          cleanupTempChunks(tenant.id, uploadId, totalChunks);
          return res.status(400).json({ error: 'Selected category does not belong to this office.' });
        }
      } else {
        const [defaultCat] = await db
          .select({ id: categories.id })
          .from(categories)
          .where(eq(categories.tenantId, tenant.id))
          .orderBy(asc(categories.sortOrder))
          .limit(1);
        resolvedCategoryId = defaultCat?.id ?? null;
      }

      const safeOriginal = sanitizeFilename(originalFilename);
      const storageKey = `${crypto.randomUUID()}_${safeOriginal}`;

      const buffers: Buffer[] = [];
      for (let i = 0; i < totalChunks; i++) {
        const chunkPath = resolveTenantFilePath(tenant.id, `.tmpchunk_${uploadId}_${i}`);
        if (!fs.existsSync(chunkPath)) {
          cleanupTempChunks(tenant.id, uploadId, totalChunks);
          return res.status(400).json({ error: `Missing upload chunk ${i + 1}.` });
        }
        buffers.push(fs.readFileSync(chunkPath));
      }

      const fullBuffer = Buffer.concat(buffers);
      cleanupTempChunks(tenant.id, uploadId, totalChunks);

      if (fullBuffer.length > MAX_SINGLE_FILE_BYTES) {
        return res.status(413).json({ error: 'File exceeds the 50 MB per-file limit.' });
      }

      const currentUsage = await syncTenantStorageUsage(tenant.id);
      const limitBytes = Number(tenant.storageLimitBytes);
      if (currentUsage.usedBytes + fullBuffer.length > limitBytes) {
        return res.status(403).json({
          error: 'Storage limit reached. Delete trashed files or contact your administrator to expand storage.',
          code: 'STORAGE_QUOTA_EXCEEDED',
        });
      }

      await uploadTenantObject(tenant.id, storageKey, fullBuffer, mimeType);
      const checksum = crypto.createHash('sha256').update(fullBuffer).digest('hex');

      const displayName = customName || originalFilename.replace(/\.[^/.]+$/, '');

      const [doc] = await db
        .insert(documents)
        .values({
          tenantId: tenant.id,
          folderId,
          categoryId: resolvedCategoryId,
          name: displayName,
          originalFilename,
          mimeType,
          extension: ext,
          sizeBytes: fullBuffer.length,
          storageKey,
          sha256Checksum: checksum,
          description,
          referenceNumber,
          documentDate,
          status,
          uploadedBy: profile.id,
        })
        .returning();

      await db.insert(documentStatusHistory).values({
        documentId: doc.id,
        tenantId: tenant.id,
        previousStatus: null,
        newStatus: status,
        changedBy: profile.id,
        changedByName: profile.fullName,
        note: 'Initial document upload',
      });

      for (const tag of rawTags) {
        await db.insert(documentTags).values({
          documentId: doc.id,
          tenantId: tenant.id,
          tag,
        });
      }

      await db.insert(auditLogs).values({
        tenantId: tenant.id,
        actorProfileId: profile.id,
        actorName: profile.fullName,
        actorRole: profile.role,
        action: 'DOCUMENT_UPLOADED',
        targetType: 'document',
        targetId: String(doc.id),
        metadata: { name: doc.name, sizeBytes: doc.sizeBytes, extension: doc.extension },
        ipAddress: req.ip || '',
      });

      const updatedUsage = await syncTenantStorageUsage(tenant.id);
      const nextPercent = limitBytes > 0 ? (updatedUsage.usedBytes / limitBytes) * 100 : 0;
      if (nextPercent >= 80) {
        await db.insert(notifications).values({
          tenantId: tenant.id,
          type: 'storage_warning',
          title: nextPercent >= 100 ? 'Storage Capacity Full (100%)' : `Storage Alert (${Math.round(nextPercent)}%)`,
          message:
            nextPercent >= 100
              ? 'Your office storage vault is full. Delete trashed files or request additional capacity.'
              : `Your office has used ${Math.round(nextPercent)}% of allocated cloud storage.`,
        });
      }

      res.status(201).json({
        documents: [
          {
            ...doc,
            previewUrl: createSignedStorageUrl(doc.id, tenant.id, 'inline').url,
            downloadUrl: createSignedStorageUrl(doc.id, tenant.id, 'attachment').url,
          },
        ],
        storageUsage: updatedUsage,
      });
    } catch (err) {
      if (uploadId && Number.isInteger(totalChunks) && totalChunks > 0 && totalChunks <= 20) {
        cleanupTempChunks(tenant.id, uploadId, totalChunks);
      }
      console.error('Chunk complete error:', err);
      res.status(500).json({ error: 'Failed to finalize uploaded file.' });
    }
  },
);

// Single document detail + status history + signed URLs
router.get('/documents/:id', async (req: AuthedRequest, res) => {
  try {
    const tenant = req.auth!.tenant!;
    const profile = req.auth!.profile;
    const docId = Number(req.params.id);

    const [doc] = await db
      .select()
      .from(documents)
      .where(and(eq(documents.id, docId), eq(documents.tenantId, tenant.id)))
      .limit(1);

    if (!doc) {
      return res.status(404).json({ error: 'Document not found.' });
    }

    const history = await db
      .select()
      .from(documentStatusHistory)
      .where(and(eq(documentStatusHistory.documentId, doc.id), eq(documentStatusHistory.tenantId, tenant.id)))
      .orderBy(desc(documentStatusHistory.changedAt));

    const tags = await db
      .select()
      .from(documentTags)
      .where(and(eq(documentTags.documentId, doc.id), eq(documentTags.tenantId, tenant.id)));

    const [fav] = await db
      .select()
      .from(favorites)
      .where(
        and(
          eq(favorites.documentId, doc.id),
          eq(favorites.profileId, profile.id),
          eq(favorites.tenantId, tenant.id),
        ),
      )
      .limit(1);

    let textPreview: string | null = null;
    if (['txt', 'csv'].includes(doc.extension.toLowerCase()) && doc.sizeBytes < 200 * 1024) {
      try {
        const buf = await downloadTenantObjectBuffer(tenant.id, doc.storageKey);
        if (buf) {
          textPreview = buf.toString('utf8').slice(0, 12000);
        }
      } catch {
        textPreview = null;
      }
    }

    res.json({
      document: {
        ...doc,
        tags: tags.map((t) => t.tag),
        isFavorite: Boolean(fav),
        previewUrl: createSignedStorageUrl(doc.id, tenant.id, 'inline').url,
        downloadUrl: createSignedStorageUrl(doc.id, tenant.id, 'attachment').url,
        textPreview,
      },
      statusHistory: history,
    });
  } catch (err) {
    console.error('Get document error:', err);
    res.status(500).json({ error: 'Failed to retrieve document details.' });
  }
});

// Update document metadata (rename, category, folder, description, ref, date, tags, archive, share)
router.patch('/documents/:id', async (req: AuthedRequest, res) => {
  try {
    const tenant = req.auth!.tenant!;
    const docId = Number(req.params.id);

    const [existing] = await db
      .select()
      .from(documents)
      .where(and(eq(documents.id, docId), eq(documents.tenantId, tenant.id)))
      .limit(1);

    if (!existing) {
      return res.status(404).json({ error: 'Document not found.' });
    }

    const {
      name,
      folderId,
      categoryId,
      description,
      referenceNumber,
      documentDate,
      tags,
      isArchived,
      enableShare,
    } = req.body as {
      name?: string;
      folderId?: number | null;
      categoryId?: number | null;
      description?: string;
      referenceNumber?: string;
      documentDate?: string;
      tags?: string[];
      isArchived?: boolean;
      enableShare?: boolean;
    };

    let nextShareToken = existing.shareToken;
    let nextShareExp = existing.shareExpiresAt;
    if (enableShare === true) {
      nextShareToken = existing.shareToken || generateRandomToken();
      nextShareExp = new Date(Date.now() + 72 * 60 * 60 * 1000); // 72h expiring link
    } else if (enableShare === false) {
      nextShareToken = null;
      nextShareExp = null;
    }

    const [updated] = await db
      .update(documents)
      .set({
        name: name?.trim() || existing.name,
        folderId: folderId !== undefined ? (folderId ? Number(folderId) : null) : existing.folderId,
        categoryId:
          categoryId !== undefined ? (categoryId ? Number(categoryId) : null) : existing.categoryId,
        description: description !== undefined ? description.trim() : existing.description,
        referenceNumber:
          referenceNumber !== undefined ? referenceNumber.trim() : existing.referenceNumber,
        documentDate: documentDate !== undefined ? documentDate.trim() : existing.documentDate,
        isArchived: isArchived !== undefined ? Boolean(isArchived) : existing.isArchived,
        shareToken: nextShareToken,
        shareExpiresAt: nextShareExp,
        updatedAt: new Date(),
      })
      .where(and(eq(documents.id, docId), eq(documents.tenantId, tenant.id)))
      .returning();

    if (Array.isArray(tags)) {
      await db
        .delete(documentTags)
        .where(and(eq(documentTags.documentId, docId), eq(documentTags.tenantId, tenant.id)));
      for (const raw of tags) {
        const clean = String(raw).trim();
        if (clean) {
          await db.insert(documentTags).values({
            documentId: docId,
            tenantId: tenant.id,
            tag: clean,
          });
        }
      }
    }

    res.json({ document: updated });
  } catch (err) {
    console.error('Update document error:', err);
    res.status(500).json({ error: 'Failed to update document metadata.' });
  }
});

// Change document status (not_started | in_progress | completed) with audit history
router.post('/documents/:id/status', async (req: AuthedRequest, res) => {
  try {
    const tenant = req.auth!.tenant!;
    const profile = req.auth!.profile;
    const docId = Number(req.params.id);
    const { status, note } = req.body as { status?: string; note?: string };

    if (!status || !['not_started', 'in_progress', 'completed'].includes(status)) {
      return res.status(400).json({ error: 'Status must be not_started, in_progress, or completed.' });
    }

    const [existing] = await db
      .select()
      .from(documents)
      .where(and(eq(documents.id, docId), eq(documents.tenantId, tenant.id)))
      .limit(1);

    if (!existing) {
      return res.status(404).json({ error: 'Document not found.' });
    }

    const [updated] = await db
      .update(documents)
      .set({
        status,
        statusChangedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(and(eq(documents.id, docId), eq(documents.tenantId, tenant.id)))
      .returning();

    await db.insert(documentStatusHistory).values({
      documentId: docId,
      tenantId: tenant.id,
      previousStatus: existing.status,
      newStatus: status,
      changedBy: profile.id,
      changedByName: profile.fullName,
      note: (note || '').trim(),
    });

    await db.insert(auditLogs).values({
      tenantId: tenant.id,
      actorProfileId: profile.id,
      actorName: profile.fullName,
      actorRole: profile.role,
      action: 'DOCUMENT_STATUS_CHANGED',
      targetType: 'document',
      targetId: String(docId),
      metadata: { from: existing.status, to: status, name: existing.name },
      ipAddress: req.ip || '',
    });

    res.json({ document: updated });
  } catch (err) {
    console.error('Change status error:', err);
    res.status(500).json({ error: 'Failed to update document status.' });
  }
});

// Copy / duplicate document within tenant storage
router.post('/documents/:id/copy', requireTenantWriteAccess, async (req: AuthedRequest, res) => {
  try {
    const tenant = req.auth!.tenant!;
    const profile = req.auth!.profile;
    const docId = Number(req.params.id);

    const [existing] = await db
      .select()
      .from(documents)
      .where(and(eq(documents.id, docId), eq(documents.tenantId, tenant.id)))
      .limit(1);

    if (!existing) {
      return res.status(404).json({ error: 'Document not found.' });
    }

    const usage = await syncTenantStorageUsage(tenant.id);
    if (usage.usedBytes + Number(existing.sizeBytes) > Number(tenant.storageLimitBytes)) {
      return res.status(403).json({ error: 'Insufficient storage capacity to copy this document.' });
    }

    const newKey = `${crypto.randomUUID()}_${sanitizeFilename(existing.originalFilename)}`;
    const copiedOk = await copyTenantObject(
      tenant.id,
      existing.storageKey,
      newKey,
      existing.mimeType || 'application/octet-stream',
    );
    if (!copiedOk) {
      return res.status(404).json({ error: 'Original file missing on storage.' });
    }

    const [copied] = await db
      .insert(documents)
      .values({
        tenantId: tenant.id,
        folderId: existing.folderId,
        categoryId: existing.categoryId,
        name: `${existing.name} (Copy)`,
        originalFilename: existing.originalFilename,
        mimeType: existing.mimeType,
        extension: existing.extension,
        sizeBytes: existing.sizeBytes,
        storageKey: newKey,
        sha256Checksum: existing.sha256Checksum,
        description: existing.description,
        referenceNumber: existing.referenceNumber ? `${existing.referenceNumber}-COPY` : '',
        documentDate: existing.documentDate,
        status: existing.status,
        uploadedBy: profile.id,
      })
      .returning();

    await db.insert(documentStatusHistory).values({
      documentId: copied.id,
      tenantId: tenant.id,
      previousStatus: null,
      newStatus: copied.status,
      changedBy: profile.id,
      changedByName: profile.fullName,
      note: `Copied from "${existing.name}"`,
    });

    await syncTenantStorageUsage(tenant.id);
    res.status(201).json({ document: copied });
  } catch (err) {
    console.error('Copy document error:', err);
    res.status(500).json({ error: 'Failed to copy document.' });
  }
});

// Toggle favorite
router.post('/documents/:id/favorite', requireVisibleMenu('favorites'), async (req: AuthedRequest, res) => {
  try {
    const tenant = req.auth!.tenant!;
    const profile = req.auth!.profile;
    const docId = Number(req.params.id);

    const [doc] = await db
      .select({ id: documents.id })
      .from(documents)
      .where(and(eq(documents.id, docId), eq(documents.tenantId, tenant.id)))
      .limit(1);
    if (!doc) return res.status(404).json({ error: 'Document not found.' });

    const [existing] = await db
      .select()
      .from(favorites)
      .where(
        and(
          eq(favorites.documentId, docId),
          eq(favorites.profileId, profile.id),
          eq(favorites.tenantId, tenant.id),
        ),
      )
      .limit(1);

    if (existing) {
      await db.delete(favorites).where(eq(favorites.id, existing.id));
      return res.json({ isFavorite: false });
    }

    await db.insert(favorites).values({
      tenantId: tenant.id,
      profileId: profile.id,
      documentId: docId,
    });
    res.json({ isFavorite: true });
  } catch (err) {
    console.error('Favorite toggle error:', err);
    res.status(500).json({ error: 'Failed to update favorite.' });
  }
});

// Move to trash or restore from trash
router.post('/documents/:id/trash', async (req: AuthedRequest, res) => {
  try {
    const tenant = req.auth!.tenant!;
    const docId = Number(req.params.id);
    const { trashed } = req.body as { trashed?: boolean };
    const nextTrashed = trashed !== undefined ? Boolean(trashed) : true;

    const [updated] = await db
      .update(documents)
      .set({
        isTrashed: nextTrashed,
        trashedAt: nextTrashed ? new Date() : null,
        updatedAt: new Date(),
      })
      .where(and(eq(documents.id, docId), eq(documents.tenantId, tenant.id)))
      .returning();

    if (!updated) return res.status(404).json({ error: 'Document not found.' });
    res.json({ document: updated });
  } catch (err) {
    console.error('Trash document error:', err);
    res.status(500).json({ error: 'Failed to update trash state.' });
  }
});

// Permanent delete from trash (removes disk file and frees quota)
router.delete('/documents/:id', async (req: AuthedRequest, res) => {
  try {
    const tenant = req.auth!.tenant!;
    const profile = req.auth!.profile;
    const docId = Number(req.params.id);

    const [doc] = await db
      .select()
      .from(documents)
      .where(and(eq(documents.id, docId), eq(documents.tenantId, tenant.id)))
      .limit(1);

    if (!doc) return res.status(404).json({ error: 'Document not found.' });

    await deleteTenantObject(tenant.id, doc.storageKey);

    await db.delete(documents).where(and(eq(documents.id, docId), eq(documents.tenantId, tenant.id)));
    const usage = await syncTenantStorageUsage(tenant.id);

    await db.insert(auditLogs).values({
      tenantId: tenant.id,
      actorProfileId: profile.id,
      actorName: profile.fullName,
      actorRole: profile.role,
      action: 'DOCUMENT_DELETED_PERMANENTLY',
      targetType: 'document',
      targetId: String(docId),
      metadata: { name: doc.name, freedBytes: doc.sizeBytes },
      ipAddress: req.ip || '',
    });

    res.json({ message: 'Document permanently deleted.', storageUsage: usage });
  } catch (err) {
    console.error('Delete document error:', err);
    res.status(500).json({ error: 'Failed to delete document.' });
  }
});

// Batch actions (status, move, archive, trash, restore)
router.post('/documents/batch', async (req: AuthedRequest, res) => {
  try {
    const tenant = req.auth!.tenant!;
    const profile = req.auth!.profile;
    const { documentIds, action, value } = req.body as {
      documentIds?: number[];
      action?: string;
      value?: string | number | null;
    };

    if (!Array.isArray(documentIds) || documentIds.length === 0 || !action) {
      return res.status(400).json({ error: 'Select at least one document and an action.' });
    }

    const ids = documentIds.map(Number).filter(Number.isFinite);
    if (ids.length === 0) return res.status(400).json({ error: 'Invalid document IDs.' });

    if (action === 'status' && typeof value === 'string' && ['not_started', 'in_progress', 'completed'].includes(value)) {
      await db
        .update(documents)
        .set({ status: value, statusChangedAt: new Date(), updatedAt: new Date() })
        .where(and(inArray(documents.id, ids), eq(documents.tenantId, tenant.id)));

      for (const id of ids) {
        await db.insert(documentStatusHistory).values({
          documentId: id,
          tenantId: tenant.id,
          previousStatus: null,
          newStatus: value,
          changedBy: profile.id,
          changedByName: profile.fullName,
          note: 'Batch status update',
        });
      }
    } else if (action === 'move') {
      const folderId = value ? Number(value) : null;
      await db
        .update(documents)
        .set({ folderId, updatedAt: new Date() })
        .where(and(inArray(documents.id, ids), eq(documents.tenantId, tenant.id)));
    } else if (action === 'archive') {
      await db
        .update(documents)
        .set({ isArchived: true, updatedAt: new Date() })
        .where(and(inArray(documents.id, ids), eq(documents.tenantId, tenant.id)));
    } else if (action === 'unarchive') {
      await db
        .update(documents)
        .set({ isArchived: false, updatedAt: new Date() })
        .where(and(inArray(documents.id, ids), eq(documents.tenantId, tenant.id)));
    } else if (action === 'trash') {
      await db
        .update(documents)
        .set({ isTrashed: true, trashedAt: new Date(), updatedAt: new Date() })
        .where(and(inArray(documents.id, ids), eq(documents.tenantId, tenant.id)));
    } else if (action === 'restore') {
      await db
        .update(documents)
        .set({ isTrashed: false, trashedAt: null, updatedAt: new Date() })
        .where(and(inArray(documents.id, ids), eq(documents.tenantId, tenant.id)));
    } else {
      return res.status(400).json({ error: 'Unsupported batch action.' });
    }

    res.json({ updatedCount: ids.length });
  } catch (err) {
    console.error('Batch action error:', err);
    res.status(500).json({ error: 'Batch operation failed.' });
  }
});

// Download multiple selected documents as a single ZIP archive
router.post('/documents/download-zip', async (req: AuthedRequest, res) => {
  try {
    const tenant = req.auth!.tenant!;
    const { documentIds } = req.body as { documentIds?: number[] };

    if (
      (tenant.accountStatus === 'blocked' || tenant.accountStatus === 'suspended') &&
      !tenant.allowDownloadWhenBlocked
    ) {
      return res.status(403).json({
        error: 'Downloads are disabled for this account by administrator policy.',
      });
    }

    if (!Array.isArray(documentIds) || documentIds.length === 0) {
      return res.status(400).json({ error: 'Select documents to download.' });
    }

    const ids = documentIds.map(Number).filter(Number.isFinite);
    const docs = await db
      .select()
      .from(documents)
      .where(and(inArray(documents.id, ids), eq(documents.tenantId, tenant.id)));

    if (docs.length === 0) {
      return res.status(404).json({ error: 'No matching documents found.' });
    }

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="NOOTAAYO_${sanitizeFilename(tenant.username)}_archive.zip"`,
    );

    const archive = new ZipArchive({ zlib: { level: 6 } });
    archive.on('error', (err: ArchiverError) => {
      console.error('Zip archive error:', err);
      if (!res.headersSent) res.status(500).end();
    });
    archive.pipe(res);

    const usedNames = new Set<string>();
    for (const d of docs) {
      const fileBuffer = await downloadTenantObjectBuffer(tenant.id, d.storageKey);
      if (!fileBuffer) continue;
      let entryName = d.originalFilename;
      if (usedNames.has(entryName)) {
        entryName = `${d.id}_${entryName}`;
      }
      usedNames.add(entryName);
      archive.append(fileBuffer, { name: entryName });
    }

    await archive.finalize();
  } catch (err) {
    console.error('Download ZIP error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to prepare ZIP download.' });
    }
  }
});

// Folders CRUD (nested + unique names + custom colors + favorite + archive + trash/restore)
router.get('/folders', async (req: AuthedRequest, res) => {
  try {
    const tenant = req.auth!.tenant!;
    const profile = req.auth!.profile;
    const search = String(req.query.q || '').trim().toLowerCase();
    const view = String(req.query.view || 'active'); // active | archived | trashed | favorites | all

    if (view === 'trashed' && isTenantMenuHidden(tenant, 'trash')) {
      return res.status(403).json({ error: 'Trash menu is hidden by your administrator.', code: 'MENU_HIDDEN' });
    }
    if (view === 'favorites' && isTenantMenuHidden(tenant, 'favorites')) {
      return res.status(403).json({ error: 'Favorites menu is hidden by your administrator.', code: 'MENU_HIDDEN' });
    }

    const enriched = await enrichTenantFolders(tenant.id, profile.id);

    const filtered = enriched.filter((f) => {
      if (view === 'trashed') {
        if (!f.isTrashed) return false;
      } else if (view === 'archived') {
        if (f.isTrashed || !f.isArchived) return false;
      } else if (view === 'favorites') {
        if (f.isTrashed || !f.isFavorite) return false;
      } else if (view === 'all') {
        if (f.isTrashed) return false;
      } else {
        if (f.isTrashed || f.isArchived) return false;
      }

      if (search && !f.name.toLowerCase().includes(search)) return false;
      return true;
    });

    res.json({ folders: filtered });
  } catch (err) {
    console.error('List folders error:', err);
    res.status(500).json({ error: 'Failed to load folders.' });
  }
});

router.post('/folders', requireTenantWriteAccess, async (req: AuthedRequest, res) => {
  try {
    const tenant = req.auth!.tenant!;
    const profile = req.auth!.profile;
    const { name, parentId, color } = req.body as {
      name?: string;
      parentId?: number | null;
      color?: string;
    };

    const cleanName = name?.trim() || '';
    if (!cleanName) {
      return res.status(400).json({ error: 'Folder name is required.' });
    }

    if (await hasFolderNameConflict(tenant.id, cleanName)) {
      return res.status(409).json({
        error: `A folder named "${cleanName}" already exists. Each folder must have a unique name.`,
      });
    }

    if (parentId) {
      const [parent] = await db
        .select({ id: folders.id, isTrashed: folders.isTrashed })
        .from(folders)
        .where(and(eq(folders.id, Number(parentId)), eq(folders.tenantId, tenant.id)))
        .limit(1);
      if (!parent || parent.isTrashed) {
        return res.status(400).json({ error: 'Parent folder not found or is in Trash.' });
      }
    }

    const [created] = await db
      .insert(folders)
      .values({
        tenantId: tenant.id,
        parentId: parentId ? Number(parentId) : null,
        name: cleanName,
        color: normalizeFolderColor(color),
        createdBy: profile.id,
      })
      .returning();

    res.status(201).json({
      folder: {
        ...created,
        isFavorite: false,
        documentCount: 0,
        subfolderCount: 0,
      },
    });
  } catch (err) {
    console.error('Create folder error:', err);
    res.status(500).json({ error: 'Failed to create folder.' });
  }
});

router.patch('/folders/:id', async (req: AuthedRequest, res) => {
  try {
    const tenant = req.auth!.tenant!;
    const folderId = Number(req.params.id);
    const { name, color, parentId, isArchived } = req.body as {
      name?: string;
      color?: string;
      parentId?: number | null;
      isArchived?: boolean;
    };

    const [existing] = await db
      .select()
      .from(folders)
      .where(and(eq(folders.id, folderId), eq(folders.tenantId, tenant.id)))
      .limit(1);
    if (!existing) return res.status(404).json({ error: 'Folder not found.' });

    const nextName = name !== undefined ? name.trim() : existing.name;
    if (!nextName) {
      return res.status(400).json({ error: 'Folder name cannot be empty.' });
    }
    if (nextName.toLowerCase() !== existing.name.trim().toLowerCase()) {
      if (await hasFolderNameConflict(tenant.id, nextName, folderId)) {
        return res.status(409).json({
          error: `A folder named "${nextName}" already exists. Each folder must have a unique name.`,
        });
      }
    }

    let nextParentId = existing.parentId;
    if (parentId !== undefined) {
      nextParentId = parentId ? Number(parentId) : null;
      if (nextParentId) {
        const allFolders = await db
          .select({ id: folders.id, parentId: folders.parentId, isTrashed: folders.isTrashed })
          .from(folders)
          .where(eq(folders.tenantId, tenant.id));

        const targetParent = allFolders.find((f) => f.id === nextParentId && !f.isTrashed);
        if (!targetParent) {
          return res.status(400).json({ error: 'Target parent folder not found.' });
        }
        if (wouldCreateFolderCycle(allFolders, folderId, nextParentId)) {
          return res.status(400).json({
            error: 'A folder cannot be moved inside itself or one of its subfolders.',
          });
        }
      }
    }

    const [updated] = await db
      .update(folders)
      .set({
        name: nextName,
        color: color ? normalizeFolderColor(color) : existing.color,
        parentId: nextParentId,
        isArchived: isArchived !== undefined ? Boolean(isArchived) : existing.isArchived,
        updatedAt: new Date(),
      })
      .where(and(eq(folders.id, folderId), eq(folders.tenantId, tenant.id)))
      .returning();

    res.json({ folder: updated });
  } catch (err) {
    console.error('Update folder error:', err);
    res.status(500).json({ error: 'Failed to update folder.' });
  }
});

// Toggle favorite on a folder
router.post('/folders/:id/favorite', requireVisibleMenu('favorites'), async (req: AuthedRequest, res) => {
  try {
    const tenant = req.auth!.tenant!;
    const profile = req.auth!.profile;
    const folderId = Number(req.params.id);

    const [folder] = await db
      .select({ id: folders.id })
      .from(folders)
      .where(and(eq(folders.id, folderId), eq(folders.tenantId, tenant.id)))
      .limit(1);
    if (!folder) return res.status(404).json({ error: 'Folder not found.' });

    const [existing] = await db
      .select()
      .from(folderFavorites)
      .where(
        and(
          eq(folderFavorites.folderId, folderId),
          eq(folderFavorites.profileId, profile.id),
          eq(folderFavorites.tenantId, tenant.id),
        ),
      )
      .limit(1);

    if (existing) {
      await db.delete(folderFavorites).where(eq(folderFavorites.id, existing.id));
      return res.json({ isFavorite: false });
    }

    await db.insert(folderFavorites).values({
      tenantId: tenant.id,
      profileId: profile.id,
      folderId,
    });
    res.json({ isFavorite: true });
  } catch (err) {
    console.error('Folder favorite toggle error:', err);
    res.status(500).json({ error: 'Failed to update folder favorite.' });
  }
});

// Archive or unarchive a folder (along with its subfolders)
router.post('/folders/:id/archive', async (req: AuthedRequest, res) => {
  try {
    const tenant = req.auth!.tenant!;
    const folderId = Number(req.params.id);
    const { archived } = req.body as { archived?: boolean };
    const nextArchived = archived !== undefined ? Boolean(archived) : true;

    const allFolders = await db
      .select({ id: folders.id, parentId: folders.parentId, isTrashed: folders.isTrashed })
      .from(folders)
      .where(eq(folders.tenantId, tenant.id));

    const target = allFolders.find((f) => f.id === folderId);
    if (!target) return res.status(404).json({ error: 'Folder not found.' });

    const targetIds = collectDescendantFolderIds(
      allFolders.filter((f) => !f.isTrashed),
      folderId,
    );

    await db
      .update(folders)
      .set({ isArchived: nextArchived, updatedAt: new Date() })
      .where(and(inArray(folders.id, targetIds), eq(folders.tenantId, tenant.id)));

    res.json({ isArchived: nextArchived, affectedFolderIds: targetIds });
  } catch (err) {
    console.error('Archive folder error:', err);
    res.status(500).json({ error: 'Failed to update folder archive state.' });
  }
});

// Move folder (+ subfolders & documents inside) to Trash or Restore from Trash
router.post('/folders/:id/trash', async (req: AuthedRequest, res) => {
  try {
    const tenant = req.auth!.tenant!;
    const folderId = Number(req.params.id);
    const { trashed } = req.body as { trashed?: boolean };
    const nextTrashed = trashed !== undefined ? Boolean(trashed) : true;

    const allFolders = await db
      .select()
      .from(folders)
      .where(eq(folders.tenantId, tenant.id));

    const target = allFolders.find((f) => f.id === folderId);
    if (!target) return res.status(404).json({ error: 'Folder not found.' });

    if (nextTrashed) {
      const activeTargetIds = collectDescendantFolderIds(
        allFolders.filter((f) => !f.isTrashed),
        folderId,
      );
      const now = new Date();
      await db
        .update(folders)
        .set({ isTrashed: true, trashedAt: now, updatedAt: now })
        .where(and(inArray(folders.id, activeTargetIds), eq(folders.tenantId, tenant.id)));

      await db
        .update(documents)
        .set({ isTrashed: true, trashedAt: now, updatedAt: now })
        .where(
          and(
            inArray(documents.folderId, activeTargetIds),
            eq(documents.tenantId, tenant.id),
            eq(documents.isTrashed, false),
          ),
        );

      return res.json({ isTrashed: true, affectedFolderIds: activeTargetIds });
    }

    const trashedTargetIds = collectDescendantFolderIds(
      allFolders.filter((f) => f.isTrashed),
      folderId,
    );

    // Restore from Trash: verify unique names against active folders
    const activeNames = new Set(
      allFolders
        .filter((f) => !f.isTrashed && !trashedTargetIds.includes(f.id))
        .map((f) => f.name.trim().toLowerCase()),
    );
    const conflicting = allFolders.find(
      (f) => trashedTargetIds.includes(f.id) && activeNames.has(f.name.trim().toLowerCase()),
    );
    if (conflicting) {
      return res.status(409).json({
        error: `Cannot restore because an active folder named "${conflicting.name}" already exists.`,
      });
    }

    // Preserve parentId if the parent folder still exists (even if currently in Trash),
    // so restoring the parent later automatically places this subfolder back inside it.
    const parentStillExists = target.parentId
      ? allFolders.some((f) => f.id === target.parentId)
      : false;

    const now = new Date();
    await db
      .update(folders)
      .set({ isTrashed: false, trashedAt: null, updatedAt: now })
      .where(and(inArray(folders.id, trashedTargetIds), eq(folders.tenantId, tenant.id)));

    if (target.parentId && !parentStillExists) {
      await db
        .update(folders)
        .set({ parentId: null, updatedAt: now })
        .where(and(eq(folders.id, folderId), eq(folders.tenantId, tenant.id)));
    }

    await db
      .update(documents)
      .set({ isTrashed: false, trashedAt: null, updatedAt: now })
      .where(and(inArray(documents.folderId, trashedTargetIds), eq(documents.tenantId, tenant.id)));

    res.json({ isTrashed: false, affectedFolderIds: trashedTargetIds });
  } catch (err) {
    console.error('Trash folder error:', err);
    res.status(500).json({ error: 'Failed to update folder trash state.' });
  }
});

// Delete folder: moves to Trash if active, or permanently deletes folder + contents when already in Trash
router.delete('/folders/:id', async (req: AuthedRequest, res) => {
  try {
    const tenant = req.auth!.tenant!;
    const profile = req.auth!.profile;
    const folderId = Number(req.params.id);

    const allFolders = await db
      .select()
      .from(folders)
      .where(eq(folders.tenantId, tenant.id));

    const target = allFolders.find((f) => f.id === folderId);
    if (!target) return res.status(404).json({ error: 'Folder not found.' });

    if (!target.isTrashed) {
      const activeTargetIds = collectDescendantFolderIds(
        allFolders.filter((f) => !f.isTrashed),
        folderId,
      );
      const now = new Date();
      await db
        .update(folders)
        .set({ isTrashed: true, trashedAt: now, updatedAt: now })
        .where(and(inArray(folders.id, activeTargetIds), eq(folders.tenantId, tenant.id)));

      await db
        .update(documents)
        .set({ isTrashed: true, trashedAt: now, updatedAt: now })
        .where(
          and(
            inArray(documents.folderId, activeTargetIds),
            eq(documents.tenantId, tenant.id),
            eq(documents.isTrashed, false),
          ),
        );

      return res.json({ message: 'Folder moved to Trash.', trashed: true });
    }

    // Permanent delete from Trash: only delete trashed descendants, never already-restored active subfolders
    const trashedTargetIds = collectDescendantFolderIds(
      allFolders.filter((f) => f.isTrashed),
      folderId,
    );

    // Detach any already-restored active child folders so they become top-level safely
    await db
      .update(folders)
      .set({ parentId: null, updatedAt: new Date() })
      .where(
        and(
          inArray(folders.parentId, trashedTargetIds),
          eq(folders.tenantId, tenant.id),
          eq(folders.isTrashed, false),
        ),
      );

    const docsInside = await db
      .select()
      .from(documents)
      .where(and(inArray(documents.folderId, trashedTargetIds), eq(documents.tenantId, tenant.id)));

    for (const d of docsInside) {
      await deleteTenantObject(tenant.id, d.storageKey);
    }

    if (docsInside.length > 0) {
      await db
        .delete(documents)
        .where(and(inArray(documents.folderId, trashedTargetIds), eq(documents.tenantId, tenant.id)));
    }

    await db
      .delete(folders)
      .where(and(inArray(folders.id, trashedTargetIds), eq(folders.tenantId, tenant.id)));

    const usage = await syncTenantStorageUsage(tenant.id);

    await db.insert(auditLogs).values({
      tenantId: tenant.id,
      actorProfileId: profile.id,
      actorName: profile.fullName,
      actorRole: profile.role,
      action: 'FOLDER_DELETED_PERMANENTLY',
      targetType: 'folder',
      targetId: String(folderId),
      metadata: { name: target.name, deletedFolders: trashedTargetIds.length, deletedDocs: docsInside.length },
      ipAddress: req.ip || '',
    });

    res.json({ message: 'Folder permanently deleted.', storageUsage: usage });
  } catch (err) {
    console.error('Delete folder error:', err);
    res.status(500).json({ error: 'Failed to delete folder.' });
  }
});

// Categories CRUD
router.get('/categories', async (req: AuthedRequest, res) => {
  try {
    const tenant = req.auth!.tenant!;
    const list = await db
      .select()
      .from(categories)
      .where(eq(categories.tenantId, tenant.id))
      .orderBy(asc(categories.sortOrder), asc(categories.name));

    const docCounts = await db
      .select({
        categoryId: documents.categoryId,
        count: sql<number>`count(*)::int`,
      })
      .from(documents)
      .where(and(eq(documents.tenantId, tenant.id), eq(documents.isTrashed, false)))
      .groupBy(documents.categoryId);

    const countMap = new Map<number, number>();
    for (const row of docCounts) {
      if (row.categoryId !== null) countMap.set(row.categoryId, Number(row.count));
    }

    res.json({
      categories: list.map((c) => ({ ...c, documentCount: countMap.get(c.id) || 0 })),
    });
  } catch (err) {
    console.error('List categories error:', err);
    res.status(500).json({ error: 'Failed to fetch categories.' });
  }
});

router.post('/categories', requireTenantWriteAccess, async (req: AuthedRequest, res) => {
  try {
    const tenant = req.auth!.tenant!;
    const { name } = req.body as { name?: string };
    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Category name is required.' });
    }

    const cleanName = name.trim();
    const slug = slugify(cleanName) || `cat-${Date.now()}`;

    const [created] = await db
      .insert(categories)
      .values({
        tenantId: tenant.id,
        name: cleanName,
        slug,
        isDefault: false,
        sortOrder: 50,
      })
      .returning();

    res.status(201).json({ category: { ...created, documentCount: 0 } });
  } catch (err: unknown) {
    const pgCode = (err as { code?: string })?.code;
    if (pgCode === '23505') {
      return res.status(409).json({ error: 'A category with this name already exists.' });
    }
    console.error('Create category error:', err);
    res.status(500).json({ error: 'Failed to create category.' });
  }
});

// Storage usage breakdown
router.get('/storage', requireVisibleMenu('storage'), async (req: AuthedRequest, res) => {
  try {
    const tenant = req.auth!.tenant!;
    const usage = await syncTenantStorageUsage(tenant.id);
    const limitBytes = Number(tenant.storageLimitBytes);
    const usagePercent = limitBytes > 0 ? Math.min(100, Math.round((usage.usedBytes / limitBytes) * 1000) / 10) : 0;

    const docs = await db
      .select({
        extension: documents.extension,
        sizeBytes: documents.sizeBytes,
        categoryId: documents.categoryId,
        isTrashed: documents.isTrashed,
      })
      .from(documents)
      .where(eq(documents.tenantId, tenant.id));

    const cats = await db.select().from(categories).where(eq(categories.tenantId, tenant.id));
    const catMap = new Map(cats.map((c) => [c.id, c.name]));

    const byType = new Map<string, { extension: string; bytes: number; count: number }>();
    const byCategory = new Map<string, { category: string; bytes: number; count: number }>();

    for (const d of docs) {
      const ext = d.extension.toUpperCase();
      const tEntry = byType.get(ext) || { extension: ext, bytes: 0, count: 0 };
      tEntry.bytes += Number(d.sizeBytes);
      tEntry.count += 1;
      byType.set(ext, tEntry);

      const catName = d.categoryId ? catMap.get(d.categoryId) || 'General Documents' : 'General Documents';
      const cEntry = byCategory.get(catName) || { category: catName, bytes: 0, count: 0 };
      cEntry.bytes += Number(d.sizeBytes);
      cEntry.count += 1;
      byCategory.set(catName, cEntry);
    }

    res.json({
      usedBytes: usage.usedBytes,
      limitBytes,
      availableBytes: Math.max(0, limitBytes - usage.usedBytes),
      usagePercent,
      documentCount: usage.documentCount,
      byType: Array.from(byType.values()).sort((a, b) => b.bytes - a.bytes),
      byCategory: Array.from(byCategory.values()).sort((a, b) => b.bytes - a.bytes),
    });
  } catch (err) {
    console.error('Storage breakdown error:', err);
    res.status(500).json({ error: 'Failed to load storage usage.' });
  }
});

// Storage consumption trends over time for current tenant
router.get('/storage/trends', requireVisibleMenu('storage'), async (req: AuthedRequest, res) => {
  try {
    const tenant = req.auth!.tenant!;
    const rawRange = String(req.query.range || '30d');
    const range = (['30d', '90d', '6m', 'all'].includes(rawRange)
      ? rawRange
      : '30d') as '30d' | '90d' | '6m' | 'all';

    const trends = await computeTenantStorageTrends(tenant.id, range);
    res.json(trends);
  } catch (err) {
    console.error('Storage trends error:', err);
    res.status(500).json({ error: 'Failed to compute storage consumption trends.' });
  }
});

// Subscription & payment history for tenant
router.get('/subscription', requireVisibleMenu('subscription'), async (req: AuthedRequest, res) => {
  try {
    const tenant = req.auth!.tenant!;
    const subs = await db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.tenantId, tenant.id))
      .orderBy(desc(subscriptions.createdAt));

    const payHistory = await db
      .select()
      .from(payments)
      .where(eq(payments.tenantId, tenant.id))
      .orderBy(desc(payments.paidAt));

    res.json({
      currentSubscription: subs[0] || null,
      subscriptionHistory: subs,
      payments: payHistory,
      accountStatus: tenant.accountStatus,
      isWriteBlocked: req.auth!.isWriteBlocked,
      blockReason: req.auth!.blockReason,
    });
  } catch (err) {
    console.error('Tenant subscription error:', err);
    res.status(500).json({ error: 'Failed to load subscription information.' });
  }
});

// Mark tenant notifications as read
router.post('/notifications/read', async (req: AuthedRequest, res) => {
  try {
    const tenant = req.auth!.tenant!;
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.tenantId, tenant.id));
    res.json({ ok: true });
  } catch (err) {
    console.error('Mark notifications read error:', err);
    res.status(500).json({ error: 'Failed to mark notifications read.' });
  }
});

// List office users (Office Owner only)
router.get('/users', async (req: AuthedRequest, res) => {
  try {
    if (req.auth!.profile.role !== 'office_owner') {
      return res.status(403).json({ error: 'Only the office owner can view office team users.' });
    }
    const tenant = req.auth!.tenant!;
    const rows = await db
      .select({
        id: profiles.id,
        email: profiles.email,
        username: profiles.username,
        fullName: profiles.fullName,
        phone: profiles.phone,
        role: profiles.role,
        passwordHash: profiles.passwordHash,
        lastLoginAt: profiles.lastLoginAt,
        createdAt: profiles.createdAt,
      })
      .from(profiles)
      .where(eq(profiles.tenantId, tenant.id))
      .orderBy(asc(profiles.id));

    res.json({
      users: rows.map((u) => ({
        id: u.id,
        email: u.email,
        username: u.username,
        fullName: u.fullName,
        phone: u.phone,
        role: u.role,
        hasPassword: Boolean(u.passwordHash),
        lastLoginAt: u.lastLoginAt,
        createdAt: u.createdAt,
      })),
    });
  } catch (err) {
    console.error('List tenant users error:', err);
    res.status(500).json({ error: 'Failed to load office users.' });
  }
});

// Create an office staff user inside current tenant (Office Owner only)
router.post('/users', async (req: AuthedRequest, res) => {
  try {
    if (req.auth!.profile.role !== 'office_owner') {
      return res.status(403).json({ error: 'Only the office owner can create office staff accounts.' });
    }
    const tenant = req.auth!.tenant!;
    const { fullName, email, username, phone, password } = req.body as {
      fullName?: unknown;
      email?: unknown;
      username?: unknown;
      phone?: unknown;
      password?: unknown;
    };

    if (typeof fullName !== 'string' || !fullName.trim()) {
      return res.status(400).json({ error: 'Full name is required.' });
    }
    if (typeof email !== 'string' || !email.trim().includes('@')) {
      return res.status(400).json({ error: 'Valid email address is required.' });
    }
    if (typeof password !== 'string' || password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanUsername =
      typeof username === 'string' && username.trim()
        ? username.trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '_')
        : `${cleanEmail.split('@')[0].replace(/[^a-z0-9_.-]/g, '_')}_${Date.now().toString().slice(-4)}`;

    const [created] = await db
      .insert(profiles)
      .values({
        tenantId: tenant.id,
        email: cleanEmail,
        username: cleanUsername,
        fullName: fullName.trim(),
        phone: typeof phone === 'string' ? phone.trim() : '',
        passwordHash: hashPassword(password),
        role: 'office_staff',
        language: req.auth!.profile.language || 'en',
        sessionTimeoutSeconds: 1800,
      })
      .returning();

    await db.insert(userRoles).values({
      profileId: created.id,
      tenantId: tenant.id,
      role: 'office_staff',
      assignedBy: req.auth!.profile.id,
    });

    await db.insert(auditLogs).values({
      tenantId: tenant.id,
      actorProfileId: req.auth!.profile.id,
      actorName: req.auth!.profile.fullName,
      actorRole: req.auth!.profile.role,
      action: 'OFFICE_USER_CREATED',
      targetType: 'profile',
      targetId: String(created.id),
      metadata: { targetEmail: created.email, role: 'office_staff' },
      ipAddress: req.ip || '',
    });

    res.status(201).json({
      user: {
        id: created.id,
        email: created.email,
        username: created.username,
        fullName: created.fullName,
        phone: created.phone,
        role: created.role,
        hasPassword: true,
        lastLoginAt: created.lastLoginAt,
        createdAt: created.createdAt,
      },
    });
  } catch (err: unknown) {
    const pgCode = (err as { code?: string })?.code;
    if (pgCode === '23505') {
      return res.status(409).json({ error: 'A user with this email or username already exists.' });
    }
    console.error('Create tenant user error:', err);
    res.status(500).json({ error: 'Failed to create office user.' });
  }
});

// Change password for a user belonging to current tenant (Office Owner only)
router.post('/users/:profileId/password', async (req: AuthedRequest, res) => {
  try {
    if (req.auth!.profile.role !== 'office_owner') {
      return res.status(403).json({ error: 'Only the office owner can change user passwords.' });
    }
    const tenant = req.auth!.tenant!;
    const targetId = Number(req.params.profileId);
    if (!Number.isFinite(targetId)) {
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
      .where(and(eq(profiles.id, targetId), eq(profiles.tenantId, tenant.id)))
      .limit(1);

    if (!target) {
      return res.status(404).json({ error: 'Office user not found.' });
    }

    if (target.role === 'super_admin') {
      return res.status(403).json({ error: 'Forbidden.' });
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
      .where(and(eq(profiles.id, target.id), eq(profiles.tenantId, tenant.id)));

    await db.insert(auditLogs).values({
      tenantId: tenant.id,
      actorProfileId: req.auth!.profile.id,
      actorName: req.auth!.profile.fullName,
      actorRole: req.auth!.profile.role,
      action: 'OWNER_USER_PASSWORD_CHANGED',
      targetType: 'profile',
      targetId: String(target.id),
      metadata: { targetEmail: target.email, targetRole: target.role },
      ipAddress: req.ip || '',
    });

    res.json({ message: `Password updated for ${target.fullName} (${target.email}).` });
  } catch (err) {
    console.error('Owner change user password error:', err);
    res.status(500).json({ error: 'Failed to update user password.' });
  }
});

// ==========================================
// NOOTAAYO PAPER WRITER & LETTERHEAD CONFIG
// ==========================================
function buildDefaultLetterhead(
  tenant: NonNullable<AuthedRequest['auth']>['tenant'],
  profile: NonNullable<AuthedRequest['auth']>['profile'],
) {
  const officeName = tenant?.officeName || 'Nootaayo Office';
  const officeAddress = tenant?.officeAddress || '';
  const addrParts = officeAddress
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const notaryCity = addrParts.length > 0 ? addrParts[addrParts.length - 1] : 'Muqdisho';
  const initials = officeName
    .split(/\s+/)
    .map((w) => w.replace(/[^A-Za-z0-9]/g, '')[0])
    .filter(Boolean)
    .join('')
    .toUpperCase()
    .slice(0, 5);

  return {
    tenantId: tenant!.id,
    officeName,
    officeTitleSo: `JAMHUURIYADDA FEDERAALKA SOOMAALIYA\n${officeName.toUpperCase()}`,
    officeTitleAr: 'جمهورية الصومال الفيدرالية\nمكتب توثيق العقود والاستشارات القانونية',
    officeTitleEn: `${officeName.toUpperCase()} PUBLIC NOTARY`,
    notaryCity,
    officeAddress,
    writerTitle: 'Avv.',
    writerName: profile.fullName || tenant?.ownerName || '',
    repPrefix: initials || 'NTY',
    footerBrand: '',
    logoDataUrl: null as string | null,
  };
}

function validateLogoDataUrl(raw: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined || raw === '') {
    return { ok: true, value: null };
  }
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Logo must be a valid image data URL.' };
  }
  const trimmed = raw.trim();
  const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/i.exec(trimmed);
  if (!match) {
    return { ok: false, error: 'Only PNG, JPG, or WEBP logos are allowed.' };
  }
  const decodedBytes = Buffer.from(match[2], 'base64').length;
  if (decodedBytes > 2 * 1024 * 1024) {
    return { ok: false, error: 'Office logo must be 2 MB or smaller.' };
  }
  return { ok: true, value: trimmed };
}

router.get('/paper-writer/letterhead', requireVisibleMenu('write_paper'), async (req: AuthedRequest, res) => {
  try {
    const tenant = req.auth!.tenant!;
    const defaults = buildDefaultLetterhead(tenant, req.auth!.profile);
    const [saved] = await db
      .select()
      .from(tenantLetterheads)
      .where(eq(tenantLetterheads.tenantId, tenant.id))
      .limit(1);

    if (!saved) {
      return res.json({ letterhead: defaults });
    }

    res.json({
      letterhead: {
        tenantId: tenant.id,
        officeName: tenant.officeName,
        officeTitleSo: saved.officeTitleSo || defaults.officeTitleSo,
        officeTitleAr: saved.officeTitleAr || defaults.officeTitleAr,
        officeTitleEn: saved.officeTitleEn || defaults.officeTitleEn,
        notaryCity: saved.notaryCity || defaults.notaryCity,
        officeAddress: saved.officeAddress || defaults.officeAddress,
        writerTitle: saved.writerTitle || defaults.writerTitle,
        writerName: saved.writerName || defaults.writerName,
        repPrefix: saved.repPrefix || defaults.repPrefix,
        footerBrand: saved.footerBrand ?? '',
        logoDataUrl: saved.logoDataUrl ?? null,
        updatedAt: saved.updatedAt,
      },
    });
  } catch (err) {
    console.error('Fetch paper letterhead error:', err);
    res.status(500).json({ error: 'Failed to load office letterhead settings.' });
  }
});

router.put('/paper-writer/letterhead', requireVisibleMenu('write_paper'), async (req: AuthedRequest, res) => {
  try {
    const tenant = req.auth!.tenant!;
    const body = (req.body || {}) as Record<string, unknown>;
    const logoCheck = validateLogoDataUrl(body.logoDataUrl);
    if (logoCheck.ok === false) {
      return res.status(400).json({ error: logoCheck.error });
    }

    const defaults = buildDefaultLetterhead(tenant, req.auth!.profile);
    const cleanStr = (val: unknown, fallback: string, maxLen = 400) =>
      typeof val === 'string' ? val.trim().slice(0, maxLen) : fallback;

    const payload = {
      officeTitleSo: cleanStr(body.officeTitleSo, defaults.officeTitleSo, 500),
      officeTitleAr: cleanStr(body.officeTitleAr, defaults.officeTitleAr, 500),
      officeTitleEn: cleanStr(body.officeTitleEn, defaults.officeTitleEn, 300),
      notaryCity: cleanStr(body.notaryCity, defaults.notaryCity, 120),
      officeAddress: cleanStr(body.officeAddress, defaults.officeAddress, 300),
      writerTitle: cleanStr(body.writerTitle, defaults.writerTitle, 40),
      writerName: cleanStr(body.writerName, defaults.writerName, 160),
      repPrefix: cleanStr(body.repPrefix, defaults.repPrefix, 20).toUpperCase().replace(/[^A-Z0-9_-]/g, '') || defaults.repPrefix,
      footerBrand: cleanStr(body.footerBrand, '', 160),
      logoDataUrl: logoCheck.value,
      updatedBy: req.auth!.profile.id,
      updatedAt: new Date(),
    };

    const [saved] = await db
      .insert(tenantLetterheads)
      .values({
        tenantId: tenant.id,
        ...payload,
      })
      .onConflictDoUpdate({
        target: tenantLetterheads.tenantId,
        set: payload,
      })
      .returning();

    await db.insert(auditLogs).values({
      tenantId: tenant.id,
      actorProfileId: req.auth!.profile.id,
      actorName: req.auth!.profile.fullName,
      actorRole: req.auth!.profile.role,
      action: 'PAPER_LETTERHEAD_UPDATED',
      targetType: 'tenant_letterhead',
      targetId: String(saved.id),
      metadata: {
        writerTitle: saved.writerTitle,
        writerName: saved.writerName,
        hasLogo: Boolean(saved.logoDataUrl),
      },
      ipAddress: req.ip || '',
    });

    res.json({
      letterhead: {
        tenantId: tenant.id,
        officeName: tenant.officeName,
        officeTitleSo: saved.officeTitleSo,
        officeTitleAr: saved.officeTitleAr,
        officeTitleEn: saved.officeTitleEn,
        notaryCity: saved.notaryCity,
        officeAddress: saved.officeAddress,
        writerTitle: saved.writerTitle,
        writerName: saved.writerName,
        repPrefix: saved.repPrefix,
        footerBrand: saved.footerBrand,
        logoDataUrl: saved.logoDataUrl ?? null,
        updatedAt: saved.updatedAt,
      },
    });
  } catch (err) {
    console.error('Update paper letterhead error:', err);
    res.status(500).json({ error: 'Failed to save office letterhead settings.' });
  }
});

router.get('/paper-writer/drafts', requireVisibleMenu('write_paper'), async (req: AuthedRequest, res) => {
  try {
    const tenant = req.auth!.tenant!;
    const rows = await db
      .select()
      .from(paperDrafts)
      .where(eq(paperDrafts.tenantId, tenant.id))
      .orderBy(desc(paperDrafts.updatedAt))
      .limit(50);

    res.json({ drafts: rows });
  } catch (err) {
    console.error('List paper drafts error:', err);
    res.status(500).json({ error: 'Failed to list saved paper drafts.' });
  }
});

router.post('/paper-writer/drafts', requireVisibleMenu('write_paper'), async (req: AuthedRequest, res) => {
  try {
    const tenant = req.auth!.tenant!;
    const body = (req.body || {}) as Record<string, unknown>;
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 220) : '';
    if (!title) {
      return res.status(400).json({ error: 'Paper draft title is required.' });
    }
    const paperType = typeof body.paperType === 'string' ? body.paperType.trim().slice(0, 50) : 'kala_gadasho';
    const assetType = typeof body.assetType === 'string' ? body.assetType.trim().slice(0, 50) : 'dhul';
    const referenceNumber =
      typeof body.referenceNumber === 'string' ? body.referenceNumber.trim().slice(0, 100) : '';
    const fileFormat = body.fileFormat === 'docx' ? 'docx' : 'pdf';
    const formData =
      body.formData && typeof body.formData === 'object' && !Array.isArray(body.formData)
        ? (body.formData as Record<string, unknown>)
        : {};
    const generatedText =
      body.generatedText && typeof body.generatedText === 'object' && !Array.isArray(body.generatedText)
        ? (body.generatedText as Record<string, unknown>)
        : {};

    let validDocumentId: number | null = null;
    if (body.documentId !== undefined && body.documentId !== null) {
      const candidateId = Number(body.documentId);
      if (Number.isFinite(candidateId)) {
        const [ownedDoc] = await db
          .select({ id: documents.id })
          .from(documents)
          .where(and(eq(documents.id, candidateId), eq(documents.tenantId, tenant.id)))
          .limit(1);
        if (ownedDoc) {
          validDocumentId = ownedDoc.id;
        }
      }
    }

    const [created] = await db
      .insert(paperDrafts)
      .values({
        tenantId: tenant.id,
        createdBy: req.auth!.profile.id,
        documentId: validDocumentId,
        paperType,
        assetType,
        title,
        referenceNumber,
        fileFormat,
        formData,
        generatedText,
      })
      .returning();

    res.status(201).json({ draft: created });
  } catch (err) {
    console.error('Create paper draft error:', err);
    res.status(500).json({ error: 'Failed to save paper draft.' });
  }
});

router.patch('/paper-writer/drafts/:id', requireVisibleMenu('write_paper'), async (req: AuthedRequest, res) => {
  try {
    const tenant = req.auth!.tenant!;
    const draftId = Number(req.params.id);
    if (!Number.isFinite(draftId)) {
      return res.status(400).json({ error: 'Invalid draft ID.' });
    }
    const [existing] = await db
      .select()
      .from(paperDrafts)
      .where(and(eq(paperDrafts.id, draftId), eq(paperDrafts.tenantId, tenant.id)))
      .limit(1);
    if (!existing) {
      return res.status(404).json({ error: 'Paper draft not found.' });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (typeof body.title === 'string' && body.title.trim()) {
      updates.title = body.title.trim().slice(0, 220);
    }
    if (typeof body.paperType === 'string' && body.paperType.trim()) {
      updates.paperType = body.paperType.trim().slice(0, 50);
    }
    if (typeof body.assetType === 'string' && body.assetType.trim()) {
      updates.assetType = body.assetType.trim().slice(0, 50);
    }
    if (typeof body.referenceNumber === 'string') {
      updates.referenceNumber = body.referenceNumber.trim().slice(0, 100);
    }
    if (body.fileFormat === 'docx' || body.fileFormat === 'pdf') {
      updates.fileFormat = body.fileFormat;
    }
    if (body.formData && typeof body.formData === 'object' && !Array.isArray(body.formData)) {
      updates.formData = body.formData as Record<string, unknown>;
    }
    if (body.generatedText && typeof body.generatedText === 'object' && !Array.isArray(body.generatedText)) {
      updates.generatedText = body.generatedText as Record<string, unknown>;
    }
    if (body.documentId !== undefined) {
      if (body.documentId === null) {
        updates.documentId = null;
      } else {
        const candidateId = Number(body.documentId);
        if (Number.isFinite(candidateId)) {
          const [ownedDoc] = await db
            .select({ id: documents.id })
            .from(documents)
            .where(and(eq(documents.id, candidateId), eq(documents.tenantId, tenant.id)))
            .limit(1);
          if (ownedDoc) {
            updates.documentId = ownedDoc.id;
          }
        }
      }
    }

    const [updated] = await db
      .update(paperDrafts)
      .set(updates)
      .where(and(eq(paperDrafts.id, draftId), eq(paperDrafts.tenantId, tenant.id)))
      .returning();

    res.json({ draft: updated });
  } catch (err) {
    console.error('Update paper draft error:', err);
    res.status(500).json({ error: 'Failed to update paper draft.' });
  }
});

router.delete('/paper-writer/drafts/:id', requireVisibleMenu('write_paper'), async (req: AuthedRequest, res) => {
  try {
    const tenant = req.auth!.tenant!;
    const draftId = Number(req.params.id);
    if (!Number.isFinite(draftId)) {
      return res.status(400).json({ error: 'Invalid draft ID.' });
    }
    const deleted = await db
      .delete(paperDrafts)
      .where(and(eq(paperDrafts.id, draftId), eq(paperDrafts.tenantId, tenant.id)))
      .returning({ id: paperDrafts.id });

    if (deleted.length === 0) {
      return res.status(404).json({ error: 'Paper draft not found.' });
    }
    res.json({ deletedId: draftId });
  } catch (err) {
    console.error('Delete paper draft error:', err);
    res.status(500).json({ error: 'Failed to delete paper draft.' });
  }
});

export default router;
