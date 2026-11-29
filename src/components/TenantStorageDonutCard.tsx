import { useMemo, useState } from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { Building2, HardDrive, Search } from 'lucide-react';
import { formatBytes } from '../lib/format';
import { useTheme } from '../lib/theme';

export interface TenantStorageItem {
  tenantId: number;
  officeName: string;
  ownerName: string;
  username: string;
  accountStatus: string;
  usedBytes: number;
  storageLimitBytes: number;
  remainingBytes: number;
  documentCount: number;
}

interface DonutSlice {
  id: string;
  tenantId: number | null;
  name: string;
  value: number;
  usedBytes: number;
  storageLimitBytes: number;
  remainingBytes: number;
  documentCount: number;
  color: string;
  isEmptyPlaceholder?: boolean;
}

const LIGHT_PALETTE = [
  '#C59B38',
  '#0B192C',
  '#0D9488',
  '#2563EB',
  '#D97706',
  '#6366F1',
  '#475569',
];

const DARK_PALETTE = [
  '#C59B38',
  '#38BDF8',
  '#2DD4BF',
  '#60A5FA',
  '#FBBF24',
  '#818CF8',
  '#94A3B8',
];

export function TenantStorageDonutCard({
  tenants,
  totalUsedBytes,
  totalCapacityBytes,
  onSelectCustomer,
  onCreateCustomer,
}: {
  tenants: TenantStorageItem[];
  totalUsedBytes: number;
  totalCapacityBytes: number;
  onSelectCustomer?: (tenantId: number) => void;
  onCreateCustomer?: () => void;
}) {
  const { isDark } = useTheme();
  const [chartMode, setChartMode] = useState<'used' | 'allocated'>('used');
  const [search, setSearch] = useState('');
  const [hoveredTenantId, setHoveredTenantId] = useState<number | null>(null);

  const palette = isDark ? DARK_PALETTE : LIGHT_PALETTE;

  // Map each tenant to a stable slice color for visual pairing between donut & rows
  const colorByTenantId = useMemo(() => {
    const map = new Map<number, string>();
    tenants.forEach((t, idx) => {
      map.set(t.tenantId, palette[idx % palette.length]);
    });
    return map;
  }, [tenants, palette]);

  const donutData = useMemo<DonutSlice[]>(() => {
    if (tenants.length === 0) return [];

    const sorted = [...tenants].sort((a, b) =>
      chartMode === 'used'
        ? b.usedBytes - a.usedBytes || b.storageLimitBytes - a.storageLimitBytes
        : b.storageLimitBytes - a.storageLimitBytes || b.usedBytes - a.usedBytes,
    );

    const active = sorted.filter((t) =>
      chartMode === 'used' ? t.usedBytes > 0 : t.storageLimitBytes > 0,
    );

    if (active.length === 0) {
      return [
        {
          id: 'empty-placeholder',
          tenantId: null,
          name: 'Available Unallocated / Unused Pool',
          value: Math.max(1, totalCapacityBytes),
          usedBytes: 0,
          storageLimitBytes: totalCapacityBytes,
          remainingBytes: totalCapacityBytes,
          documentCount: 0,
          color: isDark ? '#1E293B' : '#E2E8F0',
          isEmptyPlaceholder: true,
        },
      ];
    }

    const maxIndividual = 6;
    const head = active.slice(0, maxIndividual);
    const tail = active.slice(maxIndividual);

    const slices: DonutSlice[] = head.map((t, idx) => ({
      id: `tenant-${t.tenantId}`,
      tenantId: t.tenantId,
      name: t.officeName,
      value: chartMode === 'used' ? t.usedBytes : t.storageLimitBytes,
      usedBytes: t.usedBytes,
      storageLimitBytes: t.storageLimitBytes,
      remainingBytes: t.remainingBytes,
      documentCount: t.documentCount,
      color: colorByTenantId.get(t.tenantId) || palette[idx % palette.length],
    }));

    if (tail.length > 0) {
      const otherUsed = tail.reduce((acc, t) => acc + t.usedBytes, 0);
      const otherLimit = tail.reduce((acc, t) => acc + t.storageLimitBytes, 0);
      const otherRemaining = tail.reduce((acc, t) => acc + t.remainingBytes, 0);
      const otherDocs = tail.reduce((acc, t) => acc + t.documentCount, 0);
      slices.push({
        id: 'other-tenants',
        tenantId: null,
        name: `Other Offices (${tail.length})`,
        value: chartMode === 'used' ? otherUsed : otherLimit,
        usedBytes: otherUsed,
        storageLimitBytes: otherLimit,
        remainingBytes: otherRemaining,
        documentCount: otherDocs,
        color: isDark ? '#64748B' : '#94A3B8',
      });
    }

    return slices;
  }, [tenants, chartMode, totalCapacityBytes, isDark, colorByTenantId, palette]);

  const filteredTenants = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? tenants.filter(
          (t) =>
            t.officeName.toLowerCase().includes(q) ||
            t.ownerName.toLowerCase().includes(q) ||
            t.username.toLowerCase().includes(q),
        )
      : tenants;
    return list;
  }, [tenants, search]);

  const totalRemainingBytes = Math.max(0, totalCapacityBytes - totalUsedBytes);
  const platformUsedPct =
    totalCapacityBytes > 0 ? Math.min(100, (totalUsedBytes / totalCapacityBytes) * 100) : 0;

  const renderTooltip = (props: any) => {
    const { active, payload } = props;
    if (!active || !payload || !payload.length || !payload[0]?.payload) return null;
    const slice = payload[0].payload as DonutSlice;
    if (slice.isEmptyPlaceholder) {
      return (
        <div className="bg-[#0B192C] text-white p-3 rounded-lg shadow-xl border border-slate-700 text-xs min-w-[200px]">
          <div className="font-semibold text-slate-100">No Storage Used Yet</div>
          <div className="text-slate-300 mt-1 font-mono tabular-nums">
            {formatBytes(totalCapacityBytes)} total quota available across {tenants.length}{' '}
            {tenants.length === 1 ? 'office' : 'offices'}.
          </div>
        </div>
      );
    }

    const totalBase =
      chartMode === 'used' ? Math.max(1, totalUsedBytes) : Math.max(1, totalCapacityBytes);
    const sharePct = (slice.value / totalBase) * 100;
    const quotaRemainingPct =
      slice.storageLimitBytes > 0
        ? Math.max(0, (slice.remainingBytes / slice.storageLimitBytes) * 100)
        : 0;

    return (
      <div className="bg-[#0B192C] text-white p-3 rounded-lg shadow-xl border border-slate-700 text-xs min-w-[220px] space-y-1.5 z-50">
        <div className="flex items-center justify-between gap-3 border-b border-slate-700 pb-1.5">
          <span className="font-semibold text-slate-100 truncate max-w-[160px]">{slice.name}</span>
          <span className="font-mono tabular-nums text-[#C59B38]">{sharePct.toFixed(1)}% share</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-400">Used Space:</span>
          <span className="font-mono font-semibold tabular-nums text-white">
            {formatBytes(slice.usedBytes)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-400">Remaining Space:</span>
          <span className="font-mono font-semibold tabular-nums text-emerald-400">
            {formatBytes(slice.remainingBytes)} ({quotaRemainingPct.toFixed(1)}%)
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-400">Quota Limit:</span>
          <span className="font-mono tabular-nums text-slate-200">
            {formatBytes(slice.storageLimitBytes)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-800">
          <span className="text-slate-400">Documents:</span>
          <span className="font-mono tabular-nums text-slate-200">{slice.documentCount} files</span>
        </div>
      </div>
    );
  };

  return (
    <section className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-5">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-[#C59B38] shrink-0" />
            <h3 className="text-base font-semibold text-[#0B192C] dark:text-slate-100">
              Tenant Storage Consumption & Remaining Capacity
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Distribution across customer offices alongside per-customer remaining storage quotas
          </p>
        </div>

        <div className="inline-flex items-center p-1 bg-slate-100 dark:bg-[#0B1524] rounded-lg self-start sm:self-center">
          <button
            type="button"
            onClick={() => setChartMode('used')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              chartMode === 'used'
                ? 'bg-white dark:bg-[#16253C] text-[#0B192C] dark:text-slate-100 shadow-xs font-semibold'
                : 'text-slate-600 dark:text-slate-400 hover:text-[#0B192C] dark:hover:text-slate-200'
            }`}
          >
            Used Space
          </button>
          <button
            type="button"
            onClick={() => setChartMode('allocated')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              chartMode === 'allocated'
                ? 'bg-white dark:bg-[#16253C] text-[#0B192C] dark:text-slate-100 shadow-xs font-semibold'
                : 'text-slate-600 dark:text-slate-400 hover:text-[#0B192C] dark:hover:text-slate-200'
            }`}
          >
            Allocated Quota
          </button>
        </div>
      </div>

      {tenants.length === 0 ? (
        <div className="py-12 flex flex-col items-center justify-center text-center gap-2 border-t border-slate-100 dark:border-slate-800">
          <Building2 className="w-8 h-8 text-slate-300 dark:text-slate-600" />
          <div className="text-sm font-semibold text-[#0B192C] dark:text-slate-100">
            No customer offices provisioned yet
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm">
            Create your first customer office account to monitor storage consumption and remaining capacity here.
          </p>
          {onCreateCustomer && (
            <button
              type="button"
              onClick={onCreateCustomer}
              className="mt-2 px-4 py-2 text-xs font-semibold bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] rounded-lg hover:bg-[#132844] dark:hover:bg-[#d5aa44] cursor-pointer"
            >
              Create Customer Office
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 pt-4 border-t border-slate-100 dark:border-slate-800 items-start">
          {/* Left Column: Recharts Donut Chart */}
          <div className="lg:col-span-5 flex flex-col items-center">
            <div className="relative w-full h-64">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={donutData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius="62%"
                    outerRadius="88%"
                    paddingAngle={donutData.length > 1 ? 2 : 0}
                    stroke={isDark ? '#0F1C2E' : '#FFFFFF'}
                    strokeWidth={2}
                    onMouseEnter={(_, idx) => {
                      const slice = donutData[idx];
                      setHoveredTenantId(slice?.tenantId ?? null);
                    }}
                    onMouseLeave={() => setHoveredTenantId(null)}
                    onClick={(_, idx) => {
                      const slice = donutData[idx];
                      if (slice?.tenantId && onSelectCustomer) {
                        onSelectCustomer(slice.tenantId);
                      }
                    }}
                  >
                    {donutData.map((slice) => {
                      const dimmed =
                        hoveredTenantId !== null &&
                        slice.tenantId !== null &&
                        slice.tenantId !== hoveredTenantId;
                      return (
                        <Cell
                          key={slice.id}
                          fill={slice.color}
                          opacity={dimmed ? 0.35 : 1}
                          className={slice.tenantId && onSelectCustomer ? 'cursor-pointer' : undefined}
                        />
                      );
                    })}
                  </Pie>
                  <Tooltip content={renderTooltip} />
                </PieChart>
              </ResponsiveContainer>

              {/* Center Metric Summary inside Donut */}
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {chartMode === 'used' ? 'Total Consumed' : 'Total Quota Pool'}
                </span>
                <span className="text-xl font-bold font-mono tabular-nums text-[#0B192C] dark:text-slate-100 mt-0.5">
                  {chartMode === 'used'
                    ? formatBytes(totalUsedBytes)
                    : formatBytes(totalCapacityBytes)}
                </span>
                <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                  {platformUsedPct.toFixed(1)}% used · {formatBytes(totalRemainingBytes)} free
                </span>
              </div>
            </div>

            {chartMode === 'used' && totalUsedBytes === 0 && (
              <div className="w-full text-center text-xs text-slate-500 dark:text-slate-400 pb-2">
                No files uploaded across offices yet.{' '}
                <button
                  type="button"
                  onClick={() => setChartMode('allocated')}
                  className="font-semibold text-[#0B192C] dark:text-[#C59B38] hover:underline cursor-pointer"
                >
                  View allocated quotas
                </button>
              </div>
            )}

            {/* Compact Donut Legend */}
            <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
              {donutData
                .filter((s) => !s.isEmptyPlaceholder)
                .map((slice) => {
                  const totalBase =
                    chartMode === 'used'
                      ? Math.max(1, totalUsedBytes)
                      : Math.max(1, totalCapacityBytes);
                  const pct = (slice.value / totalBase) * 100;
                  return (
                    <button
                      key={slice.id}
                      type="button"
                      onMouseEnter={() => setHoveredTenantId(slice.tenantId)}
                      onMouseLeave={() => setHoveredTenantId(null)}
                      onClick={() => {
                        if (slice.tenantId && onSelectCustomer) {
                          onSelectCustomer(slice.tenantId);
                        }
                      }}
                      className={`flex items-center justify-between gap-2 py-1 text-left rounded transition-opacity ${
                        slice.tenantId && onSelectCustomer ? 'cursor-pointer hover:opacity-80' : 'cursor-default'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: slice.color }}
                        />
                        <span className="truncate text-slate-700 dark:text-slate-300 font-medium">
                          {slice.name}
                        </span>
                      </span>
                      <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                        {formatBytes(slice.value)} ({pct.toFixed(0)}%)
                      </span>
                    </button>
                  );
                })}
            </div>
          </div>

          {/* Right Column: Each Customer's Remaining Space Progress Bar + Numbers */}
          <div className="lg:col-span-7 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Customer Remaining Space ({filteredTenants.length} of {tenants.length})
              </div>
              {tenants.length > 4 && (
                <div className="relative w-full sm:w-56">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filter offices..."
                    className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0B192C] dark:focus:border-[#C59B38]"
                  />
                </div>
              )}
            </div>

            <div className="max-h-[340px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 pr-1">
              {filteredTenants.map((t) => {
                const limit = Math.max(0, t.storageLimitBytes);
                const used = Math.max(0, t.usedBytes);
                const remaining = Math.max(0, limit - used);
                const usedPct = limit > 0 ? Math.min(100, (used / limit) * 100) : 0;
                const remainingPct = limit > 0 ? Math.max(0, 100 - usedPct) : 0;
                const isCritical = remainingPct <= 10;
                const isLow = remainingPct > 10 && remainingPct <= 25;
                const swatchColor = colorByTenantId.get(t.tenantId) || '#C59B38';
                const isHighlighted = hoveredTenantId === t.tenantId;

                return (
                  <div
                    key={t.tenantId}
                    onMouseEnter={() => setHoveredTenantId(t.tenantId)}
                    onMouseLeave={() => setHoveredTenantId(null)}
                    className={`py-3 transition-colors rounded-lg px-2 -mx-2 ${
                      isHighlighted ? 'bg-slate-50 dark:bg-slate-800/40' : ''
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: swatchColor }}
                        />
                        {onSelectCustomer ? (
                          <button
                            type="button"
                            onClick={() => onSelectCustomer(t.tenantId)}
                            className="text-sm font-semibold text-[#0B192C] dark:text-slate-100 hover:underline truncate text-left cursor-pointer"
                          >
                            {t.officeName}
                          </button>
                        ) : (
                          <span className="text-sm font-semibold text-[#0B192C] dark:text-slate-100 truncate">
                            {t.officeName}
                          </span>
                        )}
                        <span className="text-xs text-slate-400 dark:text-slate-500 hidden sm:inline truncate">
                          @{t.username} · {t.documentCount} files
                        </span>
                      </div>

                      <div className="text-right shrink-0">
                        <span
                          className={`text-xs font-mono font-bold tabular-nums ${
                            isCritical
                              ? 'text-red-600 dark:text-red-400'
                              : isLow
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {formatBytes(remaining)} left
                        </span>
                        <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 ml-1.5">
                          ({remainingPct.toFixed(1)}% free)
                        </span>
                      </div>
                    </div>

                    {/* Remaining Space Progress Bar */}
                    <div
                      className="mt-2 h-2.5 w-full bg-slate-100 dark:bg-[#0B1524] rounded-full overflow-hidden border border-slate-200/70 dark:border-slate-800"
                      role="progressbar"
                      aria-valuenow={Math.round(remainingPct)}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={`${t.officeName} remaining space ${formatBytes(remaining)} of ${formatBytes(limit)}`}
                    >
                      <div
                        className={`h-full rounded-full transition-all duration-200 ${
                          isCritical
                            ? 'bg-red-600 dark:bg-red-500'
                            : isLow
                              ? 'bg-amber-500'
                              : 'bg-emerald-600 dark:bg-emerald-500'
                        }`}
                        style={{ width: `${remainingPct}%` }}
                      />
                    </div>

                    {/* Quantitative Used / Quota Numbers */}
                    <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      <span>
                        Used {formatBytes(used)} of {formatBytes(limit)} ({usedPct.toFixed(1)}%)
                      </span>
                      <span>
                        {isCritical
                          ? 'Critical headroom'
                          : isLow
                            ? 'Low headroom'
                            : t.accountStatus !== 'active'
                              ? `Status: ${t.accountStatus}`
                              : 'Healthy capacity'}
                      </span>
                    </div>
                  </div>
                );
              })}

              {filteredTenants.length === 0 && (
                <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  No customer offices match "{search}".
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
