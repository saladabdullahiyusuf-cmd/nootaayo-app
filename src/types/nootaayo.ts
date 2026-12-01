import type { CustomerMenuId } from '../lib/customerMenus';

export type UserRole = 'super_admin' | 'office_owner' | 'office_staff';
export type DocumentStatus = 'not_started' | 'in_progress' | 'completed';
export type AccountStatus = 'active' | 'suspended' | 'blocked';
export type LanguageCode = 'en' | 'so' | 'ar';

export interface Profile {
  id: number;
  uid: string | null;
  tenantId: number | null;
  email: string;
  username: string | null;
  fullName: string;
  phone: string;
  role: UserRole;
  avatarUrl: string | null;
  language: LanguageCode;
  sessionTimeoutSeconds: number;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface Tenant {
  id: number;
  officeName: string;
  ownerName: string;
  email: string;
  phone: string;
  username: string;
  officeAddress: string;
  accountStatus: AccountStatus;
  storageLimitBytes: number;
  allowDownloadWhenBlocked: boolean;
  hiddenMenus?: CustomerMenuId[];
  createdAt: string;
  updatedAt: string;
}

export interface Subscription {
  id: number;
  tenantId: number;
  planId: number | null;
  planName: string;
  billingCycle: string;
  priceCents: number;
  storageLimitBytes: number;
  status: string;
  startDate: string;
  expirationDate: string;
  autoRenew: boolean;
  reminderSentAt: string | null;
  officeName?: string;
  ownerName?: string;
  accountStatus?: AccountStatus;
}

export interface PaymentRecord {
  id: number;
  tenantId: number;
  subscriptionId: number | null;
  amountCents: number;
  currency: string;
  paymentMethod: string;
  referenceNumber: string;
  status: string;
  paidAt: string;
  notes: string;
  officeName?: string;
}

export interface FolderItem {
  id: number;
  tenantId: number;
  parentId: number | null;
  name: string;
  color: string;
  isArchived?: boolean;
  isTrashed?: boolean;
  trashedAt?: string | null;
  isFavorite?: boolean;
  documentCount?: number;
  subfolderCount?: number;
  createdAt: string;
}

export interface CategoryItem {
  id: number;
  tenantId: number;
  name: string;
  slug: string;
  isDefault: boolean;
  sortOrder: number;
  documentCount?: number;
}

export interface DocumentItem {
  id: number;
  tenantId: number;
  folderId: number | null;
  categoryId: number | null;
  name: string;
  originalFilename: string;
  mimeType: string;
  extension: string;
  sizeBytes: number;
  description: string;
  referenceNumber: string;
  documentDate: string;
  status: DocumentStatus;
  statusChangedAt: string;
  isArchived: boolean;
  isTrashed: boolean;
  trashedAt: string | null;
  shareToken: string | null;
  shareExpiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  categoryName?: string;
  folderName?: string;
  tags?: string[];
  isFavorite?: boolean;
  previewUrl?: string;
  downloadUrl?: string;
  textPreview?: string | null;
}

export interface StatusHistoryEntry {
  id: number;
  documentId: number;
  previousStatus: string | null;
  newStatus: string;
  changedByName: string;
  note: string;
  changedAt: string;
}

export interface NotificationItem {
  id: number;
  tenantId: number | null;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export interface AuthSessionData {
  profile: Profile;
  tenant: Tenant | null;
  subscription: Subscription | null;
  storageUsage: { usedBytes: number; documentCount: number } | null;
  isWriteBlocked: boolean;
  blockReason: string | null;
  unreadNotifications: number;
  expiresAt?: number;
}

export type StorageTrendRange = '30d' | '90d' | '6m' | 'all';

export interface StorageTrendPoint {
  date: string;
  label: string;
  timestamp: number;
  bytesAdded: number;
  cumulativeBytes: number;
  cumulativeMB: number;
  cumulativeGB: number;
  documentsAdded: number;
  cumulativeDocuments: number;
  quotaBytes: number;
  usagePercent: number;
}

export interface StorageTrendResponse {
  tenantId: number;
  officeName: string;
  storageLimitBytes: number;
  currentUsedBytes: number;
  usagePercent: number;
  totalDocuments: number;
  range: StorageTrendRange;
  points: StorageTrendPoint[];
  summary: {
    periodAddedBytes: number;
    periodAddedCount: number;
    avgDailyBytes: number;
    headroomBytes: number;
    projectedDaysRemaining: number | null;
  };
}

export interface TenantLetterhead {
  tenantId: number;
  officeName: string;
  officeTitleSo: string;
  officeTitleAr: string;
  officeTitleEn: string;
  notaryCity: string;
  officeAddress: string;
  writerTitle: string;
  writerName: string;
  repPrefix: string;
  footerBrand: string;
  logoDataUrl: string | null;
  updatedAt?: string;
}

export interface PaperDraftItem {
  id: number;
  tenantId: number;
  createdBy: number | null;
  documentId: number | null;
  paperType: string;
  assetType: string;
  title: string;
  referenceNumber: string;
  fileFormat: 'pdf' | 'docx';
  formData: Record<string, unknown>;
  generatedText: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}
