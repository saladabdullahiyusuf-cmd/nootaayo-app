var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// server.ts
import dotenv3 from "dotenv";
import dns from "dns";
import express from "express";
import fs6 from "fs";
import path3 from "path";

// src/db/seed.ts
import crypto2 from "crypto";
import fs3 from "fs";
import zlib from "zlib";
import { eq, sql } from "drizzle-orm";

// src/db/index.ts
import dotenv from "dotenv";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

// src/db/schema.ts
var schema_exports = {};
__export(schema_exports, {
  auditLogs: () => auditLogs,
  categories: () => categories,
  documentStatusHistory: () => documentStatusHistory,
  documentStatusHistoryRelations: () => documentStatusHistoryRelations,
  documentTags: () => documentTags,
  documentTagsRelations: () => documentTagsRelations,
  documents: () => documents,
  documentsRelations: () => documentsRelations,
  favorites: () => favorites,
  folders: () => folders,
  notifications: () => notifications,
  payments: () => payments,
  profiles: () => profiles,
  storageUsage: () => storageUsage,
  subscriptionPlans: () => subscriptionPlans,
  subscriptions: () => subscriptions,
  tenants: () => tenants,
  tenantsRelations: () => tenantsRelations,
  userRoles: () => userRoles
});
import { relations } from "drizzle-orm";
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex
} from "drizzle-orm/pg-core";
var tenants = pgTable(
  "tenants",
  {
    id: serial("id").primaryKey(),
    officeName: text("office_name").notNull(),
    ownerName: text("owner_name").notNull(),
    email: text("email").notNull().unique(),
    phone: text("phone").notNull(),
    username: text("username").notNull().unique(),
    officeAddress: text("office_address").notNull().default(""),
    accountStatus: text("account_status").notNull().default("active"),
    // active | suspended | blocked
    storageLimitBytes: bigint("storage_limit_bytes", { mode: "number" }).notNull().default(5368709120),
    // 5 GB default
    allowDownloadWhenBlocked: boolean("allow_download_when_blocked").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull()
  },
  (table) => [
    index("tenants_status_idx").on(table.accountStatus),
    index("tenants_created_idx").on(table.createdAt)
  ]
);
var profiles = pgTable(
  "profiles",
  {
    id: serial("id").primaryKey(),
    uid: text("uid").unique(),
    // Firebase Auth UID when linked via Google Sign-In
    tenantId: integer("tenant_id").references(() => tenants.id, { onDelete: "cascade" }),
    email: text("email").notNull().unique(),
    username: text("username").unique(),
    fullName: text("full_name").notNull(),
    phone: text("phone").notNull().default(""),
    passwordHash: text("password_hash"),
    // scrypt salt:hash for email/username login
    role: text("role").notNull().default("office_owner"),
    // super_admin | office_owner | office_staff
    avatarUrl: text("avatar_url"),
    language: text("language").notNull().default("en"),
    // en | so | ar
    inviteToken: text("invite_token"),
    inviteExpiresAt: timestamp("invite_expires_at"),
    resetToken: text("reset_token"),
    resetExpiresAt: timestamp("reset_expires_at"),
    lastLoginAt: timestamp("last_login_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull()
  },
  (table) => [
    index("profiles_tenant_idx").on(table.tenantId),
    index("profiles_role_idx").on(table.role)
  ]
);
var userRoles = pgTable(
  "user_roles",
  {
    id: serial("id").primaryKey(),
    profileId: integer("profile_id").references(() => profiles.id, { onDelete: "cascade" }).notNull(),
    tenantId: integer("tenant_id").references(() => tenants.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    // super_admin | office_owner | office_staff
    assignedBy: integer("assigned_by"),
    createdAt: timestamp("created_at").defaultNow().notNull()
  },
  (table) => [index("user_roles_profile_idx").on(table.profileId)]
);
var subscriptionPlans = pgTable("subscription_plans", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(),
  // basic | professional | business | custom
  name: text("name").notNull(),
  billingCycle: text("billing_cycle").notNull().default("monthly"),
  // monthly | yearly | custom
  priceCents: integer("price_cents").notNull(),
  storageLimitBytes: bigint("storage_limit_bytes", { mode: "number" }).notNull(),
  description: text("description").notNull().default(""),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull()
});
var subscriptions = pgTable(
  "subscriptions",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id, { onDelete: "cascade" }).notNull(),
    planId: integer("plan_id").references(() => subscriptionPlans.id, { onDelete: "set null" }),
    planName: text("plan_name").notNull(),
    billingCycle: text("billing_cycle").notNull().default("monthly"),
    // monthly | yearly | custom
    priceCents: integer("price_cents").notNull(),
    storageLimitBytes: bigint("storage_limit_bytes", { mode: "number" }).notNull(),
    status: text("status").notNull().default("active"),
    // active | expired | overdue | suspended | cancelled
    startDate: timestamp("start_date").notNull().defaultNow(),
    expirationDate: timestamp("expiration_date").notNull(),
    autoRenew: boolean("auto_renew").notNull().default(true),
    reminderSentAt: timestamp("reminder_sent_at"),
    expirationNotifiedAt: timestamp("expiration_notified_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull()
  },
  (table) => [
    index("subscriptions_tenant_idx").on(table.tenantId),
    index("subscriptions_status_idx").on(table.status)
  ]
);
var payments = pgTable(
  "payments",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id, { onDelete: "cascade" }).notNull(),
    subscriptionId: integer("subscription_id").references(() => subscriptions.id, {
      onDelete: "set null"
    }),
    amountCents: integer("amount_cents").notNull(),
    currency: text("currency").notNull().default("USD"),
    paymentMethod: text("payment_method").notNull().default("manual_bank"),
    // manual_bank | evc_plus | zaad | edahab | card_future
    referenceNumber: text("reference_number").notNull().default(""),
    status: text("status").notNull().default("confirmed"),
    // pending | confirmed | overdue | refunded
    paidAt: timestamp("paid_at").defaultNow().notNull(),
    confirmedBy: integer("confirmed_by"),
    notes: text("notes").notNull().default(""),
    createdAt: timestamp("created_at").defaultNow().notNull()
  },
  (table) => [
    index("payments_tenant_idx").on(table.tenantId),
    index("payments_status_idx").on(table.status),
    index("payments_paid_at_idx").on(table.paidAt)
  ]
);
var folders = pgTable(
  "folders",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id, { onDelete: "cascade" }).notNull(),
    parentId: integer("parent_id"),
    name: text("name").notNull(),
    color: text("color").notNull().default("#0B192C"),
    createdBy: integer("created_by"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull()
  },
  (table) => [
    index("folders_tenant_idx").on(table.tenantId),
    index("folders_parent_idx").on(table.parentId)
  ]
);
var categories = pgTable(
  "categories",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id, { onDelete: "cascade" }).notNull(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    isDefault: boolean("is_default").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at").defaultNow().notNull()
  },
  (table) => [
    index("categories_tenant_idx").on(table.tenantId),
    uniqueIndex("categories_tenant_slug_idx").on(table.tenantId, table.slug)
  ]
);
var documents = pgTable(
  "documents",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id, { onDelete: "cascade" }).notNull(),
    folderId: integer("folder_id").references(() => folders.id, { onDelete: "set null" }),
    categoryId: integer("category_id").references(() => categories.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    originalFilename: text("original_filename").notNull(),
    mimeType: text("mime_type").notNull(),
    extension: text("extension").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    storageKey: text("storage_key").notNull(),
    sha256Checksum: text("sha256_checksum").notNull().default(""),
    description: text("description").notNull().default(""),
    referenceNumber: text("reference_number").notNull().default(""),
    documentDate: text("document_date").notNull().default(""),
    status: text("status").notNull().default("not_started"),
    // not_started | in_progress | completed
    statusChangedAt: timestamp("status_changed_at").defaultNow().notNull(),
    isArchived: boolean("is_archived").notNull().default(false),
    isTrashed: boolean("is_trashed").notNull().default(false),
    trashedAt: timestamp("trashed_at"),
    shareToken: text("share_token"),
    shareExpiresAt: timestamp("share_expires_at"),
    uploadedBy: integer("uploaded_by"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull()
  },
  (table) => [
    index("documents_tenant_idx").on(table.tenantId),
    index("documents_folder_idx").on(table.folderId),
    index("documents_category_idx").on(table.categoryId),
    index("documents_status_idx").on(table.status),
    index("documents_created_idx").on(table.createdAt)
  ]
);
var documentTags = pgTable(
  "document_tags",
  {
    id: serial("id").primaryKey(),
    documentId: integer("document_id").references(() => documents.id, { onDelete: "cascade" }).notNull(),
    tenantId: integer("tenant_id").references(() => tenants.id, { onDelete: "cascade" }).notNull(),
    tag: text("tag").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull()
  },
  (table) => [
    index("doc_tags_doc_idx").on(table.documentId),
    index("doc_tags_tenant_idx").on(table.tenantId)
  ]
);
var documentStatusHistory = pgTable(
  "document_status_history",
  {
    id: serial("id").primaryKey(),
    documentId: integer("document_id").references(() => documents.id, { onDelete: "cascade" }).notNull(),
    tenantId: integer("tenant_id").references(() => tenants.id, { onDelete: "cascade" }).notNull(),
    previousStatus: text("previous_status"),
    newStatus: text("new_status").notNull(),
    changedBy: integer("changed_by"),
    changedByName: text("changed_by_name").notNull().default("System"),
    note: text("note").notNull().default(""),
    changedAt: timestamp("changed_at").defaultNow().notNull()
  },
  (table) => [
    index("doc_status_hist_doc_idx").on(table.documentId),
    index("doc_status_hist_tenant_idx").on(table.tenantId)
  ]
);
var favorites = pgTable(
  "favorites",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id, { onDelete: "cascade" }).notNull(),
    profileId: integer("profile_id").references(() => profiles.id, { onDelete: "cascade" }).notNull(),
    documentId: integer("document_id").references(() => documents.id, { onDelete: "cascade" }).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull()
  },
  (table) => [
    uniqueIndex("favorites_profile_doc_idx").on(table.profileId, table.documentId),
    index("favorites_tenant_idx").on(table.tenantId)
  ]
);
var notifications = pgTable(
  "notifications",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id, { onDelete: "cascade" }),
    profileId: integer("profile_id").references(() => profiles.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    // payment_reminder | expiration_warning | account_blocked | account_reactivated | storage_warning | system
    title: text("title").notNull(),
    message: text("message").notNull(),
    isRead: boolean("is_read").notNull().default(false),
    createdAt: timestamp("created_at").defaultNow().notNull()
  },
  (table) => [index("notifications_tenant_idx").on(table.tenantId)]
);
var storageUsage = pgTable("storage_usage", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").references(() => tenants.id, { onDelete: "cascade" }).notNull().unique(),
  usedBytes: bigint("used_bytes", { mode: "number" }).notNull().default(0),
  documentCount: integer("document_count").notNull().default(0),
  updatedAt: timestamp("updated_at").defaultNow().notNull()
});
var auditLogs = pgTable(
  "audit_logs",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").references(() => tenants.id, { onDelete: "set null" }),
    actorProfileId: integer("actor_profile_id"),
    actorName: text("actor_name").notNull(),
    actorRole: text("actor_role").notNull(),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull().default(""),
    metadata: jsonb("metadata").$type().default({}),
    ipAddress: text("ip_address").notNull().default(""),
    createdAt: timestamp("created_at").defaultNow().notNull()
  },
  (table) => [
    index("audit_logs_tenant_idx").on(table.tenantId),
    index("audit_logs_created_idx").on(table.createdAt)
  ]
);
var tenantsRelations = relations(tenants, ({ many, one }) => ({
  profiles: many(profiles),
  subscriptions: many(subscriptions),
  payments: many(payments),
  folders: many(folders),
  categories: many(categories),
  documents: many(documents),
  storageUsage: one(storageUsage, {
    fields: [tenants.id],
    references: [storageUsage.tenantId]
  })
}));
var documentsRelations = relations(documents, ({ one, many }) => ({
  tenant: one(tenants, { fields: [documents.tenantId], references: [tenants.id] }),
  folder: one(folders, { fields: [documents.folderId], references: [folders.id] }),
  category: one(categories, { fields: [documents.categoryId], references: [categories.id] }),
  tags: many(documentTags),
  statusHistory: many(documentStatusHistory)
}));
var documentTagsRelations = relations(documentTags, ({ one }) => ({
  document: one(documents, { fields: [documentTags.documentId], references: [documents.id] })
}));
var documentStatusHistoryRelations = relations(documentStatusHistory, ({ one }) => ({
  document: one(documents, {
    fields: [documentStatusHistory.documentId],
    references: [documents.id]
  })
}));

// src/db/index.ts
if (!process.env.VERCEL) {
  dotenv.config({ override: true });
}
var createPool = () => {
  if (!global._postgresPool) {
    const useCloudSql = Boolean(process.env.SQL_HOST && !process.env.VERCEL);
    const supabaseDbUrl = process.env.SUPABASE_DB_URL?.trim();
    console.log(
      useCloudSql ? "[DB] Initializing Cloud SQL PostgreSQL pool" : "[DB] Initializing Supabase PostgreSQL pool"
    );
    global._postgresPool = useCloudSql ? new Pool({
      host: process.env.SQL_HOST,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      max: 10,
      connectionTimeoutMillis: 15e3
    }) : new Pool({
      connectionString: supabaseDbUrl,
      ssl: { rejectUnauthorized: false },
      max: 10,
      connectionTimeoutMillis: 15e3
    });
    global._postgresPool.on("error", (err) => {
      console.error("Unexpected error on idle SQL pool client:", err);
    });
  }
  return global._postgresPool;
};
var pool = createPool();
var db = drizzle(pool, { schema: schema_exports });

// src/server/security.ts
import crypto from "crypto";
import fs from "fs";
import path from "path";
function getSigningSecret() {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  if (!global._nootaayoSigningSecret) {
    global._nootaayoSigningSecret = crypto.randomBytes(32).toString("hex");
  }
  return global._nootaayoSigningSecret;
}
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}
function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(":")) return false;
  const [salt, keyHex] = storedHash.split(":");
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, "hex");
  const derived = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuf, derived);
}
function createSessionToken(payload, ttlSeconds = 86400) {
  const fullPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1e3) + ttlSeconds
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString("base64url");
  const sig = crypto.createHmac("sha256", getSigningSecret()).update(`session:${encoded}`).digest("base64url");
  return `nty.${encoded}.${sig}`;
}
function verifySessionToken(token) {
  if (!token || !token.startsWith("nty.")) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [, encoded, sig] = parts;
  const expectedSig = crypto.createHmac("sha256", getSigningSecret()).update(`session:${encoded}`).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1e3)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
