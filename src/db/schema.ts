import { relations } from 'drizzle-orm';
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
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const tenants = pgTable(
  'tenants',
  {
    id: serial('id').primaryKey(),
    officeName: text('office_name').notNull(),
    ownerName: text('owner_name').notNull(),
    email: text('email').notNull().unique(),
    phone: text('phone').notNull(),
    username: text('username').notNull().unique(),
    officeAddress: text('office_address').notNull().default(''),
    accountStatus: text('account_status').notNull().default('active'), // active | suspended | blocked
    storageLimitBytes: bigint('storage_limit_bytes', { mode: 'number' })
      .notNull()
      .default(5368709120), // 5 GB default
    allowDownloadWhenBlocked: boolean('allow_download_when_blocked').notNull().default(true),
    hiddenMenus: jsonb('hidden_menus').$type<string[]>().notNull().default([]),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('tenants_status_idx').on(table.accountStatus),
    index('tenants_created_idx').on(table.createdAt),
  ],
);

export const profiles = pgTable(
  'profiles',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').unique(), // Firebase Auth UID when linked via Google Sign-In
    tenantId: integer('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }),
    email: text('email').notNull().unique(),
    username: text('username').unique(),
    fullName: text('full_name').notNull(),
    phone: text('phone').notNull().default(''),
    passwordHash: text('password_hash'), // scrypt salt:hash for email/username login
    role: text('role').notNull().default('office_owner'), // super_admin | office_owner | office_staff
    avatarUrl: text('avatar_url'),
    language: text('language').notNull().default('en'), // en | so | ar
    sessionTimeoutSeconds: integer('session_timeout_seconds').notNull().default(1800), // 0 = stay signed in (7d), otherwise 15..86400s
    inviteToken: text('invite_token'),
    inviteExpiresAt: timestamp('invite_expires_at'),
    resetToken: text('reset_token'),
    resetExpiresAt: timestamp('reset_expires_at'),
    lastLoginAt: timestamp('last_login_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('profiles_tenant_idx').on(table.tenantId),
    index('profiles_role_idx').on(table.role),
  ],
);

export const userRoles = pgTable(
  'user_roles',
  {
    id: serial('id').primaryKey(),
    profileId: integer('profile_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    tenantId: integer('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }),
    role: text('role').notNull(), // super_admin | office_owner | office_staff
    assignedBy: integer('assigned_by'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('user_roles_profile_idx').on(table.profileId)],
);

export const subscriptionPlans = pgTable('subscription_plans', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(), // basic | professional | business | custom
  name: text('name').notNull(),
  billingCycle: text('billing_cycle').notNull().default('monthly'), // monthly | yearly | custom
  priceCents: integer('price_cents').notNull(),
  storageLimitBytes: bigint('storage_limit_bytes', { mode: 'number' }).notNull(),
  description: text('description').notNull().default(''),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const subscriptions = pgTable(
  'subscriptions',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    planId: integer('plan_id').references(() => subscriptionPlans.id, { onDelete: 'set null' }),
    planName: text('plan_name').notNull(),
    billingCycle: text('billing_cycle').notNull().default('monthly'), // monthly | yearly | custom
    priceCents: integer('price_cents').notNull(),
    storageLimitBytes: bigint('storage_limit_bytes', { mode: 'number' }).notNull(),
    status: text('status').notNull().default('active'), // active | expired | overdue | suspended | cancelled
    startDate: timestamp('start_date').notNull().defaultNow(),
    expirationDate: timestamp('expiration_date').notNull(),
    autoRenew: boolean('auto_renew').notNull().default(true),
    reminderSentAt: timestamp('reminder_sent_at'),
    expirationNotifiedAt: timestamp('expiration_notified_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('subscriptions_tenant_idx').on(table.tenantId),
    index('subscriptions_status_idx').on(table.status),
  ],
);

export const payments = pgTable(
  'payments',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    subscriptionId: integer('subscription_id').references(() => subscriptions.id, {
      onDelete: 'set null',
    }),
    amountCents: integer('amount_cents').notNull(),
    currency: text('currency').notNull().default('USD'),
    paymentMethod: text('payment_method').notNull().default('manual_bank'), // manual_bank | evc_plus | zaad | edahab | card_future
    referenceNumber: text('reference_number').notNull().default(''),
    status: text('status').notNull().default('confirmed'), // pending | confirmed | overdue | refunded
    paidAt: timestamp('paid_at').defaultNow().notNull(),
    confirmedBy: integer('confirmed_by'),
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('payments_tenant_idx').on(table.tenantId),
    index('payments_status_idx').on(table.status),
    index('payments_paid_at_idx').on(table.paidAt),
  ],
);

export const folders = pgTable(
  'folders',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    parentId: integer('parent_id'),
    name: text('name').notNull(),
    color: text('color').notNull().default('#0B192C'),
    isArchived: boolean('is_archived').notNull().default(false),
    isTrashed: boolean('is_trashed').notNull().default(false),
    trashedAt: timestamp('trashed_at'),
    createdBy: integer('created_by'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('folders_tenant_idx').on(table.tenantId),
    index('folders_parent_idx').on(table.parentId),
  ],
);

export const categories = pgTable(
  'categories',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    isDefault: boolean('is_default').notNull().default(false),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('categories_tenant_idx').on(table.tenantId),
    uniqueIndex('categories_tenant_slug_idx').on(table.tenantId, table.slug),
  ],
);

