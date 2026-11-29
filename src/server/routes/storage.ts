import { Router } from 'express';
import { and, eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { documents, tenants } from '../../db/schema.ts';
import { verifySignedStorageToken } from '../security.ts';
import { downloadTenantObjectBuffer } from '../storage-provider.ts';

const router = Router();

// Signed private file streaming (enforces HMAC signature, expiration, and tenant isolation)
router.get('/signed/:documentId', async (req, res) => {
  try {
    const documentId = Number(req.params.documentId);
    const tenantId = Number(req.query.tenantId);
    const disposition = String(req.query.disposition || 'inline');
    const expires = Number(req.query.expires);
    const token = String(req.query.token || '');

    if (
      !Number.isFinite(documentId) ||
      !Number.isFinite(tenantId) ||
      !verifySignedStorageToken(token, documentId, tenantId, disposition, expires)
    ) {
      return res.status(403).json({ error: 'Invalid or expired signed storage URL.' });
    }

    const [doc] = await db
      .select()
      .from(documents)
      .where(and(eq(documents.id, documentId), eq(documents.tenantId, tenantId)))
      .limit(1);

    if (!doc) {
      return res.status(404).json({ error: 'Document not found.' });
    }

    const [tenant] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
    if (!tenant) {
      return res.status(404).json({ error: 'Tenant not found.' });
    }

    if (
      (tenant.accountStatus === 'blocked' || tenant.accountStatus === 'suspended') &&
      !tenant.allowDownloadWhenBlocked
    ) {
      return res.status(403).json({
        error: 'Downloads are currently disabled for this account by platform policy.',
      });
    }

    const fileBuffer = await downloadTenantObjectBuffer(tenantId, doc.storageKey);
    if (!fileBuffer) {
      return res.status(404).json({ error: 'Stored file object missing on storage volume.' });
    }

    res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
    res.setHeader('Content-Length', String(fileBuffer.length));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');

    const safeDownloadName = doc.originalFilename.replace(/["\r\n]/g, '_');
    res.setHeader(
      'Content-Disposition',
      `${disposition === 'attachment' ? 'attachment' : 'inline'}; filename="${safeDownloadName}"`,
    );

    res.send(fileBuffer);
  } catch (err) {
    console.error('Signed storage error:', err);
    res.status(500).json({ error: 'Storage retrieval failed.' });
  }
});

// Public share link endpoint (only when explicitly enabled with non-expired shareToken)
router.get('/shared/:shareToken', async (req, res) => {
  try {
    const { shareToken } = req.params;
    const [doc] = await db
      .select()
      .from(documents)
      .where(and(eq(documents.shareToken, shareToken), eq(documents.isTrashed, false)))
      .limit(1);

    if (!doc || !doc.shareExpiresAt || new Date(doc.shareExpiresAt) < new Date()) {
      return res.status(404).json({ error: 'Shared document link is invalid or expired.' });
    }

    const fileBuffer = await downloadTenantObjectBuffer(doc.tenantId, doc.storageKey);
    if (!fileBuffer) {
      return res.status(404).json({ error: 'File missing.' });
    }

    res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
    res.setHeader('Content-Length', String(fileBuffer.length));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${doc.originalFilename.replace(/["\r\n]/g, '_')}"`,
    );
    res.send(fileBuffer);
  } catch (err) {
    console.error('Shared document error:', err);
    res.status(500).json({ error: 'Failed to retrieve shared document.' });
  }
});

export default router;