function createSignedStorageUrl(documentId, tenantId, disposition = "inline", ttlSeconds = 300) {
  const expires = Math.floor(Date.now() / 1e3) + ttlSeconds;
  const payload = `${documentId}:${tenantId}:${disposition}:${expires}`;
  const token = crypto.createHmac("sha256", getSigningSecret()).update(`storage:${payload}`).digest("base64url");
  const url = `/api/storage/signed/${documentId}?tenantId=${tenantId}&disposition=${disposition}&expires=${expires}&token=${token}`;
  return { url, expiresAt: expires * 1e3 };
}
function verifySignedStorageToken(token, documentId, tenantId, disposition, expires) {
  if (!token || !expires || expires < Math.floor(Date.now() / 1e3)) {
    return false;
  }
  if (disposition !== "inline" && disposition !== "attachment") {
    return false;
  }
  const payload = `${documentId}:${tenantId}:${disposition}:${expires}`;
  const expected = crypto.createHmac("sha256", getSigningSecret()).update(`storage:${payload}`).digest("base64url");
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
var PRIVATE_STORAGE_ROOT = process.env.VERCEL ? path.resolve("/tmp", "private_storage", "tenants") : path.resolve(process.cwd(), "private_storage", "tenants");
function ensureTenantStorageDir(tenantId) {
  const safeTenantId = Math.floor(Number(tenantId));
  if (!Number.isFinite(safeTenantId) || safeTenantId <= 0) {
    throw new Error("Invalid tenant ID");
  }
  const dir = path.resolve(PRIVATE_STORAGE_ROOT, String(safeTenantId));
  if (!dir.startsWith(PRIVATE_STORAGE_ROOT + path.sep)) {
    throw new Error("Invalid storage path");
  }
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
function resolveTenantFilePath(tenantId, storageKey) {
  const tenantDir = ensureTenantStorageDir(tenantId);
  const cleanKey = path.basename(storageKey);
  const resolved = path.resolve(tenantDir, cleanKey);
  if (!resolved.startsWith(tenantDir + path.sep)) {
    throw new Error("Path traversal rejected");
  }
  return resolved;
}
var ALLOWED_EXTENSIONS = /* @__PURE__ */ new Set([
  "pdf",
  "docx",
  "doc",
  "jpg",
  "jpeg",
  "png",
  "webp",
  "xlsx",
  "xls",
  "csv",
  "txt"
]);
var MAX_SINGLE_FILE_BYTES = 50 * 1024 * 1024;
function sanitizeFilename(name) {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
}
function generateRandomToken() {
  return crypto.randomBytes(24).toString("base64url");
}
function slugify(text2) {
  return text2.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

// src/server/storage-provider.ts
import dotenv2 from "dotenv";
import fs2 from "fs";
import { createClient } from "@supabase/supabase-js";
if (!process.env.VERCEL) {
  dotenv2.config({ override: true });
}
function getStorageEnv() {
  return {
    url: process.env.SUPABASE_URL?.trim() || "",
    serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || "",
    bucketName: process.env.SUPABASE_STORAGE_BUCKET?.trim() || "nootaayo-vault"
  };
}
var supabaseAdmin = null;
var bucketReadyPromise = null;
function isSupabaseStorageEnabled() {
  if (process.env.SQL_HOST && !process.env.VERCEL) {
    return false;
  }
  const { url, serviceKey } = getStorageEnv();
  return Boolean(url && serviceKey);
}
function getSupabaseAdmin() {
  if (!supabaseAdmin) {
    const { url, serviceKey } = getStorageEnv();
    supabaseAdmin = createClient(url, serviceKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false
      }
    });
  }
  return supabaseAdmin;
}
async function ensurePrivateBucket() {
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
          fileSizeLimit: 52428800
          // 50 MB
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
function buildTenantObjectKey(tenantId, storageKey) {
  const safeTenantId = Math.floor(Number(tenantId));
  if (!Number.isFinite(safeTenantId) || safeTenantId <= 0) {
    throw new Error("Invalid tenant ID for storage path.");
  }
  if (!storageKey || storageKey.includes("..") || storageKey.includes("/") || storageKey.includes("\\")) {
    throw new Error("Invalid storage object key.");
  }
  return `tenants/${safeTenantId}/${storageKey}`;
}
async function uploadTenantObject(tenantId, storageKey, buffer, contentType = "application/octet-stream") {
  if (isSupabaseStorageEnabled()) {
    await ensurePrivateBucket();
    const client = getSupabaseAdmin();
    const objectKey = buildTenantObjectKey(tenantId, storageKey);
    const { error } = await client.storage.from(getStorageEnv().bucketName).upload(objectKey, buffer, {
      contentType,
      upsert: true
    });
    if (error) {
      throw new Error(`Supabase storage upload failed: ${error.message}`);
    }
    return;
  }
  const destPath = resolveTenantFilePath(tenantId, storageKey);
  fs2.writeFileSync(destPath, buffer);
}
async function downloadTenantObjectBuffer(tenantId, storageKey) {
  if (isSupabaseStorageEnabled()) {
    await ensurePrivateBucket();
    const client = getSupabaseAdmin();
    const objectKey = buildTenantObjectKey(tenantId, storageKey);
    const { data, error } = await client.storage.from(getStorageEnv().bucketName).download(objectKey);
    if (!error && data) {
      return Buffer.from(await data.arrayBuffer());
    }
  }
  const diskPath = resolveTenantFilePath(tenantId, storageKey);
  if (fs2.existsSync(diskPath)) {
    const buf = fs2.readFileSync(diskPath);
    if (isSupabaseStorageEnabled()) {
      try {
        await uploadTenantObject(tenantId, storageKey, buf);
      } catch {
      }
    }
    return buf;
  }
  return null;
}
async function copyTenantObject(tenantId, srcStorageKey, destStorageKey, contentType = "application/octet-stream") {
  if (isSupabaseStorageEnabled()) {
    const buf = await downloadTenantObjectBuffer(tenantId, srcStorageKey);
    if (!buf) return false;
    await uploadTenantObject(tenantId, destStorageKey, buf, contentType);
    return true;
  }
  const srcPath = resolveTenantFilePath(tenantId, srcStorageKey);
  if (!fs2.existsSync(srcPath)) return false;
  const destPath = resolveTenantFilePath(tenantId, destStorageKey);
  fs2.copyFileSync(srcPath, destPath);
  return true;
}
async function deleteTenantObject(tenantId, storageKey) {
  if (isSupabaseStorageEnabled()) {
    try {
      await ensurePrivateBucket();
      const client = getSupabaseAdmin();
      const objectKey = buildTenantObjectKey(tenantId, storageKey);
      await client.storage.from(getStorageEnv().bucketName).remove([objectKey]);
    } catch (err) {
      console.error("Supabase storage delete error:", err);
    }
  }
  try {
    const diskPath = resolveTenantFilePath(tenantId, storageKey);
    if (fs2.existsSync(diskPath)) {
      fs2.unlinkSync(diskPath);
    }
  } catch {
  }
}

// src/db/seed.ts
var DEFAULT_NOOTAAYO_CATEGORIES = [
  "Kala Gadasho Dhul",
  "Kala Gadasho Nus Boos",
  "Kala Gadasho Boos",
  "Wareejin Dhul",
  "Heshiis Wadaag",
  "Heshiis Dhaxal",
  "Wakaalad",
  "Heshiis Kale",
  "General Documents"
];
async function provisionDefaultCategories(tenantId) {
  for (let i = 0; i < DEFAULT_NOOTAAYO_CATEGORIES.length; i++) {
    const name = DEFAULT_NOOTAAYO_CATEGORIES[i];
    await db.insert(categories).values({
      tenantId,
      name,
      slug: slugify(name),
      isDefault: true,
      sortOrder: i + 1
    }).onConflictDoNothing();
  }
}
function createSamplePdfBuffer(title, refNo, officeName, bodyText) {
  const safeTitle = title.replace(/[()\\]/g, "");
  const safeOffice = officeName.replace(/[()\\]/g, "");
  const safeRef = refNo.replace(/[()\\]/g, "");
  const safeBody = bodyText.replace(/[()\\]/g, "");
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
  const objects = [];
  objects.push("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  objects.push("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");
  objects.push(
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n"
  );
  objects.push(
    `4 0 obj
<< /Length ${Buffer.byteLength(streamContent, "utf8")} >>
stream
${streamContent}
endstream
endobj
`
  );
  objects.push(
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n"
  );
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, "utf8"));
    pdf += obj;
  }
  const xrefStart = Buffer.byteLength(pdf, "utf8");
  pdf += `xref
0 ${objects.length + 1}
0000000000 65535 f 
`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n 
`;
  }
  pdf += `trailer
<< /Size ${objects.length + 1} /Root 1 0 R >>
startxref
${xrefStart}
%%EOF
`;
  return Buffer.from(pdf, "utf8");
}
function createSamplePngBuffer() {
  const width = 320;
  const height = 180;
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0;
    for (let x = 0; x < width; x++) {
      const px = rowStart + 1 + x * 4;
      const isBorder = x < 8 || x >= width - 8 || y < 8 || y >= height - 8;
      const isGoldStripe = x >= 14 && x < 18 || y >= 14 && y < 18 || x >= width - 18 && x < width - 14 || y >= height - 18 && y < height - 14;
      if (isBorder) {
        raw[px] = 11;
        raw[px + 1] = 25;
        raw[px + 2] = 44;
        raw[px + 3] = 255;
      } else if (isGoldStripe) {
        raw[px] = 197;
        raw[px + 1] = 155;
        raw[px + 2] = 56;
        raw[px + 3] = 255;
      } else {
        raw[px] = 248;
        raw[px + 1] = 249;
        raw[px + 2] = 251;
        raw[px + 3] = 255;
      }
    }
  }
  const compressed = zlib.deflateSync(raw);
  function crc32(buf) {
    let c = 4294967295;
    for (let i = 0; i < buf.length; i++) {
      c ^= buf[i];
      for (let k = 0; k < 8; k++) c = c >>> 1 ^ (c & 1 ? 3988292384 : 0);
    }
    return (c ^ 4294967295) >>> 0;
  }
  function chunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, "ascii");
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([len, typeBuf, data, crcBuf]);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", compressed),
    chunk("IEND", Buffer.alloc(0))
  ]);
}
var seedPromise = null;
function ensureDatabaseSeeded() {
  if (!seedPromise) {
    seedPromise = runSeed().catch((err) => {
      seedPromise = null;
      throw err;
    });
  }
  return seedPromise;
}
async function runSeed() {
  const existingPlans = await db.select({ id: subscriptionPlans.id }).from(subscriptionPlans).limit(1);
  if (existingPlans.length === 0) {
    await db.insert(subscriptionPlans).values([
      {
        code: "basic_monthly",
        name: "Basic",
        billingCycle: "monthly",
        priceCents: 2900,
        storageLimitBytes: 5 * 1024 * 1024 * 1024,
        // 5 GB
        description: "Single Nootaayo office archive with 5 GB private storage"
      },
      {
        code: "professional_monthly",
        name: "Professional",
        billingCycle: "monthly",
        priceCents: 7900,
        storageLimitBytes: 25 * 1024 * 1024 * 1024,
        // 25 GB
        description: "Growing notary practice with 25 GB private storage & priority indexing"
      },
      {
        code: "business_monthly",
        name: "Business",
        billingCycle: "monthly",
        priceCents: 19900,
        storageLimitBytes: 100 * 1024 * 1024 * 1024,
        // 100 GB
        description: "High-volume regional Nootaayo archive with 100 GB private storage"
      },
      {
        code: "basic_yearly",
        name: "Basic Annual",
        billingCycle: "yearly",
        priceCents: 29e3,
        storageLimitBytes: 5 * 1024 * 1024 * 1024,
        description: "Annual billing with 2 months included (5 GB)"
      },
      {
        code: "professional_yearly",
        name: "Professional Annual",
        billingCycle: "yearly",
        priceCents: 79e3,
        storageLimitBytes: 25 * 1024 * 1024 * 1024,
        description: "Annual billing with 2 months included (25 GB)"
      },
      {
        code: "business_yearly",
        name: "Business Annual",
        billingCycle: "yearly",
        priceCents: 199e3,
        storageLimitBytes: 100 * 1024 * 1024 * 1024,
        description: "Annual billing with 2 months included (100 GB)"
      }
    ]).onConflictDoNothing();
  }
  const [existingAdmin] = await db.select().from(profiles).where(eq(profiles.role, "super_admin")).limit(1);
  let adminId = existingAdmin?.id;
  if (!existingAdmin) {
    const [insertedAdmin] = await db.insert(profiles).values({
      email: "saladabdullahiyusuf@gmail.com",
      username: "superadmin",
      fullName: "NOOTAAYO Platform Owner",
      phone: "+252 61 500 0000",
      role: "super_admin",
      language: "en"
    }).onConflictDoNothing().returning();
    if (insertedAdmin) {
      adminId = insertedAdmin.id;
      await db.insert(userRoles).values({
        profileId: insertedAdmin.id,
        role: "super_admin"
      });
    }
  }
  if (process.env.NODE_ENV === "production" || process.env.VERCEL) {
    return;
  }
  const existingTenants = await db.select({ id: tenants.id }).from(tenants).limit(1);
  if (existingTenants.length > 0) {
    return;
  }
  const allPlans = await db.select().from(subscriptionPlans);
  const planByCode = new Map(allPlans.map((p) => [p.code, p]));
  const now = /* @__PURE__ */ new Date();
  const monthsAgo = (m) => {
    const d = new Date(now);
    d.setMonth(d.getMonth() - m);
    return d;
  };
  const daysFromNow = (days) => {
    const d = new Date(now);
    d.setDate(d.getDate() + days);
    return d;
  };
  const demoTenants = [
    {
      officeName: "Nootaayo Banaadir Office",
      ownerName: "Hassan Mohamed Nur",
      email: "banaadir@nootaayo-demo.local",
      phone: "+252 61 542 1180",
      username: "banaadir_office",
      officeAddress: "KM4 Maka Al-Mukarama Rd, Mogadishu",
      accountStatus: "active",
      planCode: "professional_monthly",
      subStatus: "active",
      startDate: monthsAgo(4),
      expirationDate: daysFromNow(24),
      monthsPaid: [4, 3, 2, 1, 0],
      allowDownloadWhenBlocked: true
    },
    {
      officeName: "Nootaayo Hargeisa Central",
      ownerName: "Fartun Abdirahman Warsame",
      email: "hargeisa@nootaayo-demo.local",
      phone: "+252 63 441 8892",
      username: "hargeisa_central",
      officeAddress: "26 June District, Independence Ave, Hargeisa",
      accountStatus: "active",
      planCode: "business_yearly",
      subStatus: "active",
      startDate: monthsAgo(5),
      expirationDate: daysFromNow(210),
      monthsPaid: [5],
      allowDownloadWhenBlocked: true
    },
    {
      officeName: "Nootaayo Garowe Legal Vault",
      ownerName: "Abdikadir Farah Isse",
      email: "garowe@nootaayo-demo.local",
      phone: "+252 90 779 3314",
      username: "garowe_vault",
      officeAddress: "Waberi Block 4, Garowe",
      accountStatus: "active",
      planCode: "basic_monthly",
      subStatus: "active",
      startDate: monthsAgo(2),
      expirationDate: daysFromNow(12),
      monthsPaid: [2, 1, 0],
      allowDownloadWhenBlocked: true
    },
    {
      officeName: "Nootaayo Kismayo Notary",
      ownerName: "Amina Omar Salad",
      email: "kismayo@nootaayo-demo.local",
      phone: "+252 61 889 4021",
      username: "kismayo_notary",
      officeAddress: "Calanley Commercial Center, Kismayo",
      accountStatus: "active",
      planCode: "basic_monthly",
      subStatus: "overdue",
      startDate: monthsAgo(3),
      expirationDate: daysFromNow(-8),
      monthsPaid: [3, 2],
      allowDownloadWhenBlocked: true
    },
    {
      officeName: "Nootaayo Bosaso Commercial",
      ownerName: "Yusuf Ali Jama",
      email: "bosaso@nootaayo-demo.local",
      phone: "+252 90 774 5510",
      username: "bosaso_commercial",
      officeAddress: "Port Road Suite 12, Bosaso",
      accountStatus: "suspended",
      planCode: "professional_monthly",
      subStatus: "suspended",
      startDate: monthsAgo(2),
      expirationDate: daysFromNow(-15),
      monthsPaid: [2],
      allowDownloadWhenBlocked: false
    }
  ];
  if (!isSupabaseStorageEnabled()) {
    fs3.mkdirSync(PRIVATE_STORAGE_ROOT, { recursive: true });
  }
  const samplePng = createSamplePngBuffer();
  for (const item of demoTenants) {
    const plan = planByCode.get(item.planCode) || allPlans[0];
    const [tenant] = await db.insert(tenants).values({
      officeName: item.officeName,
      ownerName: item.ownerName,
      email: item.email,
      phone: item.phone,
      username: item.username,
      officeAddress: item.officeAddress,
      accountStatus: item.accountStatus,
      storageLimitBytes: plan.storageLimitBytes,
      allowDownloadWhenBlocked: item.allowDownloadWhenBlocked,
      createdAt: item.startDate
    }).returning();
    const [profile] = await db.insert(profiles).values({
      tenantId: tenant.id,
      email: item.email,
      username: item.username,
      fullName: item.ownerName,
      phone: item.phone,
      role: "office_owner",
      inviteToken: crypto2.randomBytes(16).toString("base64url"),
      inviteExpiresAt: daysFromNow(30),
      createdAt: item.startDate
    }).returning();
    await db.insert(userRoles).values({
      profileId: profile.id,
      tenantId: tenant.id,
      role: "office_owner",
      assignedBy: adminId ?? null
    });
    await provisionDefaultCategories(tenant.id);
    const tenantCats = await db.select().from(categories).where(eq(categories.tenantId, tenant.id));
    const [sub] = await db.insert(subscriptions).values({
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
      createdAt: item.startDate
    }).returning();
    for (const mAgo of item.monthsPaid) {
      await db.insert(payments).values({
        tenantId: tenant.id,
        subscriptionId: sub.id,
        amountCents: plan.priceCents,
        currency: "USD",
        paymentMethod: mAgo % 2 === 0 ? "evc_plus" : "manual_bank",
        referenceNumber: `NTY-PAY-${tenant.id}0${mAgo}`,
        status: "confirmed",
        paidAt: monthsAgo(mAgo),
        confirmedBy: adminId ?? null,
        notes: `${plan.name} cycle payment confirmed`
      });
    }
    if (item.subStatus === "overdue") {
      await db.insert(payments).values({
        tenantId: tenant.id,
        subscriptionId: sub.id,
        amountCents: plan.priceCents,
        currency: "USD",
        paymentMethod: "manual_bank",
        referenceNumber: `NTY-INV-${tenant.id}99`,
        status: "overdue",
        paidAt: daysFromNow(-8),
        notes: "Awaiting monthly renewal confirmation"
      });
      await db.insert(notifications).values({
        tenantId: tenant.id,
        profileId: profile.id,
        type: "payment_reminder",
        title: "Subscription Payment Overdue",
        message: "Your monthly subscription has expired. Existing documents remain preserved; please settle your invoice to restore file uploads."
      });
    }
    const [deedsFolder] = await db.insert(folders).values({
      tenantId: tenant.id,
      name: "2026 Land Deeds & Transfers",
      color: "#0B192C",
      createdBy: profile.id
    }).returning();
    const [agreementsFolder] = await db.insert(folders).values({
      tenantId: tenant.id,
      name: "Client Agreements & Wakaalad",
      color: "#C59B38",
      createdBy: profile.id
    }).returning();
    await db.insert(folders).values({
      tenantId: tenant.id,
      parentId: deedsFolder.id,
      name: "Verified Plot Transfers",
      color: "#1E3A5F",
      createdBy: profile.id
    });
    const catLand = tenantCats.find((c) => c.slug === "kala-gadasho-dhul") || tenantCats[0];
    const catWakaalad = tenantCats.find((c) => c.slug === "wakaalad") || tenantCats[0];
    const catHeshiis = tenantCats.find((c) => c.slug === "heshiis-wadaag") || tenantCats[0];
    const sampleDocs = [
      {
        name: "Land Sale Deed - Plot 418 Hodan",
        originalFilename: "land_sale_deed_plot_418.pdf",
        mimeType: "application/pdf",
        extension: "pdf",
        folderId: deedsFolder.id,
        categoryId: catLand.id,
        ref: `REF-${tenant.id}01-2026`,
        docDate: "2026-11-12",
        status: "completed",
        description: "Scanned signed land purchase contract archived for client record.",
        buf: createSamplePdfBuffer(
          "Land Sale Deed - Plot 418 Hodan",
          `REF-${tenant.id}01-2026`,
          tenant.officeName,
          "Original notarized land sale deed archived and verified."
        ),
        tags: ["Hodan", "Deed", "Verified"],
        favorite: true
      },
      {
        name: "Power of Attorney - Commercial Lease",
        originalFilename: "wakaalad_commercial_lease.pdf",
        mimeType: "application/pdf",
        extension: "pdf",
        folderId: agreementsFolder.id,
        categoryId: catWakaalad.id,
        ref: `REF-${tenant.id}02-2026`,
        docDate: "2026-11-18",
        status: "in_progress",
        description: "Uploaded representative authorization awaiting witness verification stamp.",
        buf: createSamplePdfBuffer(
          "Power of Attorney - Commercial Lease",
          `REF-${tenant.id}02-2026`,
          tenant.officeName,
          "Representative wakaalad file under office review."
        ),
        tags: ["Wakaalad", "Commercial"],
        favorite: false
      },
      {
        name: "Property Boundary Survey Scan",
        originalFilename: "boundary_survey_scan.png",
        mimeType: "image/png",
        extension: "png",
        folderId: deedsFolder.id,
        categoryId: catHeshiis.id,
        ref: `REF-${tenant.id}03-2026`,
        docDate: "2026-11-22",
        status: "not_started",
        description: "High-resolution survey blueprint scan uploaded from office scanner.",
        buf: samplePng,
        tags: ["Scan", "Survey"],
        favorite: false
      }
    ];
    let totalBytes = 0;
    for (const sDoc of sampleDocs) {
      const storageKey = `${crypto2.randomUUID()}_${sDoc.originalFilename}`;
      await uploadTenantObject(tenant.id, storageKey, sDoc.buf, sDoc.mimeType);
      const checksum = crypto2.createHash("sha256").update(sDoc.buf).digest("hex");
      totalBytes += sDoc.buf.length;
      const [insertedDoc] = await db.insert(documents).values({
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
        uploadedBy: profile.id
      }).returning();
      await db.insert(documentStatusHistory).values({
        documentId: insertedDoc.id,
        tenantId: tenant.id,
        previousStatus: null,
        newStatus: sDoc.status,
        changedBy: profile.id,
        changedByName: profile.fullName,
        note: "Initial archive upload"
      });
      for (const t of sDoc.tags) {
        await db.insert(documentTags).values({
          documentId: insertedDoc.id,
          tenantId: tenant.id,
          tag: t
        });
      }
      if (sDoc.favorite) {
        await db.insert(favorites).values({
          tenantId: tenant.id,
          profileId: profile.id,
          documentId: insertedDoc.id
        });
      }
    }
    await db.insert(storageUsage).values({
      tenantId: tenant.id,
      usedBytes: totalBytes,
      documentCount: sampleDocs.length
    });
    await db.insert(auditLogs).values({
      tenantId: tenant.id,
      actorProfileId: adminId ?? null,
      actorName: "NOOTAAYO Platform Owner",
      actorRole: "super_admin",
      action: "TENANT_PROVISIONED",
      targetType: "tenant",
      targetId: String(tenant.id),
      metadata: { officeName: tenant.officeName, plan: plan.name },
      createdAt: item.startDate
    });
  }
  await db.execute(sql`SELECT 1`);
}

// src/server/routes/admin.ts
import fs4 from "fs";
import { Router } from "express";
import { and as and2, desc as desc2, eq as eq4 } from "drizzle-orm";

// src/server/auth-middleware.ts
import { desc, eq as eq2 } from "drizzle-orm";
var PLATFORM_OWNER_EMAIL = "saladabdullahiyusuf@gmail.com";
async function loadTenantAndPolicy(tenantId) {
  if (!tenantId) {
    return {
      tenant: null,
      subscription: null,
      isWriteBlocked: false,
      blockReason: null
    };
  }
  const [tenant] = await db.select().from(tenants).where(eq2(tenants.id, tenantId)).limit(1);
  if (!tenant) {
    return {
      tenant: null,
      subscription: null,
      isWriteBlocked: true,
      blockReason: "Tenant workspace not found."
    };
  }
  const [latestSub] = await db.select().from(subscriptions).where(eq2(subscriptions.tenantId, tenant.id)).orderBy(desc(subscriptions.createdAt)).limit(1);
  let isWriteBlocked = false;
  let blockReason = null;
  const now = /* @__PURE__ */ new Date();
  const isExpiredByDate = latestSub ? new Date(latestSub.expirationDate) < now : false;
  if (tenant.accountStatus === "blocked") {
    isWriteBlocked = true;
    blockReason = "Your office account has been blocked by the platform administrator.";
  } else if (tenant.accountStatus === "suspended") {
    isWriteBlocked = true;
    blockReason = "Your office account is currently suspended pending billing review.";
  } else if (!latestSub) {
    isWriteBlocked = true;
    blockReason = "No active subscription plan assigned to this office.";
  } else if (latestSub.status === "overdue") {
    isWriteBlocked = true;
    blockReason = "Payment overdue: New uploads and document registrations are paused until payment is confirmed.";
  } else if (latestSub.status === "expired" || isExpiredByDate) {
    isWriteBlocked = true;
    blockReason = "Subscription expired: Existing documents remain preserved, but new uploads require renewal.";
  } else if (latestSub.status === "suspended" || latestSub.status === "cancelled") {
    isWriteBlocked = true;
    blockReason = "Subscription is inactive. Please contact NOOTAAYO administration to renew.";
  }
  return {
    tenant,
    subscription: latestSub ?? null,
    isWriteBlocked,
    blockReason
  };
}
async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Authentication required." });
  }
  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) {
    return res.status(401).json({ error: "Missing bearer token." });
  }
  try {
    if (!token.startsWith("nty.")) {
      return res.status(401).json({ error: "Invalid or expired session token. Please sign in again." });
    }
    const payload = verifySessionToken(token);
    if (!payload) {
      return res.status(401).json({ error: "Session expired or invalid. Please sign in again." });
    }
    const [profile] = await db.select().from(profiles).where(eq2(profiles.id, payload.profileId)).limit(1);
    if (!profile) {
      return res.status(401).json({ error: "Account profile not found." });
    }
    const policy = await loadTenantAndPolicy(profile.tenantId);
    req.auth = {
      profile,
      ...policy
    };
    return next();
  } catch (err) {
    console.error("Auth verification error:", err);
    return res.status(401).json({ error: "Invalid or expired authentication token." });
  }
}
function requireSuperAdmin(req, res, next) {
  if (!req.auth || req.auth.profile.role !== "super_admin") {
    return res.status(403).json({ error: "Forbidden: Super Admin privileges required." });
  }
  return next();
}
function requireTenantUser(req, res, next) {
  if (!req.auth || !req.auth.profile.tenantId || !req.auth.tenant) {
    return res.status(403).json({ error: "Forbidden: Customer office workspace required." });
  }
  return next();
}
function requireTenantWriteAccess(req, res, next) {
  if (!req.auth || !req.auth.tenant) {
    return res.status(403).json({ error: "Forbidden: Customer office workspace required." });
  }
  if (req.auth.isWriteBlocked) {
    return res.status(403).json({
      error: req.auth.blockReason || "Account uploads are currently restricted due to billing status.",
      code: "ACCOUNT_WRITE_RESTRICTED"
    });
  }
  return next();
}

// src/server/storage-trends.ts
import { and, asc, eq as eq3 } from "drizzle-orm";
async function computeTenantStorageTrends(tenantId, range = "30d") {
  const [tenant] = await db.select().from(tenants).where(eq3(tenants.id, tenantId)).limit(1);
  if (!tenant) {
    throw new Error("Tenant not found");
  }
  const limitBytes = Number(tenant.storageLimitBytes) || 5 * 1024 * 1024 * 1024;
  const allDocs = await db.select({
    id: documents.id,
    sizeBytes: documents.sizeBytes,
    createdAt: documents.createdAt,
    isTrashed: documents.isTrashed
  }).from(documents).where(and(eq3(documents.tenantId, tenantId), eq3(documents.isTrashed, false))).orderBy(asc(documents.createdAt));
  const totalCurrentBytes = allDocs.reduce((acc, d) => acc + Number(d.sizeBytes || 0), 0);
  const totalDocuments = allDocs.length;
  const currentUsagePercent = limitBytes > 0 ? Math.min(100, Math.round(totalCurrentBytes / limitBytes * 1e3) / 10) : 0;
  const now = /* @__PURE__ */ new Date();
  const dayMs = 24 * 60 * 60 * 1e3;
  let startMs;
  let bucketIntervalDays = 1;
  if (range === "90d") {
    startMs = now.getTime() - 90 * dayMs;
    bucketIntervalDays = 3;
  } else if (range === "6m") {
    startMs = now.getTime() - 180 * dayMs;
    bucketIntervalDays = 7;
  } else if (range === "all") {
    const earliestDocMs = allDocs[0] ? new Date(allDocs[0].createdAt).getTime() : now.getTime();
    const tenantCreatedMs = new Date(tenant.createdAt).getTime();
    const earliestMs = Math.min(earliestDocMs, tenantCreatedMs);
    const totalDays = Math.max(30, Math.ceil((now.getTime() - earliestMs) / dayMs));
    startMs = now.getTime() - totalDays * dayMs;
    bucketIntervalDays = Math.max(1, Math.round(totalDays / 30));
  } else {
    startMs = now.getTime() - 30 * dayMs;
    bucketIntervalDays = 1;
  }
  let runningBytes = 0;
  let runningCount = 0;
  for (const doc of allDocs) {
    const docTime = new Date(doc.createdAt).getTime();
    if (docTime < startMs) {
      runningBytes += Number(doc.sizeBytes || 0);
      runningCount += 1;
    }
  }
  const bucketIntervalMs = bucketIntervalDays * dayMs;
  const points = [];
  let periodAddedBytes = 0;
  let periodAddedCount = 0;
  let currentBucketStart = startMs;
  while (currentBucketStart <= now.getTime()) {
    const bucketEnd = Math.min(now.getTime() + 1, currentBucketStart + bucketIntervalMs);
    const bucketDate = new Date(currentBucketStart);
    let bytesAddedInBucket = 0;
    let docsAddedInBucket = 0;
    for (const doc of allDocs) {
      const docTime = new Date(doc.createdAt).getTime();
      if (docTime >= currentBucketStart && docTime < bucketEnd) {
        bytesAddedInBucket += Number(doc.sizeBytes || 0);
        docsAddedInBucket += 1;
      }
    }
    runningBytes += bytesAddedInBucket;
    runningCount += docsAddedInBucket;
    periodAddedBytes += bytesAddedInBucket;
    periodAddedCount += docsAddedInBucket;
    const cumulativeMB = Math.round(runningBytes / (1024 * 1024) * 10) / 10;
    const cumulativeGB = Math.round(runningBytes / (1024 * 1024 * 1024) * 100) / 100;
    const usagePercent = limitBytes > 0 ? Math.min(100, Math.round(runningBytes / limitBytes * 1e3) / 10) : 0;
    const monthStr = bucketDate.toLocaleString("en-US", { month: "short" });
    const dayNum = bucketDate.getDate();
    const label = bucketIntervalDays >= 7 ? `${monthStr} ${dayNum}` : `${monthStr} ${dayNum}`;
    const dateStr = bucketDate.toISOString().slice(0, 10);
    points.push({
      date: dateStr,
      label,
      timestamp: currentBucketStart,
      bytesAdded: bytesAddedInBucket,
      cumulativeBytes: runningBytes,
      cumulativeMB,
      cumulativeGB,
      documentsAdded: docsAddedInBucket,
      cumulativeDocuments: runningCount,
      quotaBytes: limitBytes,
      usagePercent
    });
    currentBucketStart += bucketIntervalMs;
  }
  if (points.length > 0) {
    const lastPoint = points[points.length - 1];
    lastPoint.cumulativeBytes = totalCurrentBytes;
    lastPoint.cumulativeDocuments = totalDocuments;
    lastPoint.cumulativeMB = Math.round(totalCurrentBytes / (1024 * 1024) * 10) / 10;
    lastPoint.cumulativeGB = Math.round(totalCurrentBytes / (1024 * 1024 * 1024) * 100) / 100;
    lastPoint.usagePercent = currentUsagePercent;
  }
  const daysInRange = Math.max(1, Math.round((now.getTime() - startMs) / dayMs));
  const avgDailyBytes = Math.round(periodAddedBytes / daysInRange);
  const headroomBytes = Math.max(0, limitBytes - totalCurrentBytes);
  const projectedDaysRemaining = avgDailyBytes > 0 ? Math.floor(headroomBytes / avgDailyBytes) : null;
  return {
    tenantId: tenant.id,
    officeName: tenant.officeName,
    storageLimitBytes: limitBytes,
    currentUsedBytes: totalCurrentBytes,
    usagePercent: currentUsagePercent,
    totalDocuments,
    range,
    points,
    summary: {
      periodAddedBytes,
      periodAddedCount,
      avgDailyBytes,
      headroomBytes,
      projectedDaysRemaining
    }
  };
}

// src/server/routes/admin.ts
var router = Router();
router.use(requireAuth, requireSuperAdmin);
router.get("/overview", async (_req, res) => {
  try {
    const allTenants = await db.select().from(tenants).orderBy(desc2(tenants.createdAt));
    const allSubs = await db.select().from(subscriptions).orderBy(desc2(subscriptions.createdAt));
    const allPayments = await db.select().from(payments).orderBy(desc2(payments.paidAt));
    const allUsage = await db.select().from(storageUsage);
    const latestSubByTenant = /* @__PURE__ */ new Map();
    for (const s of allSubs) {
      if (!latestSubByTenant.has(s.tenantId)) {
        latestSubByTenant.set(s.tenantId, s);
      }
    }
    const now = /* @__PURE__ */ new Date();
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
      if (t.accountStatus === "active") activeCustomers++;
      else if (t.accountStatus === "suspended") suspendedCustomers++;
      else if (t.accountStatus === "blocked") blockedCustomers++;
      const sub = latestSubByTenant.get(t.id);
      if (sub) {
        if (sub.status === "expired" || new Date(sub.expirationDate) < now) {
          expiredSubscriptions++;
        }
        if (sub.status === "overdue") {
          overduePaymentsCount++;
        }
      }
    }
    const overdueInvoices = allPayments.filter((p) => p.status === "overdue").length;
    if (overdueInvoices > overduePaymentsCount) {
      overduePaymentsCount = overdueInvoices;
    }
    let totalUsedBytes = 0;
    let totalDocuments = 0;
    for (const u of allUsage) {
      totalUsedBytes += Number(u.usedBytes || 0);
      totalDocuments += Number(u.documentCount || 0);
    }
    let monthlyRevenueCents = 0;
    let yearlyRevenueCents = 0;
    for (const p of allPayments) {
      if (p.status !== "confirmed") continue;
      const paidDate = new Date(p.paidAt);
      if (paidDate >= startOfMonth) {
        monthlyRevenueCents += p.amountCents;
      }
      if (paidDate >= startOfYear) {
        yearlyRevenueCents += p.amountCents;
      }
    }
    const monthLabels = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const y = d.getFullYear();
      const m = d.getMonth();
      const label = d.toLocaleDateString("en-US", { month: "short", year: "2-digit" });
      const key = `${y}-${String(m + 1).padStart(2, "0")}`;
      const monthEnd = new Date(y, m + 1, 0, 23, 59, 59, 999);
      const newCust = allTenants.filter((t) => {
        const c = new Date(t.createdAt);
        return c.getFullYear() === y && c.getMonth() === m;
      }).length;
      const cumCust = allTenants.filter((t) => new Date(t.createdAt) <= monthEnd).length;
      const monthPays = allPayments.filter((p) => {
        if (p.status !== "confirmed") return false;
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
        confirmedPayments: monthPays.length
      });
    }
    const recentActivity = await db.select().from(auditLogs).orderBy(desc2(auditLogs.createdAt)).limit(12);
    const recentUploads = await db.select({
      id: documents.id,
      name: documents.name,
      extension: documents.extension,
      sizeBytes: documents.sizeBytes,
      status: documents.status,
      createdAt: documents.createdAt,
      tenantId: documents.tenantId,
      officeName: tenants.officeName
    }).from(documents).innerJoin(tenants, eq4(documents.tenantId, tenants.id)).orderBy(desc2(documents.createdAt)).limit(10);
    const recentPayments = await db.select({
      id: payments.id,
      amountCents: payments.amountCents,
      currency: payments.currency,
      paymentMethod: payments.paymentMethod,
      referenceNumber: payments.referenceNumber,
      status: payments.status,
      paidAt: payments.paidAt,
      tenantId: payments.tenantId,
      officeName: tenants.officeName
    }).from(payments).innerJoin(tenants, eq4(payments.tenantId, tenants.id)).orderBy(desc2(payments.paidAt)).limit(10);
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
        yearlyRevenueCents
      },
      analytics: {
        series: monthLabels
      },
      recentActivity,
      recentUploads,
      recentPayments
    });
  } catch (err) {
    console.error("Admin overview error:", err);
    res.status(500).json({ error: "Failed to load platform overview." });
  }
});
router.get("/plans", async (_req, res) => {
  try {
    const plans = await db.select().from(subscriptionPlans).orderBy(subscriptionPlans.priceCents);
    res.json({ plans });
  } catch (err) {
    console.error("List plans error:", err);
    res.status(500).json({ error: "Failed to fetch subscription plans." });
  }
});
router.get("/customers", async (req, res) => {
  try {
    const search = String(req.query.search || "").trim().toLowerCase();
    const statusFilter = String(req.query.status || "all");
    const allTenants = await db.select().from(tenants).orderBy(desc2(tenants.createdAt));
    const allSubs = await db.select().from(subscriptions).orderBy(desc2(subscriptions.createdAt));
    const allUsage = await db.select().from(storageUsage);
    const subMap = /* @__PURE__ */ new Map();
    for (const s of allSubs) {
      if (!subMap.has(s.tenantId)) subMap.set(s.tenantId, s);
    }
    const usageMap = new Map(allUsage.map((u) => [u.tenantId, u]));
    const enriched = allTenants.map((t) => {
      const sub = subMap.get(t.id) || null;
      const usage = usageMap.get(t.id) || { usedBytes: 0, documentCount: 0 };
      return {
        ...t,
        subscription: sub,
        usedBytes: Number(usage.usedBytes || 0),
        documentCount: Number(usage.documentCount || 0)
      };
    }).filter((item) => {
      if (search) {
        const hit = item.officeName.toLowerCase().includes(search) || item.ownerName.toLowerCase().includes(search) || item.email.toLowerCase().includes(search) || item.username.toLowerCase().includes(search);
        if (!hit) return false;
      }
      if (statusFilter !== "all") {
        if (statusFilter === "overdue") {
          return item.subscription?.status === "overdue" || item.subscription?.status === "expired";
        }
        return item.accountStatus === statusFilter;
      }
      return true;
    });
    res.json({ customers: enriched });
  } catch (err) {
    console.error("List customers error:", err);
    res.status(500).json({ error: "Failed to load customers." });
  }
});
router.post("/customers", async (req, res) => {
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
      paymentReference
    } = req.body;
    if (!officeName || !ownerName || !email || !phone || !username) {
      return res.status(400).json({
        error: "Office name, owner name, email, phone, and username are required."
      });
    }
    const cleanEmail = email.trim().toLowerCase();
    const cleanUsername = username.trim().toLowerCase().replace(/[^a-z0-9_.-]/g, "");
    if (!cleanUsername) {
      return res.status(400).json({ error: "Username must contain alphanumeric characters." });
    }
    let selectedPlan;
    if (planId) {
      const [p] = await db.select().from(subscriptionPlans).where(eq4(subscriptionPlans.id, Number(planId))).limit(1);
      selectedPlan = p;
    }
    const storageLimitBytes = storageLimitGb && Number(storageLimitGb) > 0 ? Math.round(Number(storageLimitGb) * 1024 * 1024 * 1024) : selectedPlan?.storageLimitBytes || 5 * 1024 * 1024 * 1024;
    const priceCents = customPriceCents !== void 0 && Number(customPriceCents) >= 0 ? Math.round(Number(customPriceCents)) : selectedPlan?.priceCents || 2900;
    const cycle = billingCycle || selectedPlan?.billingCycle || "monthly";
    const planName = customPlanName?.trim() || selectedPlan?.name || "Custom Plan";
    const [tenant] = await db.insert(tenants).values({
      officeName: officeName.trim(),
      ownerName: ownerName.trim(),
      email: cleanEmail,
      phone: phone.trim(),
      username: cleanUsername,
      officeAddress: (officeAddress || "").trim(),
      accountStatus: "active",
      storageLimitBytes
    }).returning();
    const inviteToken = generateRandomToken();
    const inviteExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1e3);
    const [profile] = await db.insert(profiles).values({
      tenantId: tenant.id,
      email: cleanEmail,
      username: cleanUsername,
      fullName: ownerName.trim(),
      phone: phone.trim(),
      passwordHash: initialPassword && initialPassword.length >= 8 ? hashPassword(initialPassword) : null,
      role: "office_owner",
      inviteToken: initialPassword ? null : inviteToken,
      inviteExpiresAt: initialPassword ? null : inviteExpiresAt
    }).returning();
    await db.insert(userRoles).values({
      profileId: profile.id,
      tenantId: tenant.id,
      role: "office_owner",
      assignedBy: req.auth.profile.id
    });
    await db.insert(storageUsage).values({
      tenantId: tenant.id,
      usedBytes: 0,
      documentCount: 0
    });
    await provisionDefaultCategories(tenant.id);
    await db.insert(folders).values([
      { tenantId: tenant.id, name: "Land Deeds & Transfers", color: "#0B192C", createdBy: profile.id },
      { tenantId: tenant.id, name: "Agreements & Wakaalad", color: "#C59B38", createdBy: profile.id }
    ]);
    ensureTenantStorageDir(tenant.id);
    const startDate = /* @__PURE__ */ new Date();
    const expirationDate = new Date(startDate);
    if (cycle === "yearly") expirationDate.setFullYear(expirationDate.getFullYear() + 1);
    else expirationDate.setMonth(expirationDate.getMonth() + 1);
    const [sub] = await db.insert(subscriptions).values({
      tenantId: tenant.id,
      planId: selectedPlan?.id ?? null,
      planName,
      billingCycle: cycle,
      priceCents,
      storageLimitBytes,
      status: markInitialPaymentConfirmed ? "active" : "active",
      startDate,
      expirationDate
    }).returning();
    if (markInitialPaymentConfirmed) {
      await db.insert(payments).values({
        tenantId: tenant.id,
        subscriptionId: sub.id,
        amountCents: priceCents,
        currency: "USD",
        paymentMethod: paymentMethod || "manual_bank",
        referenceNumber: paymentReference || `NTY-${tenant.id}-${Date.now().toString().slice(-5)}`,
        status: "confirmed",
        confirmedBy: req.auth.profile.id,
        notes: "Initial subscription activation payment"
      });
    }
    await db.insert(auditLogs).values({
      tenantId: tenant.id,
      actorProfileId: req.auth.profile.id,
      actorName: req.auth.profile.fullName,
      actorRole: req.auth.profile.role,
      action: "CUSTOMER_CREATED",
      targetType: "tenant",
      targetId: String(tenant.id),
      metadata: { officeName: tenant.officeName, planName },
      ipAddress: req.ip || ""
    });
    res.status(201).json({
      customer: tenant,
      subscription: sub,
      inviteToken: initialPassword ? null : inviteToken
    });
  } catch (err) {
    console.error("Create customer error:", err);
    const pgCode = err?.code;
    if (pgCode === "23505") {
      return res.status(409).json({
        error: "A customer with this email or username already exists."
      });
    }
    res.status(500).json({ error: "Failed to create customer account." });
  }
});
router.get("/customers/:id", async (req, res) => {
  try {
    const tenantId = Number(req.params.id);
    if (!Number.isFinite(tenantId)) {
      return res.status(400).json({ error: "Invalid customer ID." });
    }
    const [tenant] = await db.select().from(tenants).where(eq4(tenants.id, tenantId)).limit(1);
    if (!tenant) {
      return res.status(404).json({ error: "Customer not found." });
    }
    const [ownerProfile] = await db.select({
      id: profiles.id,
      email: profiles.email,
      username: profiles.username,
      fullName: profiles.fullName,
      phone: profiles.phone,
      inviteToken: profiles.inviteToken,
      lastLoginAt: profiles.lastLoginAt
    }).from(profiles).where(eq4(profiles.tenantId, tenantId)).limit(1);
    const [usage] = await db.select().from(storageUsage).where(eq4(storageUsage.tenantId, tenantId)).limit(1);
    const subHistory = await db.select().from(subscriptions).where(eq4(subscriptions.tenantId, tenantId)).orderBy(desc2(subscriptions.createdAt));
    const payHistory = await db.select().from(payments).where(eq4(payments.tenantId, tenantId)).orderBy(desc2(payments.paidAt));
    const docs = await db.select({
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
      categoryName: categories.name
    }).from(documents).leftJoin(categories, eq4(documents.categoryId, categories.id)).where(eq4(documents.tenantId, tenantId)).orderBy(desc2(documents.createdAt));
    const docsWithUrls = docs.map((d) => ({
      ...d,
      downloadUrl: createSignedStorageUrl(d.id, tenantId, "attachment").url
    }));
    const notifHistory = await db.select().from(notifications).where(eq4(notifications.tenantId, tenantId)).orderBy(desc2(notifications.createdAt)).limit(10);
    res.json({
      customer: tenant,
      ownerProfile: ownerProfile ?? null,
      storageUsage: usage ?? { usedBytes: 0, documentCount: 0 },
      subscriptions: subHistory,
      payments: payHistory,
      documents: docsWithUrls,
      notifications: notifHistory
    });
  } catch (err) {
    console.error("Customer profile error:", err);
    res.status(500).json({ error: "Failed to load customer profile." });
  }
});
router.get("/customers/:id/storage-trends", async (req, res) => {
  try {
    const tenantId = Number(req.params.id);
    const rawRange = String(req.query.range || "30d");
    const range = ["30d", "90d", "6m", "all"].includes(rawRange) ? rawRange : "30d";
    const trends = await computeTenantStorageTrends(tenantId, range);
    res.json(trends);
  } catch (err) {
    console.error("Customer storage trends error:", err);
    res.status(500).json({ error: "Failed to compute customer storage trends." });
  }
});
router.patch("/customers/:id", async (req, res) => {
  try {
    const tenantId = Number(req.params.id);
    const {
      officeName,
      ownerName,
      email,
      phone,
      officeAddress,
      storageLimitGb,
      allowDownloadWhenBlocked
    } = req.body;
    const [existing] = await db.select().from(tenants).where(eq4(tenants.id, tenantId)).limit(1);
    if (!existing) {
      return res.status(404).json({ error: "Customer not found." });
    }
    const nextLimitBytes = storageLimitGb !== void 0 && Number(storageLimitGb) > 0 ? Math.round(Number(storageLimitGb) * 1024 * 1024 * 1024) : existing.storageLimitBytes;
    const [updated] = await db.update(tenants).set({
      officeName: officeName?.trim() || existing.officeName,
      ownerName: ownerName?.trim() || existing.ownerName,
      email: email?.trim().toLowerCase() || existing.email,
      phone: phone?.trim() || existing.phone,
      officeAddress: officeAddress !== void 0 ? officeAddress.trim() : existing.officeAddress,
      storageLimitBytes: nextLimitBytes,
      allowDownloadWhenBlocked: allowDownloadWhenBlocked !== void 0 ? Boolean(allowDownloadWhenBlocked) : existing.allowDownloadWhenBlocked,
      updatedAt: /* @__PURE__ */ new Date()
    }).where(eq4(tenants.id, tenantId)).returning();
    if (ownerName || email || phone) {
      await db.update(profiles).set({
        fullName: ownerName?.trim() || existing.ownerName,
        email: email?.trim().toLowerCase() || existing.email,
        phone: phone?.trim() || existing.phone,
        updatedAt: /* @__PURE__ */ new Date()
      }).where(and2(eq4(profiles.tenantId, tenantId), eq4(profiles.role, "office_owner")));
    }
    await db.insert(auditLogs).values({
      tenantId,
      actorProfileId: req.auth.profile.id,
      actorName: req.auth.profile.fullName,
      actorRole: req.auth.profile.role,
      action: "CUSTOMER_UPDATED",
      targetType: "tenant",
      targetId: String(tenantId),
      metadata: { storageLimitBytes: nextLimitBytes },
      ipAddress: req.ip || ""
    });
    res.json({ customer: updated });
  } catch (err) {
    console.error("Update customer error:", err);
    res.status(500).json({ error: "Failed to update customer details." });
  }
});
router.post("/customers/:id/status", async (req, res) => {
  try {
    const tenantId = Number(req.params.id);
    const { status, reason } = req.body;
    if (!status || !["active", "suspended", "blocked"].includes(status)) {
      return res.status(400).json({ error: "Invalid account status." });
    }
    const [updated] = await db.update(tenants).set({ accountStatus: status, updatedAt: /* @__PURE__ */ new Date() }).where(eq4(tenants.id, tenantId)).returning();
    if (!updated) {
      return res.status(404).json({ error: "Customer not found." });
    }
    if (status === "active") {
      const [latestSub] = await db.select().from(subscriptions).where(eq4(subscriptions.tenantId, tenantId)).orderBy(desc2(subscriptions.createdAt)).limit(1);
      if (latestSub && (latestSub.status === "suspended" || latestSub.status === "overdue")) {
        await db.update(subscriptions).set({ status: "active", updatedAt: /* @__PURE__ */ new Date() }).where(eq4(subscriptions.id, latestSub.id));
      }
    }
    await db.insert(notifications).values({
      tenantId,
      type: status === "active" ? "account_reactivated" : "account_blocked",
      title: status === "active" ? "Account Reactivated" : status === "suspended" ? "Account Suspended" : "Account Access Restricted",
      message: reason?.trim() || (status === "active" ? "Your NOOTAAYO office workspace and file upload permissions have been restored." : "New uploads are paused. Existing documents remain preserved in your vault.")
    });
    await db.insert(auditLogs).values({
      tenantId,
      actorProfileId: req.auth.profile.id,
      actorName: req.auth.profile.fullName,
      actorRole: req.auth.profile.role,
      action: `CUSTOMER_${status.toUpperCase()}`,
      targetType: "tenant",
      targetId: String(tenantId),
      metadata: { reason: reason || "" },
      ipAddress: req.ip || ""
    });
    res.json({ customer: updated });
  } catch (err) {
    console.error("Status change error:", err);
    res.status(500).json({ error: "Failed to update customer status." });
  }
});
router.post("/customers/:id/invite", async (req, res) => {
  try {
    const tenantId = Number(req.params.id);
    const { newPassword } = req.body;
    const [profile] = await db.select().from(profiles).where(and2(eq4(profiles.tenantId, tenantId), eq4(profiles.role, "office_owner"))).limit(1);
    if (!profile) {
      return res.status(404).json({ error: "Owner profile not found." });
    }
    if (newPassword && newPassword.length >= 8) {
      await db.update(profiles).set({ passwordHash: hashPassword(newPassword), updatedAt: /* @__PURE__ */ new Date() }).where(eq4(profiles.id, profile.id));
      return res.json({ message: "Customer password set successfully." });
    }
    const token = generateRandomToken();
    const expires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1e3);
    await db.update(profiles).set({ inviteToken: token, inviteExpiresAt: expires, updatedAt: /* @__PURE__ */ new Date() }).where(eq4(profiles.id, profile.id));
    res.json({ inviteToken: token, expiresAt: expires });
  } catch (err) {
    console.error("Invite regen error:", err);
    res.status(500).json({ error: "Failed to issue customer credentials." });
  }
});
router.delete("/customers/:id", async (req, res) => {
  try {
    const tenantId = Number(req.params.id);
    const { confirmOfficeName } = req.body;
    const [tenant] = await db.select().from(tenants).where(eq4(tenants.id, tenantId)).limit(1);
    if (!tenant) {
      return res.status(404).json({ error: "Customer not found." });
    }
    if (!confirmOfficeName || confirmOfficeName.trim() !== tenant.officeName) {
      return res.status(400).json({
        error: `Safeguard check failed: Please type "${tenant.officeName}" exactly to confirm permanent deletion.`
      });
    }
    const tenantDir = ensureTenantStorageDir(tenantId);
    if (fs4.existsSync(tenantDir)) {
      fs4.rmSync(tenantDir, { recursive: true, force: true });
    }
    await db.delete(tenants).where(eq4(tenants.id, tenantId));
    await db.insert(auditLogs).values({
      actorProfileId: req.auth.profile.id,
      actorName: req.auth.profile.fullName,
      actorRole: req.auth.profile.role,
      action: "CUSTOMER_DELETED",
      targetType: "tenant",
      targetId: String(tenantId),
      metadata: { officeName: tenant.officeName },
      ipAddress: req.ip || ""
    });
    res.json({ message: `${tenant.officeName} deleted permanently.` });
  } catch (err) {
    console.error("Delete customer error:", err);
    res.status(500).json({ error: "Failed to delete customer account." });
  }
});
router.get("/subscriptions", async (_req, res) => {
  try {
    const rows = await db.select({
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
      reminderSentAt: subscriptions.reminderSentAt
    }).from(subscriptions).innerJoin(tenants, eq4(subscriptions.tenantId, tenants.id)).orderBy(desc2(subscriptions.createdAt));
    res.json({ subscriptions: rows });
  } catch (err) {
    console.error("List subscriptions error:", err);
    res.status(500).json({ error: "Failed to load subscriptions." });
  }
});
router.post("/subscriptions", async (req, res) => {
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
      status
    } = req.body;
    if (!tenantId) {
      return res.status(400).json({ error: "Customer tenantId is required." });
    }
    const storageLimitBytes = Math.round(Number(storageLimitGb || 5) * 1024 * 1024 * 1024);
    const start = startDate ? new Date(startDate) : /* @__PURE__ */ new Date();
    let exp = expirationDate ? new Date(expirationDate) : new Date(start);
    if (!expirationDate) {
      if (billingCycle === "yearly") exp.setFullYear(exp.getFullYear() + 1);
      else exp.setMonth(exp.getMonth() + 1);
    }
    const nextStatus = status || "active";
    const [sub] = await db.insert(subscriptions).values({
      tenantId: Number(tenantId),
      planId: planId ? Number(planId) : null,
      planName: planName?.trim() || "Custom Plan",
      billingCycle: billingCycle || "monthly",
      priceCents: Math.round(Number(priceCents || 0)),
      storageLimitBytes,
      status: nextStatus,
      startDate: start,
      expirationDate: exp
    }).returning();
    await db.update(tenants).set({
      storageLimitBytes,
      accountStatus: nextStatus === "active" ? "active" : void 0,
      updatedAt: /* @__PURE__ */ new Date()
    }).where(eq4(tenants.id, Number(tenantId)));
    await db.insert(auditLogs).values({
      tenantId: Number(tenantId),
      actorProfileId: req.auth.profile.id,
      actorName: req.auth.profile.fullName,
      actorRole: req.auth.profile.role,
      action: "SUBSCRIPTION_UPDATED",
      targetType: "subscription",
      targetId: String(sub.id),
      metadata: { planName: sub.planName, status: sub.status, storageLimitBytes },
      ipAddress: req.ip || ""
    });
    res.status(201).json({ subscription: sub });
  } catch (err) {
    console.error("Create subscription error:", err);
    res.status(500).json({ error: "Failed to update subscription." });
  }
});
router.get("/payments", async (_req, res) => {
  try {
    const rows = await db.select({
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
      notes: payments.notes
    }).from(payments).innerJoin(tenants, eq4(payments.tenantId, tenants.id)).orderBy(desc2(payments.paidAt));
    res.json({ payments: rows });
  } catch (err) {
    console.error("List payments error:", err);
    res.status(500).json({ error: "Failed to load payments." });
  }
});
router.post("/payments", async (req, res) => {
  try {
    const {
      tenantId,
      amountCents,
      paymentMethod,
      referenceNumber,
      status,
      notes,
      extendDays
    } = req.body;
    if (!tenantId || !amountCents || Number(amountCents) <= 0) {
      return res.status(400).json({ error: "Valid customer and positive payment amount required." });
    }
    const tId = Number(tenantId);
    const payStatus = status || "confirmed";
    const [latestSub] = await db.select().from(subscriptions).where(eq4(subscriptions.tenantId, tId)).orderBy(desc2(subscriptions.createdAt)).limit(1);
    const [payment] = await db.insert(payments).values({
      tenantId: tId,
      subscriptionId: latestSub?.id ?? null,
      amountCents: Math.round(Number(amountCents)),
      currency: "USD",
      paymentMethod: paymentMethod || "manual_bank",
      referenceNumber: referenceNumber?.trim() || `NTY-${tId}-${Date.now().toString().slice(-6)}`,
      status: payStatus,
      confirmedBy: payStatus === "confirmed" ? req.auth.profile.id : null,
      notes: (notes || "").trim()
    }).returning();
    if (payStatus === "confirmed") {
      await db.update(tenants).set({ accountStatus: "active", updatedAt: /* @__PURE__ */ new Date() }).where(eq4(tenants.id, tId));
      if (latestSub) {
        const baseDate = new Date(latestSub.expirationDate) > /* @__PURE__ */ new Date() ? new Date(latestSub.expirationDate) : /* @__PURE__ */ new Date();
        const days = Number(extendDays || (latestSub.billingCycle === "yearly" ? 365 : 30));
        baseDate.setDate(baseDate.getDate() + days);
        await db.update(subscriptions).set({
          status: "active",
          expirationDate: baseDate,
          updatedAt: /* @__PURE__ */ new Date()
        }).where(eq4(subscriptions.id, latestSub.id));
      }
      await db.insert(notifications).values({
        tenantId: tId,
        type: "account_reactivated",
        title: "Payment Confirmed & Account Active",
        message: `Payment ${payment.referenceNumber} has been confirmed. Full upload and archive permissions are active.`
      });
    } else if (payStatus === "overdue") {
      if (latestSub) {
        await db.update(subscriptions).set({ status: "overdue", updatedAt: /* @__PURE__ */ new Date() }).where(eq4(subscriptions.id, latestSub.id));
      }
      await db.insert(notifications).values({
        tenantId: tId,
        type: "payment_reminder",
        title: "Payment Overdue Notice",
        message: "Your subscription payment is overdue. New uploads are temporarily restricted while existing files remain preserved."
      });
    }
    await db.insert(auditLogs).values({
      tenantId: tId,
      actorProfileId: req.auth.profile.id,
      actorName: req.auth.profile.fullName,
      actorRole: req.auth.profile.role,
      action: `PAYMENT_${payStatus.toUpperCase()}`,
      targetType: "payment",
      targetId: String(payment.id),
      metadata: { amountCents: payment.amountCents, referenceNumber: payment.referenceNumber },
      ipAddress: req.ip || ""
    });
    res.status(201).json({ payment });
  } catch (err) {
    console.error("Record payment error:", err);
    res.status(500).json({ error: "Failed to record payment." });
  }
});
router.post("/payments/:id/confirm", async (req, res) => {
  try {
    const paymentId = Number(req.params.id);
    const [existing] = await db.select().from(payments).where(eq4(payments.id, paymentId)).limit(1);
    if (!existing) {
      return res.status(404).json({ error: "Payment record not found." });
    }
    const [updated] = await db.update(payments).set({
      status: "confirmed",
      confirmedBy: req.auth.profile.id,
      paidAt: /* @__PURE__ */ new Date()
    }).where(eq4(payments.id, paymentId)).returning();
    await db.update(tenants).set({ accountStatus: "active", updatedAt: /* @__PURE__ */ new Date() }).where(eq4(tenants.id, existing.tenantId));
    if (existing.subscriptionId) {
      const [sub] = await db.select().from(subscriptions).where(eq4(subscriptions.id, existing.subscriptionId)).limit(1);
      if (sub) {
        const nextExp = /* @__PURE__ */ new Date();
        nextExp.setDate(nextExp.getDate() + (sub.billingCycle === "yearly" ? 365 : 30));
        await db.update(subscriptions).set({ status: "active", expirationDate: nextExp, updatedAt: /* @__PURE__ */ new Date() }).where(eq4(subscriptions.id, sub.id));
      }
    }
    await db.insert(notifications).values({
      tenantId: existing.tenantId,
      type: "account_reactivated",
      title: "Payment Confirmed",
      message: `Payment ${existing.referenceNumber} confirmed. Your office upload access has been restored.`
    });
    res.json({ payment: updated });
  } catch (err) {
    console.error("Confirm payment error:", err);
    res.status(500).json({ error: "Failed to confirm payment." });
  }
});
router.post("/notifications/remind", async (req, res) => {
  try {
    const { tenantId, type, title, message } = req.body;
    if (!tenantId || !message) {
      return res.status(400).json({ error: "Customer and message are required." });
    }
    const tId = Number(tenantId);
    const [notif] = await db.insert(notifications).values({
      tenantId: tId,
      type: type || "payment_reminder",
      title: title?.trim() || "Subscription Payment Reminder",
      message: message.trim()
    }).returning();
    await db.update(subscriptions).set({ reminderSentAt: /* @__PURE__ */ new Date(), updatedAt: /* @__PURE__ */ new Date() }).where(eq4(subscriptions.tenantId, tId));
    await db.insert(auditLogs).values({
      tenantId: tId,
      actorProfileId: req.auth.profile.id,
      actorName: req.auth.profile.fullName,
      actorRole: req.auth.profile.role,
      action: "REMINDER_SENT",
      targetType: "tenant",
      targetId: String(tId),
      metadata: { title: notif.title },
      ipAddress: req.ip || ""
    });
    res.status(201).json({ notification: notif });
  } catch (err) {
    console.error("Send reminder error:", err);
    res.status(500).json({ error: "Failed to send notification." });
  }
});
router.get("/audit-logs", async (_req, res) => {
  try {
    const logs = await db.select({
      id: auditLogs.id,
      tenantId: auditLogs.tenantId,
      officeName: tenants.officeName,
      actorName: auditLogs.actorName,
      actorRole: auditLogs.actorRole,
      action: auditLogs.action,
      targetType: auditLogs.targetType,
      targetId: auditLogs.targetId,
      metadata: auditLogs.metadata,
      createdAt: auditLogs.createdAt
    }).from(auditLogs).leftJoin(tenants, eq4(auditLogs.tenantId, tenants.id)).orderBy(desc2(auditLogs.createdAt)).limit(100);
    res.json({ logs });
  } catch (err) {
    console.error("Audit logs error:", err);
    res.status(500).json({ error: "Failed to fetch audit logs." });
  }
});
var admin_default = router;

// src/server/routes/auth.ts
import { Router as Router2 } from "express";
import { and as and3, eq as eq5, or } from "drizzle-orm";
var router2 = Router2();
function sanitizeProfile(p) {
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
    lastLoginAt: p.lastLoginAt,
    createdAt: p.createdAt
  };
}
router2.get("/bootstrap-status", async (_req, res) => {
  try {
    const [admin] = await db.select({
      id: profiles.id,
      email: profiles.email,
      passwordHash: profiles.passwordHash
    }).from(profiles).where(eq5(profiles.role, "super_admin")).limit(1);
    const isDev = process.env.NODE_ENV !== "production";
    let demoOffices = [];
    if (isDev) {
      const list = await db.select({
        officeName: tenants.officeName,
        username: tenants.username,
        email: tenants.email,
        status: tenants.accountStatus
      }).from(tenants).limit(5);
      demoOffices = list;
    }
    res.json({
      hasClaimedAdminPassword: Boolean(admin?.passwordHash),
      ownerEmailHint: PLATFORM_OWNER_EMAIL,
      isDev,
      demoOffices
    });
  } catch (err) {
    console.error("Bootstrap status error:", err);
    res.status(500).json({ error: "Unable to check authentication status." });
  }
});
router2.post("/claim-admin", async (req, res) => {
  try {
    const { password, fullName } = req.body;
    if (!password || typeof password !== "string" || password.length < 8) {
      return res.status(400).json({ error: "Password must be at least 8 characters." });
    }
    const [admin] = await db.select().from(profiles).where(eq5(profiles.role, "super_admin")).limit(1);
    if (admin && admin.passwordHash) {
      return res.status(409).json({
        error: "Super Admin password has already been claimed. Please sign in normally."
      });
    }
    const hashed = hashPassword(password);
    let updatedAdmin;
    if (admin) {
      const [u] = await db.update(profiles).set({
        passwordHash: hashed,
        fullName: fullName?.trim() || admin.fullName,
        lastLoginAt: /* @__PURE__ */ new Date(),
        updatedAt: /* @__PURE__ */ new Date()
      }).where(eq5(profiles.id, admin.id)).returning();
      updatedAdmin = u;
    } else {
      const [created] = await db.insert(profiles).values({
        email: PLATFORM_OWNER_EMAIL,
        username: "superadmin",
        fullName: fullName?.trim() || "NOOTAAYO Platform Owner",
        passwordHash: hashed,
        role: "super_admin",
        lastLoginAt: /* @__PURE__ */ new Date()
      }).returning();
      updatedAdmin = created;
    }
    const token = createSessionToken({
      profileId: updatedAdmin.id,
      role: updatedAdmin.role,
      tenantId: null
    });
    await db.insert(auditLogs).values({
      actorProfileId: updatedAdmin.id,
      actorName: updatedAdmin.fullName,
      actorRole: updatedAdmin.role,
      action: "ADMIN_PASSWORD_CLAIMED",
      targetType: "profile",
      targetId: String(updatedAdmin.id),
      ipAddress: req.ip || ""
    });
    res.json({
      token,
      profile: sanitizeProfile(updatedAdmin),
      tenant: null
    });
  } catch (err) {
    console.error("Claim admin error:", err);
    res.status(500).json({ error: "Failed to claim Super Admin account." });
  }
});
router2.post("/login", async (req, res) => {
  try {
    const { identifier, password } = req.body;
    if (!identifier || !password) {
      return res.status(400).json({ error: "Email or username and password are required." });
    }
    const cleanId = identifier.trim().toLowerCase();
    const [profile] = await db.select().from(profiles).where(or(eq5(profiles.email, cleanId), eq5(profiles.username, cleanId))).limit(1);
    if (!profile || !verifyPassword(password, profile.passwordHash)) {
      return res.status(401).json({ error: "Invalid credentials. Please verify your email/username and password." });
    }
    await db.update(profiles).set({ lastLoginAt: /* @__PURE__ */ new Date(), updatedAt: /* @__PURE__ */ new Date() }).where(eq5(profiles.id, profile.id));
    let tenant = null;
    if (profile.tenantId) {
      const [t] = await db.select().from(tenants).where(eq5(tenants.id, profile.tenantId)).limit(1);
      tenant = t ?? null;
    }
    const token = createSessionToken({
      profileId: profile.id,
      role: profile.role,
      tenantId: profile.tenantId
    });
    await db.insert(auditLogs).values({
      tenantId: profile.tenantId,
      actorProfileId: profile.id,
      actorName: profile.fullName,
      actorRole: profile.role,
      action: "USER_LOGIN",
      targetType: "profile",
      targetId: String(profile.id),
      ipAddress: req.ip || ""
    });
    res.json({
      token,
      profile: sanitizeProfile(profile),
      tenant
    });
  } catch (err) {
    console.error("Login error:", err);
    res.status(500).json({ error: "Unable to complete sign-in." });
  }
});
router2.get("/invite/:token", async (req, res) => {
  try {
    const { token } = req.params;
    const [profile] = await db.select().from(profiles).where(eq5(profiles.inviteToken, token)).limit(1);
    if (!profile || !profile.inviteExpiresAt || new Date(profile.inviteExpiresAt) < /* @__PURE__ */ new Date()) {
      return res.status(404).json({ error: "Invitation link is invalid or has expired." });
    }
    let officeName = "";
    if (profile.tenantId) {
      const [t] = await db.select().from(tenants).where(eq5(tenants.id, profile.tenantId)).limit(1);
      officeName = t?.officeName || "";
    }
    res.json({
      email: profile.email,
      username: profile.username,
      fullName: profile.fullName,
      officeName
    });
  } catch (err) {
    console.error("Validate invite error:", err);
    res.status(500).json({ error: "Failed to validate invitation." });
  }
});
router2.post("/accept-invite", async (req, res) => {
  try {
    const { token, password, fullName } = req.body;
    if (!token || !password || password.length < 8) {
      return res.status(400).json({ error: "Valid invitation token and password (8+ chars) required." });
    }
    const [profile] = await db.select().from(profiles).where(eq5(profiles.inviteToken, token)).limit(1);
    if (!profile || !profile.inviteExpiresAt || new Date(profile.inviteExpiresAt) < /* @__PURE__ */ new Date()) {
      return res.status(400).json({ error: "Invitation link is invalid or expired." });
    }
    const [updated] = await db.update(profiles).set({
      passwordHash: hashPassword(password),
      fullName: fullName?.trim() || profile.fullName,
      inviteToken: null,
      inviteExpiresAt: null,
      lastLoginAt: /* @__PURE__ */ new Date(),
      updatedAt: /* @__PURE__ */ new Date()
    }).where(eq5(profiles.id, profile.id)).returning();
    const sessionToken = createSessionToken({
      profileId: updated.id,
      role: updated.role,
      tenantId: updated.tenantId
    });
    await db.insert(auditLogs).values({
      tenantId: updated.tenantId,
      actorProfileId: updated.id,
      actorName: updated.fullName,
      actorRole: updated.role,
      action: "INVITATION_ACCEPTED",
      targetType: "profile",
      targetId: String(updated.id),
      ipAddress: req.ip || ""
    });
    res.json({
      token: sessionToken,
      profile: sanitizeProfile(updated)
    });
  } catch (err) {
    console.error("Accept invite error:", err);
    res.status(500).json({ error: "Failed to accept invitation." });
  }
});
router2.post("/request-reset", async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ error: "Email address is required." });
    }
    const cleanEmail = email.trim().toLowerCase();
    const [profile] = await db.select().from(profiles).where(eq5(profiles.email, cleanEmail)).limit(1);
    if (!profile) {
      return res.json({
        message: "If an office account matches that email, password reset instructions have been issued."
      });
    }
    const resetToken = generateRandomToken();
    const expires = new Date(Date.now() + 60 * 60 * 1e3);
    await db.update(profiles).set({ resetToken, resetExpiresAt: expires, updatedAt: /* @__PURE__ */ new Date() }).where(eq5(profiles.id, profile.id));
    await db.insert(auditLogs).values({
      tenantId: profile.tenantId,
      actorProfileId: profile.id,
      actorName: profile.fullName,
      actorRole: profile.role,
      action: "PASSWORD_RESET_REQUESTED",
      targetType: "profile",
      targetId: String(profile.id),
      ipAddress: req.ip || ""
    });
    res.json({
      message: "If an office account matches that email, password reset instructions have been issued.",
      // Expose token only in local dev for testing password reset without SMTP
      devResetToken: process.env.NODE_ENV !== "production" ? resetToken : void 0
    });
  } catch (err) {
    console.error("Request reset error:", err);
    res.status(500).json({ error: "Unable to process password reset request." });
  }
});
router2.post("/reset-password", async (req, res) => {
  try {
    const { token, newPassword } = req.body;
    if (!token || !newPassword || newPassword.length < 8) {
      return res.status(400).json({ error: "Valid reset token and new password (8+ chars) required." });
    }
    const [profile] = await db.select().from(profiles).where(eq5(profiles.resetToken, token)).limit(1);
    if (!profile || !profile.resetExpiresAt || new Date(profile.resetExpiresAt) < /* @__PURE__ */ new Date()) {
      return res.status(400).json({ error: "Password reset token is invalid or expired." });
    }
    await db.update(profiles).set({
      passwordHash: hashPassword(newPassword),
      resetToken: null,
      resetExpiresAt: null,
      updatedAt: /* @__PURE__ */ new Date()
    }).where(eq5(profiles.id, profile.id));
    res.json({ message: "Password updated successfully. You may now sign in." });
  } catch (err) {
    console.error("Reset password error:", err);
    res.status(500).json({ error: "Failed to reset password." });
  }
});
router2.get("/me", requireAuth, async (req, res) => {
  try {
    const { profile, tenant, subscription, isWriteBlocked, blockReason } = req.auth;
    let usage = null;
    let unreadNotifications = 0;
    if (tenant) {
      const [u] = await db.select().from(storageUsage).where(eq5(storageUsage.tenantId, tenant.id)).limit(1);
      usage = u ?? { usedBytes: 0, documentCount: 0 };
      const unreadList = await db.select({ id: notifications.id }).from(notifications).where(and3(eq5(notifications.tenantId, tenant.id), eq5(notifications.isRead, false)));
      unreadNotifications = unreadList.length;
    }
    res.json({
      profile: sanitizeProfile(profile),
      tenant,
      subscription,
      storageUsage: usage,
      isWriteBlocked,
      blockReason,
      unreadNotifications
    });
  } catch (err) {
    console.error("Get /me error:", err);
    res.status(500).json({ error: "Failed to load account context." });
  }
});
router2.patch("/profile", requireAuth, async (req, res) => {
  try {
    const { profile } = req.auth;
    const { fullName, phone, language, officeName, officeAddress } = req.body;
    const allowedLangs = ["en", "so", "ar"];
    const nextLang = language && allowedLangs.includes(language) ? language : profile.language;
    const [updatedProfile] = await db.update(profiles).set({
      fullName: fullName?.trim() || profile.fullName,
      phone: phone !== void 0 ? phone.trim() : profile.phone,
      language: nextLang,
      updatedAt: /* @__PURE__ */ new Date()
    }).where(eq5(profiles.id, profile.id)).returning();
    let updatedTenant = req.auth.tenant;
    if (profile.tenantId && (officeName || officeAddress !== void 0)) {
      const [t] = await db.update(tenants).set({
        officeName: officeName?.trim() || req.auth.tenant.officeName,
        officeAddress: officeAddress !== void 0 ? officeAddress.trim() : req.auth.tenant.officeAddress,
        ownerName: fullName?.trim() || req.auth.tenant.ownerName,
        phone: phone !== void 0 ? phone.trim() : req.auth.tenant.phone,
        updatedAt: /* @__PURE__ */ new Date()
      }).where(eq5(tenants.id, profile.tenantId)).returning();
      updatedTenant = t;
    }
    res.json({
      profile: sanitizeProfile(updatedProfile),
      tenant: updatedTenant
    });
  } catch (err) {
    console.error("Update profile error:", err);
    res.status(500).json({ error: "Failed to update profile settings." });
  }
});
router2.post("/change-password", requireAuth, async (req, res) => {
  try {
    const { profile } = req.auth;
    const { currentPassword, newPassword } = req.body;
    if (!newPassword || newPassword.length < 8) {
      return res.status(400).json({ error: "New password must be at least 8 characters." });
    }
    if (profile.passwordHash) {
      if (!currentPassword || !verifyPassword(currentPassword, profile.passwordHash)) {
        return res.status(400).json({ error: "Current password is incorrect." });
      }
    }
    await db.update(profiles).set({ passwordHash: hashPassword(newPassword), updatedAt: /* @__PURE__ */ new Date() }).where(eq5(profiles.id, profile.id));
    await db.insert(auditLogs).values({
      tenantId: profile.tenantId,
      actorProfileId: profile.id,
      actorName: profile.fullName,
      actorRole: profile.role,
      action: "PASSWORD_CHANGED",
      targetType: "profile",
      targetId: String(profile.id),
      ipAddress: req.ip || ""
    });
    res.json({ message: "Password updated successfully." });
  } catch (err) {
    console.error("Change password error:", err);
    res.status(500).json({ error: "Failed to change password." });
  }
});
var auth_default = router2;

// src/server/routes/storage.ts
import { Router as Router3 } from "express";
import { and as and4, eq as eq6 } from "drizzle-orm";
var router3 = Router3();
router3.get("/signed/:documentId", async (req, res) => {
  try {
    const documentId = Number(req.params.documentId);
    const tenantId = Number(req.query.tenantId);
    const disposition = String(req.query.disposition || "inline");
    const expires = Number(req.query.expires);
    const token = String(req.query.token || "");
    if (!Number.isFinite(documentId) || !Number.isFinite(tenantId) || !verifySignedStorageToken(token, documentId, tenantId, disposition, expires)) {
      return res.status(403).json({ error: "Invalid or expired signed storage URL." });
    }
    const [doc] = await db.select().from(documents).where(and4(eq6(documents.id, documentId), eq6(documents.tenantId, tenantId))).limit(1);
    if (!doc) {
      return res.status(404).json({ error: "Document not found." });
    }
    const [tenant] = await db.select().from(tenants).where(eq6(tenants.id, tenantId)).limit(1);
    if (!tenant) {
      return res.status(404).json({ error: "Tenant not found." });
    }
    if ((tenant.accountStatus === "blocked" || tenant.accountStatus === "suspended") && !tenant.allowDownloadWhenBlocked) {
      return res.status(403).json({
        error: "Downloads are currently disabled for this account by platform policy."
      });
    }
    const fileBuffer = await downloadTenantObjectBuffer(tenantId, doc.storageKey);
    if (!fileBuffer) {
      return res.status(404).json({ error: "Stored file object missing on storage volume." });
    }
    res.setHeader("Content-Type", doc.mimeType || "application/octet-stream");
    res.setHeader("Content-Length", String(fileBuffer.length));
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store, max-age=0");
    const safeDownloadName = doc.originalFilename.replace(/["\r\n]/g, "_");
    res.setHeader(
      "Content-Disposition",
      `${disposition === "attachment" ? "attachment" : "inline"}; filename="${safeDownloadName}"`
    );
    res.send(fileBuffer);
  } catch (err) {
    console.error("Signed storage error:", err);
    res.status(500).json({ error: "Storage retrieval failed." });
  }
});
router3.get("/shared/:shareToken", async (req, res) => {
  try {
    const { shareToken } = req.params;
    const [doc] = await db.select().from(documents).where(and4(eq6(documents.shareToken, shareToken), eq6(documents.isTrashed, false))).limit(1);
    if (!doc || !doc.shareExpiresAt || new Date(doc.shareExpiresAt) < /* @__PURE__ */ new Date()) {
      return res.status(404).json({ error: "Shared document link is invalid or expired." });
    }
    const fileBuffer = await downloadTenantObjectBuffer(doc.tenantId, doc.storageKey);
    if (!fileBuffer) {
      return res.status(404).json({ error: "File missing." });
    }
    res.setHeader("Content-Type", doc.mimeType || "application/octet-stream");
    res.setHeader("Content-Length", String(fileBuffer.length));
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${doc.originalFilename.replace(/["\r\n]/g, "_")}"`
    );
    res.send(fileBuffer);
  } catch (err) {
    console.error("Shared document error:", err);
    res.status(500).json({ error: "Failed to retrieve shared document." });
  }
});
var storage_default = router3;

