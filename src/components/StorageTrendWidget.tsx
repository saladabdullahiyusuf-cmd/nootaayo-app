import { useEffect, useState, useId } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  HardDrive,
  TrendingUp,
  Clock,
  ArrowUpRight,
  Database,
  Layers,
  RefreshCw,
  Info,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatBytes } from '../lib/format';
import { useTheme } from '../lib/theme';
import type {
  StorageTrendPoint,
  StorageTrendRange,
  StorageTrendResponse,
} from '../types/nootaayo';

export interface StorageTrendWidgetProps {
  /** API endpoint to query trends. Default: '/api/tenant/storage/trends' */
  endpoint?: string;
  tenantId?: number;
  title?: string;
  subtitle?: string;
  compact?: boolean;
  onUploadClick?: () => void;
}

type ChartMode = 'cumulative' | 'ingestion' | 'documents';

interface CustomTooltipPayload {
  payload?: StorageTrendPoint;
}

export function StorageTrendWidget({
  endpoint = '/api/tenant/storage/trends',
  tenantId,
  title = 'Storage Consumption Trends',
  subtitle = 'Document storage growth, ingestion velocity, and capacity headroom over time',
  compact = false,
  onUploadClick,
}: StorageTrendWidgetProps) {
  const { isDark } = useTheme();
  const gradientId = useId().replace(/:/g, '');
  const [range, setRange] = useState<StorageTrendRange>('30d');
  const [chartMode, setChartMode] = useState<ChartMode>('cumulative');
  const [data, setData] = useState<StorageTrendResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const chartStroke = isDark ? '#C59B38' : '#0B192C';
  const gridStroke = isDark ? '#1E293B' : '#F1F5F9';
  const axisLineStroke = isDark ? '#334155' : '#E2E8F0';
  const tickColor = isDark ? '#94A3B8' : '#64748B';

  const fetchTrends = async (selectedRange: StorageTrendRange) => {
    setLoading(true);
    setError(null);
    try {
      const baseUrl = tenantId
        ? `/api/admin/customers/${tenantId}/storage-trends`
        : endpoint;
      const separator = baseUrl.includes('?') ? '&' : '?';
      const url = `${baseUrl}${separator}range=${selectedRange}`;
      const res = await apiFetch<StorageTrendResponse>(url);
      setData(res);
    } catch (err) {
      console.error('Failed to fetch storage trends:', err);
      setError(err instanceof Error ? err.message : 'Failed to load storage consumption trends');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTrends(range);
  }, [range, tenantId, endpoint]);

  const maxCumulative = data?.points.length
    ? Math.max(...data.points.map((p) => p.cumulativeBytes))
    : 0;
  const quota = data?.storageLimitBytes || 5 * 1024 * 1024 * 1024;
  // If max consumption is small relative to quota (e.g. demo environment with MBs),
  // adapt Y-axis domain so the trend curve remains richly visible rather than flatlined at zero.
  const isScaleNearZero = maxCumulative < quota * 0.05;
  const yAxisMax = isScaleNearZero
    ? Math.max(maxCumulative * 1.35, 1024 * 1024)
    : quota * 1.05;

  const renderTooltip = (props: any) => {
    const { active, payload } = props;
    if (!active || !payload || !payload.length || !payload[0]?.payload) {
      return null;
    }
    const pt = payload[0].payload as StorageTrendPoint;
    return (
      <div className="bg-[#0B192C] text-white p-3 rounded-lg shadow-xl border border-slate-700 text-xs min-w-[210px] space-y-1.5 font-sans z-50">
        <div className="flex items-center justify-between border-b border-slate-700 pb-1.5 font-semibold text-slate-200">
          <span>{pt.date}</span>
          <span className="font-mono text-[#C59B38] font-normal">{pt.label}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-400">Total Vault Used:</span>
          <span className="font-mono font-semibold tabular-nums text-white">
            {formatBytes(pt.cumulativeBytes)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-400">Added in Interval:</span>
          <span className="font-mono font-medium tabular-nums text-emerald-400">
            +{formatBytes(pt.bytesAdded)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-400">Total Documents:</span>
          <span className="font-mono tabular-nums text-slate-200">
            {pt.cumulativeDocuments} files ({pt.documentsAdded > 0 ? `+${pt.documentsAdded}` : '0'})
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-800">
          <span className="text-slate-400">Quota Consumed:</span>
          <span className="font-mono text-[#C59B38] font-semibold tabular-nums">
            {pt.usagePercent.toFixed(2)}%
          </span>
        </div>
      </div>
    );
  };

  return (
    <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 shadow-xs space-y-5">
      {/* Widget Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-[#0B192C]/5 dark:bg-slate-800 text-[#0B192C] dark:text-[#C59B38]">
              <Database className="w-4 h-4 text-[#C59B38]" />
            </div>
            <h3 className="text-base font-semibold text-[#0B192C] dark:text-slate-100 tracking-tight">
              {title}
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xl">{subtitle}</p>
        </div>

        {/* View Mode & Timeframe Selector */}
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
          {/* Chart Metric Toggle */}
          <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-[#0B1524] rounded-lg text-xs font-medium text-slate-600 dark:text-slate-400">
            <button
              type="button"
              onClick={() => setChartMode('cumulative')}
              className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                chartMode === 'cumulative'
                  ? 'bg-white dark:bg-[#16253C] text-[#0B192C] dark:text-slate-100 shadow-xs font-semibold'
                  : 'hover:text-[#0B192C] dark:hover:text-slate-200'
              }`}
            >
              Cumulative
            </button>
            <button
              type="button"
              onClick={() => setChartMode('ingestion')}
              className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                chartMode === 'ingestion'
                  ? 'bg-white dark:bg-[#16253C] text-[#0B192C] dark:text-slate-100 shadow-xs font-semibold'
                  : 'hover:text-[#0B192C] dark:hover:text-slate-200'
              }`}
            >
              Ingestion
            </button>
            <button
              type="button"
              onClick={() => setChartMode('documents')}
              className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                chartMode === 'documents'
                  ? 'bg-white dark:bg-[#16253C] text-[#0B192C] dark:text-slate-100 shadow-xs font-semibold'
                  : 'hover:text-[#0B192C] dark:hover:text-slate-200'
              }`}
            >
              Files
            </button>
          </div>

          {/* Time Range Pills */}
          <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-[#0B1524] rounded-lg text-xs font-medium text-slate-600 dark:text-slate-400">
            {(
              [
                { id: '30d', label: '30D' },
                { id: '90d', label: '90D' },
                { id: '6m', label: '6M' },
                { id: 'all', label: 'ALL' },
              ] as const
            ).map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setRange(r.id)}
                className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                  range === r.id
                    ? 'bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] font-semibold shadow-xs'
                    : 'hover:text-[#0B192C] dark:hover:text-slate-200'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            title="Refresh trends"
            onClick={() => fetchTrends(range)}
            disabled={loading}
            className="p-1.5 text-slate-400 hover:text-[#0B192C] dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* KPI Summary Strip */}
      {data && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1 border-t border-slate-100 dark:border-slate-800">
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B1524] border border-slate-100 dark:border-slate-800">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center justify-between">
              <span>Vault Consumed</span>
              <HardDrive className="w-3.5 h-3.5 text-slate-400" />
            </div>
            <div className="text-sm font-bold text-[#0B192C] dark:text-slate-100 font-mono tabular-nums mt-1">
              {formatBytes(data.currentUsedBytes)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
              of {formatBytes(data.storageLimitBytes)} ({data.usagePercent.toFixed(1)}%)
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B1524] border border-slate-100 dark:border-slate-800">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center justify-between">
              <span>Added in Period</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div className="text-sm font-bold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums mt-1">
              +{formatBytes(data.summary.periodAddedBytes)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
              +{data.summary.periodAddedCount} documents
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B1524] border border-slate-100 dark:border-slate-800">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center justify-between">
              <span>Average Velocity</span>
              <TrendingUp className="w-3.5 h-3.5 text-[#C59B38]" />
            </div>
            <div className="text-sm font-bold text-[#0B192C] dark:text-slate-100 font-mono tabular-nums mt-1">
              {formatBytes(data.summary.avgDailyBytes)}/day
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
              {range.toUpperCase()} ingestion rate
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B1524] border border-slate-100 dark:border-slate-800">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center justify-between">
              <span>Free Capacity</span>
              <Layers className="w-3.5 h-3.5 text-slate-400" />
            </div>
            <div className="text-sm font-bold text-[#0B192C] dark:text-slate-100 font-mono tabular-nums mt-1">
              {formatBytes(data.summary.headroomBytes)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
              {data.summary.projectedDaysRemaining !== null &&
              data.summary.projectedDaysRemaining < 365
                ? `~${data.summary.projectedDaysRemaining} days remaining`
                : 'Sufficient headroom'}
            </div>
          </div>
        </div>
      )}

      {/* Main Recharts Area */}
      <div className="relative">
        {loading && !data && (
          <div className="h-64 flex flex-col items-center justify-center text-xs text-slate-400 gap-2 bg-slate-50/50 dark:bg-[#0B1524]/60 rounded-lg">
            <RefreshCw className="w-5 h-5 animate-spin text-[#0B192C] dark:text-[#C59B38]" />
            <span>Calculating storage trends over time...</span>
          </div>
        )}

        {error && !loading && (
          <div className="h-64 flex flex-col items-center justify-center text-xs text-red-600 dark:text-red-400 gap-2 bg-red-50/50 dark:bg-red-950/30 rounded-lg p-4 text-center">
            <Info className="w-6 h-6 text-red-500" />
            <p className="font-semibold">{error}</p>
            <button
              type="button"
              onClick={() => fetchTrends(range)}
              className="mt-2 px-3 py-1 bg-white dark:bg-[#0F1C2E] border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 rounded-md font-medium hover:bg-red-50 dark:hover:bg-red-950/50 cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {data && !loading && data.points.length === 0 && (
          <div className="h-64 flex flex-col items-center justify-center text-xs text-slate-500 dark:text-slate-400 gap-2 bg-slate-50/50 dark:bg-[#0B1524]/60 rounded-lg p-6 text-center">
            <Clock className="w-8 h-8 text-slate-300 dark:text-slate-600" />
            <div className="font-semibold text-[#0B192C] dark:text-slate-100">
              No storage activity recorded yet
            </div>
            <p className="text-slate-400 max-w-sm">
              Upload existing files to this office vault to track real-time storage consumption trends.
            </p>
            {onUploadClick && (
              <button
                type="button"
                onClick={onUploadClick}
                className="mt-2 px-3.5 py-1.5 bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] text-xs font-semibold rounded-lg hover:bg-[#132844] dark:hover:bg-[#d5aa44] cursor-pointer"
              >
                Upload Documents
              </button>
            )}
          </div>
        )}

        {data && data.points.length > 0 && (
          <div className="w-full">
            <div className="h-64 sm:h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                {chartMode === 'cumulative' ? (
                  <AreaChart
                    data={data.points}
                    margin={{ top: 12, right: 12, left: 8, bottom: 4 }}
                  >
                    <defs>
                      <linearGradient id={`storageFill_${gradientId}`} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={chartStroke} stopOpacity={0.28} />
                        <stop offset="95%" stopColor={chartStroke} stopOpacity={0.01} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                    <XAxis
                      dataKey="label"
                      stroke={tickColor}
                      tick={{ fill: tickColor, fontSize: 11 }}
                      tickLine={false}
                      axisLine={{ stroke: axisLineStroke }}
                    />
                    <YAxis
                      stroke={tickColor}
                      tick={{ fill: tickColor, fontSize: 10, fontFamily: 'monospace' }}
                      tickLine={false}
                      axisLine={false}
                      domain={[0, yAxisMax]}
                      tickFormatter={(val: number) => formatBytes(val)}
                    />
                    <Tooltip content={renderTooltip} />
                    {!isScaleNearZero && (
                      <ReferenceLine
                        y={quota}
                        stroke="#EF4444"
                        strokeDasharray="4 4"
                        label={{
                          value: `Limit: ${formatBytes(quota)}`,
                          fill: '#EF4444',
                          fontSize: 10,
                          position: 'top',
                        }}
                      />
                    )}
                    <Area
                      type="monotone"
                      dataKey="cumulativeBytes"
                      name="Cumulative Storage"
                      stroke={chartStroke}
                      strokeWidth={2.5}
                      fillOpacity={1}
                      fill={`url(#storageFill_${gradientId})`}
                      activeDot={{
                        r: 5,
                        fill: '#C59B38',
                        stroke: isDark ? '#0F1C2E' : '#FFFFFF',
                        strokeWidth: 2,
                      }}
                    />
                  </AreaChart>
                ) : chartMode === 'ingestion' ? (
                  <BarChart
                    data={data.points}
                    margin={{ top: 12, right: 12, left: 8, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                    <XAxis
                      dataKey="label"
                      stroke={tickColor}
                      tick={{ fill: tickColor, fontSize: 11 }}
                      tickLine={false}
                      axisLine={{ stroke: axisLineStroke }}
                    />
                    <YAxis
                      stroke={tickColor}
                      tick={{ fill: tickColor, fontSize: 10, fontFamily: 'monospace' }}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(val: number) => formatBytes(val)}
                    />
                    <Tooltip content={renderTooltip} />
                    <Bar
                      dataKey="bytesAdded"
                      name="New Storage Ingested"
                      fill="#C59B38"
                      radius={[3, 3, 0, 0]}
                    />
                  </BarChart>
                ) : (
                  <LineChart
                    data={data.points}
                    margin={{ top: 12, right: 12, left: 8, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                    <XAxis
                      dataKey="label"
                      stroke={tickColor}
                      tick={{ fill: tickColor, fontSize: 11 }}
                      tickLine={false}
                      axisLine={{ stroke: axisLineStroke }}
                    />
                    <YAxis
                      stroke={tickColor}
                      tick={{ fill: tickColor, fontSize: 10, fontFamily: 'monospace' }}
                      tickLine={false}
                      axisLine={false}
                      allowDecimals={false}
                    />
                    <Tooltip content={renderTooltip} />
                    <Line
                      type="monotone"
                      dataKey="cumulativeDocuments"
                      name="Total Stored Files"
                      stroke={chartStroke}
                      strokeWidth={2.5}
                      dot={{ r: 3, fill: chartStroke }}
                      activeDot={{
                        r: 6,
                        fill: '#C59B38',
                        stroke: isDark ? '#0F1C2E' : '#FFFFFF',
                        strokeWidth: 2,
                      }}
                    />
                  </LineChart>
                )}
              </ResponsiveContainer>
            </div>

            {/* Sub-chart status notes */}
            <div className="flex flex-wrap items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 mt-2 px-1">
              <span className="flex items-center gap-1.5 font-medium">
                <span className="w-2 h-2 rounded-full bg-[#0B192C] dark:bg-[#C59B38] inline-block" />
                <span>
                  {chartMode === 'cumulative'
                    ? 'Cumulative Storage Vault Ingestion'
                    : chartMode === 'ingestion'
                      ? 'Periodic Ingestion Volume (Bytes/Period)'
                      : 'Active Document Count Trajectory'}
                </span>
                {isScaleNearZero && chartMode === 'cumulative' && (
                  <span className="text-slate-400 font-normal">
                    (Auto-scaled to current {formatBytes(maxCumulative)} usage vs {formatBytes(quota)} quota)
                  </span>
                )}
              </span>
              <span className="font-mono tabular-nums">
                {data.points.length} sample intervals · Updated just now
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
