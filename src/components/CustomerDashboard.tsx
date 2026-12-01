import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleDashed,
  Clock,
  Copy,
  CornerDownRight,
  CreditCard,
  Download,
  Eye,
  EyeOff,
  File,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Image as ImageIcon,
  KeyRound,
  LayoutDashboard,
  LayoutGrid,
  List,
  Lock,
  LogOut,
  Menu,
  Moon,
  PenTool,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Star,
  Sun,
  Trash2,
  UploadCloud,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { TRANSLATIONS } from '../i18n/translations';
import { apiFetch, getAuthToken } from '../lib/api';
import {
  buildFolderTree,
  FOLDER_COLOR_PRESETS,
  getFolderBreadcrumb,
  getFolderDescendantIds,
  getFolderPath,
  hasDuplicateFolderName,
} from '../lib/folderTree';
import { formatBytes, formatCurrency, formatDate, formatDateTime } from '../lib/format';
import { type CustomerMenuId, normalizeHiddenMenus } from '../lib/customerMenus';
import { ThemeToggleButton, useTheme } from '../lib/theme';
import type {
  AuthSessionData,
  CategoryItem,
  DocumentItem,
  DocumentStatus,
  FolderItem,
  LanguageCode,
  NotificationItem,
  PaymentRecord,
  Subscription,
} from '../types/nootaayo';
import { DocumentPreviewModal } from './DocumentPreviewModal';
import { PaperWriter } from './PaperWriter';
import { formatTimeoutLabel, SessionTimeoutSettings } from './SessionTimeoutSettings';
import { AccountStatusLabel, DocumentStatusLabel } from './StatusBadge';
import { StorageTrendWidget } from './StorageTrendWidget';
import { UploadPanel } from './UploadPanel';

type CustomerNav =
  | 'dashboard'
  | 'write_paper'
  | 'documents'
  | 'upload'
  | 'not_started'
  | 'in_progress'
  | 'completed'
  | 'folders'
  | 'search'
  | 'recent'
  | 'favorites'
  | 'trash'
  | 'storage'
  | 'subscription'
  | 'settings';

const VALID_CUSTOMER_NAVS: CustomerNav[] = [
  'dashboard',
  'write_paper',
  'documents',
  'upload',
  'not_started',
  'in_progress',
  'completed',
  'folders',
  'search',
  'recent',
  'favorites',
  'trash',
  'storage',
  'subscription',
  'settings',
];

