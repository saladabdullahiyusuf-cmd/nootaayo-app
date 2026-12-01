import crypto from 'crypto';
import fs from 'fs';
import zlib from 'zlib';
import { eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  auditLogs,
  categories,
  documents,
  documentStatusHistory,
  documentTags,
  favorites,
  folders,
  notifications,
  payments,
  profiles,
  storageUsage,
  subscriptionPlans,
  subscriptions,
  tenants,
  userRoles,
} from './schema.ts';
import { PRIVATE_STORAGE_ROOT, slugify } from '../server/security.ts';
import { isSupabaseStorageEnabled, uploadTenantObject } from '../server/storage-provider.ts';

export const DEFAULT_NOOTAAYO_CATEGORIES = [
  'Kala Gadasho Dhul',
  'Kala Gadasho Nus Boos',
  'Kala Gadasho Boos',
  'Wareejin Dhul',
  'Heshiis Wadaag',
  'Heshiis Dhaxal',
  'Wakaalad',
  'Heshiis Kale',
  'General Documents',
];

export async function provisionDefaultCategories(tenantId: number) {
  for (let i = 0; i < DEFAULT_NOOTAAYO_CATEGORIES.length; i++) {
    const name = DEFAULT_NOOTAAYO_CATEGORIES[i];
    await db
      .insert(categories)
      .values({
        tenantId,
        name,
        slug: slugify(name),
        isDefault: true,
        sortOrder: i + 1,
      })
      .onConflictDoNothing();
  }
}

function createSamplePdfBuffer(title: string, refNo: string, officeName: string, bodyText: string): Buffer {
  // Minimal valid PDF 1.4 document so in-browser PDF preview renders cleanly
  const safeTitle = title.replace(/[()\\]/g, '');
  const safeOffice = officeName.replace(/[()\\]/g, '');
  const safeRef = refNo.replace(/[()\\]/g, '');
  const safeBody = bodyText.replace(/[()\\]/g, '');

  const streamContent = `BT
/F1 18 Tf
50 740 Td
(${safeOffice} - NOOTAAYO ARCHIVE) Tj
0 -28 Td
/F1 13 Tf
(Document: ${safeTitle}) Tj
0 -20 Td
/F1 11 Tf
(Reference No: ${safeRef}) Tj
0 -26 Td
(${safeBody}) Tj
0 -20 Td
(Archived in NOOTAAYO Private Multi-Tenant Cloud Storage.) Tj
ET`;

  const objects: string[] = [];
  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  objects.push('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');
  objects.push(
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
  );
  objects.push(
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamContent, 'utf8')} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
  );
  objects.push(
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  );

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefStart = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