export const documents = pgTable(
  'documents',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    folderId: integer('folder_id').references(() => folders.id, { onDelete: 'set null' }),
    categoryId: integer('category_id').references(() => categories.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    originalFilename: text('original_filename').notNull(),
    mimeType: text('mime_type').notNull(),
    extension: text('extension').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    storageKey: text('storage_key').notNull(),
    sha256Checksum: text('sha256_checksum').notNull().default(''),
    description: text('description').notNull().default(''),
    referenceNumber: text('reference_number').notNull().default(''),
    documentDate: text('document_date').notNull().default(''),
    status: text('status').notNull().default('not_started'), // not_started | in_progress | completed
    statusChangedAt: timestamp('status_changed_at').defaultNow().notNull(),
    isArchived: boolean('is_archived').notNull().default(false),
    isTrashed: boolean('is_trashed').notNull().default(false),
    trashedAt: timestamp('trashed_at'),
    shareToken: text('share_token'),
    shareExpiresAt: timestamp('share_expires_at'),
    uploadedBy: integer('uploaded_by'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('documents_tenant_idx').on(table.tenantId),
    index('documents_folder_idx').on(table.folderId),
    index('documents_category_idx').on(table.categoryId),
    index('documents_status_idx').on(table.status),
    index('documents_created_idx').on(table.createdAt),
  ],
);

export const documentTags = pgTable(
  'document_tags',
  {
    id: serial('id').primaryKey(),
    documentId: integer('document_id')
      .references(() => documents.id, { onDelete: 'cascade' })
      .notNull(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    tag: text('tag').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('doc_tags_doc_idx').on(table.documentId),
    index('doc_tags_tenant_idx').on(table.tenantId),
  ],
);

export const documentStatusHistory = pgTable(
  'document_status_history',
  {
    id: serial('id').primaryKey(),
    documentId: integer('document_id')
      .references(() => documents.id, { onDelete: 'cascade' })
      .notNull(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    previousStatus: text('previous_status'),
    newStatus: text('new_status').notNull(),
    changedBy: integer('changed_by'),
    changedByName: text('changed_by_name').notNull().default('System'),
    note: text('note').notNull().default(''),
    changedAt: timestamp('changed_at').defaultNow().notNull(),
  },
  (table) => [
    index('doc_status_hist_doc_idx').on(table.documentId),
    index('doc_status_hist_tenant_idx').on(table.tenantId),
  ],
);

export const favorites = pgTable(
  'favorites',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    profileId: integer('profile_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    documentId: integer('document_id')
      .references(() => documents.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('favorites_profile_doc_idx').on(table.profileId, table.documentId),
    index('favorites_tenant_idx').on(table.tenantId),
  ],
);

export const folderFavorites = pgTable(
  'folder_favorites',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    profileId: integer('profile_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    folderId: integer('folder_id')
      .references(() => folders.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('folder_favorites_profile_folder_idx').on(table.profileId, table.folderId),
    index('folder_favorites_tenant_idx').on(table.tenantId),
  ],
);

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }),
    profileId: integer('profile_id').references(() => profiles.id, { onDelete: 'cascade' }),
    type: text('type').notNull(), // payment_reminder | expiration_warning | account_blocked | account_reactivated | storage_warning | system
    title: text('title').notNull(),
    message: text('message').notNull(),
    isRead: boolean('is_read').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('notifications_tenant_idx').on(table.tenantId)],
);

export const storageUsage = pgTable('storage_usage', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => tenants.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  usedBytes: bigint('used_bytes', { mode: 'number' }).notNull().default(0),
  documentCount: integer('document_count').notNull().default(0),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id').references(() => tenants.id, { onDelete: 'set null' }),
    actorProfileId: integer('actor_profile_id'),
    actorName: text('actor_name').notNull(),
    actorRole: text('actor_role').notNull(),
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id').notNull().default(''),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}),
    ipAddress: text('ip_address').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('audit_logs_tenant_idx').on(table.tenantId),
    index('audit_logs_created_idx').on(table.createdAt),
  ],
);