function getInitialCustomerNav(): CustomerNav {
  const hash = window.location.hash.replace(/^#/, '') as CustomerNav;
  return VALID_CUSTOMER_NAVS.includes(hash) ? hash : 'dashboard';
}

interface DashboardPayload {
  counts: {
    totalActive: number;
    notStarted: number;
    inProgress: number;
    completed: number;
    archived: number;
    trashed: number;
    favorites: number;
    folders: number;
  };
  storage: {
    usedBytes: number;
    limitBytes: number;
    availableBytes: number;
    usagePercent: number;
    alertLevel: 'normal' | 'warning_80' | 'critical_90' | 'full_100';
    documentCount: number;
  };
  recentDocuments: DocumentItem[];
  notifications: NotificationItem[];
  categories: CategoryItem[];
  folders: FolderItem[];
  subscription: Subscription | null;
  isWriteBlocked: boolean;
  blockReason: string | null;
  hiddenMenus?: CustomerMenuId[];
}

interface StorageBreakdown {
  usedBytes: number;
  limitBytes: number;
  availableBytes: number;
  usagePercent: number;
  documentCount: number;
  byType: Array<{ extension: string; bytes: number; count: number }>;
  byCategory: Array<{ category: string; bytes: number; count: number }>;
}

function FileTypeIcon({ extension }: { extension: string }) {
  const ext = extension.toLowerCase();
  if (['jpg', 'jpeg', 'png', 'webp'].includes(ext)) {
    return <ImageIcon className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />;
  }
  if (['xlsx', 'xls', 'csv'].includes(ext)) {
    return <FileSpreadsheet className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />;
  }
  if (ext === 'pdf') {
    return <FileText className="w-4 h-4 text-red-700 dark:text-red-400 shrink-0" />;
  }
  return <File className="w-4 h-4 text-[#0B192C] dark:text-slate-200 shrink-0" />;
}

export function CustomerDashboard({
  session,
  onLogout,
  onRefreshSession,
  remainingSeconds,
}: {
  session: AuthSessionData;
  onLogout: () => void;
  onRefreshSession: () => Promise<void>;
  remainingSeconds?: number | null;
}) {
  const { theme, setTheme } = useTheme();
  const [lang, setLang] = useState<LanguageCode>(session.profile.language || 'en');
  const t = TRANSLATIONS[lang] || TRANSLATIONS.en;

  const [nav, setNav] = useState<CustomerNav>(getInitialCustomerNav);
  const [mobileOpen, setMobileOpen] = useState(false);

  const [dash, setDash] = useState<DashboardPayload | null>(null);
  const [docs, setDocs] = useState<DocumentItem[]>([]);
  const [pagination, setPagination] = useState({ page: 1, pageSize: 24, total: 0, totalPages: 1 });
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [archivedFolders, setArchivedFolders] = useState<FolderItem[]>([]);
  const [trashedFolders, setTrashedFolders] = useState<FolderItem[]>([]);
  const [favoriteFolders, setFavoriteFolders] = useState<FolderItem[]>([]);
  const [searchFolders, setSearchFolders] = useState<FolderItem[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [storageDetail, setStorageDetail] = useState<StorageBreakdown | null>(null);
  const [subInfo, setSubInfo] = useState<{
    currentSubscription: Subscription | null;
    payments: PaymentRecord[];
  } | null>(null);

  // Filters & view state
  const [viewLayout, setViewLayout] = useState<'list' | 'grid'>('list');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | DocumentStatus>('all');
  const [selectedFolderId, setSelectedFolderId] = useState<number | null>(null);
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(null);
  const [extensionFilter, setExtensionFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortBy, setSortBy] = useState<'createdAt' | 'updatedAt' | 'name' | 'sizeBytes'>('createdAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);

  const [selectedDocIds, setSelectedDocIds] = useState<number[]>([]);
  const [previewDocId, setPreviewDocId] = useState<number | null>(null);
  const [showMoveModal, setShowMoveModal] = useState<number[] | null>(null);
  const [moveTargetFolderId, setMoveTargetFolderId] = useState<string>('');

  // Folder & Category management state
  const [folderSearch, setFolderSearch] = useState('');
  const [folderViewTab, setFolderViewTab] = useState<'active' | 'archived'>('active');
  const [expandedFolderIds, setExpandedFolderIds] = useState<Set<number>>(() => new Set());
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderParentId, setNewFolderParentId] = useState('');
  const [newFolderColor, setNewFolderColor] = useState('#0B192C');
  const newFolderInputRef = useRef<HTMLInputElement | null>(null);

  const [quickSubfolderOpen, setQuickSubfolderOpen] = useState(false);
  const [quickSubfolderName, setQuickSubfolderName] = useState('');
  const [quickSubfolderColor, setQuickSubfolderColor] = useState('#0B192C');

  const [editingFolder, setEditingFolder] = useState<FolderItem | null>(null);
  const [editFolderName, setEditFolderName] = useState('');
  const [editFolderColor, setEditFolderColor] = useState('#0B192C');
  const [editFolderParentId, setEditFolderParentId] = useState('');
  const [newCategoryName, setNewCategoryName] = useState('');

  // Settings form
  const [profileForm, setProfileForm] = useState({
    fullName: session.profile.fullName,
    phone: session.profile.phone,
    officeName: session.tenant?.officeName || '',
    officeAddress: session.tenant?.officeAddress || '',
    language: session.profile.language || 'en',
  });
  const [pwdForm, setPwdForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
    showCurrent: false,
    showNew: false,
    showConfirm: false,
    saving: false,
  });

  // Office team users & password management (for office_owner)
  const [officeUsers, setOfficeUsers] = useState<
    Array<{
      id: number;
      email: string;
      username: string | null;
      fullName: string;
      phone: string;
      role: string;
      hasPassword: boolean;
      lastLoginAt: string | null;
    }>
  >([]);
  const [showAddUserModal, setShowAddUserModal] = useState(false);
  const [newUserForm, setNewUserForm] = useState({
    fullName: '',
    email: '',
    username: '',
    phone: '',
    password: '',
    saving: false,
  });
  const [officePwdTarget, setOfficePwdTarget] = useState<{
    id: number;
    fullName: string;
    email: string;
  } | null>(null);
  const [officeTargetPwd, setOfficeTargetPwd] = useState({
    newPassword: '',
    confirmPassword: '',
    showNew: false,
    showConfirm: false,
    saving: false,
  });

  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [loadingDocs, setLoadingDocs] = useState(false);

  const notify = useCallback((type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4000);
  }, []);

  const loadDashboard = useCallback(async () => {
    const data = await apiFetch<DashboardPayload>('/api/tenant/dashboard');
    setDash(data);
    setFolders(data.folders);
    setCategories(data.categories);
  }, []);

  const [searchScope, setSearchScope] = useState<'all' | 'active' | 'archived'>('all');

  const loadDocuments = useCallback(async () => {
    setLoadingDocs(true);
    try {
      const params = new URLSearchParams();
      if (searchQuery.trim()) params.set('q', searchQuery.trim());

      let effectiveView = 'active';
      let effectiveStatus: string = statusFilter;

      if (nav === 'not_started') effectiveStatus = 'not_started';
      else if (nav === 'in_progress') effectiveStatus = 'in_progress';
      else if (nav === 'completed') effectiveStatus = 'completed';
      else if (nav === 'favorites') effectiveView = 'favorites';
      else if (nav === 'trash') effectiveView = 'trashed';
      else if (nav === 'search') effectiveView = searchScope;

      if (effectiveStatus !== 'all') params.set('status', effectiveStatus);
      params.set('view', effectiveView);
      if (selectedFolderId !== null) params.set('folderId', String(selectedFolderId));
      if (selectedCategoryId !== null) params.set('categoryId', String(selectedCategoryId));
      if (extensionFilter) params.set('extension', extensionFilter);
      if (dateFrom) params.set('dateFrom', dateFrom);
      if (dateTo) params.set('dateTo', dateTo);
      params.set('sortBy', nav === 'recent' ? 'updatedAt' : sortBy);
      params.set('sortOrder', nav === 'recent' ? 'desc' : sortOrder);
      params.set('page', String(page));
      params.set('pageSize', '24');

      const data = await apiFetch<{
        documents: DocumentItem[];
        pagination: { page: number; pageSize: number; total: number; totalPages: number };
      }>(`/api/tenant/documents?${params.toString()}`);

      setDocs(data.documents);
      setPagination(data.pagination);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to load documents.');
    } finally {
      setLoadingDocs(false);
    }
  }, [
    nav,
    searchScope,
    searchQuery,
    statusFilter,
    selectedFolderId,
    selectedCategoryId,
    extensionFilter,
    dateFrom,
    dateTo,
    sortBy,
    sortOrder,
    page,
    notify,
  ]);

  const loadViewFolders = useCallback(async () => {
    try {
      if (nav === 'folders' || nav === 'documents') {
        const [activeRes, archivedRes] = await Promise.all([
          apiFetch<{ folders: FolderItem[] }>('/api/tenant/folders?view=active'),
          apiFetch<{ folders: FolderItem[] }>('/api/tenant/folders?view=archived'),
        ]);
        setFolders(activeRes.folders);
        setArchivedFolders(archivedRes.folders);
      } else if (nav === 'favorites') {
        const res = await apiFetch<{ folders: FolderItem[] }>('/api/tenant/folders?view=favorites');
        setFavoriteFolders(res.folders);
      } else if (nav === 'trash') {
        const res = await apiFetch<{ folders: FolderItem[] }>('/api/tenant/folders?view=trashed');
        setTrashedFolders(res.folders);
      } else if (nav === 'search') {
        const [searchRes, archivedRes] = await Promise.all([
          apiFetch<{ folders: FolderItem[] }>(
            `/api/tenant/folders?view=${searchScope}&q=${encodeURIComponent(searchQuery.trim())}`,
          ),
          apiFetch<{ folders: FolderItem[] }>('/api/tenant/folders?view=archived'),
        ]);
        setSearchFolders(searchRes.folders);
        setArchivedFolders(archivedRes.folders);
      }
    } catch {
      // ignore background folder fetch errors
    }
  }, [nav, searchScope, searchQuery]);

  const hiddenMenuSet = useMemo(
    () =>
      new Set<CustomerMenuId>(
        normalizeHiddenMenus(dash?.hiddenMenus ?? session.tenant?.hiddenMenus),
      ),
    [dash?.hiddenMenus, session.tenant?.hiddenMenus],
  );
  const isMenuVisible = useCallback(
    (id: CustomerMenuId) => !hiddenMenuSet.has(id),
    [hiddenMenuSet],
  );

  const navItems: Array<{
    id: CustomerNav;
    label: string;
    icon: typeof LayoutDashboard;
    count?: number;
  }> = useMemo(
    () => [
      { id: 'dashboard', label: t.nav.dashboard, icon: LayoutDashboard },
      { id: 'write_paper', label: t.nav.writePaper, icon: PenTool },
      { id: 'documents', label: t.nav.myDocuments, icon: FileText, count: dash?.counts.totalActive },
      { id: 'upload', label: t.nav.uploadDocuments, icon: UploadCloud },
      { id: 'not_started', label: t.nav.notStarted, icon: CircleDashed, count: dash?.counts.notStarted },
      { id: 'in_progress', label: t.nav.inProgress, icon: Clock, count: dash?.counts.inProgress },
      { id: 'completed', label: t.nav.completed, icon: CheckCircle2, count: dash?.counts.completed },
      { id: 'folders', label: t.nav.foldersCategories, icon: FolderOpen },
      { id: 'search', label: t.nav.searchArchive, icon: Search },
      { id: 'recent', label: t.nav.recentDocuments, icon: Clock },
      { id: 'favorites', label: t.nav.favorites, icon: Star, count: dash?.counts.favorites },
      { id: 'trash', label: t.nav.trash, icon: Trash2, count: dash?.counts.trashed },
      { id: 'storage', label: t.nav.storageUsage, icon: HardDrive },
      { id: 'subscription', label: t.nav.subscription, icon: CreditCard },
      { id: 'settings', label: t.nav.settings, icon: Settings },
    ],
    [t, dash],
  );

  const visibleNavItems = useMemo(
    () => navItems.filter((item) => !hiddenMenuSet.has(item.id)),
    [navItems, hiddenMenuSet],
  );
  const allMenusHidden = visibleNavItems.length === 0;
  const isCurrentNavHidden = hiddenMenuSet.has(nav);

  useEffect(() => {
    if (allMenusHidden) {
      if (window.location.hash) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
      return;
    }
    if (hiddenMenuSet.has(nav)) {
      const fallback =
        visibleNavItems.find((i) => i.id === 'dashboard')?.id ?? visibleNavItems[0].id;
      setNav(fallback);
      return;
    }
    const targetHash = `#${nav}`;
    if (window.location.hash !== targetHash) {
      window.history.replaceState(null, '', targetHash);
    }
  }, [allMenusHidden, hiddenMenuSet, nav, visibleNavItems]);

  useEffect(() => {
    loadDashboard().catch(() => {});
  }, [loadDashboard]);

  useEffect(() => {
    if (allMenusHidden || isCurrentNavHidden) return;
    loadViewFolders();
  }, [allMenusHidden, isCurrentNavHidden, loadViewFolders]);

  useEffect(() => {
    if (allMenusHidden || isCurrentNavHidden) return;
    if (
      ['documents', 'not_started', 'in_progress', 'completed', 'search', 'recent', 'favorites', 'trash'].includes(
        nav,
      )
    ) {
      loadDocuments();
    } else if (nav === 'storage') {
      apiFetch<StorageBreakdown>('/api/tenant/storage').then(setStorageDetail).catch(() => {});
    } else if (nav === 'subscription') {
      apiFetch<{ currentSubscription: Subscription | null; payments: PaymentRecord[] }>(
        '/api/tenant/subscription',
      )
        .then(setSubInfo)
        .catch(() => {});
    } else if (nav === 'folders') {
      apiFetch<{ categories: CategoryItem[] }>('/api/tenant/categories')
        .then((d) => setCategories(d.categories))
        .catch(() => {});
    } else if (nav === 'settings' && session.profile.role === 'office_owner') {
      apiFetch<{ users: typeof officeUsers }>('/api/tenant/users')
        .then((d) => setOfficeUsers(d.users))
        .catch(() => {});
    }
  }, [allMenusHidden, isCurrentNavHidden, nav, loadDocuments, session.profile.role]);

  const refreshWorkspace = useCallback(async () => {
    await loadDashboard();
    if (!allMenusHidden && !isCurrentNavHidden) {
      await loadViewFolders();
      if (
        ['documents', 'not_started', 'in_progress', 'completed', 'search', 'recent', 'favorites', 'trash'].includes(
          nav,
        )
      ) {
        await loadDocuments();
      }
    }
    await onRefreshSession();
  }, [
    allMenusHidden,
    isCurrentNavHidden,
    loadDashboard,
    loadViewFolders,
    loadDocuments,
    nav,
    onRefreshSession,
  ]);

  function toggleSelectDoc(id: number) {
    setSelectedDocIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  async function handleBatchAction(action: string, value?: string | number | null) {
    if (selectedDocIds.length === 0) return;
    try {
      await apiFetch('/api/tenant/documents/batch', {
        method: 'POST',
        body: JSON.stringify({ documentIds: selectedDocIds, action, value }),
      });
      setSelectedDocIds([]);
      notify('success', 'Batch update applied.');
      await refreshWorkspace();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Batch operation failed.');
    }
  }

  async function handleDownloadZip(ids: number[]) {
    try {
      const token = getAuthToken();
      const res = await fetch('/api/tenant/documents/download-zip', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ documentIds: ids }),
      });
      if (!res.ok) {
        const err = (await res.json()) as { error?: string };
        throw new Error(err.error || 'ZIP download failed');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `NOOTAAYO_archive_${Date.now()}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to download ZIP.');
    }
  }

  async function handleQuickStatus(docId: number, status: DocumentStatus) {
    try {
      await apiFetch(`/api/tenant/documents/${docId}/status`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      });
      notify('success', 'Document status updated.');
      await refreshWorkspace();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Status update failed.');
    }
  }

  async function handleCopyDoc(docId: number) {
    try {
      await apiFetch(`/api/tenant/documents/${docId}/copy`, { method: 'POST' });
      notify('success', 'Document copied in your private vault.');
      await refreshWorkspace();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Copy failed.');
    }
  }

  async function handleToggleFav(docId: number) {
    try {
      await apiFetch(`/api/tenant/documents/${docId}/favorite`, { method: 'POST' });
      await refreshWorkspace();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Favorite failed.');
    }
  }

  async function handleToggleArchiveDoc(docId: number, archived: boolean) {
    try {
      await apiFetch(`/api/tenant/documents/${docId}`, {
        method: 'PATCH',
        body: JSON.stringify({ isArchived: archived }),
      });
      notify('success', archived ? 'Document archived.' : 'Document restored from archive.');
      await refreshWorkspace();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Archive update failed.');
    }
  }

  async function handleTrashDoc(docId: number, trashed: boolean) {
    try {
      await apiFetch(`/api/tenant/documents/${docId}/trash`, {
        method: 'POST',
        body: JSON.stringify({ trashed }),
      });
      notify('success', trashed ? 'Moved to Trash.' : 'Restored from Trash.');
      await refreshWorkspace();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Trash update failed.');
    }
  }

  async function handlePermanentDelete(docId: number) {
    try {
      await apiFetch(`/api/tenant/documents/${docId}`, { method: 'DELETE' });
      notify('success', 'Document permanently deleted and storage reclaimed.');
      await refreshWorkspace();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Delete failed.');
    }
  }

  async function handleCreateFolder(e: React.FormEvent) {
    e.preventDefault();
    const clean = newFolderName.trim();
    if (!clean) return;
    if (hasDuplicateFolderName([...folders, ...archivedFolders], clean)) {
      notify('error', `A folder named "${clean}" already exists. Each folder must have a unique name.`);
      return;
    }
    try {
      await apiFetch('/api/tenant/folders', {
        method: 'POST',
        body: JSON.stringify({
          name: clean,
          parentId: newFolderParentId ? Number(newFolderParentId) : null,
          color: newFolderColor,
        }),
      });
      setNewFolderName('');
      setNewFolderParentId('');
      notify('success', 'Folder created.');
      await refreshWorkspace();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to create folder.');
    }
  }

  async function handleQuickCreateSubfolder(e: React.FormEvent) {
    e.preventDefault();
    const clean = quickSubfolderName.trim();
    if (!clean) return;
    if (hasDuplicateFolderName([...folders, ...archivedFolders], clean)) {
      notify('error', `A folder named "${clean}" already exists. Each folder must have a unique name.`);
      return;
    }
    try {
      await apiFetch('/api/tenant/folders', {
        method: 'POST',
        body: JSON.stringify({
          name: clean,
          parentId: selectedFolderId,
          color: quickSubfolderColor,
        }),
      });
      setQuickSubfolderOpen(false);
      setQuickSubfolderName('');
      notify('success', 'Subfolder created.');
      await refreshWorkspace();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to create subfolder.');
    }
  }

  async function handleSaveEditFolder(e: React.FormEvent) {
    e.preventDefault();
    if (!editingFolder) return;
    const clean = editFolderName.trim();
    if (!clean) return;
    if (hasDuplicateFolderName([...folders, ...archivedFolders], clean, editingFolder.id)) {
      notify('error', `A folder named "${clean}" already exists. Each folder must have a unique name.`);
      return;
    }
    try {
      await apiFetch(`/api/tenant/folders/${editingFolder.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: clean,
          color: editFolderColor,
          parentId: editFolderParentId ? Number(editFolderParentId) : null,
        }),
      });
      setEditingFolder(null);
      notify('success', 'Folder updated.');
      await refreshWorkspace();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Update failed.');
    }
  }

  function openEditFolderModal(f: FolderItem) {
    setEditingFolder(f);
    setEditFolderName(f.name);
    setEditFolderColor(f.color || '#0B192C');
    setEditFolderParentId(f.parentId ? String(f.parentId) : '');
  }

  async function handleToggleFolderFavorite(folderId: number) {
    try {
      await apiFetch(`/api/tenant/folders/${folderId}/favorite`, { method: 'POST' });
      await refreshWorkspace();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Folder favorite update failed.');
    }
  }

  async function handleArchiveFolder(folderId: number, archived: boolean) {
    try {
      await apiFetch(`/api/tenant/folders/${folderId}/archive`, {
        method: 'POST',
        body: JSON.stringify({ archived }),
      });
      notify('success', archived ? 'Folder archived.' : 'Folder restored from archive.');
      await refreshWorkspace();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Folder archive update failed.');
    }
  }

  async function handleTrashFolder(folderId: number, trashed: boolean) {
    try {
      await apiFetch(`/api/tenant/folders/${folderId}/trash`, {
        method: 'POST',
        body: JSON.stringify({ trashed }),
      });
      if (trashed && selectedFolderId === folderId) {
        setSelectedFolderId(null);
      }
      notify(
        'success',
        trashed
          ? 'Folder and its contents moved to Trash.'
          : 'Folder and its contents restored from Trash.',
      );
      await refreshWorkspace();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Folder trash update failed.');
    }
  }

  async function handlePermanentDeleteFolder(folderId: number) {
    try {
      await apiFetch(`/api/tenant/folders/${folderId}`, { method: 'DELETE' });
      notify('success', 'Folder and its contents permanently deleted.');
      await refreshWorkspace();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Folder could not be deleted.');
    }
  }

  async function handleCreateCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!newCategoryName.trim()) return;
    try {
      await apiFetch('/api/tenant/categories', {
        method: 'POST',
        body: JSON.stringify({ name: newCategoryName.trim() }),
      });
      setNewCategoryName('');
      notify('success', 'Category added.');
      await refreshWorkspace();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Category creation failed.');
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify(profileForm),
      });
      setLang(profileForm.language as LanguageCode);
      notify('success', 'Office profile & language preferences saved.');
      await onRefreshSession();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to save settings.');
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    if (pwdForm.newPassword.length < 8) {
      notify('error', 'New password must be at least 8 characters.');
      return;
    }
    if (pwdForm.newPassword !== pwdForm.confirmPassword) {
      notify('error', 'New password and confirmation do not match.');
      return;
    }
    setPwdForm((p) => ({ ...p, saving: true }));
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: pwdForm.currentPassword,
          newPassword: pwdForm.newPassword,
          confirmPassword: pwdForm.confirmPassword,
        }),
      });
      setPwdForm({
        currentPassword: '',
        newPassword: '',
        confirmPassword: '',
        showCurrent: false,
        showNew: false,
        showConfirm: false,
        saving: false,
      });
      notify('success', 'Your password has been updated.');
      await onRefreshSession();
    } catch (err: unknown) {
      setPwdForm((p) => ({ ...p, saving: false }));
      notify('error', err instanceof Error ? err.message : 'Failed to update password.');
    }
  }

  async function handleCreateOfficeUser(e: React.FormEvent) {
    e.preventDefault();
    if (newUserForm.password.length < 8) {
      notify('error', 'Password must be at least 8 characters.');
      return;
    }
    setNewUserForm((p) => ({ ...p, saving: true }));
    try {
      await apiFetch('/api/tenant/users', {
        method: 'POST',
        body: JSON.stringify({
          fullName: newUserForm.fullName,
          email: newUserForm.email,
          username: newUserForm.username || undefined,
          phone: newUserForm.phone,
          password: newUserForm.password,
        }),
      });
      setShowAddUserModal(false);
      setNewUserForm({
        fullName: '',
        email: '',
        username: '',
        phone: '',
        password: '',
        saving: false,
      });
      notify('success', 'Office staff user created.');
      const res = await apiFetch<{ users: typeof officeUsers }>('/api/tenant/users');
      setOfficeUsers(res.users);
    } catch (err: unknown) {
      setNewUserForm((p) => ({ ...p, saving: false }));
      notify('error', err instanceof Error ? err.message : 'Failed to create office user.');
    }
  }

  async function handleChangeOfficeUserPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!officePwdTarget) return;
    if (officeTargetPwd.newPassword.length < 8) {
      notify('error', 'New password must be at least 8 characters.');
      return;
    }
    if (officeTargetPwd.newPassword !== officeTargetPwd.confirmPassword) {
      notify('error', 'New password and confirmation do not match.');
      return;
    }
    setOfficeTargetPwd((p) => ({ ...p, saving: true }));
    try {
      const res = await apiFetch<{ message: string }>(
        `/api/tenant/users/${officePwdTarget.id}/password`,
        {
          method: 'POST',
          body: JSON.stringify({
            newPassword: officeTargetPwd.newPassword,
            confirmPassword: officeTargetPwd.confirmPassword,
          }),
        },
      );
      notify('success', res.message || `Password updated for ${officePwdTarget.email}.`);
      setOfficePwdTarget(null);
      const usersRes = await apiFetch<{ users: typeof officeUsers }>('/api/tenant/users');
      setOfficeUsers(usersRes.users);
    } catch (err: unknown) {
      setOfficeTargetPwd((p) => ({ ...p, saving: false }));
      notify('error', err instanceof Error ? err.message : 'Failed to update user password.');
    }
  }


  const storagePct = dash?.storage.usagePercent ?? 0;
  const isDocumentListView = [
    'documents',
    'not_started',
    'in_progress',
    'completed',
    'search',
    'recent',
    'favorites',
    'trash',
  ].includes(nav);

  const folderTreeNodes = useMemo(() => buildFolderTree(folders), [folders]);
  const allKnownFolders = useMemo(
    () => [...folders, ...archivedFolders],
    [folders, archivedFolders],
  );
  const selectedFolderObj = useMemo(
    () => (selectedFolderId !== null ? folders.find((f) => f.id === selectedFolderId) || null : null),
    [selectedFolderId, folders],
  );
  const selectedFolderBreadcrumb = useMemo(
    () => getFolderBreadcrumb(selectedFolderId, folders),
    [selectedFolderId, folders],
  );
  const directSubfolders = useMemo(() => {
    if (selectedFolderId === null || nav === 'trash') return [];
    return folders
      .filter((f) => f.parentId === selectedFolderId)
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [folders, selectedFolderId, nav]);

  const newFolderDuplicate = useMemo(
    () => hasDuplicateFolderName(allKnownFolders, newFolderName),
    [allKnownFolders, newFolderName],
  );
  const quickSubfolderDuplicate = useMemo(
    () => hasDuplicateFolderName(allKnownFolders, quickSubfolderName),
    [allKnownFolders, quickSubfolderName],
  );
  const editFolderDuplicate = useMemo(
    () =>
      editingFolder
        ? hasDuplicateFolderName(allKnownFolders, editFolderName, editingFolder.id)
        : false,
    [allKnownFolders, editFolderName, editingFolder],
  );
  const editFolderDisallowedParentIds = useMemo(
    () => (editingFolder ? getFolderDescendantIds(editingFolder.id, folders) : new Set<number>()),
    [editingFolder, folders],
  );

  return (
    <div dir={t.dir} className="min-h-screen flex bg-[#F4F6F9] dark:bg-[#08111E] text-[#0B192C] dark:text-slate-100">
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-[#0B192C] dark:bg-[#060E1A] border-r border-white/10 text-white flex flex-col transition-transform lg:static lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#C59B38] text-[#0B192C] flex items-center justify-center font-bold font-display shrink-0">
              N
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold tracking-tight font-display">NOOTAAYO</div>
              <div className="text-[11px] text-slate-400 truncate">
                {session.tenant?.officeName || t.labels.officeWorkspace}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="lg:hidden text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {isMenuVisible('upload') && (
          <div className="px-4 pt-4 pb-2">
            <button
              type="button"
              onClick={() => {
                setNav('upload');
                setMobileOpen(false);
              }}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-[#C59B38] text-[#0B192C] text-xs font-bold rounded-lg hover:bg-[#d5aa44] transition-colors cursor-pointer"
            >
              <UploadCloud className="w-4 h-4" />
              <span>{t.actions.uploadFiles}</span>
            </button>
          </div>
        )}

        <nav className="flex-1 px-3 py-2 space-y-0.5 overflow-y-auto">
          {visibleNavItems.length === 0 ? (
            <div className="px-3 py-6 text-center text-xs text-slate-400">
              All workspace menus are currently hidden by your administrator.
            </div>
          ) : (
            visibleNavItems.map((item) => {
              const Icon = item.icon;
              const active = nav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setNav(item.id);
                    setPage(1);
                    setSelectedDocIds([]);
                    setMobileOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-white/12 text-white'
                      : 'text-slate-300 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#C59B38]' : ''}`} />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.count !== undefined && (
                    <span className="font-mono tabular-nums text-[11px] text-slate-400">
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </nav>

        {/* Storage Usage Indicator in Sidebar */}
        {dash && isMenuVisible('storage') && (
          <div className="px-4 py-3 border-t border-white/10">
            <button
              type="button"
              onClick={() => setNav('storage')}
              className="w-full text-left cursor-pointer"
            >
              <div className="flex items-center justify-between text-[11px] text-slate-300 mb-1.5">
                <span>{t.nav.storageUsage}</span>
                <span className="font-mono tabular-nums">{storagePct}%</span>
              </div>
              <div className="h-1.5 bg-white/10 rounded-full overflow-hidden">
                <div
                  className={`h-full ${
                    storagePct >= 100
                      ? 'bg-red-500'
                      : storagePct >= 80
                        ? 'bg-amber-400'
                        : 'bg-[#C59B38]'
                  }`}
                  style={{ width: `${Math.min(100, storagePct)}%` }}
                />
              </div>
              <div className="mt-1.5 text-[11px] font-mono tabular-nums text-slate-400">
                {formatBytes(dash.storage.usedBytes)} / {formatBytes(dash.storage.limitBytes)}
              </div>
            </button>
          </div>
        )}

        <div className="px-4 py-3 border-t border-white/10">
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-2 text-xs text-slate-300 hover:text-white cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>{t.nav.signOut}</span>
          </button>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="h-16 bg-white dark:bg-[#0F1C2E] border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 flex-1 max-w-2xl min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>

            {!allMenusHidden && (isMenuVisible('search') || isDocumentListView) && (
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(1);
                    if (!isDocumentListView && e.target.value.trim() && isMenuVisible('search')) {
                      setNav('search');
                    }
                  }}
                  placeholder={t.actions.searchPlaceholder}
                  className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 dark:bg-[#0B1524] text-[#0B192C] dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:bg-white dark:focus:bg-[#0A1422] focus:border-[#0B192C] dark:focus:border-[#C59B38]"
                />
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <ThemeToggleButton compact />

            {isMenuVisible('settings') ? (
              <button
                type="button"
                onClick={() => setNav('settings')}
                title="Configure session timeout"
                className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border rounded-lg cursor-pointer whitespace-nowrap ${
                  remainingSeconds !== null && remainingSeconds !== undefined && remainingSeconds <= 30
                    ? 'border-amber-300 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <Clock className="w-3.5 h-3.5 text-[#C59B38]" />
                <span className="font-mono tabular-nums">
                  {session.profile.sessionTimeoutSeconds === 0
                    ? 'No timeout'
                    : remainingSeconds !== null && remainingSeconds !== undefined && remainingSeconds <= 60
                      ? `${remainingSeconds}s`
                      : formatTimeoutLabel(session.profile.sessionTimeoutSeconds)}
                </span>
              </button>
            ) : (
              <span
                title="Session timeout"
                className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border rounded-lg whitespace-nowrap ${
                  remainingSeconds !== null && remainingSeconds !== undefined && remainingSeconds <= 30
                    ? 'border-amber-300 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                <Clock className="w-3.5 h-3.5 text-[#C59B38]" />
                <span className="font-mono tabular-nums">
                  {session.profile.sessionTimeoutSeconds === 0
                    ? 'No timeout'
                    : remainingSeconds !== null && remainingSeconds !== undefined && remainingSeconds <= 60
                      ? `${remainingSeconds}s`
                      : formatTimeoutLabel(session.profile.sessionTimeoutSeconds)}
                </span>
              </span>
            )}

            <select
              value={lang}
              onChange={(e) => setLang(e.target.value as LanguageCode)}
              aria-label="Language"
              className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 cursor-pointer"
            >
              <option value="en">EN</option>
              <option value="so">SO</option>
              <option value="ar">AR</option>
            </select>

            {isMenuVisible('upload') && (
              <button
                type="button"
                onClick={() => setNav('upload')}
                className="inline-flex items-center gap-2 px-3 sm:px-4 py-2 bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] text-xs font-semibold rounded-lg hover:bg-[#132844] dark:hover:bg-[#d5aa44] cursor-pointer whitespace-nowrap"
              >
                <UploadCloud className="w-4 h-4 text-[#C59B38] dark:text-[#0B192C]" />
                <span className="hidden sm:inline">{t.actions.uploadFiles}</span>
              </button>
            )}
          </div>
        </header>

        {/* Billing / Account Restriction Notification Banner */}
        {dash?.isWriteBlocked && (
          <div className="bg-red-50 dark:bg-red-950/40 border-b border-red-200 dark:border-red-800/60 px-6 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs text-red-900 dark:text-red-200">
              <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
              <span>
                <strong>{t.labels.paymentRequired}:</strong> {dash.blockReason} Existing documents
                remain safely preserved.
              </span>
            </div>
            {isMenuVisible('subscription') && (
              <button
                type="button"
                onClick={() => setNav('subscription')}
                className="text-xs font-semibold text-red-900 dark:text-red-200 underline cursor-pointer"
              >
                View Billing Status
              </button>
            )}
          </div>
        )}

        {/* Storage 80% / 90% / 100% Warning Banner */}
        {dash && dash.storage.alertLevel !== 'normal' && isMenuVisible('storage') && (
          <div
            className={`border-b px-6 py-2.5 flex items-center justify-between text-xs ${
              dash.storage.alertLevel === 'full_100'
                ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800/60 text-red-900 dark:text-red-200'
                : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-200'
            }`}
          >
            <span>
              <strong>
                {dash.storage.alertLevel === 'full_100'
                  ? 'Storage Full (100%):'
                  : dash.storage.alertLevel === 'critical_90'
                    ? 'Storage Critical (90%+):'
                    : 'Storage Warning (80%+):'}
              </strong>{' '}
              Your office is using {formatBytes(dash.storage.usedBytes)} of{' '}
              {formatBytes(dash.storage.limitBytes)} ({dash.storage.usagePercent}%).
            </span>
            <button
              type="button"
              onClick={() => setNav('storage')}
              className="font-semibold underline cursor-pointer"
            >
              Manage Storage
            </button>
          </div>
        )}

        {toast && (
          <div className="px-6 pt-4">
            <div
              className={`px-4 py-3 rounded-lg border text-xs font-medium flex items-center justify-between ${
                toast.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300'
                  : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800/60 text-red-800 dark:text-red-300'
              }`}
            >
              <span>{toast.text}</span>
              <button type="button" onClick={() => setToast(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        <main className="flex-1 p-5 sm:p-6 space-y-6 overflow-y-auto">
          {allMenusHidden ? (
            <div className="max-w-lg mx-auto mt-12 bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-4">
              <div className="w-12 h-12 rounded-xl bg-slate-100 dark:bg-slate-800 text-[#0B192C] dark:text-[#C59B38] flex items-center justify-center mx-auto">
                <Lock className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h1 className="text-lg font-bold text-[#0B192C] dark:text-slate-100">
                  Workspace Menus Hidden
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Your platform administrator has temporarily hidden all workspace menus for{' '}
                  <span className="font-semibold text-[#0B192C] dark:text-slate-200">
                    {session.tenant?.officeName || 'this office'}
                  </span>
                  . Please contact support if you need access restored.
                </p>
              </div>
              <div className="flex items-center justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => refreshWorkspace()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] hover:bg-[#132844] dark:hover:bg-[#d5aa44] text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Refresh Access</span>
                </button>
              </div>
            </div>
          ) : !isCurrentNavHidden && (
            <>
          {/* 1. DASHBOARD OVERVIEW */}
          {nav === 'dashboard' && dash && (
            <div className="space-y-6">
              <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <h1 className="text-xl font-bold text-[#0B192C] dark:text-slate-100">
                    {session.tenant?.officeName}
                  </h1>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {session.tenant?.officeAddress || t.labels.officeWorkspace} ·{' '}
                    {dash.subscription?.planName || 'Active Plan'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  {isMenuVisible('write_paper') && (
                    <button
                      type="button"
                      onClick={() => setNav('write_paper')}
                      className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] text-sm font-semibold rounded-lg hover:bg-[#132844] dark:hover:bg-[#d5aa44] cursor-pointer"
                    >
                      <PenTool className="w-4 h-4 text-[#C59B38] dark:text-[#0B192C]" />
                      <span>{t.nav.writePaper}</span>
                    </button>
                  )}
                  {isMenuVisible('upload') && (
                    <button
                      type="button"
                      onClick={() => setNav('upload')}
                      className="inline-flex items-center gap-2 px-4 py-2.5 border border-slate-300 dark:border-slate-700 text-xs font-semibold text-[#0B192C] dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <UploadCloud className="w-4 h-4 text-[#C59B38]" />
                      <span>{t.actions.uploadFiles}</span>
                    </button>
                  )}
                  {isMenuVisible('folders') && (
                    <button
                      type="button"
                      onClick={() => setNav('folders')}
                      className="inline-flex items-center gap-2 px-4 py-2.5 border border-slate-300 dark:border-slate-700 text-xs font-semibold text-[#0B192C] dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <FolderPlus className="w-4 h-4" />
                      <span>{t.actions.newFolder}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Status & Storage Summary Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
                <button
                  type="button"
                  disabled={!isMenuVisible('documents')}
                  onClick={() => isMenuVisible('documents') && setNav('documents')}
                  className={`bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-left transition-colors ${
                    isMenuVisible('documents')
                      ? 'hover:border-[#0B192C] dark:hover:border-[#C59B38] cursor-pointer'
                      : 'cursor-default'
                  }`}
                >
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {t.labels.totalDocuments}
                  </div>
                  <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[#0B192C] dark:text-slate-100">
                    {dash.counts.totalActive}
                  </div>
                </button>
                <button
                  type="button"
                  disabled={!isMenuVisible('not_started')}
                  onClick={() => isMenuVisible('not_started') && setNav('not_started')}
                  className={`bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-left transition-colors ${
                    isMenuVisible('not_started')
                      ? 'hover:border-[#0B192C] dark:hover:border-[#C59B38] cursor-pointer'
                      : 'cursor-default'
                  }`}
                >
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {t.statuses.not_started}
                  </div>
                  <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-700 dark:text-slate-200">
                    {dash.counts.notStarted}
                  </div>
                </button>
                <button
                  type="button"
                  disabled={!isMenuVisible('in_progress')}
                  onClick={() => isMenuVisible('in_progress') && setNav('in_progress')}
                  className={`bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-left transition-colors ${
                    isMenuVisible('in_progress')
                      ? 'hover:border-[#0B192C] dark:hover:border-[#C59B38] cursor-pointer'
                      : 'cursor-default'
                  }`}
                >
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {t.statuses.in_progress}
                  </div>
                  <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400">
                    {dash.counts.inProgress}
                  </div>
                </button>
                <button
                  type="button"
                  disabled={!isMenuVisible('completed')}
                  onClick={() => isMenuVisible('completed') && setNav('completed')}
                  className={`bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-left transition-colors ${
                    isMenuVisible('completed')
                      ? 'hover:border-[#0B192C] dark:hover:border-[#C59B38] cursor-pointer'
                      : 'cursor-default'
                  }`}
                >
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {t.statuses.completed}
                  </div>
                  <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {dash.counts.completed}
                  </div>
                </button>
                {isMenuVisible('storage') && (
                  <button
                    type="button"
                    onClick={() => setNav('storage')}
                    className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-left hover:border-[#0B192C] dark:hover:border-[#C59B38] transition-colors cursor-pointer col-span-2 lg:col-span-1"
                  >
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {t.labels.storageUsed}
                    </div>
                    <div className="mt-1.5 text-lg font-bold font-mono tabular-nums text-[#0B192C] dark:text-slate-100">
                      {formatBytes(dash.storage.usedBytes)}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      of {formatBytes(dash.storage.limitBytes)} ({dash.storage.usagePercent}%)
                    </div>
                  </button>
                )}
              </div>

              {/* Quick Folder Strip + Recent Documents */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-8 bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-[#0B192C] dark:text-slate-100">
                      {t.nav.recentDocuments}
                    </h2>
                    {isMenuVisible('documents') && (
                      <button
                        type="button"
                        onClick={() => setNav('documents')}
                        className="text-xs font-medium text-[#0B192C] dark:text-[#C59B38] hover:underline cursor-pointer"
                      >
                        View All
                      </button>
                    )}
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {dash.recentDocuments.map((doc) => (
                      <div
                        key={doc.id}
                        className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                      >
                        <button
                          type="button"
                          onClick={() => setPreviewDocId(doc.id)}
                          className="flex items-center gap-3 min-w-0 text-left cursor-pointer"
                        >
                          <FileTypeIcon extension={doc.extension} />
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-[#0B192C] dark:text-slate-100 truncate">
                              {doc.name}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              {doc.categoryName} · {doc.extension.toUpperCase()} ·{' '}
                              <span className="font-mono tabular-nums">
                                {formatBytes(doc.sizeBytes)}
                              </span>
                            </div>
                          </div>
                        </button>
                        <div className="flex items-center gap-3 shrink-0">
                          <DocumentStatusLabel
                            status={doc.status}
                            label={t.statuses[doc.status]}
                          />
                          <a
                            href={doc.downloadUrl}
                            className="p-1.5 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
                            title={t.actions.download}
                          >
                            <Download className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      </div>
                    ))}
                    {dash.recentDocuments.length === 0 && (
                      <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                        Your office vault is ready. Upload your first document to begin.
                      </div>
                    )}
                  </div>
                </div>

                <div className="lg:col-span-4 space-y-4">
                  <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                    <div className="flex items-center justify-between mb-3">
                      <h2 className="text-sm font-semibold text-[#0B192C] dark:text-slate-100">
                        Folders
                      </h2>
                      {isMenuVisible('folders') && (
                        <button
                          type="button"
                          onClick={() => setNav('folders')}
                          className="text-xs text-[#0B192C] dark:text-[#C59B38] hover:underline cursor-pointer"
                        >
                          Manage
                        </button>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      {folderTreeNodes
                        .filter((n) => n.depth === 0)
                        .slice(0, 6)
                        .map(({ folder: f }) => (
                          <button
                            key={f.id}
                            type="button"
                            disabled={!isMenuVisible('documents')}
                            onClick={() => {
                              if (!isMenuVisible('documents')) return;
                              setSelectedFolderId(f.id);
                              setNav('documents');
                            }}
                            className={`w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 text-xs ${
                              isMenuVisible('documents')
                                ? 'hover:border-[#0B192C] dark:hover:border-[#C59B38] cursor-pointer'
                                : 'cursor-default'
                            }`}
                          >
                            <span className="flex items-center gap-2 font-medium text-[#0B192C] dark:text-slate-100 truncate">
                              <Folder
                                className="w-4 h-4 shrink-0"
                                style={{ color: f.color || '#C59B38' }}
                              />
                              <span className="truncate">{f.name}</span>
                            </span>
                            <span className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0">
                              {f.subfolderCount ? `${f.subfolderCount}f · ` : ''}
                              {f.documentCount ?? 0}
                            </span>
                          </button>
                        ))}
                      {folderTreeNodes.filter((n) => n.depth === 0).length === 0 && (
                        <div className="text-xs text-slate-500 dark:text-slate-400 py-2">
                          No folders yet.
                        </div>
                      )}
                    </div>
                  </div>

                  {dash.notifications.length > 0 && (
                    <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                      <div className="flex items-center justify-between mb-3">
                        <h2 className="text-sm font-semibold text-[#0B192C] dark:text-slate-100 flex items-center gap-1.5">
                          <Bell className="w-4 h-4 text-[#C59B38]" />
                          <span>Office Notices</span>
                        </h2>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiFetch('/api/tenant/notifications/read', { method: 'POST' });
                            await loadDashboard();
                          }}
                          className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-[#0B192C] dark:hover:text-slate-200 cursor-pointer"
                        >
                          Mark read
                        </button>
                      </div>
                      <div className="space-y-2.5">
                        {dash.notifications.slice(0, 4).map((n) => (
                          <div
                            key={n.id}
                            className="text-xs border-b border-slate-100 dark:border-slate-800 pb-2 last:border-0"
                          >
                            <div className="font-semibold text-[#0B192C] dark:text-slate-100">
                              {n.title}
                            </div>
                            <div className="text-slate-600 dark:text-slate-300 mt-0.5">
                              {n.message}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Document Storage Consumption Trends Widget */}
              {isMenuVisible('storage') && (
                <div className="mt-6">
                  <StorageTrendWidget
                    endpoint="/api/tenant/storage/trends"
                    title="Storage Consumption Trends"
                    subtitle="Track historical storage consumption, file growth, and quota velocity across your office vault"
                    onUploadClick={isMenuVisible('upload') ? () => setNav('upload') : undefined}
                  />
                </div>
              )}
            </div>
          )}

          {/* 2A. NOOTAAYO PAPER WRITER */}
          {nav === 'write_paper' && (
            <PaperWriter
              session={session}
              folders={folders}
              categories={categories}
              isWriteBlocked={dash?.isWriteBlocked ?? false}
              blockReason={dash?.blockReason ?? null}
              onVaultUpdated={refreshWorkspace}
            />
          )}

          {/* 3. DEDICATED UPLOAD VIEW */}
          {nav === 'upload' && (
            <UploadPanel
              categories={categories}
              folders={folders}
              defaultFolderId={selectedFolderId}
              availableBytes={dash?.storage.availableBytes ?? 0}
              isWriteBlocked={dash?.isWriteBlocked ?? false}
              blockReason={dash?.blockReason ?? null}
              onUploaded={refreshWorkspace}
            />
          )}

          {/* 2, 4, 5, 6, 8, 9, 10, 11. DOCUMENT MANAGER & FILTERED VIEWS */}
          {isDocumentListView && (
            <div className="space-y-4">
              {/* Filter & Control Toolbar */}
              <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h1 className="text-base font-bold text-[#0B192C] dark:text-slate-100">
                      {navItems.find((n) => n.id === nav)?.label}
                    </h1>
                    {selectedFolderId !== null && (
                      <div className="flex items-center gap-1 flex-wrap text-xs bg-slate-100 dark:bg-slate-800/80 px-2.5 py-1 rounded-md">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedFolderId(null);
                            setPage(1);
                          }}
                          className="text-slate-500 dark:text-slate-400 hover:text-[#0B192C] dark:hover:text-slate-100 cursor-pointer"
                        >
                          Root Vault
                        </button>
                        {selectedFolderBreadcrumb.map((crumb, idx) => (
                          <span key={crumb.id} className="inline-flex items-center gap-1">
                            <ChevronRight className="w-3 h-3 text-slate-400" />
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedFolderId(crumb.id);
                                setPage(1);
                              }}
                              className={`inline-flex items-center gap-1 cursor-pointer ${
                                idx === selectedFolderBreadcrumb.length - 1
                                  ? 'font-semibold text-[#0B192C] dark:text-slate-100'
                                  : 'text-slate-600 dark:text-slate-300 hover:underline'
                              }`}
                            >
                              <Folder
                                className="w-3.5 h-3.5 shrink-0"
                                style={{ color: crumb.color || '#C59B38' }}
                              />
                              <span>{crumb.name}</span>
                            </button>
                          </span>
                        ))}
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedFolderId(null);
                            setPage(1);
                          }}
                          className="ml-1 text-slate-400 hover:text-[#0B192C] dark:hover:text-slate-100 cursor-pointer"
                          title="Clear folder filter"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                    {selectedFolderObj && nav !== 'trash' && (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setQuickSubfolderName('');
                            setQuickSubfolderColor(selectedFolderObj.color || '#0B192C');
                            setQuickSubfolderOpen(true);
                          }}
                          disabled={dash?.isWriteBlocked}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-md text-[#0B192C] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                          title="Create subfolder inside this folder"
                        >
                          <FolderPlus className="w-3.5 h-3.5 text-[#C59B38]" />
                          <span>New Subfolder</span>
                        </button>
                        {isMenuVisible('favorites') && (
                          <button
                            type="button"
                            onClick={() => handleToggleFolderFavorite(selectedFolderObj.id)}
                            className={`p-1.5 border rounded-md cursor-pointer ${
                              selectedFolderObj.isFavorite
                                ? 'border-[#C59B38] text-[#C59B38] bg-[#FAF4E4] dark:bg-[#C59B38]/15'
                                : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}
                            title="Favorite folder"
                          >
                            <Star className={`w-3.5 h-3.5 ${selectedFolderObj.isFavorite ? 'fill-current' : ''}`} />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditFolderModal(selectedFolderObj)}
                          className="p-1.5 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                          title="Edit folder name, parent, or color"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleArchiveFolder(selectedFolderObj.id, true)}
                          className="p-1.5 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                          title="Archive folder"
                        >
                          <Archive className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTrashFolder(selectedFolderObj.id, true)}
                          className="p-1.5 border border-slate-200 dark:border-slate-700 text-red-600 dark:text-red-400 rounded-md hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                          title="Move folder to Trash"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {nav === 'search' && (
                      <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#0B1524] rounded-lg">
                        {(
                          [
                            { id: 'all', label: 'All Vault' },
                            { id: 'active', label: 'Active' },
                            { id: 'archived', label: 'Archived' },
                          ] as const
                        ).map((tab) => (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => {
                              setSearchScope(tab.id);
                              setPage(1);
                            }}
                            className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                              searchScope === tab.id
                                ? 'bg-white dark:bg-[#0F1C2E] text-[#0B192C] dark:text-slate-100 shadow-sm'
                                : 'text-slate-600 dark:text-slate-400 hover:text-[#0B192C] dark:hover:text-slate-200'
                            }`}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="flex items-center bg-slate-100 dark:bg-[#0B1524] p-1 rounded-lg">
                      <button
                        type="button"
                        onClick={() => setViewLayout('list')}
                        className={`p-1.5 rounded cursor-pointer ${
                          viewLayout === 'list'
                            ? 'bg-white dark:bg-[#0F1C2E] shadow-sm text-[#0B192C] dark:text-slate-100'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                        title="List view"
                      >
                        <List className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewLayout('grid')}
                        className={`p-1.5 rounded cursor-pointer ${
                          viewLayout === 'grid'
                            ? 'bg-white dark:bg-[#0F1C2E] shadow-sm text-[#0B192C] dark:text-slate-100'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                        title="Grid view"
                      >
                        <LayoutGrid className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Status segmented tabs + advanced filter controls */}
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  {!['not_started', 'in_progress', 'completed', 'trash'].includes(nav) && (
                    <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#0B1524] rounded-lg">
                      {(['all', 'not_started', 'in_progress', 'completed'] as const).map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => {
                            setStatusFilter(st);
                            setPage(1);
                          }}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                            statusFilter === st
                              ? 'bg-white dark:bg-[#0F1C2E] text-[#0B192C] dark:text-slate-100 shadow-sm'
                              : 'text-slate-600 dark:text-slate-400 hover:text-[#0B192C] dark:hover:text-slate-200'
                          }`}
                        >
                          {st === 'all' ? 'All' : t.statuses[st]}
                        </button>
                      ))}
                    </div>
                  )}

                  <select
                    value={selectedCategoryId ?? ''}
                    onChange={(e) => {
                      setSelectedCategoryId(e.target.value ? Number(e.target.value) : null);
                      setPage(1);
                    }}
                    className="px-2.5 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100"
                  >
                    <option value="">All Categories</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>

                  <select
                    value={selectedFolderId ?? ''}
                    onChange={(e) => {
                      setSelectedFolderId(e.target.value ? Number(e.target.value) : null);
                      setPage(1);
                    }}
                    className="px-2.5 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100"
                  >
                    <option value="">All Folders</option>
                    {folderTreeNodes.map((node) => (
                      <option key={node.folder.id} value={node.folder.id}>
                        {node.path}
                      </option>
                    ))}
                  </select>

                  <select
                    value={extensionFilter}
                    onChange={(e) => {
                      setExtensionFilter(e.target.value);
                      setPage(1);
                    }}
                    className="px-2.5 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100"
                  >
                    <option value="">All File Types</option>
                    <option value="pdf">PDF</option>
                    <option value="docx">DOCX</option>
                    <option value="doc">DOC</option>
                    <option value="xlsx">XLSX</option>
                    <option value="jpg">JPG</option>
                    <option value="png">PNG</option>
                  </select>

                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                    title="Uploaded from"
                    className="px-2.5 py-1.5 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100"
                  />
                  <input
                    type="date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                    title="Uploaded to"
                    className="px-2.5 py-1.5 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100"
                  />

                  <select
                    value={`${sortBy}:${sortOrder}`}
                    onChange={(e) => {
                      const [by, ord] = e.target.value.split(':');
                      setSortBy(by as typeof sortBy);
                      setSortOrder(ord as typeof sortOrder);
                    }}
                    className="px-2.5 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 ml-auto"
                  >
                    <option value="createdAt:desc">Newest Uploaded</option>
                    <option value="updatedAt:desc">Recently Modified</option>
                    <option value="name:asc">Name (A–Z)</option>
                    <option value="sizeBytes:desc">Largest First</option>
                  </select>
                </div>

                {/* Multi-select Batch Bar */}
                {selectedDocIds.length > 0 && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#0B192C] dark:text-slate-100 font-mono tabular-nums">
                      {selectedDocIds.length} document(s) selected
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleDownloadZip(selectedDocIds)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] rounded-md font-medium cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5 text-[#C59B38] dark:text-[#0B192C]" />
                        <span>Download ZIP</span>
                      </button>
                      {nav !== 'trash' ? (
                        <>
                          <select
                            defaultValue=""
                            onChange={(e) => {
                              if (e.target.value) handleBatchAction('status', e.target.value);
                            }}
                            className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100"
                          >
                            <option value="">Set Status...</option>
                            <option value="not_started">Not Started</option>
                            <option value="in_progress">In Progress</option>
                            <option value="completed">Completed</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => setShowMoveModal(selectedDocIds)}
                            className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md cursor-pointer"
                          >
                            Move to Folder
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleBatchAction(
                                nav === 'search' && searchScope === 'archived'
                                  ? 'unarchive'
                                  : 'archive',
                              )
                            }
                            className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md cursor-pointer"
                          >
                            {nav === 'search' && searchScope === 'archived'
                              ? 'Unarchive'
                              : 'Archive'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleBatchAction('trash')}
                            className="px-2.5 py-1.5 border border-red-300 dark:border-red-800/60 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-md cursor-pointer"
                          >
                            Move to Trash
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleBatchAction('restore')}
                          className="px-2.5 py-1.5 border border-emerald-300 dark:border-emerald-700/60 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 rounded-md cursor-pointer"
                        >
                          Restore Selected
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setSelectedDocIds([])}
                        className="px-2 py-1.5 text-slate-500 dark:text-slate-400 hover:text-[#0B192C] dark:hover:text-slate-200 cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Subfolders inside currently opened folder */}
              {directSubfolders.length > 0 && (
                <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Subfolders ({directSubfolders.length})
                    </h2>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {directSubfolders.map((sub) => (
                      <div
                        key={sub.id}
                        className="px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-[#0B192C] dark:hover:border-[#C59B38] flex items-center justify-between gap-2 bg-slate-50/60 dark:bg-[#0B1524]"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedFolderId(sub.id);
                            setPage(1);
                          }}
                          className="flex items-center gap-2.5 min-w-0 text-left flex-1 cursor-pointer"
                        >
                          <Folder
                            className="w-4 h-4 shrink-0"
                            style={{ color: sub.color || '#C59B38' }}
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#0B192C] dark:text-slate-100 truncate">
                              {sub.name}
                            </div>
                            <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                              {sub.subfolderCount ? `${sub.subfolderCount} folders · ` : ''}
                              {sub.documentCount ?? 0} docs
                            </div>
                          </div>
                        </button>
                        <div className="flex items-center gap-1 shrink-0">
                          {isMenuVisible('favorites') && (
                            <button
                              type="button"
                              onClick={() => handleToggleFolderFavorite(sub.id)}
                              className={`p-1 rounded cursor-pointer ${
                                sub.isFavorite
                                  ? 'text-[#C59B38]'
                                  : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'
                              }`}
                              title="Favorite folder"
                            >
                              <Star className={`w-3.5 h-3.5 ${sub.isFavorite ? 'fill-current' : ''}`} />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditFolderModal(sub)}
                            className="p-1 text-slate-400 hover:text-[#0B192C] dark:hover:text-slate-100 cursor-pointer"
                            title="Edit folder"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleTrashFolder(sub.id, true)}
                            className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                            title="Move to Trash"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Favorite Folders Section */}
              {nav === 'favorites' && favoriteFolders.length > 0 && (
                <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1524] flex items-center justify-between">
                    <h2 className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Favorite Folders ({favoriteFolders.length})
                    </h2>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {favoriteFolders.map((f) => {
                      const pathLabel = getFolderPath(f.id, folders) || f.name;
                      return (
                        <div
                          key={f.id}
                          className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedFolderId(f.id);
                              setNav('documents');
                            }}
                            className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
                          >
                            <Folder
                              className="w-4 h-4 shrink-0"
                              style={{ color: f.color || '#C59B38' }}
                            />
                            <div className="min-w-0">
                              <div className="text-sm font-medium text-[#0B192C] dark:text-slate-100 truncate">
                                {pathLabel}
                              </div>
                              <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                {f.subfolderCount ? `${f.subfolderCount} subfolders · ` : ''}
                                {f.documentCount ?? 0} docs
                                {f.isArchived ? ' · Archived' : ''}
                              </div>
                            </div>
                          </button>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedFolderId(f.id);
                                setNav('documents');
                              }}
                              className="px-2.5 py-1 text-xs border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                            >
                              Open
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleFolderFavorite(f.id)}
                              className="p-1.5 border border-[#C59B38] text-[#C59B38] bg-[#FAF4E4] dark:bg-[#C59B38]/15 rounded cursor-pointer"
                              title="Remove from favorites"
                            >
                              <Star className="w-3.5 h-3.5 fill-current" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Search & Archive Matching Folders Section */}
              {nav === 'search' && searchFolders.length > 0 && (
                <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1524] flex items-center justify-between">
                    <h2 className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      {searchScope === 'archived'
                        ? `Archived Folders (${searchFolders.length})`
                        : `Matching Folders (${searchFolders.length})`}
                    </h2>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {searchFolders.map((f) => {
                      const pathLabel = getFolderPath(f.id, allKnownFolders) || f.name;
                      return (
                        <div
                          key={f.id}
                          className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                        >
                          <button
                            type="button"
                            disabled={!isMenuVisible('documents')}
                            onClick={() => {
                              if (!isMenuVisible('documents')) return;
                              setSelectedFolderId(f.id);
                              setNav('documents');
                            }}
                            className={`flex items-center gap-2.5 min-w-0 text-left ${
                              isMenuVisible('documents') ? 'cursor-pointer' : 'cursor-default'
                            }`}
                          >
                            <Folder
                              className="w-4 h-4 shrink-0"
                              style={{ color: f.color || '#C59B38' }}
                            />
                            <div className="min-w-0">
                              <div className="text-sm font-medium text-[#0B192C] dark:text-slate-100 truncate">
                                {pathLabel}
                              </div>
                              <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                {f.subfolderCount ? `${f.subfolderCount} subfolders · ` : ''}
                                {f.documentCount ?? 0} docs
                                {f.isArchived ? ' · Archived' : ''}
                              </div>
                            </div>
                          </button>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {isMenuVisible('favorites') && (
                              <button
                                type="button"
                                onClick={() => handleToggleFolderFavorite(f.id)}
                                className={`p-1.5 border rounded cursor-pointer ${
                                  f.isFavorite
                                    ? 'border-[#C59B38] text-[#C59B38] bg-[#FAF4E4] dark:bg-[#C59B38]/15'
                                    : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                                }`}
                                title="Favorite folder"
                              >
                                <Star className={`w-3.5 h-3.5 ${f.isFavorite ? 'fill-current' : ''}`} />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleArchiveFolder(f.id, !f.isArchived)}
                              className="p-1.5 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              title={f.isArchived ? 'Unarchive folder' : 'Archive folder'}
                            >
                              {f.isArchived ? (
                                <ArchiveRestore className="w-3.5 h-3.5" />
                              ) : (
                                <Archive className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditFolderModal(f)}
                              className="p-1.5 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              title="Edit folder"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleTrashFolder(f.id, true)}
                              className="p-1.5 border border-slate-200 dark:border-slate-700 text-red-600 dark:text-red-400 rounded hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                              title="Move folder to Trash"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Deleted Folders Section in Trash */}
              {nav === 'trash' && trashedFolders.length > 0 && (() => {
                const trashedTree = buildFolderTree(trashedFolders);
                const visibleTrashedNodes = trashedTree.filter((n) => {
                  for (let i = 0; i < n.breadcrumb.length - 1; i++) {
                    if (!expandedFolderIds.has(n.breadcrumb[i].id)) return false;
                  }
                  return true;
                });
                const toggleTrashedExpanded = (id: number) => {
                  setExpandedFolderIds((prev) => {
                    const next = new Set(prev);
                    if (next.has(id)) next.delete(id);
                    else next.add(id);
                    return next;
                  });
                };
                return (
                  <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1524] flex items-center justify-between">
                      <h2 className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                        Deleted Folders ({trashedTree.filter((n) => n.depth === 0).length})
                      </h2>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {visibleTrashedNodes.map(({ folder: f, depth }) => {
                        const trashedChildCount = trashedFolders.filter(
                          (tf) => tf.parentId === f.id,
                        ).length;
                        const hasChildren = trashedChildCount > 0;
                        const isExpanded = expandedFolderIds.has(f.id);
                        return (
                          <div
                            key={f.id}
                            className="py-3 pr-4 flex flex-wrap items-center justify-between gap-3"
                            style={{ paddingLeft: `${12 + depth * 20}px` }}
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              {depth > 0 && (
                                <CornerDownRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              )}
                              {hasChildren ? (
                                <button
                                  type="button"
                                  onClick={() => toggleTrashedExpanded(f.id)}
                                  className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700/60 text-slate-500 dark:text-slate-400 shrink-0 cursor-pointer"
                                  title={isExpanded ? 'Hide subfolders' : 'Show subfolders'}
                                >
                                  {isExpanded ? (
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              ) : (
                                <span className="w-5 shrink-0" />
                              )}
                              <Folder
                                className="w-4 h-4 shrink-0"
                                style={{ color: f.color || '#C59B38' }}
                              />
                              <div className="min-w-0 ml-1">
                                <div className="text-sm font-medium text-[#0B192C] dark:text-slate-100 truncate">
                                  {f.name}
                                </div>
                                <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                  {trashedChildCount ? `${trashedChildCount} subfolders · ` : ''}
                                  {f.documentCount ?? 0} docs
                                  {f.trashedAt ? ` · Deleted ${formatDateTime(f.trashedAt)}` : ''}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleTrashFolder(f.id, false)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-emerald-200 dark:border-emerald-700/60 rounded hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 cursor-pointer whitespace-nowrap"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>{t.actions.restore}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handlePermanentDeleteFolder(f.id)}
                                className="px-2.5 py-1 text-xs font-medium bg-red-600 hover:bg-red-700 text-white rounded cursor-pointer whitespace-nowrap"
                              >
                                Delete Forever
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* Documents List or Grid */}
              {loadingDocs ? (
                <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                  Loading documents...
                </div>
              ) : docs.length === 0 ? (
                ((nav === 'favorites' && favoriteFolders.length > 0) ||
                  (nav === 'search' && searchFolders.length > 0) ||
                  (nav === 'trash' && trashedFolders.length > 0) ||
                  directSubfolders.length > 0) ? (
                  <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl px-6 py-5 text-center text-xs text-slate-500 dark:text-slate-400">
                    No documents in this view.
                  </div>
                ) : (
                  <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-12 text-center space-y-3">
                    <FileText className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
                    <div className="text-sm font-medium text-[#0B192C] dark:text-slate-100">
                      {t.labels.emptyVault}
                    </div>
                    {nav !== 'trash' && isMenuVisible('upload') && (
                      <button
                        type="button"
                        onClick={() => setNav('upload')}
                        className="inline-flex items-center gap-2 px-4 py-2 bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] hover:bg-[#132844] dark:hover:bg-[#d5aa44] text-xs font-semibold rounded-lg cursor-pointer"
                      >
                        <UploadCloud className="w-4 h-4 text-[#C59B38] dark:text-[#0B192C]" />
                        <span>{t.actions.uploadFiles}</span>
                      </button>
                    )}
                  </div>
                )
              ) : viewLayout === 'list' ? (
                <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1524] text-xs font-semibold text-slate-600 dark:text-slate-300">
                          <th className="py-3 px-4 w-10">
                            <input
                              type="checkbox"
                              checked={docs.length > 0 && selectedDocIds.length === docs.length}
                              onChange={(e) =>
                                setSelectedDocIds(e.target.checked ? docs.map((d) => d.id) : [])
                              }
                            />
                          </th>
                          <th className="py-3 px-3">Document</th>
                          <th className="py-3 px-3">Category & Folder</th>
                          <th className="py-3 px-3">Type / Size</th>
                          <th className="py-3 px-3">Uploaded / Modified</th>
                          <th className="py-3 px-3">Status</th>
                          <th className="py-3 px-4 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                        {docs.map((doc) => (
                          <tr key={doc.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                            <td className="py-3 px-4">
                              <input
                                type="checkbox"
                                checked={selectedDocIds.includes(doc.id)}
                                onChange={() => toggleSelectDoc(doc.id)}
                              />
                            </td>
                            <td className="py-3 px-3 max-w-xs">
                              <button
                                type="button"
                                onClick={() => setPreviewDocId(doc.id)}
                                className="flex items-center gap-2.5 text-left font-medium text-[#0B192C] dark:text-slate-100 hover:underline cursor-pointer"
                              >
                                <FileTypeIcon extension={doc.extension} />
                                <span className="truncate">{doc.name}</span>
                              </button>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate pl-6">
                                {doc.referenceNumber ? `${doc.referenceNumber} · ` : ''}
                                {doc.originalFilename}
                              </div>
                            </td>
                            <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-300">
                              <div className="font-medium text-[#0B192C] dark:text-slate-100">
                                {doc.categoryName}
                              </div>
                              <div className="text-slate-500 dark:text-slate-400">
                                {doc.folderName}
                              </div>
                            </td>
                            <td className="py-3 px-3 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                              {doc.extension.toUpperCase()} · {formatBytes(doc.sizeBytes)}
                            </td>
                            <td className="py-3 px-3 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                              <div>{formatDate(doc.createdAt)}</div>
                              <div className="text-[11px]">{formatDate(doc.updatedAt)}</div>
                            </td>
                            <td className="py-3 px-3">
                              <select
                                value={doc.status}
                                onChange={(e) =>
                                  handleQuickStatus(doc.id, e.target.value as DocumentStatus)
                                }
                                className="px-2 py-1 text-xs border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 cursor-pointer"
                              >
                                <option value="not_started">{t.statuses.not_started}</option>
                                <option value="in_progress">{t.statuses.in_progress}</option>
                                <option value="completed">{t.statuses.completed}</option>
                              </select>
                            </td>
                            <td className="py-3 px-4 text-right">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => setPreviewDocId(doc.id)}
                                  className="p-1.5 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                                  title={t.actions.preview}
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                </button>
                                <a
                                  href={doc.downloadUrl}
                                  className="p-1.5 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
                                  title={t.actions.download}
                                >
                                  <Download className="w-3.5 h-3.5" />
                                </a>
                                {isMenuVisible('favorites') && (
                                  <button
                                    type="button"
                                    onClick={() => handleToggleFav(doc.id)}
                                    className={`p-1.5 border rounded cursor-pointer ${
                                      doc.isFavorite
                                        ? 'border-[#C59B38] text-[#C59B38] bg-[#FAF4E4] dark:bg-[#C59B38]/15'
                                        : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                                    }`}
                                    title="Favorite"
                                  >
                                    <Star className={`w-3.5 h-3.5 ${doc.isFavorite ? 'fill-current' : ''}`} />
                                  </button>
                                )}
                                {nav !== 'trash' ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleToggleArchiveDoc(doc.id, !doc.isArchived)}
                                      className="p-1.5 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                                      title={doc.isArchived ? 'Unarchive file' : 'Archive file'}
                                    >
                                      {doc.isArchived ? (
                                        <ArchiveRestore className="w-3.5 h-3.5" />
                                      ) : (
                                        <Archive className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleCopyDoc(doc.id)}
                                      className="p-1.5 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                                      title="Copy file"
                                    >
                                      <Copy className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleTrashDoc(doc.id, true)}
                                      className="p-1.5 border border-slate-200 dark:border-slate-700 rounded hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 cursor-pointer"
                                      title="Move to Trash"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleTrashDoc(doc.id, false)}
                                      className="p-1.5 border border-emerald-200 dark:border-emerald-700/60 rounded hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 cursor-pointer"
                                      title={t.actions.restore}
                                    >
                                      <RotateCcw className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handlePermanentDelete(doc.id)}
                                      className="px-2 py-1 text-xs font-medium bg-red-600 hover:bg-red-700 text-white rounded cursor-pointer"
                                    >
                                      Delete Forever
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {docs.map((doc) => (
                    <div
                      key={doc.id}
                      className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between gap-3 hover:border-[#0B192C] dark:hover:border-[#C59B38] transition-colors"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <input
                            type="checkbox"
                            checked={selectedDocIds.includes(doc.id)}
                            onChange={() => toggleSelectDoc(doc.id)}
                          />
                          <DocumentStatusLabel
                            status={doc.status}
                            label={t.statuses[doc.status]}
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => setPreviewDocId(doc.id)}
                          className="mt-3 w-full text-left cursor-pointer"
                        >
                          <div className="flex items-center gap-2 font-semibold text-sm text-[#0B192C] dark:text-slate-100">
                            <FileTypeIcon extension={doc.extension} />
                            <span className="truncate">{doc.name}</span>
                          </div>
                          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">
                            {doc.categoryName} · {doc.folderName}
                          </div>
                          <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                            {doc.extension.toUpperCase()} · {formatBytes(doc.sizeBytes)} ·{' '}
                            {formatDate(doc.createdAt)}
                          </div>
                        </button>
                      </div>

                      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setPreviewDocId(doc.id)}
                          className="text-xs font-medium text-[#0B192C] dark:text-[#C59B38] hover:underline cursor-pointer"
                        >
                          {t.actions.preview}
                        </button>
                        <div className="flex items-center gap-1.5">
                          <a
                            href={doc.downloadUrl}
                            className="p-1.5 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
                            title={t.actions.download}
                          >
                            <Download className="w-3.5 h-3.5" />
                          </a>
                          {isMenuVisible('favorites') && (
                            <button
                              type="button"
                              onClick={() => handleToggleFav(doc.id)}
                              className="p-1.5 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              title="Favorite"
                            >
                              <Star
                                className={`w-3.5 h-3.5 ${
                                  doc.isFavorite
                                    ? 'fill-[#C59B38] text-[#C59B38]'
                                    : 'text-slate-500 dark:text-slate-400'
                                }`}
                              />
                            </button>
                          )}
                          {nav !== 'trash' ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleToggleArchiveDoc(doc.id, !doc.isArchived)}
                                className="p-1.5 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                                title={doc.isArchived ? 'Unarchive file' : 'Archive file'}
                              >
                                {doc.isArchived ? (
                                  <ArchiveRestore className="w-3.5 h-3.5" />
                                ) : (
                                  <Archive className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleTrashDoc(doc.id, true)}
                                className="p-1.5 border border-slate-200 dark:border-slate-700 rounded hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 cursor-pointer"
                                title="Move to Trash"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleTrashDoc(doc.id, false)}
                              className="p-1.5 border border-emerald-200 dark:border-emerald-700/60 rounded hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 cursor-pointer"
                              title={t.actions.restore}
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Pagination */}
              {pagination.totalPages > 1 && (
                <div className="flex items-center justify-between bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 text-xs">
                  <span className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    Page {pagination.page} of {pagination.totalPages} ({pagination.total} documents)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => p - 1)}
                      className="px-3 py-1.5 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md disabled:opacity-40 cursor-pointer"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={page >= pagination.totalPages}
                      onClick={() => setPage((p) => p + 1)}
                      className="px-3 py-1.5 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md disabled:opacity-40 cursor-pointer"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 7. FOLDERS AND CATEGORIES */}
          {nav === 'folders' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 flex-wrap">
                    <h2 className="text-base font-bold text-[#0B192C] dark:text-slate-100">
                      Office Folders
                    </h2>
                    <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#0B1524] rounded-lg">
                      <button
                        type="button"
                        onClick={() => setFolderViewTab('active')}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                          folderViewTab === 'active'
                            ? 'bg-white dark:bg-[#0F1C2E] text-[#0B192C] dark:text-slate-100 shadow-sm'
                            : 'text-slate-600 dark:text-slate-400 hover:text-[#0B192C] dark:hover:text-slate-200'
                        }`}
                      >
                        Active ({folders.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setFolderViewTab('archived')}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                          folderViewTab === 'archived'
                            ? 'bg-white dark:bg-[#0F1C2E] text-[#0B192C] dark:text-slate-100 shadow-sm'
                            : 'text-slate-600 dark:text-slate-400 hover:text-[#0B192C] dark:hover:text-slate-200'
                        }`}
                      >
                        Archived ({archivedFolders.length})
                      </button>
                    </div>
                  </div>
                  <div className="relative w-56">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={folderSearch}
                      onChange={(e) => setFolderSearch(e.target.value)}
                      placeholder="Search folders..."
                      className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                </div>

                {folderViewTab === 'active' && (
                  <form
                    onSubmit={handleCreateFolder}
                    className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B1524] space-y-3"
                  >
                    <div className="flex flex-wrap gap-2">
                      <div className="flex-1 min-w-[180px] relative flex items-center">
                        <Folder
                          className="w-4 h-4 absolute left-3 shrink-0"
                          style={{ color: newFolderColor }}
                        />
                        <input
                          ref={newFolderInputRef}
                          type="text"
                          required
                          value={newFolderName}
                          onChange={(e) => setNewFolderName(e.target.value)}
                          placeholder="Unique folder name..."
                          className={`w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border rounded-lg ${
                            newFolderDuplicate
                              ? 'border-red-500 dark:border-red-500'
                              : 'border-slate-300 dark:border-slate-700'
                          }`}
                        />
                      </div>
                      <select
                        value={newFolderParentId}
                        onChange={(e) => setNewFolderParentId(e.target.value)}
                        className="px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 max-w-[220px]"
                      >
                        <option value="">Top Level</option>
                        {folderTreeNodes.map((node) => (
                          <option key={node.folder.id} value={node.folder.id}>
                            Inside: {node.path}
                          </option>
                        ))}
                      </select>
                      <button
                        type="submit"
                        disabled={dash?.isWriteBlocked || newFolderDuplicate}
                        className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] hover:bg-[#132844] dark:hover:bg-[#d5aa44] text-xs font-semibold rounded-lg disabled:opacity-50 cursor-pointer whitespace-nowrap"
                      >
                        <FolderPlus className="w-3.5 h-3.5 text-[#C59B38] dark:text-[#0B192C]" />
                        <span>Create</span>
                      </button>
                    </div>

                    {newFolderDuplicate && (
                      <div className="text-xs text-red-600 dark:text-red-400">
                        A folder named &ldquo;{newFolderName.trim()}&rdquo; already exists. Please choose a unique name.
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-1">
                          Folder Color:
                        </span>
                        {FOLDER_COLOR_PRESETS.map((preset) => (
                          <button
                            key={preset.hex}
                            type="button"
                            onClick={() => setNewFolderColor(preset.hex)}
                            title={preset.label}
                            className={`w-5 h-5 rounded-md border cursor-pointer transition-transform ${
                              newFolderColor.toUpperCase() === preset.hex
                                ? 'ring-2 ring-offset-1 ring-[#0B192C] dark:ring-[#C59B38] scale-110 border-white dark:border-slate-900'
                                : 'border-slate-300 dark:border-slate-700'
                            }`}
                            style={{ backgroundColor: preset.hex }}
                          />
                        ))}
                        <label
                          className="inline-flex items-center gap-1.5 ml-1 px-2 py-1 text-[11px] font-medium border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-[#0A1422] text-slate-700 dark:text-slate-200 cursor-pointer hover:border-[#0B192C] dark:hover:border-[#C59B38]"
                          title="Choose any custom color"
                        >
                          <input
                            type="color"
                            value={newFolderColor}
                            onChange={(e) => setNewFolderColor(e.target.value.toUpperCase())}
                            className="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer"
                          />
                          <span>Custom</span>
                          <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                            {newFolderColor}
                          </span>
                        </label>
                      </div>
                    </div>
                  </form>
                )}

                <div className="border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800">
                  {(() => {
                    const sourceTree =
                      folderViewTab === 'active'
                        ? folderTreeNodes
                        : buildFolderTree(archivedFolders);
                    const q = folderSearch.trim().toLowerCase();
                    const visibleNodes = q
                      ? sourceTree.filter(
                          (n) =>
                            n.folder.name.toLowerCase().includes(q) ||
                            n.path.toLowerCase().includes(q),
                        )
                      : sourceTree.filter((n) => {
                          for (let i = 0; i < n.breadcrumb.length - 1; i++) {
                            if (!expandedFolderIds.has(n.breadcrumb[i].id)) return false;
                          }
                          return true;
                        });

                    if (visibleNodes.length === 0) {
                      return (
                        <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                          {folderViewTab === 'archived'
                            ? 'No archived folders.'
                            : 'No folders match your search.'}
                        </div>
                      );
                    }

                    const toggleFolderExpanded = (id: number) => {
                      setExpandedFolderIds((prev) => {
                        const next = new Set(prev);
                        if (next.has(id)) next.delete(id);
                        else next.add(id);
                        return next;
                      });
                    };

                    return visibleNodes.map(({ folder: f, depth }) => {
                      const hasChildren = sourceTree.some(
                        (other) => other.folder.parentId === f.id,
                      );
                      const isExpanded = expandedFolderIds.has(f.id);
                      return (
                      <div
                        key={f.id}
                        className="py-3 pr-4 flex flex-wrap items-center justify-between gap-3 text-sm hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                        style={{ paddingLeft: `${12 + (q ? 0 : depth) * 20}px` }}
                      >
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                          {!q && depth > 0 && (
                            <CornerDownRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          )}
                          {!q && hasChildren ? (
                            <button
                              type="button"
                              onClick={() => toggleFolderExpanded(f.id)}
                              className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700/60 text-slate-500 dark:text-slate-400 shrink-0 cursor-pointer"
                              title={isExpanded ? 'Hide subfolders' : 'Show subfolders'}
                            >
                              {isExpanded ? (
                                <ChevronDown className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5" />
                              )}
                            </button>
                          ) : (
                            <span className="w-5 shrink-0" />
                          )}
                          <button
                            type="button"
                            disabled={!isMenuVisible('documents')}
                            onClick={() => {
                              if (!isMenuVisible('documents')) return;
                              setSelectedFolderId(f.id);
                              setNav('documents');
                            }}
                            className={`flex items-center gap-2 text-left min-w-0 flex-1 ${
                              isMenuVisible('documents') ? 'cursor-pointer' : 'cursor-default'
                            }`}
                          >
                            <Folder
                              className="w-4 h-4 shrink-0"
                              style={{ color: f.color || '#C59B38' }}
                            />
                            <div className="min-w-0">
                              <div className="font-medium text-[#0B192C] dark:text-slate-100 truncate">
                                {f.name}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                                {f.subfolderCount ? `${f.subfolderCount} subfolders · ` : ''}
                                {f.documentCount ?? 0} docs
                              </div>
                            </div>
                          </button>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {folderViewTab === 'active' && (
                            <button
                              type="button"
                              onClick={() => {
                                setNewFolderParentId(String(f.id));
                                newFolderInputRef.current?.focus();
                              }}
                              className="p-1.5 text-xs border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              title="Create subfolder inside this folder"
                            >
                              <FolderPlus className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {isMenuVisible('favorites') && (
                            <button
                              type="button"
                              onClick={() => handleToggleFolderFavorite(f.id)}
                              className={`p-1.5 border rounded cursor-pointer ${
                                f.isFavorite
                                  ? 'border-[#C59B38] text-[#C59B38] bg-[#FAF4E4] dark:bg-[#C59B38]/15'
                                  : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                              }`}
                              title="Favorite folder"
                            >
                              <Star className={`w-3.5 h-3.5 ${f.isFavorite ? 'fill-current' : ''}`} />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditFolderModal(f)}
                            className="p-1.5 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            title="Edit folder name, color, or parent"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleArchiveFolder(f.id, !f.isArchived)}
                            className="p-1.5 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            title={f.isArchived ? 'Unarchive folder' : 'Archive folder'}
                          >
                            {f.isArchived ? (
                              <ArchiveRestore className="w-3.5 h-3.5" />
                            ) : (
                              <Archive className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleTrashFolder(f.id, true)}
                            className="p-1.5 border border-red-200 dark:border-red-800/60 text-red-700 dark:text-red-400 rounded hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                            title="Move folder and contents to Trash"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      );
                    });
                  })()}
                </div>
              </div>

              <div className="lg:col-span-5 bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
                <div>
                  <h2 className="text-base font-bold text-[#0B192C] dark:text-slate-100">
                    Nootaayo Categories
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Default Nootaayo classifications plus custom categories for your office.
                  </p>
                </div>

                <form onSubmit={handleCreateCategory} className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={newCategoryName}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                    placeholder="Add custom category..."
                    className="flex-1 px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  <button
                    type="submit"
                    disabled={dash?.isWriteBlocked}
                    className="inline-flex items-center gap-1 px-3.5 py-2 bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] hover:bg-[#132844] dark:hover:bg-[#d5aa44] text-xs font-semibold rounded-lg disabled:opacity-50 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add</span>
                  </button>
                </form>

                <div className="border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800">
                  {categories.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      disabled={!isMenuVisible('documents')}
                      onClick={() => {
                        if (!isMenuVisible('documents')) return;
                        setSelectedCategoryId(c.id);
                        setNav('documents');
                      }}
                      className={`w-full px-4 py-2.5 flex items-center justify-between text-xs hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                        isMenuVisible('documents') ? 'cursor-pointer' : 'cursor-default'
                      }`}
                    >
                      <span className="font-medium text-[#0B192C] dark:text-slate-100">{c.name}</span>
                      <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {c.documentCount ?? 0} docs
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 12. STORAGE USAGE */}
          {nav === 'storage' && storageDetail && (
            <div className="space-y-6">
              <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
                <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
                  <div>
                    <h2 className="text-lg font-bold text-[#0B192C] dark:text-slate-100">
                      Cloud Storage Allocation
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Private tenant storage utilization across all active and trashed documents
                    </p>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="text-xl font-bold text-[#0B192C] dark:text-slate-100">
                      {storageDetail.usagePercent}% Used
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {formatBytes(storageDetail.availableBytes)} available
                    </div>
                  </div>
                </div>

                <div className="h-3 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className={`h-full ${
                      storageDetail.usagePercent >= 100
                        ? 'bg-red-600'
                        : storageDetail.usagePercent >= 80
                          ? 'bg-amber-500'
                          : 'bg-[#0B192C] dark:bg-[#C59B38]'
                    }`}
                    style={{ width: `${Math.min(100, storageDetail.usagePercent)}%` }}
                  />
                </div>

                <div className="mt-4 grid grid-cols-3 gap-4 text-xs">
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Total Capacity</div>
                    <div className="font-mono font-semibold text-sm tabular-nums text-[#0B192C] dark:text-slate-100">
                      {formatBytes(storageDetail.limitBytes)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Used Storage</div>
                    <div className="font-mono font-semibold text-sm tabular-nums text-[#0B192C] dark:text-slate-100">
                      {formatBytes(storageDetail.usedBytes)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Stored Files</div>
                    <div className="font-mono font-semibold text-sm tabular-nums text-[#0B192C] dark:text-slate-100">
                      {storageDetail.documentCount}
                    </div>
                  </div>
                </div>
              </div>

              {/* Document Storage Consumption Trends Recharts Widget */}
              <StorageTrendWidget
                endpoint="/api/tenant/storage/trends"
                title="Vault Storage Consumption Trends"
                subtitle="Timeline of stored document volume, periodic uploads, and quota threshold"
                onUploadClick={isMenuVisible('upload') ? () => setNav('upload') : undefined}
              />

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
                  <h3 className="text-sm font-semibold text-[#0B192C] dark:text-slate-100">
                    Usage by File Format
                  </h3>
                  {storageDetail.byType.map((row) => {
                    const pct =
                      storageDetail.usedBytes > 0
                        ? Math.round((row.bytes / storageDetail.usedBytes) * 100)
                        : 0;
                    return (
                      <div key={row.extension} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="font-mono font-medium text-[#0B192C] dark:text-slate-100">
                            {row.extension} ({row.count})
                          </span>
                          <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {formatBytes(row.bytes)} · {pct}%
                          </span>
                        </div>
                        <div className="h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#0B192C] dark:bg-[#C59B38]"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
                  <h3 className="text-sm font-semibold text-[#0B192C] dark:text-slate-100">
                    Usage by Nootaayo Category
                  </h3>
                  {storageDetail.byCategory.map((row) => {
                    const pct =
                      storageDetail.usedBytes > 0
                        ? Math.round((row.bytes / storageDetail.usedBytes) * 100)
                        : 0;
                    return (
                      <div key={row.category} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="font-medium text-[#0B192C] dark:text-slate-100">
                            {row.category} ({row.count})
                          </span>
                          <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {formatBytes(row.bytes)} · {pct}%
                          </span>
                        </div>
                        <div className="h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                          <div className="h-full bg-[#C59B38]" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* 13. SUBSCRIPTION & BILLING */}
          {nav === 'subscription' && subInfo && (
            <div className="space-y-6">
              <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 grid grid-cols-1 md:grid-cols-4 gap-4">
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">Current Plan</div>
                  <div className="mt-1 text-lg font-bold text-[#0B192C] dark:text-slate-100">
                    {subInfo.currentSubscription?.planName || 'None'}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Subscription Status
                  </div>
                  <div className="mt-1">
                    <AccountStatusLabel
                      status={subInfo.currentSubscription?.status || 'inactive'}
                    />
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">Billing Amount</div>
                  <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#0B192C] dark:text-slate-100">
                    {subInfo.currentSubscription
                      ? `${formatCurrency(subInfo.currentSubscription.priceCents)} / ${subInfo.currentSubscription.billingCycle}`
                      : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">Expiration Date</div>
                  <div className="mt-1 text-base font-mono tabular-nums text-[#0B192C] dark:text-slate-100">
                    {formatDate(subInfo.currentSubscription?.expirationDate)}
                  </div>
                </div>
              </div>

              <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                  <h3 className="text-sm font-semibold text-[#0B192C] dark:text-slate-100">
                    Office Payment History
                  </h3>
                </div>
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1524] text-xs font-semibold text-slate-600 dark:text-slate-300">
                      <th className="py-3 px-4">Reference</th>
                      <th className="py-3 px-4">Method</th>
                      <th className="py-3 px-4">Amount</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {subInfo.payments.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 font-mono text-xs text-slate-700 dark:text-slate-300">
                          {p.referenceNumber}
                        </td>
                        <td className="py-3 px-4 text-xs uppercase text-slate-700 dark:text-slate-300">
                          {p.paymentMethod}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs tabular-nums text-[#0B192C] dark:text-slate-100">
                          {formatCurrency(p.amountCents, p.currency)}
                        </td>
                        <td className="py-3 px-4">
                          <AccountStatusLabel
                            status={p.status === 'confirmed' ? 'active' : p.status}
                          />
                        </td>
                        <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
                          {formatDateTime(p.paidAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 14. SETTINGS */}
          {nav === 'settings' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <form
                onSubmit={handleSaveSettings}
                className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
              >
                <h2 className="text-base font-bold text-[#0B192C] dark:text-slate-100">
                  Office Profile & Localization
                </h2>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                    Office Name
                  </label>
                  <input
                    type="text"
                    required
                    value={profileForm.officeName}
                    onChange={(e) =>
                      setProfileForm({ ...profileForm, officeName: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                    Owner Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={profileForm.fullName}
                    onChange={(e) => setProfileForm({ ...profileForm, fullName: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                      Phone
                    </label>
                    <input
                      type="text"
                      value={profileForm.phone}
                      onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                      Workspace Language
                    </label>
                    <select
                      value={profileForm.language}
                      onChange={(e) =>
                        setProfileForm({
                          ...profileForm,
                          language: e.target.value as LanguageCode,
                        })
                      }
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                    >
                      <option value="en">English</option>
                      <option value="so">Af-Soomaali</option>
                      <option value="ar">العربية (RTL)</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                    Office Address
                  </label>
                  <input
                    type="text"
                    value={profileForm.officeAddress}
                    onChange={(e) =>
                      setProfileForm({ ...profileForm, officeAddress: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] hover:bg-[#132844] dark:hover:bg-[#d5aa44] text-xs font-semibold rounded-lg cursor-pointer"
                >
                  {t.actions.saveChanges}
                </button>
              </form>

              <form
                onSubmit={handleChangePassword}
                className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 h-fit"
              >
                <div>
                  <h2 className="text-base font-bold text-[#0B192C] dark:text-slate-100">
                    Change Your Password
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Update your own login password for {session.profile.email}.
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                    Current Password
                  </label>
                  <div className="relative">
                    <input
                      type={pwdForm.showCurrent ? 'text' : 'password'}
                      value={pwdForm.currentPassword}
                      onChange={(e) => setPwdForm({ ...pwdForm, currentPassword: e.target.value })}
                      className="w-full px-3 py-2 pr-9 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => setPwdForm((p) => ({ ...p, showCurrent: !p.showCurrent }))}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                      aria-label="Toggle current password visibility"
                    >
                      {pwdForm.showCurrent ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                    New Password (min. 8 characters)
                  </label>
                  <div className="relative">
                    <input
                      type={pwdForm.showNew ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={pwdForm.newPassword}
                      onChange={(e) => setPwdForm({ ...pwdForm, newPassword: e.target.value })}
                      className="w-full px-3 py-2 pr-9 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => setPwdForm((p) => ({ ...p, showNew: !p.showNew }))}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                      aria-label="Toggle new password visibility"
                    >
                      {pwdForm.showNew ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                    Confirm New Password
                  </label>
                  <div className="relative">
                    <input
                      type={pwdForm.showConfirm ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={pwdForm.confirmPassword}
                      onChange={(e) => setPwdForm({ ...pwdForm, confirmPassword: e.target.value })}
                      className="w-full px-3 py-2 pr-9 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => setPwdForm((p) => ({ ...p, showConfirm: !p.showConfirm }))}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                      aria-label="Toggle confirm password visibility"
                    >
                      {pwdForm.showConfirm ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={pwdForm.saving}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] hover:bg-[#132844] dark:hover:bg-[#d5aa44] text-xs font-semibold rounded-lg disabled:opacity-50 cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>{pwdForm.saving ? 'Updating...' : 'Update Password'}</span>
                </button>
              </form>

              {session.profile.role === 'office_owner' && (
                <div className="lg:col-span-2 bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-bold text-[#0B192C] dark:text-slate-100 flex items-center gap-2">
                        <Users className="w-4 h-4 text-[#C59B38]" />
                        <span>Office Users & Password Management</span>
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        Manage users in your office and reset or update their passwords as Office Owner.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowAddUserModal(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] hover:bg-[#132844] dark:hover:bg-[#d5aa44] rounded-lg self-start sm:self-auto cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Add Staff User</span>
                    </button>
                  </div>
                  <div className="border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800">
                    {officeUsers.map((u) => (
                      <div
                        key={u.id}
                        className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-[#0B192C] dark:text-slate-100 truncate">
                              {u.fullName}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-mono text-slate-600 dark:text-slate-300">
                              {u.role === 'office_owner' ? 'Owner' : 'Staff'}
                            </span>
                          </div>
                          <div className="text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                            {u.email}
                            {u.username ? ` · @${u.username}` : ''} ·{' '}
                            {u.hasPassword ? 'Password set' : 'No password set'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setOfficePwdTarget({
                              id: u.id,
                              fullName: u.fullName,
                              email: u.email,
                            });
                            setOfficeTargetPwd({
                              newPassword: '',
                              confirmPassword: '',
                              showNew: false,
                              showConfirm: false,
                              saving: false,
                            });
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg self-start sm:self-auto cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5 text-[#C59B38]" />
                          <span>Change Password</span>
                        </button>
                      </div>
                    ))}
                    {officeUsers.length === 0 && (
                      <div className="p-4 text-xs text-slate-500 dark:text-slate-400 text-center">
                        No office users found.
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="lg:col-span-2 bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-bold text-[#0B192C] dark:text-slate-100">
                    Appearance Theme
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Switch between light and dark mode for your office workspace. Saved automatically in this browser.
                  </p>
                </div>
                <div className="inline-flex items-center gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-[#0B1524] border border-slate-200 dark:border-slate-800 self-start sm:self-auto">
                  <button
                    type="button"
                    onClick={() => setTheme('light')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                      theme === 'light'
                        ? 'bg-white text-[#0B192C] shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-[#0B192C] dark:hover:text-slate-200'
                    }`}
                  >
                    <Sun className="w-3.5 h-3.5 text-[#C59B38]" />
                    <span>Light</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTheme('dark')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                      theme === 'dark'
                        ? 'bg-[#C59B38] text-[#0B192C] shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-[#0B192C] dark:hover:text-slate-200'
                    }`}
                  >
                    <Moon className="w-3.5 h-3.5" />
                    <span>Dark</span>
                  </button>
                </div>
              </div>

              <div className="lg:col-span-2">
                <SessionTimeoutSettings
                  currentTimeoutSeconds={session.profile.sessionTimeoutSeconds}
                  onUpdated={onRefreshSession}
                  onNotify={notify}
                />
              </div>
            </div>
          )}
            </>
          )}
        </main>
      </div>

      {/* Document Preview & Inspector Modal */}
      {previewDocId && (
        <DocumentPreviewModal
          documentId={previewDocId}
          categories={categories}
          folders={folders}
          onClose={() => setPreviewDocId(null)}
          onUpdated={refreshWorkspace}
        />
      )}

      {/* Move to Folder Modal */}
      {showMoveModal && (
        <div className="fixed inset-0 z-50 bg-black/45 dark:bg-black/70 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#0F1C2E] rounded-xl border border-slate-200 dark:border-slate-800 w-full max-w-sm p-6 space-y-4">
            <h3 className="text-base font-bold text-[#0B192C] dark:text-slate-100">
              Move Selected Documents
            </h3>
            <select
              value={moveTargetFolderId}
              onChange={(e) => setMoveTargetFolderId(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
            >
              <option value="">Root Vault</option>
              {folderTreeNodes.map((node) => (
                <option key={node.folder.id} value={node.folder.id}>
                  {node.path}
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowMoveModal(null)}
                className="px-3.5 py-2 text-xs border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  await handleBatchAction(
                    'move',
                    moveTargetFolderId ? Number(moveTargetFolderId) : null,
                  );
                  setShowMoveModal(null);
                }}
                className="px-4 py-2 text-xs font-semibold bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] hover:bg-[#132844] dark:hover:bg-[#d5aa44] rounded-lg cursor-pointer"
              >
                Move Files
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Subfolder Creation Modal */}
      {quickSubfolderOpen && selectedFolderObj && (
        <div className="fixed inset-0 z-50 bg-black/45 dark:bg-black/70 flex items-center justify-center p-4">
          <form
            onSubmit={handleQuickCreateSubfolder}
            className="bg-white dark:bg-[#0F1C2E] rounded-xl border border-slate-200 dark:border-slate-800 w-full max-w-md p-6 space-y-4"
          >
            <div>
              <h3 className="text-base font-bold text-[#0B192C] dark:text-slate-100">
                New Subfolder
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Inside: <span className="font-medium text-[#0B192C] dark:text-slate-200">{selectedFolderObj.name}</span>
              </p>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                Folder Name (must be unique)
              </label>
              <div className="relative flex items-center">
                <Folder
                  className="w-4 h-4 absolute left-3 shrink-0"
                  style={{ color: quickSubfolderColor }}
                />
                <input
                  type="text"
                  required
                  autoFocus
                  value={quickSubfolderName}
                  onChange={(e) => setQuickSubfolderName(e.target.value)}
                  placeholder="Enter unique subfolder name..."
                  className={`w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border rounded-lg ${
                    quickSubfolderDuplicate
                      ? 'border-red-500 dark:border-red-500'
                      : 'border-slate-300 dark:border-slate-700'
                  }`}
                />
              </div>
              {quickSubfolderDuplicate && (
                <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                  A folder with this name already exists.
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1.5">
                Folder Color
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                {FOLDER_COLOR_PRESETS.map((preset) => (
                  <button
                    key={preset.hex}
                    type="button"
                    onClick={() => setQuickSubfolderColor(preset.hex)}
                    title={preset.label}
                    className={`w-6 h-6 rounded-md border cursor-pointer ${
                      quickSubfolderColor.toUpperCase() === preset.hex
                        ? 'ring-2 ring-offset-1 ring-[#0B192C] dark:ring-[#C59B38] border-white dark:border-slate-900'
                        : 'border-slate-300 dark:border-slate-700'
                    }`}
                    style={{ backgroundColor: preset.hex }}
                  />
                ))}
                <label className="inline-flex items-center gap-1.5 ml-1 px-2.5 py-1 text-xs border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-[#0A1422] text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="color"
                    value={quickSubfolderColor}
                    onChange={(e) => setQuickSubfolderColor(e.target.value.toUpperCase())}
                    className="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer"
                  />
                  <span>Any Color</span>
                  <span className="font-mono text-[11px] text-slate-500">{quickSubfolderColor}</span>
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setQuickSubfolderOpen(false)}
                className="px-3.5 py-2 text-xs border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={quickSubfolderDuplicate}
                className="px-4 py-2 text-xs font-semibold bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] hover:bg-[#132844] dark:hover:bg-[#d5aa44] rounded-lg disabled:opacity-50 cursor-pointer"
              >
                Create Subfolder
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Folder Modal (Rename, Parent, Custom Color) */}
      {editingFolder && (
        <div className="fixed inset-0 z-50 bg-black/45 dark:bg-black/70 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEditFolder}
            className="bg-white dark:bg-[#0F1C2E] rounded-xl border border-slate-200 dark:border-slate-800 w-full max-w-md p-6 space-y-4"
          >
            <h3 className="text-base font-bold text-[#0B192C] dark:text-slate-100">
              Edit Folder
            </h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                Folder Name
              </label>
              <div className="relative flex items-center">
                <Folder
                  className="w-4 h-4 absolute left-3 shrink-0"
                  style={{ color: editFolderColor }}
                />
                <input
                  type="text"
                  required
                  value={editFolderName}
                  onChange={(e) => setEditFolderName(e.target.value)}
                  className={`w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border rounded-lg ${
                    editFolderDuplicate
                      ? 'border-red-500 dark:border-red-500'
                      : 'border-slate-300 dark:border-slate-700'
                  }`}
                />
              </div>
              {editFolderDuplicate && (
                <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                  Another folder named &ldquo;{editFolderName.trim()}&rdquo; already exists.
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                Parent Folder Location
              </label>
              <select
                value={editFolderParentId}
                onChange={(e) => setEditFolderParentId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="">Top Level (Root Vault)</option>
                {folderTreeNodes
                  .filter((node) => !editFolderDisallowedParentIds.has(node.folder.id))
                  .map((node) => (
                    <option key={node.folder.id} value={node.folder.id}>
                      {node.path}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1.5">
                Folder Color
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                {FOLDER_COLOR_PRESETS.map((preset) => (
                  <button
                    key={preset.hex}
                    type="button"
                    onClick={() => setEditFolderColor(preset.hex)}
                    title={preset.label}
                    className={`w-6 h-6 rounded-md border cursor-pointer ${
                      editFolderColor.toUpperCase() === preset.hex
                        ? 'ring-2 ring-offset-1 ring-[#0B192C] dark:ring-[#C59B38] border-white dark:border-slate-900'
                        : 'border-slate-300 dark:border-slate-700'
                    }`}
                    style={{ backgroundColor: preset.hex }}
                  />
                ))}
                <label className="inline-flex items-center gap-1.5 ml-1 px-2.5 py-1 text-xs border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-[#0A1422] text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="color"
                    value={editFolderColor}
                    onChange={(e) => setEditFolderColor(e.target.value.toUpperCase())}
                    className="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer"
                  />
                  <span>Any Color</span>
                  <span className="font-mono text-[11px] text-slate-500">{editFolderColor}</span>
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setEditingFolder(null)}
                className="px-3.5 py-2 text-xs border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={editFolderDuplicate}
                className="px-4 py-2 text-xs font-semibold bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] hover:bg-[#132844] dark:hover:bg-[#d5aa44] rounded-lg disabled:opacity-50 cursor-pointer"
              >
                Save Folder
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Staff User Modal (Office Owner) */}
      {showAddUserModal && (
        <div className="fixed inset-0 z-50 bg-black/50 dark:bg-black/75 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#0F1C2E] rounded-xl border border-slate-200 dark:border-slate-800 w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-[#0B192C] dark:text-slate-100">
                Add Office Staff User
              </h3>
              <button
                type="button"
                onClick={() => setShowAddUserModal(false)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateOfficeUser} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={newUserForm.fullName}
                  onChange={(e) => setNewUserForm((p) => ({ ...p, fullName: e.target.value }))}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                  Email
                </label>
                <input
                  type="email"
                  required
                  value={newUserForm.email}
                  onChange={(e) => setNewUserForm((p) => ({ ...p, email: e.target.value }))}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                    Username (optional)
                  </label>
                  <input
                    type="text"
                    value={newUserForm.username}
                    onChange={(e) => setNewUserForm((p) => ({ ...p, username: e.target.value }))}
                    className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  {newUserForm.username &&
                    newUserForm.username.trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '_') !==
                      newUserForm.username && (
                      <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
                        Saved as:{' '}
                        <span className="font-mono font-semibold">
                          {newUserForm.username.trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '_')}
                        </span>
                      </p>
                    )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                    Phone
                  </label>
                  <input
                    type="text"
                    value={newUserForm.phone}
                    onChange={(e) => setNewUserForm((p) => ({ ...p, phone: e.target.value }))}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                  Initial Password (min. 8 characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newUserForm.password}
                  onChange={(e) => setNewUserForm((p) => ({ ...p, password: e.target.value }))}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowAddUserModal(false)}
                  className="px-4 py-2 text-xs border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={newUserForm.saving}
                  className="px-4 py-2 text-xs font-semibold bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] hover:bg-[#132844] dark:hover:bg-[#d5aa44] rounded-lg disabled:opacity-50 cursor-pointer"
                >
                  {newUserForm.saving ? 'Creating...' : 'Create Staff User'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Office Owner Change User Password Modal */}
      {officePwdTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 dark:bg-black/75 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#0F1C2E] rounded-xl border border-slate-200 dark:border-slate-800 w-full max-w-md p-6">
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <h3 className="text-base font-bold text-[#0B192C] dark:text-slate-100">
                  Change Office User Password
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {officePwdTarget.fullName} ·{' '}
                  <span className="font-mono">{officePwdTarget.email}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOfficePwdTarget(null)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleChangeOfficeUserPassword} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                  New Password (min. 8 characters)
                </label>
                <div className="relative">
                  <input
                    type={officeTargetPwd.showNew ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoFocus
                    value={officeTargetPwd.newPassword}
                    onChange={(e) =>
                      setOfficeTargetPwd((p) => ({ ...p, newPassword: e.target.value }))
                    }
                    className="w-full px-3 py-2 pr-9 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={() => setOfficeTargetPwd((p) => ({ ...p, showNew: !p.showNew }))}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {officeTargetPwd.showNew ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                  Confirm New Password
                </label>
                <div className="relative">
                  <input
                    type={officeTargetPwd.showConfirm ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={officeTargetPwd.confirmPassword}
                    onChange={(e) =>
                      setOfficeTargetPwd((p) => ({ ...p, confirmPassword: e.target.value }))
                    }
                    className="w-full px-3 py-2 pr-9 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setOfficeTargetPwd((p) => ({ ...p, showConfirm: !p.showConfirm }))
                    }
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {officeTargetPwd.showConfirm ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setOfficePwdTarget(null)}
                  className="px-4 py-2 text-xs border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={officeTargetPwd.saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] hover:bg-[#132844] dark:hover:bg-[#d5aa44] rounded-lg disabled:opacity-50 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>{officeTargetPwd.saving ? 'Saving...' : 'Save Password'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
