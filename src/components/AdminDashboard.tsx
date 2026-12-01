import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  Building2,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  HardDrive,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Shield,
  SlidersHorizontal,
  Sun,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  ALL_CUSTOMER_MENU_IDS,
  CUSTOMER_MENUS,
  type CustomerMenuId,
  normalizeHiddenMenus,
} from '../lib/customerMenus';
import { formatBytes, formatCurrency, formatDate, formatDateTime } from '../lib/format';
import { ThemeToggleButton, useTheme } from '../lib/theme';
import type { AuthSessionData, PaymentRecord, Subscription, Tenant } from '../types/nootaayo';
import { AnalyticsCharts, type MonthlyMetricPoint } from './AnalyticsCharts';
import { AccountStatusLabel, DocumentStatusLabel } from './StatusBadge';
import { formatTimeoutLabel, SessionTimeoutSettings } from './SessionTimeoutSettings';
import { StorageTrendWidget } from './StorageTrendWidget';
import { TenantStorageDonutCard, type TenantStorageItem } from './TenantStorageDonutCard';

type AdminTab = 'overview' | 'customers' | 'subscriptions' | 'payments' | 'audit' | 'settings';
const VALID_ADMIN_TABS: AdminTab[] = [
  'overview',
  'customers',
  'subscriptions',
  'payments',
  'audit',
  'settings',
];