export const tenantLetterheads = pgTable('tenant_letterheads', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => tenants.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  officeTitleSo: text('office_title_so').notNull().default(''),
  officeTitleAr: text('office_title_ar').notNull().default(''),
  officeTitleEn: text('office_title_en').notNull().default(''),
  notaryCity: text('notary_city').notNull().default(''),
  officeAddress: text('office_address').notNull().default(''),
  writerTitle: text('writer_title').notNull().default('Avv.'),
  writerName: text('writer_name').notNull().default(''),
  repPrefix: text('rep_prefix').notNull().default('NTY'),
  footerBrand: text('footer_brand').notNull().default(''),
  logoDataUrl: text('logo_data_url'),
  updatedBy: integer('updated_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const paperDrafts = pgTable(
  'paper_drafts',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    createdBy: integer('created_by'),
    documentId: integer('document_id').references(() => documents.id, { onDelete: 'set null' }),
    paperType: text('paper_type').notNull().default('kala_gadasho'),
    assetType: text('asset_type').notNull().default('dhul'),
    title: text('title').notNull(),
    referenceNumber: text('reference_number').notNull().default(''),
    fileFormat: text('file_format').notNull().default('pdf'),
    formData: jsonb('form_data').$type<Record<string, unknown>>().notNull(),
    generatedText: jsonb('generated_text').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('paper_drafts_tenant_idx').on(table.tenantId),
    index('paper_drafts_updated_idx').on(table.updatedAt),
  ],
);

// Relations
export const tenantsRelations = relations(tenants, ({ many, one }) => ({
  profiles: many(profiles),
  subscriptions: many(subscriptions),
  payments: many(payments),
  folders: many(folders),
  categories: many(categories),
  documents: many(documents),
  paperDrafts: many(paperDrafts),
  letterhead: one(tenantLetterheads, {
    fields: [tenants.id],
    references: [tenantLetterheads.tenantId],
  }),
  storageUsage: one(storageUsage, {
    fields: [tenants.id],
    references: [storageUsage.tenantId],
  }),
}));

export const documentsRelations = relations(documents, ({ one, many }) => ({
  tenant: one(tenants, { fields: [documents.tenantId], references: [tenants.id] }),
  folder: one(folders, { fields: [documents.folderId], references: [folders.id] }),
  category: one(categories, { fields: [documents.categoryId], references: [categories.id] }),
  tags: many(documentTags),
  statusHistory: many(documentStatusHistory),
}));

export const documentTagsRelations = relations(documentTags, ({ one }) => ({
  document: one(documents, { fields: [documentTags.documentId], references: [documents.id] }),
}));

export const documentStatusHistoryRelations = relations(documentStatusHistory, ({ one }) => ({
  document: one(documents, {
    fields: [documentStatusHistory.documentId],
    references: [documents.id],
  }),
}));