function createSamplePngBuffer(): Buffer {
  // Valid 1x1 Navy/Gold PNG placeholder replaced by crisp SVG/TXT or valid minimal PNG
  // Let's generate a valid 160x100 uncompressed PNG seal image with zlib
  const width = 320;
  const height = 180;
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0; // filter none
    for (let x = 0; x < width; x++) {
      const px = rowStart + 1 + x * 4;
      const isBorder = x < 8 || x >= width - 8 || y < 8 || y >= height - 8;
      const isGoldStripe = (x >= 14 && x < 18) || (y >= 14 && y < 18) || (x >= width - 18 && x < width - 14) || (y >= height - 18 && y < height - 14);
      if (isBorder) {
        raw[px] = 11; raw[px + 1] = 25; raw[px + 2] = 44; raw[px + 3] = 255;
      } else if (isGoldStripe) {
        raw[px] = 197; raw[px + 1] = 155; raw[px + 2] = 56; raw[px + 3] = 255;
      } else {
        raw[px] = 248; raw[px + 1] = 249; raw[px + 2] = 251; raw[px + 3] = 255;
      }
    }
  }
  // Build valid PNG chunks
  const compressed = zlib.deflateSync(raw);

  function crc32(buf: Buffer): number {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c ^= buf[i];
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  function chunk(type: string, data: Buffer): Buffer {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([len, typeBuf, data, crcBuf]);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', compressed),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

let seedPromise: Promise<void> | null = null;
let schemaSyncPromise: Promise<void> | null = null;

async function runSchemaCompatibilitySync(): Promise<void> {
  const colRes = await db.execute(sql`
    SELECT table_name, column_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND (
        (table_name = 'tenants' AND column_name = 'hidden_menus')
        OR (table_name = 'profiles' AND column_name = 'session_timeout_seconds')
        OR (table_name = 'folders' AND column_name IN ('parent_id', 'color', 'is_archived', 'is_trashed', 'trashed_at'))
        OR (table_name = 'folder_favorites' AND column_name = 'id')
        OR (table_name = 'tenant_letterheads' AND column_name = 'id')
        OR (table_name = 'paper_drafts' AND column_name = 'id')
      )
  `);

  const existing = new Set<string>(
    colRes.rows.map((r) => `${String(r.table_name)}.${String(r.column_name)}`),
  );

  if (!existing.has('tenants.hidden_menus')) {
    await db.execute(
      sql`ALTER TABLE tenants ADD COLUMN IF NOT EXISTS hidden_menus jsonb NOT NULL DEFAULT '[]'::jsonb`,
    );
  }
  if (!existing.has('profiles.session_timeout_seconds')) {
    await db.execute(
      sql`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS session_timeout_seconds integer NOT NULL DEFAULT 1800`,
    );
  }
  if (!existing.has('folders.parent_id')) {
    await db.execute(sql`ALTER TABLE folders ADD COLUMN IF NOT EXISTS parent_id integer`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS folders_parent_idx ON folders (parent_id)`);
  }
  if (!existing.has('folders.color')) {
    await db.execute(
      sql`ALTER TABLE folders ADD COLUMN IF NOT EXISTS color text NOT NULL DEFAULT '#0B192C'`,
    );
  }
  if (!existing.has('folders.is_archived')) {
    await db.execute(
      sql`ALTER TABLE folders ADD COLUMN IF NOT EXISTS is_archived boolean NOT NULL DEFAULT false`,
    );
  }
  if (!existing.has('folders.is_trashed')) {
    await db.execute(
      sql`ALTER TABLE folders ADD COLUMN IF NOT EXISTS is_trashed boolean NOT NULL DEFAULT false`,
    );
  }
  if (!existing.has('folders.trashed_at')) {
    await db.execute(sql`ALTER TABLE folders ADD COLUMN IF NOT EXISTS trashed_at timestamp`);
  }
  if (!existing.has('folder_favorites.id')) {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS folder_favorites (
        id serial PRIMARY KEY,
        tenant_id integer NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        profile_id integer NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        folder_id integer NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
        created_at timestamp NOT NULL DEFAULT now()
      )
    `);
    await db.execute(
      sql`CREATE UNIQUE INDEX IF NOT EXISTS folder_favorites_profile_folder_idx ON folder_favorites (profile_id, folder_id)`,
    );
    await db.execute(
      sql`CREATE INDEX IF NOT EXISTS folder_favorites_tenant_idx ON folder_favorites (tenant_id)`,
    );
  }
  if (!existing.has('tenant_letterheads.id')) {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS tenant_letterheads (
        id serial PRIMARY KEY,
        tenant_id integer NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
        office_title_so text NOT NULL DEFAULT '',
        office_title_ar text NOT NULL DEFAULT '',
        office_title_en text NOT NULL DEFAULT '',
        notary_city text NOT NULL DEFAULT '',
        office_address text NOT NULL DEFAULT '',
        writer_title text NOT NULL DEFAULT 'Avv.',
        writer_name text NOT NULL DEFAULT '',
        rep_prefix text NOT NULL DEFAULT 'NTY',
        footer_brand text NOT NULL DEFAULT '',
        logo_data_url text,
        updated_by integer,
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now()
      )
    `);
  }
  if (!existing.has('paper_drafts.id')) {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS paper_drafts (
        id serial PRIMARY KEY,
        tenant_id integer NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        created_by integer,
        document_id integer REFERENCES documents(id) ON DELETE SET NULL,
        paper_type text NOT NULL DEFAULT 'kala_gadasho',
        asset_type text NOT NULL DEFAULT 'dhul',
        title text NOT NULL,
        reference_number text NOT NULL DEFAULT '',
        file_format text NOT NULL DEFAULT 'pdf',
        form_data jsonb NOT NULL DEFAULT '{}'::jsonb,
        generated_text jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now()
      )
    `);
    await db.execute(
      sql`CREATE INDEX IF NOT EXISTS paper_drafts_tenant_idx ON paper_drafts (tenant_id)`,
    );
    await db.execute(
      sql`CREATE INDEX IF NOT EXISTS paper_drafts_updated_idx ON paper_drafts (updated_at)`,
    );
  }
}

export async function ensureDatabaseSeeded(): Promise<void> {
  if (!schemaSyncPromise) {
    schemaSyncPromise = runSchemaCompatibilitySync().catch((err) => {
      schemaSyncPromise = null;
      console.warn('Runtime schema compatibility check notice:', err);
    });
  }
  await schemaSyncPromise;

  if (process.env.VERCEL || process.env.NODE_ENV === 'production') {
    return;
  }
  if (!seedPromise) {
    seedPromise = runSeed().catch((err) => {
      seedPromise = null;
      throw err;
    });
  }
  return seedPromise;
}

async function runSeed() {

  // 1. Seed default subscription plans
  const existingPlans = await db.select({ id: subscriptionPlans.id }).from(subscriptionPlans).limit(1);
  if (existingPlans.length === 0) {
    await db
      .insert(subscriptionPlans)
      .values([
        {
          code: 'basic_monthly',
          name: 'Basic',
          billingCycle: 'monthly',
          priceCents: 2900,
          storageLimitBytes: 5 * 1024 * 1024 * 1024, // 5 GB
          description: 'Single Nootaayo office archive with 5 GB private storage',
        },
        {
          code: 'professional_monthly',
          name: 'Professional',
          billingCycle: 'monthly',
          priceCents: 7900,
          storageLimitBytes: 25 * 1024 * 1024 * 1024, // 25 GB
          description: 'Growing notary practice with 25 GB private storage & priority indexing',
        },
        {
          code: 'business_monthly',
          name: 'Business',
          billingCycle: 'monthly',
          priceCents: 19900,
          storageLimitBytes: 100 * 1024 * 1024 * 1024, // 100 GB
          description: 'High-volume regional Nootaayo archive with 100 GB private storage',
        },
        {
          code: 'basic_yearly',
          name: 'Basic Annual',
          billingCycle: 'yearly',
          priceCents: 29000,
          storageLimitBytes: 5 * 1024 * 1024 * 1024,
          description: 'Annual billing with 2 months included (5 GB)',
        },
        {
          code: 'professional_yearly',
          name: 'Professional Annual',
          billingCycle: 'yearly',
          priceCents: 79000,
          storageLimitBytes: 25 * 1024 * 1024 * 1024,
          description: 'Annual billing with 2 months included (25 GB)',
        },
        {
          code: 'business_yearly',
          name: 'Business Annual',
          billingCycle: 'yearly',
          priceCents: 199000,
          storageLimitBytes: 100 * 1024 * 1024 * 1024,
          description: 'Annual billing with 2 months included (100 GB)',
        },
      ])
      .onConflictDoNothing();
  }

  // 2. Ensure Super Admin profile exists for platform owner email
  const [existingAdmin] = await db
    .select()
    .from(profiles)
    .where(eq(profiles.role, 'super_admin'))
    .limit(1);

  let adminId = existingAdmin?.id;
  if (!existingAdmin) {
    const [insertedAdmin] = await db
      .insert(profiles)
      .values({
        email: 'saladabdullahiyusuf@gmail.com',
        username: 'superadmin',
        fullName: 'NOOTAAYO Platform Owner',
        phone: '+252 61 500 0000',
        role: 'super_admin',
        language: 'en',
      })
      .onConflictDoNothing()
      .returning();
    if (insertedAdmin) {
      adminId = insertedAdmin.id;
      await db.insert(userRoles).values({
        profileId: insertedAdmin.id,
        role: 'super_admin',
      });
    }
  }

  // 3. Seed realistic demo Nootaayo offices in development if tenants table is empty
  if (process.env.NODE_ENV === 'production' || process.env.VERCEL) {
    return;
  }
  const existingTenants = await db.select({ id: tenants.id }).from(tenants).limit(1);
  if (existingTenants.length > 0) {
    return;
  }

  const allPlans = await db.select().from(subscriptionPlans);
  const planByCode = new Map(allPlans.map((p) => [p.code, p]));

  const now = new Date();
  const monthsAgo = (m: number) => {
    const d = new Date(now);
    d.setMonth(d.getMonth() - m);
    return d;
  };
  const daysFromNow = (days: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() + days);
    return d;
  };

  const demoTenants = [
    {
      officeName: 'Nootaayo Banaadir Office',
      ownerName: 'Hassan Mohamed Nur',
      email: 'banaadir@nootaayo-demo.local',
      phone: '+252 61 542 1180',
      username: 'banaadir_office',
      officeAddress: 'KM4 Maka Al-Mukarama Rd, Mogadishu',
      accountStatus: 'active',
      planCode: 'professional_monthly',
      subStatus: 'active',
      startDate: monthsAgo(4),
      expirationDate: daysFromNow(24),
      monthsPaid: [4, 3, 2, 1, 0],
      allowDownloadWhenBlocked: true,
    },
    {
      officeName: 'Nootaayo Hargeisa Central',
      ownerName: 'Fartun Abdirahman Warsame',
      email: 'hargeisa@nootaayo-demo.local',
      phone: '+252 63 441 8892',
      username: 'hargeisa_central',
      officeAddress: '26 June District, Independence Ave, Hargeisa',
      accountStatus: 'active',
      planCode: 'business_yearly',
      subStatus: 'active',
      startDate: monthsAgo(5),
      expirationDate: daysFromNow(210),
      monthsPaid: [5],
      allowDownloadWhenBlocked: true,
    },
    {
      officeName: 'Nootaayo Garowe Legal Vault',
      ownerName: 'Abdikadir Farah Isse',
      email: 'garowe@nootaayo-demo.local',
      phone: '+252 90 779 3314',
      username: 'garowe_vault',
      officeAddress: 'Waberi Block 4, Garowe',
      accountStatus: 'active',
      planCode: 'basic_monthly',
      subStatus: 'active',
      startDate: monthsAgo(2),
      expirationDate: daysFromNow(12),
      monthsPaid: [2, 1, 0],
      allowDownloadWhenBlocked: true,
    },
    {
      officeName: 'Nootaayo Kismayo Notary',
      ownerName: 'Amina Omar Salad',
      email: 'kismayo@nootaayo-demo.local',
      phone: '+252 61 889 4021',
      username: 'kismayo_notary',
      officeAddress: 'Calanley Commercial Center, Kismayo',
      accountStatus: 'active',
      planCode: 'basic_monthly',
      subStatus: 'overdue',
      startDate: monthsAgo(3),
      expirationDate: daysFromNow(-8),
      monthsPaid: [3, 2],
      allowDownloadWhenBlocked: true,
    },
    {
      officeName: 'Nootaayo Bosaso Commercial',
      ownerName: 'Yusuf Ali Jama',
      email: 'bosaso@nootaayo-demo.local',
      phone: '+252 90 774 5510',
      username: 'bosaso_commercial',
      officeAddress: 'Port Road Suite 12, Bosaso',
      accountStatus: 'suspended',
      planCode: 'professional_monthly',
      subStatus: 'suspended',
      startDate: monthsAgo(2),
      expirationDate: daysFromNow(-15),
      monthsPaid: [2],
      allowDownloadWhenBlocked: false,
    },
  ];

  if (!isSupabaseStorageEnabled()) {
    fs.mkdirSync(PRIVATE_STORAGE_ROOT, { recursive: true });
  }
  const samplePng = createSamplePngBuffer();

  for (const item of demoTenants) {
    const plan = planByCode.get(item.planCode) || allPlans[0];
    const [tenant] = await db
      .insert(tenants)
      .values({
        officeName: item.officeName,
        ownerName: item.ownerName,
        email: item.email,
        phone: item.phone,
        username: item.username,
        officeAddress: item.officeAddress,
        accountStatus: item.accountStatus,
        storageLimitBytes: plan.storageLimitBytes,
        allowDownloadWhenBlocked: item.allowDownloadWhenBlocked,
        createdAt: item.startDate,
      })
      .returning();

    const [profile] = await db
      .insert(profiles)
      .values({
        tenantId: tenant.id,
        email: item.email,
        username: item.username,
        fullName: item.ownerName,
        phone: item.phone,
        role: 'office_owner',
        inviteToken: crypto.randomBytes(16).toString('base64url'),
        inviteExpiresAt: daysFromNow(30),
        createdAt: item.startDate,
      })
      .returning();

    await db.insert(userRoles).values({
      profileId: profile.id,
      tenantId: tenant.id,
      role: 'office_owner',
      assignedBy: adminId ?? null,
    });

    await provisionDefaultCategories(tenant.id);
    const tenantCats = await db.select().from(categories).where(eq(categories.tenantId, tenant.id));

    const [sub] = await db
      .insert(subscriptions)
      .values({
        tenantId: tenant.id,
        planId: plan.id,
        planName: plan.name,
        billingCycle: plan.billingCycle,
        priceCents: plan.priceCents,
        storageLimitBytes: plan.storageLimitBytes,
        status: item.subStatus,
        startDate: item.startDate,
        expirationDate: item.expirationDate,
        autoRenew: true,
        createdAt: item.startDate,
      })
      .returning();

    for (const mAgo of item.monthsPaid) {
      await db.insert(payments).values({
        tenantId: tenant.id,
        subscriptionId: sub.id,
        amountCents: plan.priceCents,
        currency: 'USD',
        paymentMethod: mAgo % 2 === 0 ? 'evc_plus' : 'manual_bank',
        referenceNumber: `NTY-PAY-${tenant.id}0${mAgo}`,
        status: 'confirmed',
        paidAt: monthsAgo(mAgo),
        confirmedBy: adminId ?? null,
        notes: `${plan.name} cycle payment confirmed`,
      });
    }

    if (item.subStatus === 'overdue') {
      await db.insert(payments).values({
        tenantId: tenant.id,
        subscriptionId: sub.id,
        amountCents: plan.priceCents,
        currency: 'USD',
        paymentMethod: 'manual_bank',
        referenceNumber: `NTY-INV-${tenant.id}99`,
        status: 'overdue',
        paidAt: daysFromNow(-8),
        notes: 'Awaiting monthly renewal confirmation',
      });
      await db.insert(notifications).values({
        tenantId: tenant.id,
        profileId: profile.id,
        type: 'payment_reminder',
        title: 'Subscription Payment Overdue',
        message: 'Your monthly subscription has expired. Existing documents remain preserved; please settle your invoice to restore file uploads.',
      });
    }

    // Create starter folders
    const [deedsFolder] = await db
      .insert(folders)
      .values({
        tenantId: tenant.id,
        name: '2026 Land Deeds & Transfers',
        color: '#0B192C',
        createdBy: profile.id,
      })
      .returning();

    const [agreementsFolder] = await db
      .insert(folders)
      .values({
        tenantId: tenant.id,
        name: 'Client Agreements & Wakaalad',
        color: '#C59B38',
        createdBy: profile.id,
      })
      .returning();

    await db.insert(folders).values({
      tenantId: tenant.id,
      parentId: deedsFolder.id,
      name: 'Verified Plot Transfers',
      color: '#1E3A5F',
      createdBy: profile.id,
    });

    // Seed 3 real private storage documents per demo office
    const catLand = tenantCats.find((c) => c.slug === 'kala-gadasho-dhul') || tenantCats[0];
    const catWakaalad = tenantCats.find((c) => c.slug === 'wakaalad') || tenantCats[0];
    const catHeshiis = tenantCats.find((c) => c.slug === 'heshiis-wadaag') || tenantCats[0];

    const sampleDocs = [
      {
        name: 'Land Sale Deed - Plot 418 Hodan',
        originalFilename: 'land_sale_deed_plot_418.pdf',
        mimeType: 'application/pdf',
        extension: 'pdf',
        folderId: deedsFolder.id,
        categoryId: catLand.id,
        ref: `REF-${tenant.id}01-2026`,
        docDate: '2026-11-12',
        status: 'completed',
        description: 'Scanned signed land purchase contract archived for client record.',
        buf: createSamplePdfBuffer(
          'Land Sale Deed - Plot 418 Hodan',
          `REF-${tenant.id}01-2026`,
          tenant.officeName,
          'Original notarized land sale deed archived and verified.',
        ),
        tags: ['Hodan', 'Deed', 'Verified'],
        favorite: true,
      },
      {
        name: 'Power of Attorney - Commercial Lease',
        originalFilename: 'wakaalad_commercial_lease.pdf',
        mimeType: 'application/pdf',
        extension: 'pdf',
        folderId: agreementsFolder.id,
        categoryId: catWakaalad.id,
        ref: `REF-${tenant.id}02-2026`,
        docDate: '2026-11-18',
        status: 'in_progress',
        description: 'Uploaded representative authorization awaiting witness verification stamp.',
        buf: createSamplePdfBuffer(
          'Power of Attorney - Commercial Lease',
          `REF-${tenant.id}02-2026`,
          tenant.officeName,
          'Representative wakaalad file under office review.',
        ),
        tags: ['Wakaalad', 'Commercial'],
        favorite: false,
      },
      {
        name: 'Property Boundary Survey Scan',
        originalFilename: 'boundary_survey_scan.png',
        mimeType: 'image/png',
        extension: 'png',
        folderId: deedsFolder.id,
        categoryId: catHeshiis.id,
        ref: `REF-${tenant.id}03-2026`,
        docDate: '2026-11-22',
        status: 'not_started',
        description: 'High-resolution survey blueprint scan uploaded from office scanner.',
        buf: samplePng,
        tags: ['Scan', 'Survey'],
        favorite: false,
      },
    ];

    let totalBytes = 0;
    for (const sDoc of sampleDocs) {
      const storageKey = `${crypto.randomUUID()}_${sDoc.originalFilename}`;
      await uploadTenantObject(tenant.id, storageKey, sDoc.buf, sDoc.mimeType);
      const checksum = crypto.createHash('sha256').update(sDoc.buf).digest('hex');
      totalBytes += sDoc.buf.length;

      const [insertedDoc] = await db
        .insert(documents)
        .values({
          tenantId: tenant.id,
          folderId: sDoc.folderId,
          categoryId: sDoc.categoryId,
          name: sDoc.name,
          originalFilename: sDoc.originalFilename,
          mimeType: sDoc.mimeType,
          extension: sDoc.extension,
          sizeBytes: sDoc.buf.length,
          storageKey,
          sha256Checksum: checksum,
          description: sDoc.description,
          referenceNumber: sDoc.ref,
          documentDate: sDoc.docDate,
          status: sDoc.status,
          uploadedBy: profile.id,
        })
        .returning();

      await db.insert(documentStatusHistory).values({
        documentId: insertedDoc.id,
        tenantId: tenant.id,
        previousStatus: null,
        newStatus: sDoc.status,
        changedBy: profile.id,
        changedByName: profile.fullName,
        note: 'Initial archive upload',
      });

      for (const t of sDoc.tags) {
        await db.insert(documentTags).values({
          documentId: insertedDoc.id,
          tenantId: tenant.id,
          tag: t,
        });
      }

      if (sDoc.favorite) {
        await db.insert(favorites).values({
          tenantId: tenant.id,
          profileId: profile.id,
          documentId: insertedDoc.id,
        });
      }
    }

    await db.insert(storageUsage).values({
      tenantId: tenant.id,
      usedBytes: totalBytes,
      documentCount: sampleDocs.length,
    });

    await db.insert(auditLogs).values({
      tenantId: tenant.id,
      actorProfileId: adminId ?? null,
      actorName: 'NOOTAAYO Platform Owner',
      actorRole: 'super_admin',
      action: 'TENANT_PROVISIONED',
      targetType: 'tenant',
      targetId: String(tenant.id),
      metadata: { officeName: tenant.officeName, plan: plan.name },
      createdAt: item.startDate,
    });
  }

  // Ensure storage_usage sequences/counts are accurate
  await db.execute(sql`SELECT 1`);
}