// src/server/routes/tenant.ts
import crypto3 from "crypto";
import fs5 from "fs";
import { createRequire } from "module";
import path2 from "path";
import "archiver";
import { Router as Router4 } from "express";
import multer from "multer";
import { and as and5, asc as asc2, desc as desc4, eq as eq7, inArray, sql as sql3 } from "drizzle-orm";
var requireArchiver = createRequire(import.meta.url);
var archiver = requireArchiver("archiver");
var router4 = Router4();
var upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_SINGLE_FILE_BYTES,
    files: 15
  }
});
var chunkUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 12 * 1024 * 1024,
    // 12 MB max per chunk
    files: 1
  }
});
function handleMulterFiles(req, res, next) {
  upload.array("files", 15)(req, res, (err) => {
    if (err) {
      if (err instanceof multer.MulterError) {
        if (err.code === "LIMIT_FILE_SIZE") {
          return res.status(413).json({ error: "File exceeds the 50 MB per-file limit." });
        }
        return res.status(400).json({ error: `Upload error: ${err.message}` });
      }
      return res.status(400).json({
        error: err instanceof Error ? err.message : "Invalid file upload payload."
      });
    }
    next();
  });
}
function handleMulterChunk(req, res, next) {
  chunkUpload.single("chunk")(req, res, (err) => {
    if (err) {
      return res.status(400).json({
        error: err instanceof Error ? err.message : "Invalid upload chunk payload."
      });
    }
    next();
  });
}
router4.use(requireAuth, requireTenantUser);
async function syncTenantStorageUsage(tenantId) {
  const activeDocs = await db.select({ sizeBytes: documents.sizeBytes }).from(documents).where(eq7(documents.tenantId, tenantId));
  const usedBytes = activeDocs.reduce((acc, d) => acc + Number(d.sizeBytes || 0), 0);
  const documentCount = activeDocs.length;
  await db.insert(storageUsage).values({
    tenantId,
    usedBytes,
    documentCount,
    updatedAt: /* @__PURE__ */ new Date()
  }).onConflictDoUpdate({
    target: storageUsage.tenantId,
    set: { usedBytes, documentCount, updatedAt: /* @__PURE__ */ new Date() }
  });
  return { usedBytes, documentCount };
}
router4.get("/dashboard", async (req, res) => {
  try {
    const tenant = req.auth.tenant;
    const profile = req.auth.profile;
    const allDocs = await db.select().from(documents).where(eq7(documents.tenantId, tenant.id)).orderBy(desc4(documents.updatedAt));
    const activeDocs = allDocs.filter((d) => !d.isTrashed && !d.isArchived);
    const notStartedCount = activeDocs.filter((d) => d.status === "not_started").length;
    const inProgressCount = activeDocs.filter((d) => d.status === "in_progress").length;
    const completedCount = activeDocs.filter((d) => d.status === "completed").length;
    const archivedCount = allDocs.filter((d) => !d.isTrashed && d.isArchived).length;
    const trashedCount = allDocs.filter((d) => d.isTrashed).length;
    const favs = await db.select({ documentId: favorites.documentId }).from(favorites).where(and5(eq7(favorites.tenantId, tenant.id), eq7(favorites.profileId, profile.id)));
    const usage = await syncTenantStorageUsage(tenant.id);
    const limitBytes = Number(tenant.storageLimitBytes);
    const usagePercent = limitBytes > 0 ? Math.min(100, Math.round(usage.usedBytes / limitBytes * 1e3) / 10) : 0;
    let storageAlertLevel = "normal";
    if (usage.usedBytes >= limitBytes) storageAlertLevel = "full_100";
    else if (usagePercent >= 90) storageAlertLevel = "critical_90";
    else if (usagePercent >= 80) storageAlertLevel = "warning_80";
    const tenantNotifs = await db.select().from(notifications).where(eq7(notifications.tenantId, tenant.id)).orderBy(desc4(notifications.createdAt)).limit(10);
    const tenantCats = await db.select().from(categories).where(eq7(categories.tenantId, tenant.id)).orderBy(asc2(categories.sortOrder), asc2(categories.name));
    const tenantFolders = await db.select().from(folders).where(eq7(folders.tenantId, tenant.id)).orderBy(asc2(folders.name));
    const catNameMap = new Map(tenantCats.map((c) => [c.id, c.name]));
    const favSet = new Set(favs.map((f) => f.documentId));
    const recentDocuments = activeDocs.slice(0, 8).map((d) => ({
      ...d,
      categoryName: d.categoryId ? catNameMap.get(d.categoryId) || "General Documents" : "General Documents",
      isFavorite: favSet.has(d.id),
      previewUrl: createSignedStorageUrl(d.id, tenant.id, "inline").url,
      downloadUrl: createSignedStorageUrl(d.id, tenant.id, "attachment").url
    }));
    res.json({
      counts: {
        totalActive: activeDocs.length,
        notStarted: notStartedCount,
        inProgress: inProgressCount,
        completed: completedCount,
        archived: archivedCount,
        trashed: trashedCount,
        favorites: favs.length,
        folders: tenantFolders.length
      },
      storage: {
        usedBytes: usage.usedBytes,
        limitBytes,
        availableBytes: Math.max(0, limitBytes - usage.usedBytes),
        usagePercent,
        alertLevel: storageAlertLevel,
        documentCount: usage.documentCount
      },
      recentDocuments,
      notifications: tenantNotifs,
      categories: tenantCats,
      folders: tenantFolders,
      subscription: req.auth.subscription,
      isWriteBlocked: req.auth.isWriteBlocked,
      blockReason: req.auth.blockReason
    });
  } catch (err) {
    console.error("Tenant dashboard error:", err);
    res.status(500).json({ error: "Failed to load workspace dashboard." });
  }
});
router4.get("/documents", async (req, res) => {
  try {
    const tenant = req.auth.tenant;
    const profile = req.auth.profile;
    const queryText = String(req.query.q || "").trim().toLowerCase();
    const statusFilter = String(req.query.status || "all");
    const categoryId = req.query.categoryId ? Number(req.query.categoryId) : null;
    const folderId = req.query.folderId ? Number(req.query.folderId) : null;
    const extension = String(req.query.extension || "").trim().toLowerCase();
    const dateFrom = String(req.query.dateFrom || "");
    const dateTo = String(req.query.dateTo || "");
    const viewMode = String(req.query.view || "active");
    const sortBy = String(req.query.sortBy || "createdAt");
    const sortOrder = String(req.query.sortOrder || "desc");
    const page = Math.max(1, Number(req.query.page || 1));
    const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize || 24)));
    const allDocs = await db.select().from(documents).where(eq7(documents.tenantId, tenant.id));
    const allCats = await db.select().from(categories).where(eq7(categories.tenantId, tenant.id));
    const allFolders = await db.select().from(folders).where(eq7(folders.tenantId, tenant.id));
    const allTags = await db.select().from(documentTags).where(eq7(documentTags.tenantId, tenant.id));
    const favRows = await db.select({ documentId: favorites.documentId }).from(favorites).where(and5(eq7(favorites.tenantId, tenant.id), eq7(favorites.profileId, profile.id)));
    const catMap = new Map(allCats.map((c) => [c.id, c.name]));
    const folderMap = new Map(allFolders.map((f) => [f.id, f.name]));
    const favSet = new Set(favRows.map((f) => f.documentId));
    const tagsByDoc = /* @__PURE__ */ new Map();
    for (const t of allTags) {
      const arr = tagsByDoc.get(t.documentId) || [];
      arr.push(t.tag);
      tagsByDoc.set(t.documentId, arr);
    }
    let filtered = allDocs.filter((d) => {
      if (viewMode === "trashed") {
        if (!d.isTrashed) return false;
      } else if (viewMode === "archived") {
        if (d.isTrashed || !d.isArchived) return false;
      } else if (viewMode === "favorites") {
        if (d.isTrashed || !favSet.has(d.id)) return false;
      } else {
        if (d.isTrashed || d.isArchived) return false;
      }
      if (statusFilter !== "all" && d.status !== statusFilter) return false;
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
        const toTime = (/* @__PURE__ */ new Date(dateTo + "T23:59:59.999Z")).getTime();
        if (new Date(d.createdAt).getTime() > toTime) return false;
      }
      if (queryText) {
        const docTags = tagsByDoc.get(d.id) || [];
        const haystack = [
          d.name,
          d.originalFilename,
          d.referenceNumber,
          d.description,
          catMap.get(d.categoryId || -1) || "",
          folderMap.get(d.folderId || -1) || "",
          ...docTags
        ].join(" ").toLowerCase();
        if (!haystack.includes(queryText)) return false;
      }
      return true;
    });
    filtered.sort((a, b) => {
      let cmp = 0;
      if (sortBy === "name") cmp = a.name.localeCompare(b.name);
      else if (sortBy === "sizeBytes") cmp = Number(a.sizeBytes) - Number(b.sizeBytes);
      else if (sortBy === "updatedAt")
        cmp = new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime();
      else cmp = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      return sortOrder === "asc" ? cmp : -cmp;
    });
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const sliced = filtered.slice((page - 1) * pageSize, page * pageSize);
    const items = sliced.map((d) => ({
      ...d,
      categoryName: d.categoryId ? catMap.get(d.categoryId) || "General Documents" : "General Documents",
      folderName: d.folderId ? folderMap.get(d.folderId) || "Root Vault" : "Root Vault",
      tags: tagsByDoc.get(d.id) || [],
      isFavorite: favSet.has(d.id),
      previewUrl: createSignedStorageUrl(d.id, tenant.id, "inline").url,
      downloadUrl: createSignedStorageUrl(d.id, tenant.id, "attachment").url
    }));
    res.json({
      documents: items,
      pagination: { page, pageSize, total, totalPages }
    });
  } catch (err) {
    console.error("List documents error:", err);
    res.status(500).json({ error: "Failed to load documents." });
  }
});
router4.post(
  "/documents/upload",
  requireTenantWriteAccess,
  handleMulterFiles,
  async (req, res) => {
    try {
      const tenant = req.auth.tenant;
      const profile = req.auth.profile;
      const files = req.files || [];
      if (files.length === 0) {
        return res.status(400).json({ error: "No files provided for upload." });
      }
      let incomingTotalBytes = 0;
      for (const f of files) {
        const ext = path2.extname(f.originalname).replace(".", "").toLowerCase();
        if (!ext || !ALLOWED_EXTENSIONS.has(ext)) {
          return res.status(400).json({
            error: `Unsupported file format ".${ext || "unknown"}". Allowed: ${Array.from(ALLOWED_EXTENSIONS).join(", ")}.`
          });
        }
        if (f.size > MAX_SINGLE_FILE_BYTES) {
          return res.status(400).json({
            error: `File "${f.originalname}" exceeds the 50 MB per-file limit.`
          });
        }
        incomingTotalBytes += f.size;
      }
      const currentUsage = await syncTenantStorageUsage(tenant.id);
      const limitBytes = Number(tenant.storageLimitBytes);
      if (currentUsage.usedBytes + incomingTotalBytes > limitBytes) {
        return res.status(403).json({
          error: "Storage limit reached. Delete trashed files or contact your administrator to expand storage.",
          code: "STORAGE_QUOTA_EXCEEDED"
        });
      }
      const folderId = req.body.folderId ? Number(req.body.folderId) : null;
      const categoryId = req.body.categoryId ? Number(req.body.categoryId) : null;
      const status = req.body.status && ["not_started", "in_progress", "completed"].includes(req.body.status) ? String(req.body.status) : "not_started";
      const description = String(req.body.description || "").trim();
      const referenceNumber = String(req.body.referenceNumber || "").trim();
      const documentDate = String(req.body.documentDate || "").trim();
      const customName = String(req.body.documentName || "").trim();
      const rawTags = String(req.body.tags || "").split(",").map((t) => t.trim()).filter(Boolean);
      if (folderId) {
        const [f] = await db.select({ id: folders.id }).from(folders).where(and5(eq7(folders.id, folderId), eq7(folders.tenantId, tenant.id))).limit(1);
        if (!f) return res.status(400).json({ error: "Selected folder does not belong to this office." });
      }
      let resolvedCategoryId = categoryId;
      if (resolvedCategoryId) {
        const [c] = await db.select({ id: categories.id }).from(categories).where(and5(eq7(categories.id, resolvedCategoryId), eq7(categories.tenantId, tenant.id))).limit(1);
        if (!c) return res.status(400).json({ error: "Selected category does not belong to this office." });
      } else {
        const [defaultCat] = await db.select({ id: categories.id }).from(categories).where(eq7(categories.tenantId, tenant.id)).orderBy(asc2(categories.sortOrder)).limit(1);
        resolvedCategoryId = defaultCat?.id ?? null;
      }
      const uploadedDocs = [];
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const ext = path2.extname(f.originalname).replace(".", "").toLowerCase();
        const safeOriginal = sanitizeFilename(f.originalname);
        const storageKey = `${crypto3.randomUUID()}_${safeOriginal}`;
        await uploadTenantObject(
          tenant.id,
          storageKey,
          f.buffer,
          f.mimetype || "application/octet-stream"
        );
        const checksum = crypto3.createHash("sha256").update(f.buffer).digest("hex");
        const displayName = files.length === 1 && customName ? customName : f.originalname.replace(/\.[^/.]+$/, "");
        const [doc] = await db.insert(documents).values({
          tenantId: tenant.id,
          folderId,
          categoryId: resolvedCategoryId,
          name: displayName,
          originalFilename: f.originalname,
          mimeType: f.mimetype || "application/octet-stream",
          extension: ext,
          sizeBytes: f.size,
          storageKey,
          sha256Checksum: checksum,
          description,
          referenceNumber,
          documentDate,
          status,
          uploadedBy: profile.id
        }).returning();
        await db.insert(documentStatusHistory).values({
          documentId: doc.id,
          tenantId: tenant.id,
          previousStatus: null,
          newStatus: status,
          changedBy: profile.id,
          changedByName: profile.fullName,
          note: "Initial document upload"
        });
        for (const tag of rawTags) {
          await db.insert(documentTags).values({
            documentId: doc.id,
            tenantId: tenant.id,
            tag
          });
        }
        await db.insert(auditLogs).values({
          tenantId: tenant.id,
          actorProfileId: profile.id,
          actorName: profile.fullName,
          actorRole: profile.role,
          action: "DOCUMENT_UPLOADED",
          targetType: "document",
          targetId: String(doc.id),
          metadata: { name: doc.name, sizeBytes: doc.sizeBytes, extension: doc.extension },
          ipAddress: req.ip || ""
        });
        uploadedDocs.push({
          ...doc,
          previewUrl: createSignedStorageUrl(doc.id, tenant.id, "inline").url,
          downloadUrl: createSignedStorageUrl(doc.id, tenant.id, "attachment").url
        });
      }
      const updatedUsage = await syncTenantStorageUsage(tenant.id);
      const nextPercent = limitBytes > 0 ? updatedUsage.usedBytes / limitBytes * 100 : 0;
      if (nextPercent >= 80) {
        await db.insert(notifications).values({
          tenantId: tenant.id,
          type: "storage_warning",
          title: nextPercent >= 100 ? "Storage Capacity Full (100%)" : `Storage Alert (${Math.round(nextPercent)}%)`,
          message: nextPercent >= 100 ? "Your office storage vault is full. Delete trashed files or request additional capacity." : `Your office has used ${Math.round(nextPercent)}% of allocated cloud storage.`
        });
      }
      res.status(201).json({ documents: uploadedDocs, storageUsage: updatedUsage });
    } catch (err) {
      console.error("Upload error:", err);
      res.status(500).json({ error: "Failed to upload documents." });
    }
  }
);
router4.post(
  "/documents/upload-chunk-init",
  requireTenantWriteAccess,
  async (req, res) => {
    try {
      const tenant = req.auth.tenant;
      const { filename, totalSize } = req.body;
      if (!filename || !Number.isFinite(Number(totalSize)) || Number(totalSize) <= 0) {
        return res.status(400).json({ error: "Valid filename and file size required." });
      }
      const sizeNum = Number(totalSize);
      const ext = path2.extname(filename).replace(".", "").toLowerCase();
      if (!ext || !ALLOWED_EXTENSIONS.has(ext)) {
        return res.status(400).json({
          error: `Unsupported file format ".${ext || "unknown"}".`
        });
      }
      if (sizeNum > MAX_SINGLE_FILE_BYTES) {
        return res.status(400).json({
          error: `File "${filename}" exceeds the 50 MB per-file limit.`
        });
      }
      const currentUsage = await syncTenantStorageUsage(tenant.id);
      const limitBytes = Number(tenant.storageLimitBytes);
      if (currentUsage.usedBytes + sizeNum > limitBytes) {
        return res.status(403).json({
          error: "Storage limit reached. Delete trashed files or contact your administrator to expand storage.",
          code: "STORAGE_QUOTA_EXCEEDED"
        });
      }
      const uploadId = crypto3.randomUUID().replace(/[^a-zA-Z0-9-]/g, "");
      res.json({ uploadId });
    } catch (err) {
      console.error("Chunk init error:", err);
      res.status(500).json({ error: "Failed to initialize upload." });
    }
  }
);
function cleanupTempChunks(tenantId, uploadId, totalChunks) {
  for (let i = 0; i < totalChunks; i++) {
    try {
      const chunkPath = resolveTenantFilePath(tenantId, `.tmpchunk_${uploadId}_${i}`);
      if (fs5.existsSync(chunkPath)) fs5.unlinkSync(chunkPath);
    } catch {
    }
  }
}
router4.post(
  "/documents/upload-chunk",
  requireTenantWriteAccess,
  handleMulterChunk,
  async (req, res) => {
    try {
      const tenant = req.auth.tenant;
      const file = req.file;
      const uploadId = String(req.body.uploadId || "").replace(/[^a-zA-Z0-9-]/g, "");
      const chunkIndex = Number(req.body.chunkIndex);
      if (!file || !uploadId || !Number.isInteger(chunkIndex) || chunkIndex < 0 || chunkIndex >= 32) {
        return res.status(400).json({ error: "Invalid upload chunk parameters." });
      }
      const chunkPath = resolveTenantFilePath(tenant.id, `.tmpchunk_${uploadId}_${chunkIndex}`);
      fs5.writeFileSync(chunkPath, file.buffer);
      res.json({ ok: true, chunkIndex });
    } catch (err) {
      console.error("Chunk write error:", err);
      res.status(500).json({ error: "Failed to store upload chunk." });
    }
  }
);
router4.post(
  "/documents/upload-chunk-complete",
  requireTenantWriteAccess,
  async (req, res) => {
    const tenant = req.auth.tenant;
    const profile = req.auth.profile;
    const uploadId = String(req.body.uploadId || "").replace(/[^a-zA-Z0-9-]/g, "");
    const totalChunks = Number(req.body.totalChunks);
    const originalFilename = String(req.body.filename || "document.pdf");
    const mimeType = String(req.body.mimeType || "application/octet-stream");
    try {
      if (!uploadId || !Number.isInteger(totalChunks) || totalChunks <= 0 || totalChunks > 32) {
        return res.status(400).json({ error: "Invalid chunk completion parameters." });
      }
      const ext = path2.extname(originalFilename).replace(".", "").toLowerCase();
      if (!ext || !ALLOWED_EXTENSIONS.has(ext)) {
        cleanupTempChunks(tenant.id, uploadId, totalChunks);
        return res.status(400).json({ error: `Unsupported file format ".${ext}".` });
      }
      const folderId = req.body.folderId ? Number(req.body.folderId) : null;
      const categoryId = req.body.categoryId ? Number(req.body.categoryId) : null;
      const status = req.body.status && ["not_started", "in_progress", "completed"].includes(req.body.status) ? String(req.body.status) : "not_started";
      const description = String(req.body.description || "").trim();
      const referenceNumber = String(req.body.referenceNumber || "").trim();
      const documentDate = String(req.body.documentDate || "").trim();
      const customName = String(req.body.documentName || "").trim();
      const rawTags = String(req.body.tags || "").split(",").map((t) => t.trim()).filter(Boolean);
      if (folderId) {
        const [f] = await db.select({ id: folders.id }).from(folders).where(and5(eq7(folders.id, folderId), eq7(folders.tenantId, tenant.id))).limit(1);
        if (!f) {
          cleanupTempChunks(tenant.id, uploadId, totalChunks);
          return res.status(400).json({ error: "Selected folder does not belong to this office." });
        }
      }
      let resolvedCategoryId = categoryId;
      if (resolvedCategoryId) {
        const [c] = await db.select({ id: categories.id }).from(categories).where(and5(eq7(categories.id, resolvedCategoryId), eq7(categories.tenantId, tenant.id))).limit(1);
        if (!c) {
          cleanupTempChunks(tenant.id, uploadId, totalChunks);
          return res.status(400).json({ error: "Selected category does not belong to this office." });
        }
      } else {
        const [defaultCat] = await db.select({ id: categories.id }).from(categories).where(eq7(categories.tenantId, tenant.id)).orderBy(asc2(categories.sortOrder)).limit(1);
        resolvedCategoryId = defaultCat?.id ?? null;
      }
      const safeOriginal = sanitizeFilename(originalFilename);
      const storageKey = `${crypto3.randomUUID()}_${safeOriginal}`;
      const buffers = [];
      for (let i = 0; i < totalChunks; i++) {
        const chunkPath = resolveTenantFilePath(tenant.id, `.tmpchunk_${uploadId}_${i}`);
        if (!fs5.existsSync(chunkPath)) {
          cleanupTempChunks(tenant.id, uploadId, totalChunks);
          return res.status(400).json({ error: `Missing upload chunk ${i + 1}.` });
        }
        buffers.push(fs5.readFileSync(chunkPath));
      }
      const fullBuffer = Buffer.concat(buffers);
      cleanupTempChunks(tenant.id, uploadId, totalChunks);
      if (fullBuffer.length > MAX_SINGLE_FILE_BYTES) {
        return res.status(413).json({ error: "File exceeds the 50 MB per-file limit." });
      }
      const currentUsage = await syncTenantStorageUsage(tenant.id);
      const limitBytes = Number(tenant.storageLimitBytes);
      if (currentUsage.usedBytes + fullBuffer.length > limitBytes) {
        return res.status(403).json({
          error: "Storage limit reached. Delete trashed files or contact your administrator to expand storage.",
          code: "STORAGE_QUOTA_EXCEEDED"
        });
      }
      await uploadTenantObject(tenant.id, storageKey, fullBuffer, mimeType);
      const checksum = crypto3.createHash("sha256").update(fullBuffer).digest("hex");
      const displayName = customName || originalFilename.replace(/\.[^/.]+$/, "");
      const [doc] = await db.insert(documents).values({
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
        uploadedBy: profile.id
      }).returning();
      await db.insert(documentStatusHistory).values({
        documentId: doc.id,
        tenantId: tenant.id,
        previousStatus: null,
        newStatus: status,
        changedBy: profile.id,
        changedByName: profile.fullName,
        note: "Initial document upload"
      });
      for (const tag of rawTags) {
        await db.insert(documentTags).values({
          documentId: doc.id,
          tenantId: tenant.id,
          tag
        });
      }
      await db.insert(auditLogs).values({
        tenantId: tenant.id,
        actorProfileId: profile.id,
        actorName: profile.fullName,
        actorRole: profile.role,
        action: "DOCUMENT_UPLOADED",
        targetType: "document",
        targetId: String(doc.id),
        metadata: { name: doc.name, sizeBytes: doc.sizeBytes, extension: doc.extension },
        ipAddress: req.ip || ""
      });
      const updatedUsage = await syncTenantStorageUsage(tenant.id);
      const nextPercent = limitBytes > 0 ? updatedUsage.usedBytes / limitBytes * 100 : 0;
      if (nextPercent >= 80) {
        await db.insert(notifications).values({
          tenantId: tenant.id,
          type: "storage_warning",
          title: nextPercent >= 100 ? "Storage Capacity Full (100%)" : `Storage Alert (${Math.round(nextPercent)}%)`,
          message: nextPercent >= 100 ? "Your office storage vault is full. Delete trashed files or request additional capacity." : `Your office has used ${Math.round(nextPercent)}% of allocated cloud storage.`
        });
      }
      res.status(201).json({
        documents: [
          {
            ...doc,
            previewUrl: createSignedStorageUrl(doc.id, tenant.id, "inline").url,
            downloadUrl: createSignedStorageUrl(doc.id, tenant.id, "attachment").url
          }
        ],
        storageUsage: updatedUsage
      });
    } catch (err) {
      if (uploadId && Number.isInteger(totalChunks) && totalChunks > 0 && totalChunks <= 20) {
        cleanupTempChunks(tenant.id, uploadId, totalChunks);
      }
      console.error("Chunk complete error:", err);
      res.status(500).json({ error: "Failed to finalize uploaded file." });
    }
  }
);
router4.get("/documents/:id", async (req, res) => {
  try {
    const tenant = req.auth.tenant;
    const profile = req.auth.profile;
    const docId = Number(req.params.id);
    const [doc] = await db.select().from(documents).where(and5(eq7(documents.id, docId), eq7(documents.tenantId, tenant.id))).limit(1);
    if (!doc) {
      return res.status(404).json({ error: "Document not found." });
    }
    const history = await db.select().from(documentStatusHistory).where(and5(eq7(documentStatusHistory.documentId, doc.id), eq7(documentStatusHistory.tenantId, tenant.id))).orderBy(desc4(documentStatusHistory.changedAt));
    const tags = await db.select().from(documentTags).where(and5(eq7(documentTags.documentId, doc.id), eq7(documentTags.tenantId, tenant.id)));
    const [fav] = await db.select().from(favorites).where(
      and5(
        eq7(favorites.documentId, doc.id),
        eq7(favorites.profileId, profile.id),
        eq7(favorites.tenantId, tenant.id)
      )
    ).limit(1);
    let textPreview = null;
    if (["txt", "csv"].includes(doc.extension.toLowerCase()) && doc.sizeBytes < 200 * 1024) {
      try {
        const buf = await downloadTenantObjectBuffer(tenant.id, doc.storageKey);
        if (buf) {
          textPreview = buf.toString("utf8").slice(0, 12e3);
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
        previewUrl: createSignedStorageUrl(doc.id, tenant.id, "inline").url,
        downloadUrl: createSignedStorageUrl(doc.id, tenant.id, "attachment").url,
        textPreview
      },
      statusHistory: history
    });
  } catch (err) {
    console.error("Get document error:", err);
    res.status(500).json({ error: "Failed to retrieve document details." });
  }
});
router4.patch("/documents/:id", async (req, res) => {
  try {
    const tenant = req.auth.tenant;
    const docId = Number(req.params.id);
    const [existing] = await db.select().from(documents).where(and5(eq7(documents.id, docId), eq7(documents.tenantId, tenant.id))).limit(1);
    if (!existing) {
      return res.status(404).json({ error: "Document not found." });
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
      enableShare
    } = req.body;
    let nextShareToken = existing.shareToken;
    let nextShareExp = existing.shareExpiresAt;
    if (enableShare === true) {
      nextShareToken = existing.shareToken || generateRandomToken();
      nextShareExp = new Date(Date.now() + 72 * 60 * 60 * 1e3);
    } else if (enableShare === false) {
      nextShareToken = null;
      nextShareExp = null;
    }
    const [updated] = await db.update(documents).set({
      name: name?.trim() || existing.name,
      folderId: folderId !== void 0 ? folderId ? Number(folderId) : null : existing.folderId,
      categoryId: categoryId !== void 0 ? categoryId ? Number(categoryId) : null : existing.categoryId,
      description: description !== void 0 ? description.trim() : existing.description,
      referenceNumber: referenceNumber !== void 0 ? referenceNumber.trim() : existing.referenceNumber,
      documentDate: documentDate !== void 0 ? documentDate.trim() : existing.documentDate,
      isArchived: isArchived !== void 0 ? Boolean(isArchived) : existing.isArchived,
      shareToken: nextShareToken,
      shareExpiresAt: nextShareExp,
      updatedAt: /* @__PURE__ */ new Date()
    }).where(and5(eq7(documents.id, docId), eq7(documents.tenantId, tenant.id))).returning();
    if (Array.isArray(tags)) {
      await db.delete(documentTags).where(and5(eq7(documentTags.documentId, docId), eq7(documentTags.tenantId, tenant.id)));
      for (const raw of tags) {
        const clean = String(raw).trim();
        if (clean) {
          await db.insert(documentTags).values({
            documentId: docId,
            tenantId: tenant.id,
            tag: clean
          });
        }
      }
    }
    res.json({ document: updated });
  } catch (err) {
    console.error("Update document error:", err);
    res.status(500).json({ error: "Failed to update document metadata." });
  }
});
router4.post("/documents/:id/status", async (req, res) => {
  try {
    const tenant = req.auth.tenant;
    const profile = req.auth.profile;
    const docId = Number(req.params.id);
    const { status, note } = req.body;
    if (!status || !["not_started", "in_progress", "completed"].includes(status)) {
      return res.status(400).json({ error: "Status must be not_started, in_progress, or completed." });
    }
    const [existing] = await db.select().from(documents).where(and5(eq7(documents.id, docId), eq7(documents.tenantId, tenant.id))).limit(1);
    if (!existing) {
      return res.status(404).json({ error: "Document not found." });
    }
    const [updated] = await db.update(documents).set({
      status,
      statusChangedAt: /* @__PURE__ */ new Date(),
      updatedAt: /* @__PURE__ */ new Date()
    }).where(and5(eq7(documents.id, docId), eq7(documents.tenantId, tenant.id))).returning();
    await db.insert(documentStatusHistory).values({
      documentId: docId,
      tenantId: tenant.id,
      previousStatus: existing.status,
      newStatus: status,
      changedBy: profile.id,
      changedByName: profile.fullName,
      note: (note || "").trim()
    });
    await db.insert(auditLogs).values({
      tenantId: tenant.id,
      actorProfileId: profile.id,
      actorName: profile.fullName,
      actorRole: profile.role,
      action: "DOCUMENT_STATUS_CHANGED",
      targetType: "document",
      targetId: String(docId),
      metadata: { from: existing.status, to: status, name: existing.name },
      ipAddress: req.ip || ""
    });
    res.json({ document: updated });
  } catch (err) {
    console.error("Change status error:", err);
    res.status(500).json({ error: "Failed to update document status." });
  }
});
router4.post("/documents/:id/copy", requireTenantWriteAccess, async (req, res) => {
  try {
    const tenant = req.auth.tenant;
    const profile = req.auth.profile;
    const docId = Number(req.params.id);
    const [existing] = await db.select().from(documents).where(and5(eq7(documents.id, docId), eq7(documents.tenantId, tenant.id))).limit(1);
    if (!existing) {
      return res.status(404).json({ error: "Document not found." });
    }
    const usage = await syncTenantStorageUsage(tenant.id);
    if (usage.usedBytes + Number(existing.sizeBytes) > Number(tenant.storageLimitBytes)) {
      return res.status(403).json({ error: "Insufficient storage capacity to copy this document." });
    }
    const newKey = `${crypto3.randomUUID()}_${sanitizeFilename(existing.originalFilename)}`;
    const copiedOk = await copyTenantObject(
      tenant.id,
      existing.storageKey,
      newKey,
      existing.mimeType || "application/octet-stream"
    );
    if (!copiedOk) {
      return res.status(404).json({ error: "Original file missing on storage." });
    }
    const [copied] = await db.insert(documents).values({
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
      referenceNumber: existing.referenceNumber ? `${existing.referenceNumber}-COPY` : "",
      documentDate: existing.documentDate,
      status: existing.status,
      uploadedBy: profile.id
    }).returning();
    await db.insert(documentStatusHistory).values({
      documentId: copied.id,
      tenantId: tenant.id,
      previousStatus: null,
      newStatus: copied.status,
      changedBy: profile.id,
      changedByName: profile.fullName,
      note: `Copied from "${existing.name}"`
    });
    await syncTenantStorageUsage(tenant.id);
    res.status(201).json({ document: copied });
  } catch (err) {
    console.error("Copy document error:", err);
    res.status(500).json({ error: "Failed to copy document." });
  }
});
router4.post("/documents/:id/favorite", async (req, res) => {
  try {
    const tenant = req.auth.tenant;
    const profile = req.auth.profile;
    const docId = Number(req.params.id);
    const [doc] = await db.select({ id: documents.id }).from(documents).where(and5(eq7(documents.id, docId), eq7(documents.tenantId, tenant.id))).limit(1);
    if (!doc) return res.status(404).json({ error: "Document not found." });
    const [existing] = await db.select().from(favorites).where(
      and5(
        eq7(favorites.documentId, docId),
        eq7(favorites.profileId, profile.id),
        eq7(favorites.tenantId, tenant.id)
      )
    ).limit(1);
    if (existing) {
      await db.delete(favorites).where(eq7(favorites.id, existing.id));
      return res.json({ isFavorite: false });
    }
    await db.insert(favorites).values({
      tenantId: tenant.id,
      profileId: profile.id,
      documentId: docId
    });
    res.json({ isFavorite: true });
  } catch (err) {
    console.error("Favorite toggle error:", err);
    res.status(500).json({ error: "Failed to update favorite." });
  }
});
router4.post("/documents/:id/trash", async (req, res) => {
  try {
    const tenant = req.auth.tenant;
    const docId = Number(req.params.id);
    const { trashed } = req.body;
    const nextTrashed = trashed !== void 0 ? Boolean(trashed) : true;
    const [updated] = await db.update(documents).set({
      isTrashed: nextTrashed,
      trashedAt: nextTrashed ? /* @__PURE__ */ new Date() : null,
      updatedAt: /* @__PURE__ */ new Date()
    }).where(and5(eq7(documents.id, docId), eq7(documents.tenantId, tenant.id))).returning();
    if (!updated) return res.status(404).json({ error: "Document not found." });
    res.json({ document: updated });
  } catch (err) {
    console.error("Trash document error:", err);
    res.status(500).json({ error: "Failed to update trash state." });
  }
});
router4.delete("/documents/:id", async (req, res) => {
  try {
    const tenant = req.auth.tenant;
    const profile = req.auth.profile;
    const docId = Number(req.params.id);
    const [doc] = await db.select().from(documents).where(and5(eq7(documents.id, docId), eq7(documents.tenantId, tenant.id))).limit(1);
    if (!doc) return res.status(404).json({ error: "Document not found." });
    await deleteTenantObject(tenant.id, doc.storageKey);
    await db.delete(documents).where(and5(eq7(documents.id, docId), eq7(documents.tenantId, tenant.id)));
    const usage = await syncTenantStorageUsage(tenant.id);
    await db.insert(auditLogs).values({
      tenantId: tenant.id,
      actorProfileId: profile.id,
      actorName: profile.fullName,
      actorRole: profile.role,
      action: "DOCUMENT_DELETED_PERMANENTLY",
      targetType: "document",
      targetId: String(docId),
      metadata: { name: doc.name, freedBytes: doc.sizeBytes },
      ipAddress: req.ip || ""
    });
    res.json({ message: "Document permanently deleted.", storageUsage: usage });
  } catch (err) {
    console.error("Delete document error:", err);
    res.status(500).json({ error: "Failed to delete document." });
  }
});
router4.post("/documents/batch", async (req, res) => {
  try {
    const tenant = req.auth.tenant;
    const profile = req.auth.profile;
    const { documentIds, action, value } = req.body;
    if (!Array.isArray(documentIds) || documentIds.length === 0 || !action) {
      return res.status(400).json({ error: "Select at least one document and an action." });
    }
    const ids = documentIds.map(Number).filter(Number.isFinite);
    if (ids.length === 0) return res.status(400).json({ error: "Invalid document IDs." });
    if (action === "status" && typeof value === "string" && ["not_started", "in_progress", "completed"].includes(value)) {
      await db.update(documents).set({ status: value, statusChangedAt: /* @__PURE__ */ new Date(), updatedAt: /* @__PURE__ */ new Date() }).where(and5(inArray(documents.id, ids), eq7(documents.tenantId, tenant.id)));
      for (const id of ids) {
        await db.insert(documentStatusHistory).values({
          documentId: id,
          tenantId: tenant.id,
          previousStatus: null,
          newStatus: value,
          changedBy: profile.id,
          changedByName: profile.fullName,
          note: "Batch status update"
        });
      }
    } else if (action === "move") {
      const folderId = value ? Number(value) : null;
      await db.update(documents).set({ folderId, updatedAt: /* @__PURE__ */ new Date() }).where(and5(inArray(documents.id, ids), eq7(documents.tenantId, tenant.id)));
    } else if (action === "archive") {
      await db.update(documents).set({ isArchived: true, updatedAt: /* @__PURE__ */ new Date() }).where(and5(inArray(documents.id, ids), eq7(documents.tenantId, tenant.id)));
    } else if (action === "unarchive") {
      await db.update(documents).set({ isArchived: false, updatedAt: /* @__PURE__ */ new Date() }).where(and5(inArray(documents.id, ids), eq7(documents.tenantId, tenant.id)));
    } else if (action === "trash") {
      await db.update(documents).set({ isTrashed: true, trashedAt: /* @__PURE__ */ new Date(), updatedAt: /* @__PURE__ */ new Date() }).where(and5(inArray(documents.id, ids), eq7(documents.tenantId, tenant.id)));
    } else if (action === "restore") {
      await db.update(documents).set({ isTrashed: false, trashedAt: null, updatedAt: /* @__PURE__ */ new Date() }).where(and5(inArray(documents.id, ids), eq7(documents.tenantId, tenant.id)));
    } else {
      return res.status(400).json({ error: "Unsupported batch action." });
    }
    res.json({ updatedCount: ids.length });
  } catch (err) {
    console.error("Batch action error:", err);
    res.status(500).json({ error: "Batch operation failed." });
  }
});
router4.post("/documents/download-zip", async (req, res) => {
  try {
    const tenant = req.auth.tenant;
    const { documentIds } = req.body;
    if ((tenant.accountStatus === "blocked" || tenant.accountStatus === "suspended") && !tenant.allowDownloadWhenBlocked) {
      return res.status(403).json({
        error: "Downloads are disabled for this account by administrator policy."
      });
    }
    if (!Array.isArray(documentIds) || documentIds.length === 0) {
      return res.status(400).json({ error: "Select documents to download." });
    }
    const ids = documentIds.map(Number).filter(Number.isFinite);
    const docs = await db.select().from(documents).where(and5(inArray(documents.id, ids), eq7(documents.tenantId, tenant.id)));
    if (docs.length === 0) {
      return res.status(404).json({ error: "No matching documents found." });
    }
    res.setHeader("Content-Type", "application/zip");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="NOOTAAYO_${sanitizeFilename(tenant.username)}_archive.zip"`
    );
    const archive = archiver("zip", { zlib: { level: 6 } });
    archive.on("error", (err) => {
      console.error("Zip archive error:", err);
      if (!res.headersSent) res.status(500).end();
    });
    archive.pipe(res);
    const usedNames = /* @__PURE__ */ new Set();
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
    console.error("Download ZIP error:", err);
    if (!res.headersSent) {
      res.status(500).json({ error: "Failed to prepare ZIP download." });
    }
  }
});
router4.get("/folders", async (req, res) => {
  try {
    const tenant = req.auth.tenant;
    const search = String(req.query.q || "").trim().toLowerCase();
    const list = await db.select().from(folders).where(eq7(folders.tenantId, tenant.id)).orderBy(asc2(folders.name));
    const docCounts = await db.select({
      folderId: documents.folderId,
      count: sql3`count(*)::int`
    }).from(documents).where(and5(eq7(documents.tenantId, tenant.id), eq7(documents.isTrashed, false))).groupBy(documents.folderId);
    const countMap = /* @__PURE__ */ new Map();
    for (const row of docCounts) {
      if (row.folderId !== null) countMap.set(row.folderId, Number(row.count));
    }
    const enriched = list.map((f) => ({ ...f, documentCount: countMap.get(f.id) || 0 })).filter((f) => !search ? true : f.name.toLowerCase().includes(search));
    res.json({ folders: enriched });
  } catch (err) {
    console.error("List folders error:", err);
    res.status(500).json({ error: "Failed to load folders." });
  }
});
router4.post("/folders", requireTenantWriteAccess, async (req, res) => {
  try {
    const tenant = req.auth.tenant;
    const profile = req.auth.profile;
    const { name, parentId, color } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ error: "Folder name is required." });
    }
    if (parentId) {
      const [parent] = await db.select({ id: folders.id }).from(folders).where(and5(eq7(folders.id, Number(parentId)), eq7(folders.tenantId, tenant.id))).limit(1);
      if (!parent) return res.status(400).json({ error: "Parent folder not found." });
    }
    const [created] = await db.insert(folders).values({
      tenantId: tenant.id,
      parentId: parentId ? Number(parentId) : null,
      name: name.trim(),
      color: color || "#0B192C",
      createdBy: profile.id
    }).returning();
    res.status(201).json({ folder: { ...created, documentCount: 0 } });
  } catch (err) {
    console.error("Create folder error:", err);
    res.status(500).json({ error: "Failed to create folder." });
  }
});
router4.patch("/folders/:id", async (req, res) => {
  try {
    const tenant = req.auth.tenant;
    const folderId = Number(req.params.id);
    const { name, color, parentId } = req.body;
    if (parentId === folderId) {
      return res.status(400).json({ error: "A folder cannot be placed inside itself." });
    }
    const [existing] = await db.select().from(folders).where(and5(eq7(folders.id, folderId), eq7(folders.tenantId, tenant.id))).limit(1);
    if (!existing) return res.status(404).json({ error: "Folder not found." });
    const [updated] = await db.update(folders).set({
      name: name?.trim() || existing.name,
      color: color || existing.color,
      parentId: parentId !== void 0 ? parentId ? Number(parentId) : null : existing.parentId,
      updatedAt: /* @__PURE__ */ new Date()
    }).where(and5(eq7(folders.id, folderId), eq7(folders.tenantId, tenant.id))).returning();
    res.json({ folder: updated });
  } catch (err) {
    console.error("Rename folder error:", err);
    res.status(500).json({ error: "Failed to update folder." });
  }
});
router4.delete("/folders/:id", async (req, res) => {
  try {
    const tenant = req.auth.tenant;
    const folderId = Number(req.params.id);
    const children = await db.select({ id: folders.id }).from(folders).where(and5(eq7(folders.parentId, folderId), eq7(folders.tenantId, tenant.id))).limit(1);
    if (children.length > 0) {
      return res.status(400).json({ error: "Cannot delete folder containing subfolders." });
    }
    const docsInside = await db.select({ id: documents.id }).from(documents).where(and5(eq7(documents.folderId, folderId), eq7(documents.tenantId, tenant.id))).limit(1);
    if (docsInside.length > 0) {
      return res.status(400).json({
        error: "Only empty folders can be deleted. Move or delete documents inside first."
      });
    }
    await db.delete(folders).where(and5(eq7(folders.id, folderId), eq7(folders.tenantId, tenant.id)));
    res.json({ message: "Empty folder deleted." });
  } catch (err) {
    console.error("Delete folder error:", err);
    res.status(500).json({ error: "Failed to delete folder." });
  }
});
router4.get("/categories", async (req, res) => {
  try {
    const tenant = req.auth.tenant;
    const list = await db.select().from(categories).where(eq7(categories.tenantId, tenant.id)).orderBy(asc2(categories.sortOrder), asc2(categories.name));
    const docCounts = await db.select({
      categoryId: documents.categoryId,
      count: sql3`count(*)::int`
    }).from(documents).where(and5(eq7(documents.tenantId, tenant.id), eq7(documents.isTrashed, false))).groupBy(documents.categoryId);
    const countMap = /* @__PURE__ */ new Map();
    for (const row of docCounts) {
      if (row.categoryId !== null) countMap.set(row.categoryId, Number(row.count));
    }
    res.json({
      categories: list.map((c) => ({ ...c, documentCount: countMap.get(c.id) || 0 }))
    });
  } catch (err) {
    console.error("List categories error:", err);
    res.status(500).json({ error: "Failed to fetch categories." });
  }
});
router4.post("/categories", requireTenantWriteAccess, async (req, res) => {
  try {
    const tenant = req.auth.tenant;
    const { name } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ error: "Category name is required." });
    }
    const cleanName = name.trim();
    const slug = slugify(cleanName) || `cat-${Date.now()}`;
    const [created] = await db.insert(categories).values({
      tenantId: tenant.id,
      name: cleanName,
      slug,
      isDefault: false,
      sortOrder: 50
    }).returning();
    res.status(201).json({ category: { ...created, documentCount: 0 } });
  } catch (err) {
    const pgCode = err?.code;
    if (pgCode === "23505") {
      return res.status(409).json({ error: "A category with this name already exists." });
    }
    console.error("Create category error:", err);
    res.status(500).json({ error: "Failed to create category." });
  }
});
router4.get("/storage", async (req, res) => {
  try {
    const tenant = req.auth.tenant;
    const usage = await syncTenantStorageUsage(tenant.id);
    const limitBytes = Number(tenant.storageLimitBytes);
    const usagePercent = limitBytes > 0 ? Math.min(100, Math.round(usage.usedBytes / limitBytes * 1e3) / 10) : 0;
    const docs = await db.select({
      extension: documents.extension,
      sizeBytes: documents.sizeBytes,
      categoryId: documents.categoryId,
      isTrashed: documents.isTrashed
    }).from(documents).where(eq7(documents.tenantId, tenant.id));
    const cats = await db.select().from(categories).where(eq7(categories.tenantId, tenant.id));
    const catMap = new Map(cats.map((c) => [c.id, c.name]));
    const byType = /* @__PURE__ */ new Map();
    const byCategory = /* @__PURE__ */ new Map();
    for (const d of docs) {
      const ext = d.extension.toUpperCase();
      const tEntry = byType.get(ext) || { extension: ext, bytes: 0, count: 0 };
      tEntry.bytes += Number(d.sizeBytes);
      tEntry.count += 1;
      byType.set(ext, tEntry);
      const catName = d.categoryId ? catMap.get(d.categoryId) || "General Documents" : "General Documents";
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
      byCategory: Array.from(byCategory.values()).sort((a, b) => b.bytes - a.bytes)
    });
  } catch (err) {
    console.error("Storage breakdown error:", err);
    res.status(500).json({ error: "Failed to load storage usage." });
  }
});
router4.get("/storage/trends", async (req, res) => {
  try {
    const tenant = req.auth.tenant;
    const rawRange = String(req.query.range || "30d");
    const range = ["30d", "90d", "6m", "all"].includes(rawRange) ? rawRange : "30d";
    const trends = await computeTenantStorageTrends(tenant.id, range);
    res.json(trends);
  } catch (err) {
    console.error("Storage trends error:", err);
    res.status(500).json({ error: "Failed to compute storage consumption trends." });
  }
});
router4.get("/subscription", async (req, res) => {
  try {
    const tenant = req.auth.tenant;
    const subs = await db.select().from(subscriptions).where(eq7(subscriptions.tenantId, tenant.id)).orderBy(desc4(subscriptions.createdAt));
    const payHistory = await db.select().from(payments).where(eq7(payments.tenantId, tenant.id)).orderBy(desc4(payments.paidAt));
    res.json({
      currentSubscription: subs[0] || null,
      subscriptionHistory: subs,
      payments: payHistory,
      accountStatus: tenant.accountStatus,
      isWriteBlocked: req.auth.isWriteBlocked,
      blockReason: req.auth.blockReason
    });
  } catch (err) {
    console.error("Tenant subscription error:", err);
    res.status(500).json({ error: "Failed to load subscription information." });
  }
});
router4.post("/notifications/read", async (req, res) => {
  try {
    const tenant = req.auth.tenant;
    await db.update(notifications).set({ isRead: true }).where(eq7(notifications.tenantId, tenant.id));
    res.json({ ok: true });
  } catch (err) {
    console.error("Mark notifications read error:", err);
    res.status(500).json({ error: "Failed to mark notifications read." });
  }
});
var tenant_default = router4;

// server.ts
if (!process.env.VERCEL) {
  dotenv3.config({ override: true });
}
dns.setDefaultResultOrder("ipv4first");
var app = express();
app.set("trust proxy", 1);
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));
app.use("/api", async (_req, res, next) => {
  try {
    await ensureDatabaseSeeded();
    next();
  } catch (err) {
    console.error("Database initialization error:", err);
    res.status(503).json({
      error: "Database service is initializing or temporarily unavailable. Please retry in a moment."
    });
  }
});
app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    service: "nootaayo",
    database: process.env.SQL_HOST && !process.env.VERCEL ? "cloudsql" : "supabase"
  });
});
app.use("/api/auth", auth_default);
app.use("/api/admin", admin_default);
app.use("/api/tenant", tenant_default);
app.use("/api/storage", storage_default);
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "API endpoint not found." });
});
app.use(
  "/api",
  (err, _req, res, _next) => {
    console.error("Unhandled API error:", err);
    const status = typeof err?.status === "number" ? err.status : 500;
    const message = err instanceof Error ? err.message : "Unexpected server error.";
    if (!res.headersSent) {
      res.status(status).json({ error: message });
    }
  }
);
var isProduction = process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL);
if (isProduction && !process.env.VERCEL) {
  const distDir = path3.resolve(process.cwd(), "dist");
  app.use(express.static(distDir));
  app.get("*", (_req, res) => {
    const indexPath = path3.join(distDir, "index.html");
    if (fs6.existsSync(indexPath)) {
      res.sendFile(indexPath);
    } else {
      res.sendFile(path3.join(process.cwd(), "dist", "index.html"));
    }
  });
} else if (!process.env.VERCEL) {
  const vitePkg = "vite";
  import(
    /* @vite-ignore */
    vitePkg
  ).then(
    ({ createServer: createViteServer }) => createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    })
  ).then((vite) => {
    app.use(vite.middlewares);
  }).catch(console.error);
}
if (!process.env.VERCEL) {
  const PORT = Number(process.env.PORT || 3e3);
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`NOOTAAYO server listening on http://0.0.0.0:${PORT}`);
  });
}
var server_default = app;
export {
  server_default as default
};
