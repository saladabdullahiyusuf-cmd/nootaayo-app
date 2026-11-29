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
  FileText,
  HardDrive,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatBytes, formatCurrency, formatDate, formatDateTime } from '../lib/format';
import type { AuthSessionData, PaymentRecord, Subscription, Tenant } from '../types/nootaayo';
import { AnalyticsCharts, type MonthlyMetricPoint } from './AnalyticsCharts';
import { AccountStatusLabel, DocumentStatusLabel } from './StatusBadge';
import { formatTimeoutLabel, SessionTimeoutSettings } from './SessionTimeoutSettings';
import { StorageTrendWidget } from './StorageTrendWidget';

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

interface CustomerProfileDetail {
  customer: Tenant;
  ownerProfile: {
    id: number;
    email: string;
    username: string | null;
    fullName: string;
    phone: string;
    inviteToken: string | null;
    lastLoginAt: string | null;
  } | null;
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
  const [pwdForm, setPwdForm] = useState({ currentPassword: '', newPassword: '' });
  async function handleAdminPasswordChange(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify(pwdForm),
      });
      setPwdForm({ currentPassword: '', newPassword: '' });
      notify('success', 'Super Admin password updated.');
      await onRefreshSession();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to update password.');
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
    <div className="min-h-screen flex bg-[#F4F6F9] text-[#0B192C]">
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-[#0B192C] text-white flex flex-col transition-transform lg:static lg:translate-x-0 ${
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
        <header className="h-16 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-6 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 text-slate-700 cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <h1 className="text-lg font-bold text-[#0B192C] truncate">
              {navItems.find((n) => n.id === tab)?.label}
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setTab('settings')}
              title="Configure session timeout"
              className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border rounded-lg cursor-pointer whitespace-nowrap ${
                remainingSeconds !== null && remainingSeconds !== undefined && remainingSeconds <= 30
                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-50'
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
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-lg hover:bg-[#132844] cursor-pointer whitespace-nowrap"
            >
              <UserPlus className="w-3.5 h-3.5 text-[#C59B38]" />
              <span>New Customer Office</span>
            </button>
          </div>
        </header>

        {toast && (
          <div className="px-6 pt-4">
            <div
              className={`px-4 py-3 rounded-lg border text-xs font-medium flex items-center justify-between ${
                toast.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-800'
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
                <div key={i} className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
              ))}
            </div>
          ) : null}

          {tab === 'overview' && overview && (
            <div className="space-y-6">
              {/* 10 Platform KPIs */}
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-xs text-slate-500">Total Customers</div>
                  <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[#0B192C]">
                    {overview.kpis.totalCustomers}
                  </div>
                  <div className="mt-1 text-xs text-emerald-700 tabular-nums">
                    {overview.kpis.activeCustomers} active
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-xs text-slate-500">Suspended / Blocked</div>
                  <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[#0B192C]">
                    {overview.kpis.suspendedCustomers + overview.kpis.blockedCustomers}
                  </div>
                  <div className="mt-1 text-xs text-amber-700 tabular-nums">
                    {overview.kpis.suspendedCustomers} suspended · {overview.kpis.blockedCustomers}{' '}
                    blocked
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-xs text-slate-500">Expired & Overdue</div>
                  <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-red-700">
                    {overview.kpis.overduePayments}
                  </div>
                  <div className="mt-1 text-xs text-slate-500 tabular-nums">
                    {overview.kpis.expiredSubscriptions} expired plans
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-xs text-slate-500">Monthly Revenue</div>
                  <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[#0B192C]">
                    {formatCurrency(overview.kpis.monthlyRevenueCents)}
                  </div>
                  <div className="mt-1 text-xs text-slate-500 tabular-nums">
                    Yearly: {formatCurrency(overview.kpis.yearlyRevenueCents)}
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-xs text-slate-500">Total Cloud Storage</div>
                  <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[#0B192C]">
                    {formatBytes(overview.kpis.totalUsedBytes)}
                  </div>
                  <div className="mt-1 text-xs text-slate-500 tabular-nums">
                    of {formatBytes(overview.kpis.totalCapacityBytes)} · {overview.kpis.totalDocuments}{' '}
                    docs
                  </div>
                </div>
              </div>

              {/* Real-time User Growth & Monthly Revenue Tracking Charts */}
              <AnalyticsCharts series={overview.analytics.series} />

              {/* Recent Activity, Uploads, Payments */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <h3 className="text-sm font-semibold text-[#0B192C] mb-3">
                    Recent Customer Activity
                  </h3>
                  <div className="divide-y divide-slate-100">
                    {overview.recentActivity.slice(0, 6).map((act) => (
                      <div key={act.id} className="py-2.5 text-xs">
                        <div className="font-medium text-[#0B192C]">{act.action.replace(/_/g, ' ')}</div>
                        <div className="text-slate-500 mt-0.5 flex items-center justify-between">
                          <span>{act.actorName}</span>
                          <span className="font-mono tabular-nums">{formatDate(act.createdAt)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <h3 className="text-sm font-semibold text-[#0B192C] mb-3">Recent Uploads</h3>
                  <div className="divide-y divide-slate-100">
                    {overview.recentUploads.slice(0, 6).map((doc) => (
                      <div key={doc.id} className="py-2.5 text-xs">
                        <div className="font-medium text-[#0B192C] truncate">{doc.name}</div>
                        <div className="text-slate-500 mt-0.5 flex items-center justify-between gap-2">
                          <span className="truncate">{doc.officeName}</span>
                          <span className="font-mono tabular-nums shrink-0">
                            {doc.extension.toUpperCase()} · {formatBytes(doc.sizeBytes)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <h3 className="text-sm font-semibold text-[#0B192C] mb-3">Recent Payments</h3>
                  <div className="divide-y divide-slate-100">
                    {overview.recentPayments.slice(0, 6).map((pay) => (
                      <div key={pay.id} className="py-2.5 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-medium text-[#0B192C] truncate">
                            {pay.officeName}
                          </span>
                          <span className="font-mono font-semibold tabular-nums text-[#0B192C]">
                            {formatCurrency(pay.amountCents)}
                          </span>
                        </div>
                        <div className="text-slate-500 mt-0.5 flex items-center justify-between">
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
              <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={customerSearch}
                    onChange={(e) => setCustomerSearch(e.target.value)}
                    placeholder="Search office name, owner, email, or username..."
                    className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#0B192C]"
                  />
                </div>
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
                  {(['all', 'active', 'overdue', 'suspended', 'blocked'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setCustomerStatusFilter(st)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize cursor-pointer whitespace-nowrap ${
                        customerStatusFilter === st
                          ? 'bg-white text-[#0B192C] shadow-sm'
                          : 'text-slate-600 hover:text-[#0B192C]'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4">Nootaayo Office</th>
                        <th className="py-3 px-4">Owner & Contact</th>
                        <th className="py-3 px-4">Account Status</th>
                        <th className="py-3 px-4">Subscription</th>
                        <th className="py-3 px-4 text-right">Storage Usage</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {customers.map((c) => {
                        const pct =
                          c.storageLimitBytes > 0
                            ? Math.min(100, Math.round((c.usedBytes / c.storageLimitBytes) * 100))
                            : 0;
                        return (
                          <tr key={c.id} className="hover:bg-slate-50/80">
                            <td className="py-3.5 px-4">
                              <button
                                type="button"
                                onClick={() => openCustomerProfile(c.id)}
                                className="font-semibold text-[#0B192C] hover:underline text-left cursor-pointer"
                              >
                                {c.officeName}
                              </button>
                              <div className="text-xs text-slate-500 font-mono">@{c.username}</div>
                            </td>
                            <td className="py-3.5 px-4">
                              <div className="text-xs font-medium text-[#0B192C]">{c.ownerName}</div>
                              <div className="text-xs text-slate-500">
                                {c.email} · {c.phone}
                              </div>
                            </td>
                            <td className="py-3.5 px-4">
                              <AccountStatusLabel status={c.accountStatus} />
                            </td>
                            <td className="py-3.5 px-4 text-xs">
                              {c.subscription ? (
                                <div>
                                  <div className="font-medium text-[#0B192C]">
                                    {c.subscription.planName} ·{' '}
                                    <span className="font-mono tabular-nums">
                                      {formatCurrency(c.subscription.priceCents)}
                                    </span>
                                  </div>
                                  <div className="text-slate-500 capitalize">
                                    {c.subscription.status} · Exp:{' '}
                                    <span className="font-mono tabular-nums">
                                      {formatDate(c.subscription.expirationDate)}
                                    </span>
                                  </div>
                                </div>
                              ) : (
                                <span className="text-slate-400">No plan</span>
                              )}
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              <div className="text-xs font-mono tabular-nums text-[#0B192C]">
                                {formatBytes(c.usedBytes)} / {formatBytes(c.storageLimitBytes)}
                              </div>
                              <div className="w-28 ml-auto mt-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                <div
                                  className={`h-full ${
                                    pct >= 90
                                      ? 'bg-red-600'
                                      : pct >= 80
                                        ? 'bg-amber-500'
                                        : 'bg-[#0B192C]'
                                  }`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openCustomerProfile(c.id)}
                                  className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-md hover:bg-slate-100 cursor-pointer"
                                >
                                  Profile
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditCustomer(c)}
                                  className="p-1.5 text-slate-600 hover:text-[#0B192C] border border-slate-200 rounded-md cursor-pointer"
                                  title="Edit customer"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setShowPaymentModal(c.id)}
                                  className="px-2.5 py-1.5 text-xs font-medium bg-[#0B192C] text-white rounded-md hover:bg-[#132844] cursor-pointer"
                                >
                                  Record Pay
                                </button>
                                {c.accountStatus === 'active' ? (
                                  <button
                                    type="button"
                                    onClick={() => handleToggleAccountStatus(c.id, 'suspended')}
                                    className="px-2.5 py-1.5 text-xs font-medium border border-amber-300 text-amber-800 rounded-md hover:bg-amber-50 cursor-pointer"
                                  >
                                    Suspend
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleToggleAccountStatus(c.id, 'active')}
                                    className="px-2.5 py-1.5 text-xs font-medium border border-emerald-300 text-emerald-800 rounded-md hover:bg-emerald-50 cursor-pointer"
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
                                  className="p-1.5 text-red-600 hover:bg-red-50 border border-slate-200 rounded-md cursor-pointer"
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
                          <td colSpan={6} className="py-10 text-center text-sm text-slate-500">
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
                    <div key={p.id} className="bg-white border border-slate-200 rounded-xl p-5">
                      <div className="flex items-center justify-between">
                        <h3 className="text-base font-bold text-[#0B192C]">{p.name}</h3>
                        <span className="text-lg font-bold font-mono tabular-nums text-[#C59B38]">
                          {formatCurrency(p.priceCents)}/mo
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-1">{p.description}</p>
                      <div className="mt-3 text-xs font-mono text-slate-700">
                        Storage Allocation: {formatBytes(p.storageLimitBytes)}
                      </div>
                    </div>
                  ))}
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[#0B192C]">
                    Customer Subscriptions & Expiration Schedule
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4">Office</th>
                        <th className="py-3 px-4">Plan & Cycle</th>
                        <th className="py-3 px-4">Price</th>
                        <th className="py-3 px-4">Storage Limit</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4">Expires</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {subscriptions.map((s) => (
                        <tr key={s.id} className="hover:bg-slate-50">
                          <td className="py-3 px-4 font-medium text-[#0B192C]">{s.officeName}</td>
                          <td className="py-3 px-4 text-xs">
                            {s.planName} · <span className="capitalize">{s.billingCycle}</span>
                          </td>
                          <td className="py-3 px-4 text-xs font-mono tabular-nums">
                            {formatCurrency(s.priceCents)}
                          </td>
                          <td className="py-3 px-4 text-xs font-mono tabular-nums">
                            {formatBytes(s.storageLimitBytes)}
                          </td>
                          <td className="py-3 px-4">
                            <AccountStatusLabel status={s.status} />
                          </td>
                          <td className="py-3 px-4 text-xs font-mono tabular-nums">
                            {formatDate(s.expirationDate)}
                          </td>
                          <td className="py-3 px-4 text-right space-x-2">
                            <button
                              type="button"
                              onClick={() => setShowSubModal(s.tenantId)}
                              className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-md hover:bg-slate-100 cursor-pointer"
                            >
                              Renew / Custom
                            </button>
                            <button
                              type="button"
                              onClick={() => setShowReminderModal(s.tenantId)}
                              className="px-2.5 py-1.5 text-xs font-medium border border-amber-300 text-amber-800 rounded-md hover:bg-amber-50 cursor-pointer"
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
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-[#0B192C]">
                    Payment Records & Manual Confirmation
                  </h3>
                  <p className="text-xs text-slate-500">
                    Confirming a payment automatically reactivates the customer and restores uploads.
                  </p>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4">Office</th>
                      <th className="py-3 px-4">Reference</th>
                      <th className="py-3 px-4">Method</th>
                      <th className="py-3 px-4">Amount</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {payments.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4 font-medium text-[#0B192C]">{p.officeName}</td>
                        <td className="py-3 px-4 text-xs font-mono">{p.referenceNumber}</td>
                        <td className="py-3 px-4 text-xs uppercase">{p.paymentMethod.replace('_', ' ')}</td>
                        <td className="py-3 px-4 text-xs font-mono font-semibold tabular-nums">
                          {formatCurrency(p.amountCents, p.currency)}
                        </td>
                        <td className="py-3 px-4">
                          <AccountStatusLabel
                            status={p.status === 'confirmed' ? 'active' : p.status}
                          />
                        </td>
                        <td className="py-3 px-4 text-xs font-mono tabular-nums">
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
                            <span className="text-xs text-slate-400">Verified</span>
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
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200">
                <h3 className="text-sm font-semibold text-[#0B192C]">Platform Security & Audit Trail</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4">Timestamp</th>
                      <th className="py-3 px-4">Actor</th>
                      <th className="py-3 px-4">Action</th>
                      <th className="py-3 px-4">Office Scope</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {auditLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-500">
                          {formatDateTime(log.createdAt)}
                        </td>
                        <td className="py-3 px-4 font-medium text-[#0B192C]">
                          {log.actorName} ({log.actorRole})
                        </td>
                        <td className="py-3 px-4 font-mono">{log.action}</td>
                        <td className="py-3 px-4 text-slate-600">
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
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
                <div>
                  <h3 className="text-base font-bold text-[#0B192C]">Super Admin Security</h3>
                  <p className="text-xs text-slate-500 mt-1">
                    Update your direct console password for {session.profile.email}.
                  </p>
                </div>
                <form onSubmit={handleAdminPasswordChange} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Current Password (if already set)
                    </label>
                    <input
                      type="password"
                      value={pwdForm.currentPassword}
                      onChange={(e) => setPwdForm({ ...pwdForm, currentPassword: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      New Password (min. 8 characters)
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={pwdForm.newPassword}
                      onChange={(e) => setPwdForm({ ...pwdForm, newPassword: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-2 px-4 py-2 bg-[#0B192C] text-white text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>Update Super Admin Password</span>
                  </button>
                </form>
              </div>

              <SessionTimeoutSettings
                currentTimeoutSeconds={session.profile.sessionTimeoutSeconds}
                onUpdated={onRefreshSession}
                onNotify={notify}
              />
            </div>
          )}
        </main>
      </div>

      {/* Customer Profile Drawer */}
      {selectedCustomerId && customerDetail && (
        <div className="fixed inset-0 z-50 bg-black/40 flex justify-end">
          <div className="w-full max-w-2xl bg-white h-full overflow-y-auto shadow-2xl border-l border-slate-200 flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between sticky top-0 bg-white z-10">
              <div>
                <h2 className="text-lg font-bold text-[#0B192C]">
                  {customerDetail.customer.officeName}
                </h2>
                <p className="text-xs text-slate-500">
                  {customerDetail.customer.ownerName} · {customerDetail.customer.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedCustomerId(null);
                  setCustomerDetail(null);
                }}
                className="p-2 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-6">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3.5 border border-slate-200 rounded-lg">
                  <div className="text-[11px] text-slate-500">Status</div>
                  <div className="mt-1">
                    <AccountStatusLabel status={customerDetail.customer.accountStatus} />
                  </div>
                </div>
                <div className="p-3.5 border border-slate-200 rounded-lg">
                  <div className="text-[11px] text-slate-500">Storage Used</div>
                  <div className="mt-1 text-sm font-mono font-semibold tabular-nums">
                    {formatBytes(customerDetail.storageUsage.usedBytes)}
                  </div>
                </div>
                <div className="p-3.5 border border-slate-200 rounded-lg">
                  <div className="text-[11px] text-slate-500">Storage Limit</div>
                  <div className="mt-1 text-sm font-mono font-semibold tabular-nums">
                    {formatBytes(customerDetail.customer.storageLimitBytes)}
                  </div>
                </div>
                <div className="p-3.5 border border-slate-200 rounded-lg">
                  <div className="text-[11px] text-slate-500">Documents</div>
                  <div className="mt-1 text-sm font-mono font-semibold tabular-nums">
                    {customerDetail.documents.length}
                  </div>
                </div>
              </div>

              {/* Account Controls */}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setShowPaymentModal(customerDetail.customer.id)}
                  className="px-3 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-lg cursor-pointer"
                >
                  Record / Confirm Payment
                </button>
                <button
                  type="button"
                  onClick={() => setShowSubModal(customerDetail.customer.id)}
                  className="px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg cursor-pointer"
                >
                  Edit Plan & Storage Limit
                </button>
                <button
                  type="button"
                  onClick={() => setShowReminderModal(customerDetail.customer.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-amber-300 text-amber-800 rounded-lg cursor-pointer"
                >
                  <Bell className="w-3.5 h-3.5" />
                  <span>Send Reminder</span>
                </button>
                {customerDetail.customer.accountStatus !== 'active' ? (
                  <button
                    type="button"
                    onClick={() => handleToggleAccountStatus(customerDetail.customer.id, 'active')}
                    className="px-3 py-2 text-xs font-medium bg-emerald-700 text-white rounded-lg cursor-pointer"
                  >
                    Reactivate Account
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleToggleAccountStatus(customerDetail.customer.id, 'blocked')}
                    className="px-3 py-2 text-xs font-medium border border-red-300 text-red-700 rounded-lg cursor-pointer"
                  >
                    Block Account
                  </button>
                )}
              </div>

              {/* Invitation / Credential Link */}
              {customerDetail.ownerProfile && (
                <div className="p-4 border border-slate-200 rounded-lg bg-slate-50 space-y-2">
                  <div className="text-xs font-semibold text-[#0B192C]">Office Login & Invitation</div>
                  <div className="text-xs text-slate-600">
                    Username: <span className="font-mono">{customerDetail.ownerProfile.username}</span>{' '}
                    · Email: <span className="font-mono">{customerDetail.ownerProfile.email}</span>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {customerDetail.ownerProfile.inviteToken && (
                      <button
                        type="button"
                        onClick={() => {
                          const url = `${window.location.origin}/?invite=${customerDetail.ownerProfile!.inviteToken}`;
                          navigator.clipboard.writeText(url);
                          notify('success', 'Invitation URL copied to clipboard.');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-md cursor-pointer"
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
                      className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-md cursor-pointer"
                    >
                      Generate New Invite Link
                    </button>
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
                <h3 className="text-sm font-semibold text-[#0B192C] mb-2">
                  Uploaded Office Documents ({customerDetail.documents.length})
                </h3>
                <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
                  {customerDetail.documents.map((d) => (
                    <div
                      key={d.id}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-[#0B192C] truncate">{d.name}</div>
                        <div className="text-slate-500 mt-0.5">
                          {d.categoryName || 'General'} · {d.extension.toUpperCase()} ·{' '}
                          <span className="font-mono tabular-nums">{formatBytes(d.sizeBytes)}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <DocumentStatusLabel status={d.status} />
                        <a
                          href={d.downloadUrl}
                          className="p-1.5 border border-slate-200 rounded hover:bg-slate-100 text-slate-700"
                          title="Download original file"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </div>
                  ))}
                  {customerDetail.documents.length === 0 && (
                    <div className="p-4 text-xs text-slate-500 text-center">
                      No documents uploaded by this office yet.
                    </div>
                  )}
                </div>
              </div>

              {/* Payment History */}
              <div>
                <h3 className="text-sm font-semibold text-[#0B192C] mb-2">Payment History</h3>
                <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
                  {customerDetail.payments.map((p) => (
                    <div
                      key={p.id}
                      className="px-3.5 py-2.5 flex items-center justify-between text-xs"
                    >
                      <div>
                        <span className="font-mono font-medium">{p.referenceNumber}</span> ·{' '}
                        <span className="uppercase text-slate-500">{p.paymentMethod}</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono font-semibold tabular-nums">
                          {formatCurrency(p.amountCents)}
                        </span>
                        <span className="capitalize text-slate-600">{p.status}</span>
                        <span className="font-mono text-slate-400">{formatDate(p.paidAt)}</span>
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
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-lg font-bold text-[#0B192C]">Create Customer Office Account</h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateCustomer} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Office Name</label>
                  <input
                    type="text"
                    required
                    value={newForm.officeName}
                    onChange={(e) => setNewForm({ ...newForm, officeName: e.target.value })}
                    placeholder="Nootaayo Wadajir Office"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Owner Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={newForm.ownerName}
                    onChange={(e) => setNewForm({ ...newForm, ownerName: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    required
                    value={newForm.email}
                    onChange={(e) => setNewForm({ ...newForm, email: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Phone Number</label>
                  <input
                    type="text"
                    required
                    value={newForm.phone}
                    onChange={(e) => setNewForm({ ...newForm, phone: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Username</label>
                  <input
                    type="text"
                    required
                    value={newForm.username}
                    onChange={(e) => setNewForm({ ...newForm, username: e.target.value })}
                    placeholder="wadajir_office"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Office Address
                  </label>
                  <input
                    type="text"
                    value={newForm.officeAddress}
                    onChange={(e) => setNewForm({ ...newForm, officeAddress: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Plan Preset</label>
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
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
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
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Price (USD)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={newForm.customPriceUsd}
                    onChange={(e) => setNewForm({ ...newForm, customPriceUsd: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Storage Limit (GB)
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={newForm.storageLimitGb}
                    onChange={(e) => setNewForm({ ...newForm, storageLimitGb: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Initial Password (optional — leave blank to send invite link)
                  </label>
                  <input
                    type="password"
                    minLength={8}
                    value={newForm.initialPassword}
                    onChange={(e) => setNewForm({ ...newForm, initialPassword: e.target.value })}
                    placeholder="Min 8 chars or leave empty"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="flex items-end pb-2">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newForm.markInitialPaymentConfirmed}
                      onChange={(e) =>
                        setNewForm({ ...newForm, markInitialPaymentConfirmed: e.target.checked })
                      }
                      className="rounded border-slate-300"
                    />
                    <span>Confirm initial payment immediately</span>
                  </label>
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-lg hover:bg-[#132844] cursor-pointer"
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
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-lg p-6">
            <h2 className="text-lg font-bold text-[#0B192C] mb-4">
              Edit Office Details & Storage Limit
            </h2>
            <form onSubmit={handleSaveEditCustomer} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Office Name</label>
                <input
                  type="text"
                  required
                  value={editForm.officeName}
                  onChange={(e) => setEditForm({ ...editForm, officeName: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Owner</label>
                  <input
                    type="text"
                    required
                    value={editForm.ownerName}
                    onChange={(e) => setEditForm({ ...editForm, ownerName: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
                  <input
                    type="text"
                    required
                    value={editForm.phone}
                    onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Storage Allocation (GB)
                </label>
                <input
                  type="number"
                  min="1"
                  step="0.5"
                  required
                  value={editForm.storageLimitGb}
                  onChange={(e) => setEditForm({ ...editForm, storageLimitGb: e.target.value })}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editForm.allowDownloadWhenBlocked}
                  onChange={(e) =>
                    setEditForm({ ...editForm, allowDownloadWhenBlocked: e.target.checked })
                  }
                />
                <span>Allow downloading existing preserved documents when unpaid/suspended</span>
              </label>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowEditModal(null)}
                  className="px-4 py-2 text-xs border border-slate-300 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-lg cursor-pointer"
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
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md p-6">
            <h2 className="text-lg font-bold text-[#0B192C] mb-1">Record & Confirm Payment</h2>
            <p className="text-xs text-slate-500 mb-4">
              Confirmed payments automatically reactivate the office and restore upload permissions.
            </p>
            <form onSubmit={handleRecordPayment} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Amount (USD)</label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={payForm.amountUsd}
                    onChange={(e) => setPayForm({ ...payForm, amountUsd: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Method</label>
                  <select
                    value={payForm.paymentMethod}
                    onChange={(e) => setPayForm({ ...payForm, paymentMethod: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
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
                  <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                  <select
                    value={payForm.status}
                    onChange={(e) => setPayForm({ ...payForm, status: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    <option value="confirmed">Confirmed (Reactivate)</option>
                    <option value="pending">Pending</option>
                    <option value="overdue">Overdue (Restrict Uploads)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Extend Days
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={payForm.extendDays}
                    onChange={(e) => setPayForm({ ...payForm, extendDays: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Reference Number
                </label>
                <input
                  type="text"
                  value={payForm.referenceNumber}
                  onChange={(e) => setPayForm({ ...payForm, referenceNumber: e.target.value })}
                  placeholder="Auto-generated if left blank"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
                <input
                  type="text"
                  value={payForm.notes}
                  onChange={(e) => setPayForm({ ...payForm, notes: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowPaymentModal(null)}
                  className="px-4 py-2 text-xs border border-slate-300 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-lg cursor-pointer"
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
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md p-6">
            <h2 className="text-lg font-bold text-[#0B192C] mb-4">
              Update Subscription & Storage Quota
            </h2>
            <form onSubmit={handleSaveSubscription} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Plan Name</label>
                <input
                  type="text"
                  required
                  value={subForm.planName}
                  onChange={(e) => setSubForm({ ...subForm, planName: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Cycle</label>
                  <select
                    value={subForm.billingCycle}
                    onChange={(e) => setSubForm({ ...subForm, billingCycle: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    <option value="monthly">Monthly</option>
                    <option value="yearly">Yearly</option>
                    <option value="custom">Custom</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Price (USD)
                  </label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={subForm.priceUsd}
                    onChange={(e) => setSubForm({ ...subForm, priceUsd: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Storage Limit (GB)
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={subForm.storageLimitGb}
                    onChange={(e) => setSubForm({ ...subForm, storageLimitGb: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                  <select
                    value={subForm.status}
                    onChange={(e) => setSubForm({ ...subForm, status: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    <option value="active">Active</option>
                    <option value="overdue">Overdue</option>
                    <option value="expired">Expired</option>
                    <option value="suspended">Suspended</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowSubModal(null)}
                  className="px-4 py-2 text-xs border border-slate-300 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-lg cursor-pointer"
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
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md p-6">
            <h2 className="text-lg font-bold text-[#0B192C] mb-4">
              Send Payment / Expiration Notification
            </h2>
            <form onSubmit={handleSendReminder} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Type</label>
                <select
                  value={reminderForm.type}
                  onChange={(e) => setReminderForm({ ...reminderForm, type: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  <option value="payment_reminder">Payment Reminder</option>
                  <option value="expiration_warning">Expiration Notification</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Title</label>
                <input
                  type="text"
                  required
                  value={reminderForm.title}
                  onChange={(e) => setReminderForm({ ...reminderForm, title: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Message</label>
                <textarea
                  rows={3}
                  required
                  value={reminderForm.message}
                  onChange={(e) => setReminderForm({ ...reminderForm, message: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowReminderModal(null)}
                  className="px-4 py-2 text-xs border border-slate-300 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-lg cursor-pointer"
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
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-red-200 w-full max-w-md p-6 space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-base font-bold text-red-900">
                  Permanently Delete Customer Account?
                </h2>
                <p className="text-xs text-slate-600 mt-1">
                  This removes all database records and private archive files for{' '}
                  <strong>{deleteTarget.officeName}</strong>. Unpaid subscriptions should normally be
                  suspended instead of deleted.
                </p>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Type <span className="font-mono font-semibold">{deleteTarget.officeName}</span> to
                confirm
              </label>
              <input
                type="text"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-xs border border-slate-300 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleteConfirmText.trim() !== deleteTarget.officeName}
                onClick={handleConfirmDelete}
                className="px-4 py-2 text-xs font-semibold bg-red-600 text-white rounded-lg disabled:opacity-40 cursor-pointer"
              >
                Delete Permanently
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