function getInitialAdminTab(): AdminTab {
  const hash = window.location.hash.replace(/^#/, '') as AdminTab;
  return VALID_ADMIN_TABS.includes(hash) ? hash : 'overview';
}

interface AdminOverviewData {
  kpis: {
    totalCustomers: number;
    activeCustomers: number;
    suspendedCustomers: number;
    blockedCustomers: number;
    expiredSubscriptions: number;
    overduePayments: number;
    totalDocuments: number;
    totalUsedBytes: number;
    totalCapacityBytes: number;
    monthlyRevenueCents: number;
    yearlyRevenueCents: number;
  };
  analytics: {
    series: MonthlyMetricPoint[];
  };
  tenantStorage?: TenantStorageItem[];
  recentActivity: Array<{
    id: number;
    actorName: string;
    actorRole: string;
    action: string;
    targetType: string;
    createdAt: string;
  }>;
  recentUploads: Array<{
    id: number;
    name: string;
    extension: string;
    sizeBytes: number;
    status: string;
    createdAt: string;
    officeName: string;
  }>;
  recentPayments: PaymentRecord[];
}

interface EnrichedCustomer extends Tenant {
  subscription: Subscription | null;
  usedBytes: number;
  documentCount: number;
}

interface PlanOption {
  id: number;
  code: string;
  name: string;
  billingCycle: string;
  priceCents: number;
  storageLimitBytes: number;
  description: string;
}

interface OfficeUserSummary {
  id: number;
  email: string;
  username: string | null;
  fullName: string;
  phone: string;
  role: string;
  hasPassword: boolean;
  inviteToken: string | null;
  lastLoginAt: string | null;
}

interface CustomerProfileDetail {
  customer: Tenant;
  ownerProfile: OfficeUserSummary | null;
  users?: OfficeUserSummary[];
  storageUsage: { usedBytes: number; documentCount: number };
  subscriptions: Subscription[];
  payments: PaymentRecord[];
  documents: Array<{
    id: number;
    name: string;
    originalFilename: string;
    extension: string;
    sizeBytes: number;
    status: string;
    referenceNumber: string;
    isTrashed: boolean;
    createdAt: string;
    categoryName: string | null;
    downloadUrl: string;
  }>;
}

export function AdminDashboard({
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
  const [tab, setTab] = useState<AdminTab>(getInitialAdminTab);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const targetHash = `#${tab}`;
    if (window.location.hash !== targetHash) {
      window.history.replaceState(null, '', targetHash);
    }
  }, [tab]);

  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [customers, setCustomers] = useState<EnrichedCustomer[]>([]);
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<
    Array<{
      id: number;
      officeName: string | null;
      actorName: string;
      actorRole: string;
      action: string;
      targetType: string;
      createdAt: string;
    }>
  >([]);

  const [customerSearch, setCustomerSearch] = useState('');
  const [customerStatusFilter, setCustomerStatusFilter] = useState('all');

  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(null);
  const [customerDetail, setCustomerDetail] = useState<CustomerProfileDetail | null>(null);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState<EnrichedCustomer | null>(null);
  const [showPaymentModal, setShowPaymentModal] = useState<number | null>(null);
  const [showSubModal, setShowSubModal] = useState<number | null>(null);
  const [showReminderModal, setShowReminderModal] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<EnrichedCustomer | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [passwordTarget, setPasswordTarget] = useState<{
    profileId?: number;
    tenantId: number;
    label: string;
    email: string;
  } | null>(null);
  const [targetPwdForm, setTargetPwdForm] = useState({
    newPassword: '',
    confirmPassword: '',
    showNew: false,
    showConfirm: false,
    saving: false,
  });

  const [menuTarget, setMenuTarget] = useState<{
    tenantId: number;
    officeName: string;
    ownerName: string;
    username: string;
  } | null>(null);
  const [menuDraftHidden, setMenuDraftHidden] = useState<CustomerMenuId[]>([]);
  const [savingMenus, setSavingMenus] = useState(false);

  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [loading, setLoading] = useState(true);

  const notify = useCallback((type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4500);
  }, []);

  const loadOverviewAndPlans = useCallback(async () => {
    const [ov, pl] = await Promise.all([
      apiFetch<AdminOverviewData>('/api/admin/overview'),
      apiFetch<{ plans: PlanOption[] }>('/api/admin/plans'),
    ]);
    setOverview(ov);
    setPlans(pl.plans);
  }, []);

  const loadCustomers = useCallback(async () => {
    const params = new URLSearchParams();
    if (customerSearch.trim()) params.set('search', customerSearch.trim());
    if (customerStatusFilter !== 'all') params.set('status', customerStatusFilter);
    const data = await apiFetch<{ customers: EnrichedCustomer[] }>(
      `/api/admin/customers?${params.toString()}`,
    );
    setCustomers(data.customers);
  }, [customerSearch, customerStatusFilter]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      await Promise.all([
        loadOverviewAndPlans(),
        loadCustomers(),
        apiFetch<{ subscriptions: Subscription[] }>('/api/admin/subscriptions').then((d) =>
          setSubscriptions(d.subscriptions),
        ),
        apiFetch<{ payments: PaymentRecord[] }>('/api/admin/payments').then((d) =>
          setPayments(d.payments),
        ),
        apiFetch<{ logs: typeof auditLogs }>('/api/admin/audit-logs').then((d) =>
          setAuditLogs(d.logs),
        ),
      ]);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to load admin data.');
    } finally {
      setLoading(false);
    }
  }, [loadOverviewAndPlans, loadCustomers, notify]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    loadCustomers().catch(() => {});
  }, [loadCustomers]);

  const openCustomerProfile = useCallback(
    async (id: number) => {
      setSelectedCustomerId(id);
      try {
        const detail = await apiFetch<CustomerProfileDetail>(`/api/admin/customers/${id}`);
        setCustomerDetail(detail);
      } catch (err: unknown) {
        notify('error', err instanceof Error ? err.message : 'Failed to load customer profile.');
      }
    },
    [notify],
  );

  // Create customer form state
  const [newForm, setNewForm] = useState({
    officeName: '',
    ownerName: '',
    email: '',
    phone: '',
    username: '',
    officeAddress: '',
    planId: '',
    customPlanName: '',
    billingCycle: 'monthly',
    customPriceUsd: '29',
    storageLimitGb: '5',
    initialPassword: '',
    markInitialPaymentConfirmed: true,
    paymentMethod: 'manual_bank',
    paymentReference: '',
  });

  async function handleCreateCustomer(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiFetch<{ customer: Tenant; inviteToken: string | null }>(
        '/api/admin/customers',
        {
          method: 'POST',
          body: JSON.stringify({
            officeName: newForm.officeName,
            ownerName: newForm.ownerName,
            email: newForm.email,
            phone: newForm.phone,
            username: newForm.username,
            officeAddress: newForm.officeAddress,
            planId: newForm.planId ? Number(newForm.planId) : undefined,
            customPlanName: newForm.customPlanName || undefined,
            billingCycle: newForm.billingCycle,
            customPriceCents: Math.round(Number(newForm.customPriceUsd || 0) * 100),
            storageLimitGb: Number(newForm.storageLimitGb || 5),
            initialPassword: newForm.initialPassword || undefined,
            markInitialPaymentConfirmed: newForm.markInitialPaymentConfirmed,
            paymentMethod: newForm.paymentMethod,
            paymentReference: newForm.paymentReference || undefined,
          }),
        },
      );
      setShowCreateModal(false);
      setNewForm({
        officeName: '',
        ownerName: '',
        email: '',
        phone: '',
        username: '',
        officeAddress: '',
        planId: '',
        customPlanName: '',
        billingCycle: 'monthly',
        customPriceUsd: '29',
        storageLimitGb: '5',
        initialPassword: '',
        markInitialPaymentConfirmed: true,
        paymentMethod: 'manual_bank',
        paymentReference: '',
      });
      notify(
        'success',
        res.inviteToken
          ? `${res.customer.officeName} created. Invite link generated in customer profile.`
          : `${res.customer.officeName} created and activated.`,
      );
      await loadAll();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to create customer.');
    }
  }

  async function handleToggleAccountStatus(tenantId: number, status: 'active' | 'suspended' | 'blocked') {
    try {
      await apiFetch(`/api/admin/customers/${tenantId}/status`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      });
      notify('success', `Customer account marked as ${status}.`);
      await loadAll();
      if (selectedCustomerId === tenantId) await openCustomerProfile(tenantId);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Status update failed.');
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    try {
      await apiFetch(`/api/admin/customers/${deleteTarget.id}`, {
        method: 'DELETE',
        body: JSON.stringify({ confirmOfficeName: deleteConfirmText }),
      });
      notify('success', `${deleteTarget.officeName} deleted permanently.`);
      setDeleteTarget(null);
      setDeleteConfirmText('');
      if (selectedCustomerId === deleteTarget.id) {
        setSelectedCustomerId(null);
        setCustomerDetail(null);
      }
      await loadAll();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Delete failed.');
    }
  }

  // Edit customer form
  const [editForm, setEditForm] = useState({
    officeName: '',
    ownerName: '',
    email: '',
    phone: '',
    officeAddress: '',
    storageLimitGb: '5',
    allowDownloadWhenBlocked: true,
  });

  function openEditCustomer(c: EnrichedCustomer) {
    setEditForm({
      officeName: c.officeName,
      ownerName: c.ownerName,
      email: c.email,
      phone: c.phone,
      officeAddress: c.officeAddress,
      storageLimitGb: String(Math.round((c.storageLimitBytes / (1024 * 1024 * 1024)) * 10) / 10),
      allowDownloadWhenBlocked: c.allowDownloadWhenBlocked,
    });
    setShowEditModal(c);
  }

  async function handleSaveEditCustomer(e: React.FormEvent) {
    e.preventDefault();
    if (!showEditModal) return;
    try {
      await apiFetch(`/api/admin/customers/${showEditModal.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...editForm,
          storageLimitGb: Number(editForm.storageLimitGb),
        }),
      });
      notify('success', 'Customer office details and storage limit updated.');
      setShowEditModal(null);
      await loadAll();
      if (selectedCustomerId === showEditModal.id) await openCustomerProfile(showEditModal.id);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Update failed.');
    }
  }

  // Payment modal state
  const [payForm, setPayForm] = useState({
    amountUsd: '79',
    paymentMethod: 'manual_bank',
    referenceNumber: '',
    status: 'confirmed',
    notes: '',
    extendDays: '30',
  });

  async function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!showPaymentModal) return;
    try {
      await apiFetch('/api/admin/payments', {
        method: 'POST',
        body: JSON.stringify({
          tenantId: showPaymentModal,
          amountCents: Math.round(Number(payForm.amountUsd) * 100),
          paymentMethod: payForm.paymentMethod,
          referenceNumber: payForm.referenceNumber,
          status: payForm.status,
          notes: payForm.notes,
          extendDays: Number(payForm.extendDays || 30),
        }),
      });
      notify(
        'success',
        payForm.status === 'confirmed'
          ? 'Payment confirmed — office reactivated and upload permissions restored.'
          : 'Payment record saved.',
      );
      setShowPaymentModal(null);
      await loadAll();
      if (selectedCustomerId === showPaymentModal) await openCustomerProfile(showPaymentModal);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Payment recording failed.');
    }
  }

  async function handleConfirmExistingPayment(paymentId: number) {
    try {
      await apiFetch(`/api/admin/payments/${paymentId}/confirm`, { method: 'POST' });
      notify('success', 'Payment confirmed and customer account reactivated.');
      await loadAll();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Confirmation failed.');
    }
  }

  // Subscription assignment/renewal modal
  const [subForm, setSubForm] = useState({
    planName: 'Professional',
    billingCycle: 'monthly',
    priceUsd: '79',
    storageLimitGb: '25',
    status: 'active',
  });

  async function handleSaveSubscription(e: React.FormEvent) {
    e.preventDefault();
    if (!showSubModal) return;
    try {
      await apiFetch('/api/admin/subscriptions', {
        method: 'POST',
        body: JSON.stringify({
          tenantId: showSubModal,
          planName: subForm.planName,
          billingCycle: subForm.billingCycle,
          priceCents: Math.round(Number(subForm.priceUsd) * 100),
          storageLimitGb: Number(subForm.storageLimitGb),
          status: subForm.status,
        }),
      });
      notify('success', 'Subscription and storage allocation updated.');
      setShowSubModal(null);
      await loadAll();
      if (selectedCustomerId === showSubModal) await openCustomerProfile(showSubModal);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to update subscription.');
    }
  }

  // Reminder modal
  const [reminderForm, setReminderForm] = useState({
    type: 'payment_reminder',
    title: 'Subscription Payment Reminder',
    message:
      'Your NOOTAAYO subscription invoice is due. Please complete payment so your office uploads remain uninterrupted.',
  });

  async function handleSendReminder(e: React.FormEvent) {
    e.preventDefault();
    if (!showReminderModal) return;
    try {
      await apiFetch('/api/admin/notifications/remind', {
        method: 'POST',
        body: JSON.stringify({ tenantId: showReminderModal, ...reminderForm }),
      });
      notify('success', 'Notification dispatched to customer office.');
      setShowReminderModal(null);
      await loadAll();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to send reminder.');
    }
  }

  // Admin password change
  const [pwdForm, setPwdForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
    showCurrent: false,
    showNew: false,
    showConfirm: false,
    saving: false,
  });
  async function handleAdminPasswordChange(e: React.FormEvent) {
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
      notify('success', 'Super Admin password updated.');
      await onRefreshSession();
    } catch (err: unknown) {
      setPwdForm((p) => ({ ...p, saving: false }));
      notify('error', err instanceof Error ? err.message : 'Failed to update password.');
    }
  }

  function openUserPasswordModal(target: {
    profileId?: number;
    tenantId: number;
    label: string;
    email: string;
  }) {
    setPasswordTarget(target);
    setTargetPwdForm({
      newPassword: '',
      confirmPassword: '',
      showNew: false,
      showConfirm: false,
      saving: false,
    });
  }

  async function handleAdminChangeTargetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!passwordTarget) return;
    if (targetPwdForm.newPassword.length < 8) {
      notify('error', 'New password must be at least 8 characters.');
      return;
    }
    if (targetPwdForm.newPassword !== targetPwdForm.confirmPassword) {
      notify('error', 'New password and confirmation do not match.');
      return;
    }
    setTargetPwdForm((p) => ({ ...p, saving: true }));
    try {
      const endpoint = passwordTarget.profileId
        ? `/api/admin/users/${passwordTarget.profileId}/password`
        : `/api/admin/customers/${passwordTarget.tenantId}/password`;
      const res = await apiFetch<{ message: string }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          newPassword: targetPwdForm.newPassword,
          confirmPassword: targetPwdForm.confirmPassword,
        }),
      });
      notify('success', res.message || `Password updated for ${passwordTarget.email}.`);
      const reopenedTenantId = selectedCustomerId;
      setPasswordTarget(null);
      if (reopenedTenantId) {
        await openCustomerProfile(reopenedTenantId);
      }
      await loadAll();
    } catch (err: unknown) {
      setTargetPwdForm((p) => ({ ...p, saving: false }));
      notify('error', err instanceof Error ? err.message : 'Failed to update user password.');
    }
  }

  function openMenuAccessModal(target: {
    id: number;
    officeName: string;
    ownerName: string;
    username: string;
    hiddenMenus?: CustomerMenuId[];
  }) {
    setMenuTarget({
      tenantId: target.id,
      officeName: target.officeName,
      ownerName: target.ownerName,
      username: target.username,
    });
    setMenuDraftHidden(normalizeHiddenMenus(target.hiddenMenus));
  }

  function toggleMenuVisibilityDraft(menuId: CustomerMenuId) {
    setMenuDraftHidden((prev) =>
      prev.includes(menuId) ? prev.filter((id) => id !== menuId) : [...prev, menuId],
    );
  }

  async function handleSaveCustomerMenus(e: React.FormEvent) {
    e.preventDefault();
    if (!menuTarget) return;
    setSavingMenus(true);
    try {
      const action =
        menuDraftHidden.length === ALL_CUSTOMER_MENU_IDS.length
          ? 'hide_all'
          : menuDraftHidden.length === 0
            ? 'show_all'
            : undefined;
      await apiFetch(`/api/admin/customers/${menuTarget.tenantId}/menus`, {
        method: 'PATCH',
        body: JSON.stringify(action ? { action } : { hiddenMenus: menuDraftHidden }),
      });
      notify(
        'success',
        menuDraftHidden.length === ALL_CUSTOMER_MENU_IDS.length
          ? `All menus hidden for ${menuTarget.officeName}.`
          : menuDraftHidden.length === 0
            ? `All menus shown for ${menuTarget.officeName}.`
            : `Updated menu visibility for ${menuTarget.officeName} (${menuDraftHidden.length} hidden).`,
      );
      const updatedId = menuTarget.tenantId;
      setMenuTarget(null);
      await loadCustomers();
      if (selectedCustomerId === updatedId) {
        await openCustomerProfile(updatedId);
      }
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to update customer menus.');
    } finally {
      setSavingMenus(false);
    }
  }

  const navItems: Array<{ id: AdminTab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: 'Overview & Analytics', icon: LayoutDashboard },
    { id: 'customers', label: 'Customer Offices', icon: Building2 },
    { id: 'subscriptions', label: 'Subscriptions', icon: RefreshCw },
    { id: 'payments', label: 'Payments & Billing', icon: CreditCard },
    { id: 'audit', label: 'Audit Logs', icon: Activity },
    { id: 'settings', label: 'Security & Profile', icon: Shield },
  ];

  return (
    <div className="min-h-screen flex bg-[#F4F6F9] dark:bg-[#08111E] text-[#0B192C] dark:text-slate-100">
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-[#0B192C] dark:bg-[#060E1A] border-r border-white/10 text-white flex flex-col transition-transform lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="px-6 py-5 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-[#C59B38] text-[#0B192C] flex items-center justify-center font-bold font-display">
              N
            </div>
            <div>
              <div className="text-base font-bold tracking-tight font-display">NOOTAAYO</div>
              <div className="text-[11px] text-slate-400">Super Admin Console</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#C59B38] text-[#0B192C]'
                    : 'text-slate-300 hover:bg-white/5 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10">
          <div className="px-3 py-2 mb-2">
            <div className="text-xs font-semibold text-white truncate">{session.profile.fullName}</div>
            <div className="text-[11px] text-slate-400 truncate">{session.profile.email}</div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-white/5 hover:text-white cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="h-16 bg-white dark:bg-[#0F1C2E] border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-4 sm:gap-6 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <h1 className="text-lg font-bold text-[#0B192C] dark:text-slate-100 truncate">
              {navItems.find((n) => n.id === tab)?.label}
            </h1>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <ThemeToggleButton />
            <button
              type="button"
              onClick={() => setTab('settings')}
              title="Configure session timeout"
              className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border rounded-lg cursor-pointer whitespace-nowrap ${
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
            <button
              type="button"
              onClick={() => loadAll()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="inline-flex items-center gap-2 px-3 sm:px-4 py-2 text-xs font-semibold bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] rounded-lg hover:bg-[#132844] dark:hover:bg-[#d5aa44] cursor-pointer whitespace-nowrap"
            >
              <UserPlus className="w-3.5 h-3.5 text-[#C59B38] dark:text-[#0B192C]" />
              <span className="hidden sm:inline">New Customer Office</span>
              <span className="sm:hidden">New Office</span>
            </button>
          </div>
        </header>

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

        <main className="flex-1 p-6 space-y-6 overflow-y-auto">
          {loading && !overview ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
              {Array.from({ length: 5 }).map((_, i) => (
                <div
                  key={i}
                  className="h-24 bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl animate-pulse"
                />
              ))}
            </div>
          ) : null}

          {tab === 'overview' && overview && (
            <div className="space-y-6">
              {/* 10 Platform KPIs */}
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
                <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Total Customers</div>
                  <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[#0B192C] dark:text-slate-100">
                    {overview.kpis.totalCustomers}
                  </div>
                  <div className="mt-1 text-xs text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {overview.kpis.activeCustomers} active
                  </div>
                </div>

                <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Suspended / Blocked</div>
                  <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[#0B192C] dark:text-slate-100">
                    {overview.kpis.suspendedCustomers + overview.kpis.blockedCustomers}
                  </div>
                  <div className="mt-1 text-xs text-amber-700 dark:text-amber-400 tabular-nums">
                    {overview.kpis.suspendedCustomers} suspended · {overview.kpis.blockedCustomers}{' '}
                    blocked
                  </div>
                </div>

                <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Expired & Overdue</div>
                  <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-red-700 dark:text-red-400">
                    {overview.kpis.overduePayments}
                  </div>
                  <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {overview.kpis.expiredSubscriptions} expired plans
                  </div>
                </div>

                <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Monthly Revenue</div>
                  <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[#0B192C] dark:text-slate-100">
                    {formatCurrency(overview.kpis.monthlyRevenueCents)}
                  </div>
                  <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    Yearly: {formatCurrency(overview.kpis.yearlyRevenueCents)}
                  </div>
                </div>

                <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Total Cloud Storage</div>
                  <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[#0B192C] dark:text-slate-100">
                    {formatBytes(overview.kpis.totalUsedBytes)}
                  </div>
                  <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    of {formatBytes(overview.kpis.totalCapacityBytes)} · {overview.kpis.totalDocuments}{' '}
                    docs
                  </div>
                </div>
              </div>

              {/* Real-time User Growth & Monthly Revenue Tracking Charts */}
              <AnalyticsCharts series={overview.analytics.series} />

              {/* Tenant Storage Consumption Donut Chart & Remaining Space Progress Bars */}
              <TenantStorageDonutCard
                tenants={
                  overview.tenantStorage ??
                  customers.map((c) => ({
                    tenantId: c.id,
                    officeName: c.officeName,
                    ownerName: c.ownerName,
                    username: c.username,
                    accountStatus: c.accountStatus,
                    usedBytes: c.usedBytes,
                    storageLimitBytes: c.storageLimitBytes,
                    remainingBytes: Math.max(0, c.storageLimitBytes - c.usedBytes),
                    documentCount: c.documentCount,
                  }))
                }
                totalUsedBytes={overview.kpis.totalUsedBytes}
                totalCapacityBytes={overview.kpis.totalCapacityBytes}
                onSelectCustomer={openCustomerProfile}
                onCreateCustomer={() => setShowCreateModal(true)}
              />

              {/* Recent Activity, Uploads, Payments */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                  <h3 className="text-sm font-semibold text-[#0B192C] dark:text-slate-100 mb-3">
                    Recent Customer Activity
                  </h3>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {overview.recentActivity.slice(0, 6).map((act) => (
                      <div key={act.id} className="py-2.5 text-xs">
                        <div className="font-medium text-[#0B192C] dark:text-slate-100">
                          {act.action.replace(/_/g, ' ')}
                        </div>
                        <div className="text-slate-500 dark:text-slate-400 mt-0.5 flex items-center justify-between">
                          <span>{act.actorName}</span>
                          <span className="font-mono tabular-nums">{formatDate(act.createdAt)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                  <h3 className="text-sm font-semibold text-[#0B192C] dark:text-slate-100 mb-3">
                    Recent Uploads
                  </h3>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {overview.recentUploads.slice(0, 6).map((doc) => (
                      <div key={doc.id} className="py-2.5 text-xs">
                        <div className="font-medium text-[#0B192C] dark:text-slate-100 truncate">
                          {doc.name}
                        </div>
                        <div className="text-slate-500 dark:text-slate-400 mt-0.5 flex items-center justify-between gap-2">
                          <span className="truncate">{doc.officeName}</span>
                          <span className="font-mono tabular-nums shrink-0">
                            {doc.extension.toUpperCase()} · {formatBytes(doc.sizeBytes)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                  <h3 className="text-sm font-semibold text-[#0B192C] dark:text-slate-100 mb-3">
                    Recent Payments
                  </h3>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {overview.recentPayments.slice(0, 6).map((pay) => (
                      <div key={pay.id} className="py-2.5 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-medium text-[#0B192C] dark:text-slate-100 truncate">
                            {pay.officeName}
                          </span>
                          <span className="font-mono font-semibold tabular-nums text-[#0B192C] dark:text-slate-100">
                            {formatCurrency(pay.amountCents)}
                          </span>
                        </div>
                        <div className="text-slate-500 dark:text-slate-400 mt-0.5 flex items-center justify-between">
                          <span>
                            {pay.referenceNumber} · {pay.status}
                          </span>
                          <span className="font-mono tabular-nums">{formatDate(pay.paidAt)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'customers' && (
            <div className="space-y-4">
              <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={customerSearch}
                    onChange={(e) => setCustomerSearch(e.target.value)}
                    placeholder="Search office name, owner, email, or username..."
                    className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0B192C] dark:focus:border-[#C59B38]"
                  />
                </div>
                <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#0B1524] rounded-lg overflow-x-auto">
                  {(['all', 'active', 'overdue', 'suspended', 'blocked'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setCustomerStatusFilter(st)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize cursor-pointer whitespace-nowrap ${
                        customerStatusFilter === st
                          ? 'bg-white dark:bg-[#0F1C2E] text-[#0B192C] dark:text-slate-100 shadow-sm'
                          : 'text-slate-600 dark:text-slate-400 hover:text-[#0B192C] dark:hover:text-slate-200'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1524] text-xs font-semibold text-slate-600 dark:text-slate-300">
                        <th className="py-3 px-4">Nootaayo Office</th>
                        <th className="py-3 px-4">Owner & Contact</th>
                        <th className="py-3 px-4">Account Status</th>
                        <th className="py-3 px-4">Subscription</th>
                        <th className="py-3 px-4 text-right">Storage Usage</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                      {customers.map((c) => {
                        const pct =
                          c.storageLimitBytes > 0
                            ? Math.min(100, Math.round((c.usedBytes / c.storageLimitBytes) * 100))
                            : 0;
                        return (
                          <tr key={c.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                            <td className="py-3.5 px-4">
                              <button
                                type="button"
                                onClick={() => openCustomerProfile(c.id)}
                                className="font-semibold text-[#0B192C] dark:text-slate-100 hover:underline text-left cursor-pointer"
                              >
                                {c.officeName}
                              </button>
                              <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                                @{c.username}
                              </div>
                            </td>
                            <td className="py-3.5 px-4">
                              <div className="text-xs font-medium text-[#0B192C] dark:text-slate-100">
                                {c.ownerName}
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">
                                {c.email} · {c.phone}
                              </div>
                            </td>
                            <td className="py-3.5 px-4">
                              <AccountStatusLabel status={c.accountStatus} />
                            </td>
                            <td className="py-3.5 px-4 text-xs">
                              {c.subscription ? (
                                <div>
                                  <div className="font-medium text-[#0B192C] dark:text-slate-100">
                                    {c.subscription.planName} ·{' '}
                                    <span className="font-mono tabular-nums">
                                      {formatCurrency(c.subscription.priceCents)}
                                    </span>
                                  </div>
                                  <div className="text-slate-500 dark:text-slate-400 capitalize">
                                    {c.subscription.status} · Exp:{' '}
                                    <span className="font-mono tabular-nums">
                                      {formatDate(c.subscription.expirationDate)}
                                    </span>
                                  </div>
                                </div>
                              ) : (
                                <span className="text-slate-400 dark:text-slate-500">No plan</span>
                              )}
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              {(() => {
                                const remainingBytes = Math.max(0, c.storageLimitBytes - c.usedBytes);
                                const remainingPct =
                                  c.storageLimitBytes > 0
                                    ? Math.max(0, Math.min(100, (remainingBytes / c.storageLimitBytes) * 100))
                                    : 0;
                                return (
                                  <div className="min-w-[165px] ml-auto">
                                    <div className="text-xs font-mono font-semibold tabular-nums text-[#0B192C] dark:text-slate-100">
                                      {formatBytes(remainingBytes)} left{' '}
                                      <span className="font-normal text-slate-500 dark:text-slate-400">
                                        ({remainingPct.toFixed(0)}%)
                                      </span>
                                    </div>
                                    <div
                                      className="w-36 ml-auto mt-1 h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden"
                                      role="progressbar"
                                      aria-valuenow={Math.round(remainingPct)}
                                      aria-valuemin={0}
                                      aria-valuemax={100}
                                    >
                                      <div
                                        className={`h-full rounded-full ${
                                          remainingPct <= 10
                                            ? 'bg-red-600'
                                            : remainingPct <= 25
                                              ? 'bg-amber-500'
                                              : 'bg-emerald-600 dark:bg-emerald-500'
                                        }`}
                                        style={{ width: `${remainingPct}%` }}
                                      />
                                    </div>
                                    <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                      {formatBytes(c.usedBytes)} / {formatBytes(c.storageLimitBytes)} used ({pct}%)
                                    </div>
                                  </div>
                                );
                              })()}
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openCustomerProfile(c.id)}
                                  className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                >
                                  Profile
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditCustomer(c)}
                                  className="p-1.5 text-slate-600 dark:text-slate-300 hover:text-[#0B192C] dark:hover:text-white border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer"
                                  title="Edit customer"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openMenuAccessModal(c)}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border rounded-md cursor-pointer whitespace-nowrap ${
                                    (c.hiddenMenus?.length || 0) > 0
                                      ? 'border-amber-300 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-300'
                                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                                  }`}
                                  title="Show or hide customer menus"
                                >
                                  <SlidersHorizontal className="w-3.5 h-3.5" />
                                  <span>
                                    Menus
                                    {(c.hiddenMenus?.length || 0) > 0
                                      ? ` (${c.hiddenMenus!.length} off)`
                                      : ''}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    openUserPasswordModal({
                                      tenantId: c.id,
                                      label: c.officeName,
                                      email: c.email,
                                    })
                                  }
                                  className="p-1.5 text-slate-600 dark:text-slate-300 hover:text-[#0B192C] dark:hover:text-[#C59B38] border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer"
                                  title="Change user password"
                                >
                                  <KeyRound className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setShowPaymentModal(c.id)}
                                  className="px-2.5 py-1.5 text-xs font-medium bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] rounded-md hover:bg-[#132844] dark:hover:bg-[#d5aa44] cursor-pointer"
                                >
                                  Record Pay
                                </button>
                                {c.accountStatus === 'active' ? (
                                  <button
                                    type="button"
                                    onClick={() => handleToggleAccountStatus(c.id, 'suspended')}
                                    className="px-2.5 py-1.5 text-xs font-medium border border-amber-300 dark:border-amber-700/60 text-amber-800 dark:text-amber-300 rounded-md hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer"
                                  >
                                    Suspend
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleToggleAccountStatus(c.id, 'active')}
                                    className="px-2.5 py-1.5 text-xs font-medium border border-emerald-300 dark:border-emerald-700/60 text-emerald-800 dark:text-emerald-300 rounded-md hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer"
                                  >
                                    Reactivate
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDeleteTarget(c);
                                    setDeleteConfirmText('');
                                  }}
                                  className="p-1.5 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer"
                                  title="Delete account"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                      {customers.length === 0 && (
                        <tr>
                          <td
                            colSpan={6}
                            className="py-10 text-center text-sm text-slate-500 dark:text-slate-400"
                          >
                            No customer offices found matching your filter.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {tab === 'subscriptions' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {plans
                  .filter((p) => p.billingCycle === 'monthly')
                  .map((p) => (
                    <div
                      key={p.id}
                      className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5"
                    >
                      <div className="flex items-center justify-between">
                        <h3 className="text-base font-bold text-[#0B192C] dark:text-slate-100">
                          {p.name}
                        </h3>
                        <span className="text-lg font-bold font-mono tabular-nums text-[#C59B38]">
                          {formatCurrency(p.priceCents)}/mo
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        {p.description}
                      </p>
                      <div className="mt-3 text-xs font-mono text-slate-700 dark:text-slate-300">
                        Storage Allocation: {formatBytes(p.storageLimitBytes)}
                      </div>
                    </div>
                  ))}
              </div>

              <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[#0B192C] dark:text-slate-100">
                    Customer Subscriptions & Expiration Schedule
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1524] text-xs font-semibold text-slate-600 dark:text-slate-300">
                        <th className="py-3 px-4">Office</th>
                        <th className="py-3 px-4">Plan & Cycle</th>
                        <th className="py-3 px-4">Price</th>
                        <th className="py-3 px-4">Storage Limit</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4">Expires</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                      {subscriptions.map((s) => (
                        <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-4 font-medium text-[#0B192C] dark:text-slate-100">
                            {s.officeName}
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-300">
                            {s.planName} · <span className="capitalize">{s.billingCycle}</span>
                          </td>
                          <td className="py-3 px-4 text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {formatCurrency(s.priceCents)}
                          </td>
                          <td className="py-3 px-4 text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {formatBytes(s.storageLimitBytes)}
                          </td>
                          <td className="py-3 px-4">
                            <AccountStatusLabel status={s.status} />
                          </td>
                          <td className="py-3 px-4 text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {formatDate(s.expirationDate)}
                          </td>
                          <td className="py-3 px-4 text-right space-x-2">
                            <button
                              type="button"
                              onClick={() => setShowSubModal(s.tenantId)}
                              className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              Renew / Custom
                            </button>
                            <button
                              type="button"
                              onClick={() => setShowReminderModal(s.tenantId)}
                              className="px-2.5 py-1.5 text-xs font-medium border border-amber-300 dark:border-amber-700/60 text-amber-800 dark:text-amber-300 rounded-md hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer"
                            >
                              Send Reminder
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {tab === 'payments' && (
            <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-[#0B192C] dark:text-slate-100">
                    Payment Records & Manual Confirmation
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Confirming a payment automatically reactivates the customer and restores uploads.
                  </p>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1524] text-xs font-semibold text-slate-600 dark:text-slate-300">
                      <th className="py-3 px-4">Office</th>
                      <th className="py-3 px-4">Reference</th>
                      <th className="py-3 px-4">Method</th>
                      <th className="py-3 px-4">Amount</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                    {payments.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 font-medium text-[#0B192C] dark:text-slate-100">
                          {p.officeName}
                        </td>
                        <td className="py-3 px-4 text-xs font-mono text-slate-700 dark:text-slate-300">
                          {p.referenceNumber}
                        </td>
                        <td className="py-3 px-4 text-xs uppercase text-slate-700 dark:text-slate-300">
                          {p.paymentMethod.replace('_', ' ')}
                        </td>
                        <td className="py-3 px-4 text-xs font-mono font-semibold tabular-nums text-[#0B192C] dark:text-slate-100">
                          {formatCurrency(p.amountCents, p.currency)}
                        </td>
                        <td className="py-3 px-4">
                          <AccountStatusLabel
                            status={p.status === 'confirmed' ? 'active' : p.status}
                          />
                        </td>
                        <td className="py-3 px-4 text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {formatDate(p.paidAt)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {p.status !== 'confirmed' ? (
                            <button
                              type="button"
                              onClick={() => handleConfirmExistingPayment(p.id)}
                              className="px-3 py-1.5 text-xs font-semibold bg-emerald-700 text-white rounded-md hover:bg-emerald-800 cursor-pointer"
                            >
                              Confirm & Reactivate
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400 dark:text-slate-500">
                              Verified
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'audit' && (
            <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                <h3 className="text-sm font-semibold text-[#0B192C] dark:text-slate-100">
                  Platform Security & Audit Trail
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1524] text-xs font-semibold text-slate-600 dark:text-slate-300">
                      <th className="py-3 px-4">Timestamp</th>
                      <th className="py-3 px-4">Actor</th>
                      <th className="py-3 px-4">Action</th>
                      <th className="py-3 px-4">Office Scope</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {auditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {formatDateTime(log.createdAt)}
                        </td>
                        <td className="py-3 px-4 font-medium text-[#0B192C] dark:text-slate-100">
                          {log.actorName} ({log.actorRole})
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-300">
                          {log.action}
                        </td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                          {log.officeName || 'Platform Global'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'settings' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
              <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
                <div>
                  <h3 className="text-base font-bold text-[#0B192C] dark:text-slate-100">
                    Super Admin Security
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Update your direct console password for {session.profile.email}.
                  </p>
                </div>
                <form onSubmit={handleAdminPasswordChange} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                      Current Password (if already set)
                    </label>
                    <div className="relative">
                      <input
                        type={pwdForm.showCurrent ? 'text' : 'password'}
                        value={pwdForm.currentPassword}
                        onChange={(e) => setPwdForm({ ...pwdForm, currentPassword: e.target.value })}
                        className="w-full px-3 py-2 pr-9 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0B192C] dark:focus:border-[#C59B38]"
                      />
                      <button
                        type="button"
                        onClick={() => setPwdForm((p) => ({ ...p, showCurrent: !p.showCurrent }))}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                        aria-label="Toggle current password visibility"
                      >
                        {pwdForm.showCurrent ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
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
                        className="w-full px-3 py-2 pr-9 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0B192C] dark:focus:border-[#C59B38]"
                      />
                      <button
                        type="button"
                        onClick={() => setPwdForm((p) => ({ ...p, showNew: !p.showNew }))}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                        aria-label="Toggle new password visibility"
                      >
                        {pwdForm.showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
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
                        className="w-full px-3 py-2 pr-9 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0B192C] dark:focus:border-[#C59B38]"
                      />
                      <button
                        type="button"
                        onClick={() => setPwdForm((p) => ({ ...p, showConfirm: !p.showConfirm }))}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                        aria-label="Toggle confirm password visibility"
                      >
                        {pwdForm.showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={pwdForm.saving}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] hover:bg-[#132844] dark:hover:bg-[#d5aa44] text-xs font-semibold rounded-lg disabled:opacity-50 cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>{pwdForm.saving ? 'Updating...' : 'Update Super Admin Password'}</span>
                  </button>
                </form>
              </div>

              <SessionTimeoutSettings
                currentTimeoutSeconds={session.profile.sessionTimeoutSeconds}
                onUpdated={onRefreshSession}
                onNotify={notify}
              />

              <div className="lg:col-span-2 bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h3 className="text-base font-bold text-[#0B192C] dark:text-slate-100">
                    Appearance Theme
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Switch between light and dark mode for your Super Admin console. Saved automatically in this browser.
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
            </div>
          )}
        </main>
      </div>

      {/* Customer Profile Drawer */}
      {selectedCustomerId && customerDetail && (
        <div className="fixed inset-0 z-50 bg-black/40 dark:bg-black/65 flex justify-end">
          <div className="w-full max-w-2xl bg-white dark:bg-[#0F1C2E] h-full overflow-y-auto shadow-2xl border-l border-slate-200 dark:border-slate-800 flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between sticky top-0 bg-white dark:bg-[#0F1C2E] z-10">
              <div>
                <h2 className="text-lg font-bold text-[#0B192C] dark:text-slate-100">
                  {customerDetail.customer.officeName}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {customerDetail.customer.ownerName} · {customerDetail.customer.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedCustomerId(null);
                  setCustomerDetail(null);
                }}
                className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-6">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3.5 border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#0B1524] rounded-lg">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Status</div>
                  <div className="mt-1">
                    <AccountStatusLabel status={customerDetail.customer.accountStatus} />
                  </div>
                </div>
                <div className="p-3.5 border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#0B1524] rounded-lg">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Storage Used</div>
                  <div className="mt-1 text-sm font-mono font-semibold tabular-nums text-[#0B192C] dark:text-slate-100">
                    {formatBytes(customerDetail.storageUsage.usedBytes)}
                  </div>
                </div>
                <div className="p-3.5 border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#0B1524] rounded-lg">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Storage Limit</div>
                  <div className="mt-1 text-sm font-mono font-semibold tabular-nums text-[#0B192C] dark:text-slate-100">
                    {formatBytes(customerDetail.customer.storageLimitBytes)}
                  </div>
                </div>
                <div className="p-3.5 border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#0B1524] rounded-lg">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Documents</div>
                  <div className="mt-1 text-sm font-mono font-semibold tabular-nums text-[#0B192C] dark:text-slate-100">
                    {customerDetail.documents.length}
                  </div>
                </div>
              </div>

              {/* Account Controls */}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setShowPaymentModal(customerDetail.customer.id)}
                  className="px-3 py-2 text-xs font-semibold bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] hover:bg-[#132844] dark:hover:bg-[#d5aa44] rounded-lg cursor-pointer"
                >
                  Record / Confirm Payment
                </button>
                <button
                  type="button"
                  onClick={() => setShowSubModal(customerDetail.customer.id)}
                  className="px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Edit Plan & Storage Limit
                </button>
                <button
                  type="button"
                  onClick={() =>
                    openUserPasswordModal({
                      profileId: customerDetail.ownerProfile?.id,
                      tenantId: customerDetail.customer.id,
                      label: customerDetail.ownerProfile?.fullName || customerDetail.customer.officeName,
                      email: customerDetail.ownerProfile?.email || customerDetail.customer.email,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5 text-[#C59B38]" />
                  <span>Change Password</span>
                </button>
                <button
                  type="button"
                  onClick={() => openMenuAccessModal(customerDetail.customer)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#C59B38]" />
                  <span>
                    Manage Menus
                    {(customerDetail.customer.hiddenMenus?.length || 0) > 0
                      ? ` (${customerDetail.customer.hiddenMenus!.length} hidden)`
                      : ''}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowReminderModal(customerDetail.customer.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-amber-300 dark:border-amber-700/60 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-lg cursor-pointer"
                >
                  <Bell className="w-3.5 h-3.5" />
                  <span>Send Reminder</span>
                </button>
                {customerDetail.customer.accountStatus !== 'active' ? (
                  <button
                    type="button"
                    onClick={() => handleToggleAccountStatus(customerDetail.customer.id, 'active')}
                    className="px-3 py-2 text-xs font-medium bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg cursor-pointer"
                  >
                    Reactivate Account
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleToggleAccountStatus(customerDetail.customer.id, 'blocked')}
                    className="px-3 py-2 text-xs font-medium border border-red-300 dark:border-red-800/60 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg cursor-pointer"
                  >
                    Block Account
                  </button>
                )}
              </div>

              {/* Invitation / Credential Link */}
              {customerDetail.ownerProfile && (
                <div className="p-4 border border-slate-200 dark:border-slate-800 rounded-lg bg-slate-50 dark:bg-[#0B1524] space-y-2">
                  <div className="text-xs font-semibold text-[#0B192C] dark:text-slate-100">
                    Office Login & Invitation
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-400">
                    Username: <span className="font-mono">{customerDetail.ownerProfile.username}</span>{' '}
                    · Email: <span className="font-mono">{customerDetail.ownerProfile.email}</span>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        openUserPasswordModal({
                          profileId: customerDetail.ownerProfile!.id,
                          tenantId: customerDetail.customer.id,
                          label: customerDetail.ownerProfile!.fullName,
                          email: customerDetail.ownerProfile!.email,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] hover:bg-[#132844] dark:hover:bg-[#d5aa44] rounded-md cursor-pointer"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>Set / Change Owner Password</span>
                    </button>
                    {customerDetail.ownerProfile.inviteToken && (
                      <button
                        type="button"
                        onClick={() => {
                          const url = `${window.location.origin}/?invite=${customerDetail.ownerProfile!.inviteToken}`;
                          navigator.clipboard.writeText(url);
                          notify('success', 'Invitation URL copied to clipboard.');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-[#0F1C2E] border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy Invite Link</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await apiFetch<{ inviteToken: string }>(
                          `/api/admin/customers/${customerDetail.customer.id}/invite`,
                          { method: 'POST', body: JSON.stringify({}) },
                        );
                        navigator.clipboard.writeText(
                          `${window.location.origin}/?invite=${res.inviteToken}`,
                        );
                        notify('success', 'Fresh invite link generated & copied.');
                        await openCustomerProfile(customerDetail.customer.id);
                      }}
                      className="px-3 py-1.5 text-xs font-medium bg-white dark:bg-[#0F1C2E] border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md cursor-pointer"
                    >
                      Generate New Invite Link
                    </button>
                  </div>
                </div>
              )}

              {/* Office Users & Passwords */}
              {customerDetail.users && customerDetail.users.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold text-[#0B192C] dark:text-slate-100 mb-2">
                    Office Users ({customerDetail.users.length})
                  </h3>
                  <div className="border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800">
                    {customerDetail.users.map((u) => (
                      <div
                        key={u.id}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-[#0B192C] dark:text-slate-100 truncate">
                              {u.fullName}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-mono text-slate-600 dark:text-slate-300">
                              {u.role}
                            </span>
                          </div>
                          <div className="text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                            {u.email}
                            {u.username ? ` · @${u.username}` : ''} ·{' '}
                            {u.hasPassword ? 'Password active' : 'No password set'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            openUserPasswordModal({
                              profileId: u.id,
                              tenantId: customerDetail.customer.id,
                              label: u.fullName,
                              email: u.email,
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md shrink-0 cursor-pointer"
                        >
                          <KeyRound className="w-3 h-3 text-[#C59B38]" />
                          <span>Change Password</span>
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Individual Tenant Storage Consumption Trends Widget */}
              <StorageTrendWidget
                tenantId={customerDetail.customer.id}
                title={`${customerDetail.customer.officeName} - Storage Consumption Trends`}
                subtitle="Visualizing document storage consumption, ingestion rate, and quota headroom over time"
              />

              {/* Uploaded Documents */}
              <div>
                <h3 className="text-sm font-semibold text-[#0B192C] dark:text-slate-100 mb-2">
                  Uploaded Office Documents ({customerDetail.documents.length})
                </h3>
                <div className="border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800">
                  {customerDetail.documents.map((d) => (
                    <div
                      key={d.id}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-[#0B192C] dark:text-slate-100 truncate">
                          {d.name}
                        </div>
                        <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                          {d.categoryName || 'General'} · {d.extension.toUpperCase()} ·{' '}
                          <span className="font-mono tabular-nums">{formatBytes(d.sizeBytes)}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <DocumentStatusLabel status={d.status} />
                        <a
                          href={d.downloadUrl}
                          className="p-1.5 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
                          title="Download original file"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </div>
                  ))}
                  {customerDetail.documents.length === 0 && (
                    <div className="p-4 text-xs text-slate-500 dark:text-slate-400 text-center">
                      No documents uploaded by this office yet.
                    </div>
                  )}
                </div>
              </div>

              {/* Payment History */}
              <div>
                <h3 className="text-sm font-semibold text-[#0B192C] dark:text-slate-100 mb-2">
                  Payment History
                </h3>
                <div className="border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800">
                  {customerDetail.payments.map((p) => (
                    <div
                      key={p.id}
                      className="px-3.5 py-2.5 flex items-center justify-between text-xs"
                    >
                      <div className="text-slate-700 dark:text-slate-300">
                        <span className="font-mono font-medium">{p.referenceNumber}</span> ·{' '}
                        <span className="uppercase text-slate-500 dark:text-slate-400">
                          {p.paymentMethod}
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono font-semibold tabular-nums text-[#0B192C] dark:text-slate-100">
                          {formatCurrency(p.amountCents)}
                        </span>
                        <span className="capitalize text-slate-600 dark:text-slate-300">
                          {p.status}
                        </span>
                        <span className="font-mono text-slate-400 dark:text-slate-500">
                          {formatDate(p.paidAt)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create Customer Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/45 dark:bg-black/70 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#0F1C2E] rounded-xl border border-slate-200 dark:border-slate-800 w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-lg font-bold text-[#0B192C] dark:text-slate-100">
                Create Customer Office Account
              </h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateCustomer} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                    Office Name
                  </label>
                  <input
                    type="text"
                    required
                    value={newForm.officeName}
                    onChange={(e) => setNewForm({ ...newForm, officeName: e.target.value })}
                    placeholder="Nootaayo Wadajir Office"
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
                    value={newForm.ownerName}
                    onChange={(e) => setNewForm({ ...newForm, ownerName: e.target.value })}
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
                    value={newForm.email}
                    onChange={(e) => setNewForm({ ...newForm, email: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                    Phone Number
                  </label>
                  <input
                    type="text"
                    required
                    value={newForm.phone}
                    onChange={(e) => setNewForm({ ...newForm, phone: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                    Username
                  </label>
                  <input
                    type="text"
                    required
                    value={newForm.username}
                    onChange={(e) => setNewForm({ ...newForm, username: e.target.value })}
                    placeholder="wadajir_office"
                    className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  {newForm.username &&
                    newForm.username.trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '') !==
                      newForm.username && (
                      <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
                        Login username saved as:{' '}
                        <span className="font-mono font-semibold">
                          {newForm.username.trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '')}
                        </span>
                      </p>
                    )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                    Office Address
                  </label>
                  <input
                    type="text"
                    value={newForm.officeAddress}
                    onChange={(e) => setNewForm({ ...newForm, officeAddress: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                    Plan Preset
                  </label>
                  <select
                    value={newForm.planId}
                    onChange={(e) => {
                      const p = plans.find((x) => String(x.id) === e.target.value);
                      setNewForm({
                        ...newForm,
                        planId: e.target.value,
                        billingCycle: p?.billingCycle || newForm.billingCycle,
                        customPriceUsd: p ? String(p.priceCents / 100) : newForm.customPriceUsd,
                        storageLimitGb: p
                          ? String(p.storageLimitBytes / (1024 * 1024 * 1024))
                          : newForm.storageLimitGb,
                      });
                    }}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="">Custom Plan</option>
                    {plans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({formatCurrency(p.priceCents)})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                    Price (USD)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={newForm.customPriceUsd}
                    onChange={(e) => setNewForm({ ...newForm, customPriceUsd: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                    Storage Limit (GB)
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={newForm.storageLimitGb}
                    onChange={(e) => setNewForm({ ...newForm, storageLimitGb: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                    Initial Password (optional — leave blank to send invite link)
                  </label>
                  <input
                    type="password"
                    minLength={8}
                    value={newForm.initialPassword}
                    onChange={(e) => setNewForm({ ...newForm, initialPassword: e.target.value })}
                    placeholder="Min 8 chars or leave empty"
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div className="flex items-end pb-2">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newForm.markInitialPaymentConfirmed}
                      onChange={(e) =>
                        setNewForm({ ...newForm, markInitialPaymentConfirmed: e.target.checked })
                      }
                      className="rounded border-slate-300 dark:border-slate-600"
                    />
                    <span>Confirm initial payment immediately</span>
                  </label>
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-semibold bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] rounded-lg hover:bg-[#132844] dark:hover:bg-[#d5aa44] cursor-pointer"
                >
                  Create Customer Office
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Customer Modal */}
      {showEditModal && (
        <div className="fixed inset-0 z-50 bg-black/45 dark:bg-black/70 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#0F1C2E] rounded-xl border border-slate-200 dark:border-slate-800 w-full max-w-lg p-6">
            <h2 className="text-lg font-bold text-[#0B192C] dark:text-slate-100 mb-4">
              Edit Office Details & Storage Limit
            </h2>
            <form onSubmit={handleSaveEditCustomer} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                  Office Name
                </label>
                <input
                  type="text"
                  required
                  value={editForm.officeName}
                  onChange={(e) => setEditForm({ ...editForm, officeName: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                    Owner
                  </label>
                  <input
                    type="text"
                    required
                    value={editForm.ownerName}
                    onChange={(e) => setEditForm({ ...editForm, ownerName: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                    Phone
                  </label>
                  <input
                    type="text"
                    required
                    value={editForm.phone}
                    onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                  Storage Allocation (GB)
                </label>
                <input
                  type="number"
                  min="1"
                  step="0.5"
                  required
                  value={editForm.storageLimitGb}
                  onChange={(e) => setEditForm({ ...editForm, storageLimitGb: e.target.value })}
                  className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editForm.allowDownloadWhenBlocked}
                  onChange={(e) =>
                    setEditForm({ ...editForm, allowDownloadWhenBlocked: e.target.checked })
                  }
                />
                <span>Allow downloading existing preserved documents when unpaid/suspended</span>
              </label>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowEditModal(null)}
                  className="px-4 py-2 text-xs border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] hover:bg-[#132844] dark:hover:bg-[#d5aa44] rounded-lg cursor-pointer"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Record Payment Modal */}
      {showPaymentModal && (
        <div className="fixed inset-0 z-50 bg-black/45 dark:bg-black/70 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#0F1C2E] rounded-xl border border-slate-200 dark:border-slate-800 w-full max-w-md p-6">
            <h2 className="text-lg font-bold text-[#0B192C] dark:text-slate-100 mb-1">
              Record & Confirm Payment
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
              Confirmed payments automatically reactivate the office and restore upload permissions.
            </p>
            <form onSubmit={handleRecordPayment} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                    Amount (USD)
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={payForm.amountUsd}
                    onChange={(e) => setPayForm({ ...payForm, amountUsd: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                    Method
                  </label>
                  <select
                    value={payForm.paymentMethod}
                    onChange={(e) => setPayForm({ ...payForm, paymentMethod: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="manual_bank">Bank Transfer</option>
                    <option value="evc_plus">EVC Plus</option>
                    <option value="zaad">Zaad</option>
                    <option value="edahab">eDahab</option>
                    <option value="card_future">Card / Gateway</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                    Status
                  </label>
                  <select
                    value={payForm.status}
                    onChange={(e) => setPayForm({ ...payForm, status: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="confirmed">Confirmed (Reactivate)</option>
                    <option value="pending">Pending</option>
                    <option value="overdue">Overdue (Restrict Uploads)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                    Extend Days
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={payForm.extendDays}
                    onChange={(e) => setPayForm({ ...payForm, extendDays: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                  Reference Number
                </label>
                <input
                  type="text"
                  value={payForm.referenceNumber}
                  onChange={(e) => setPayForm({ ...payForm, referenceNumber: e.target.value })}
                  placeholder="Auto-generated if left blank"
                  className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                  Notes
                </label>
                <input
                  type="text"
                  value={payForm.notes}
                  onChange={(e) => setPayForm({ ...payForm, notes: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowPaymentModal(null)}
                  className="px-4 py-2 text-xs border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] hover:bg-[#132844] dark:hover:bg-[#d5aa44] rounded-lg cursor-pointer"
                >
                  Save Payment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Custom Subscription Modal */}
      {showSubModal && (
        <div className="fixed inset-0 z-50 bg-black/45 dark:bg-black/70 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#0F1C2E] rounded-xl border border-slate-200 dark:border-slate-800 w-full max-w-md p-6">
            <h2 className="text-lg font-bold text-[#0B192C] dark:text-slate-100 mb-4">
              Update Subscription & Storage Quota
            </h2>
            <form onSubmit={handleSaveSubscription} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                  Plan Name
                </label>
                <input
                  type="text"
                  required
                  value={subForm.planName}
                  onChange={(e) => setSubForm({ ...subForm, planName: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                    Cycle
                  </label>
                  <select
                    value={subForm.billingCycle}
                    onChange={(e) => setSubForm({ ...subForm, billingCycle: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="monthly">Monthly</option>
                    <option value="yearly">Yearly</option>
                    <option value="custom">Custom</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                    Price (USD)
                  </label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={subForm.priceUsd}
                    onChange={(e) => setSubForm({ ...subForm, priceUsd: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                    Storage Limit (GB)
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={subForm.storageLimitGb}
                    onChange={(e) => setSubForm({ ...subForm, storageLimitGb: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                    Status
                  </label>
                  <select
                    value={subForm.status}
                    onChange={(e) => setSubForm({ ...subForm, status: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="active">Active</option>
                    <option value="overdue">Overdue</option>
                    <option value="expired">Expired</option>
                    <option value="suspended">Suspended</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowSubModal(null)}
                  className="px-4 py-2 text-xs border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] hover:bg-[#132844] dark:hover:bg-[#d5aa44] rounded-lg cursor-pointer"
                >
                  Apply Subscription
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reminder Modal */}
      {showReminderModal && (
        <div className="fixed inset-0 z-50 bg-black/45 dark:bg-black/70 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#0F1C2E] rounded-xl border border-slate-200 dark:border-slate-800 w-full max-w-md p-6">
            <h2 className="text-lg font-bold text-[#0B192C] dark:text-slate-100 mb-4">
              Send Payment / Expiration Notification
            </h2>
            <form onSubmit={handleSendReminder} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                  Type
                </label>
                <select
                  value={reminderForm.type}
                  onChange={(e) => setReminderForm({ ...reminderForm, type: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  <option value="payment_reminder">Payment Reminder</option>
                  <option value="expiration_warning">Expiration Notification</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                  Title
                </label>
                <input
                  type="text"
                  required
                  value={reminderForm.title}
                  onChange={(e) => setReminderForm({ ...reminderForm, title: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                  Message
                </label>
                <textarea
                  rows={3}
                  required
                  value={reminderForm.message}
                  onChange={(e) => setReminderForm({ ...reminderForm, message: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowReminderModal(null)}
                  className="px-4 py-2 text-xs border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] hover:bg-[#132844] dark:hover:bg-[#d5aa44] rounded-lg cursor-pointer"
                >
                  Send Notification
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Safe Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 dark:bg-black/75 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#0F1C2E] rounded-xl border border-red-200 dark:border-red-800/60 w-full max-w-md p-6 space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-base font-bold text-red-900 dark:text-red-300">
                  Permanently Delete Customer Account?
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                  This removes all database records and private archive files for{' '}
                  <strong>{deleteTarget.officeName}</strong>. Unpaid subscriptions should normally be
                  suspended instead of deleted.
                </p>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                Type <span className="font-mono font-semibold">{deleteTarget.officeName}</span> to
                confirm
              </label>
              <input
                type="text"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-xs border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleteConfirmText.trim() !== deleteTarget.officeName}
                onClick={handleConfirmDelete}
                className="px-4 py-2 text-xs font-semibold bg-red-600 hover:bg-red-700 text-white rounded-lg disabled:opacity-40 cursor-pointer"
              >
                Delete Permanently
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Set / Change User Password Modal */}
      {passwordTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 dark:bg-black/75 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#0F1C2E] rounded-xl border border-slate-200 dark:border-slate-800 w-full max-w-md p-6">
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <h2 className="text-base font-bold text-[#0B192C] dark:text-slate-100">
                  Set / Change User Password
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {passwordTarget.label} · <span className="font-mono">{passwordTarget.email}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPasswordTarget(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAdminChangeTargetPassword} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                  New Password (min. 8 characters)
                </label>
                <div className="relative">
                  <input
                    type={targetPwdForm.showNew ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoFocus
                    value={targetPwdForm.newPassword}
                    onChange={(e) =>
                      setTargetPwdForm((p) => ({ ...p, newPassword: e.target.value }))
                    }
                    className="w-full px-3 py-2 pr-9 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0B192C] dark:focus:border-[#C59B38]"
                  />
                  <button
                    type="button"
                    onClick={() => setTargetPwdForm((p) => ({ ...p, showNew: !p.showNew }))}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {targetPwdForm.showNew ? (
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
                    type={targetPwdForm.showConfirm ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={targetPwdForm.confirmPassword}
                    onChange={(e) =>
                      setTargetPwdForm((p) => ({ ...p, confirmPassword: e.target.value }))
                    }
                    className="w-full px-3 py-2 pr-9 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0B192C] dark:focus:border-[#C59B38]"
                  />
                  <button
                    type="button"
                    onClick={() => setTargetPwdForm((p) => ({ ...p, showConfirm: !p.showConfirm }))}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {targetPwdForm.showConfirm ? (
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
                  onClick={() => setPasswordTarget(null)}
                  className="px-4 py-2 text-xs border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={targetPwdForm.saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] hover:bg-[#132844] dark:hover:bg-[#d5aa44] rounded-lg disabled:opacity-50 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>{targetPwdForm.saving ? 'Saving...' : 'Save Password'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Customer Menu Visibility Modal */}
      {menuTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 dark:bg-black/75 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#0F1C2E] rounded-xl border border-slate-200 dark:border-slate-800 w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-[#0B192C] dark:text-slate-100">
                  Customer Menu Visibility
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
                  {menuTarget.officeName} · {menuTarget.ownerName} ·{' '}
                  <span className="font-mono">@{menuTarget.username}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMenuTarget(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCustomerMenus} className="flex flex-col flex-1 min-h-0">
              <div className="px-6 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1524] flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  {ALL_CUSTOMER_MENU_IDS.length - menuDraftHidden.length} visible ·{' '}
                  {menuDraftHidden.length} hidden
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMenuDraftHidden([...ALL_CUSTOMER_MENU_IDS])}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-red-300 dark:border-red-800/60 text-red-700 dark:text-red-300 bg-white dark:bg-[#0F1C2E] hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    <EyeOff className="w-3.5 h-3.5" />
                    <span>Hide All</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMenuDraftHidden([])}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-emerald-300 dark:border-emerald-700/60 text-emerald-800 dark:text-emerald-300 bg-white dark:bg-[#0F1C2E] hover:bg-emerald-50 dark:hover:bg-emerald-950/40 rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Show All</span>
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {CUSTOMER_MENUS.map((menu) => {
                  const isHidden = menuDraftHidden.includes(menu.id);
                  const isVisible = !isHidden;
                  return (
                    <div
                      key={menu.id}
                      className="px-6 py-3 flex items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-[#0B192C] dark:text-slate-100">
                          {menu.label}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {menu.description}
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={isVisible}
                        onClick={() => toggleMenuVisibilityDraft(menu.id)}
                        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer shrink-0 whitespace-nowrap ${
                          isVisible
                            ? 'border-emerald-300 dark:border-emerald-700/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                            : 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-[#0B1524] text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {isVisible ? (
                          <>
                            <Eye className="w-3.5 h-3.5" />
                            <span>Shown</span>
                          </>
                        ) : (
                          <>
                            <EyeOff className="w-3.5 h-3.5" />
                            <span>Hidden</span>
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1C2E] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setMenuTarget(null)}
                  className="px-4 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingMenus}
                  className="px-5 py-2 text-xs font-semibold bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] hover:bg-[#132844] dark:hover:bg-[#d5aa44] rounded-lg disabled:opacity-50 cursor-pointer"
                >
                  {savingMenus ? 'Saving...' : 'Save Menu Visibility'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
