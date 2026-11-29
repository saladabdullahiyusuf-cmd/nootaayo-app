import { useState } from 'react';
import { formatCurrency } from '../lib/format';
import { useTheme } from '../lib/theme';

export interface MonthlyMetricPoint {
  key: string;
  label: string;
  year: number;
  month: number;
  newCustomers: number;
  cumulativeCustomers: number;
  revenueCents: number;
  confirmedPayments: number;
}

export function AnalyticsCharts({ series }: { series: MonthlyMetricPoint[] }) {
  const { isDark } = useTheme();
  const [hoveredGrowthIdx, setHoveredGrowthIdx] = useState<number | null>(null);
  const [hoveredRevIdx, setHoveredRevIdx] = useState<number | null>(null);

  const gridStroke = isDark ? '#1E293B' : '#E2E8F0';
  const lineStroke = isDark ? '#C59B38' : '#0B192C';
  const dotFill = isDark ? '#C59B38' : '#0B192C';
  const dotStroke = isDark ? '#0F1C2E' : '#FFFFFF';
  const barHoverFill = isDark ? '#E2E8F0' : '#0B192C';

  const maxCust = Math.max(1, ...series.map((s) => s.cumulativeCustomers));
  const maxRev = Math.max(10000, ...series.map((s) => s.revenueCents));

  const chartW = 520;
  const chartH = 200;
  const padL = 42;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const growthPoints = series.map((s, idx) => {
    const x = padL + (series.length > 1 ? (idx / (series.length - 1)) * plotW : plotW / 2);
    const y = padT + plotH - (s.cumulativeCustomers / maxCust) * plotH;
    return { x, y, ...s };
  });

  const linePath = growthPoints
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const areaPath =
    growthPoints.length > 0
      ? `${linePath} L ${growthPoints[growthPoints.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${growthPoints[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
      : '';

  const total6MoRevenue = series.reduce((acc, s) => acc + s.revenueCents, 0);
  const latestCustomers = series[series.length - 1]?.cumulativeCustomers ?? 0;
  const newThisMonth = series[series.length - 1]?.newCustomers ?? 0;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* User Growth Chart */}
      <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <h3 className="text-base font-semibold text-[#0B192C] dark:text-slate-100">
              Customer Office Growth
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              6-month cumulative Nootaayo office onboarding trend
            </p>
          </div>
          <div className="text-right">
            <div className="text-xl font-bold text-[#0B192C] dark:text-slate-100 font-mono tabular-nums">
              {latestCustomers}
            </div>
            <div className="text-xs text-emerald-700 dark:text-emerald-400 font-medium tabular-nums">
              +{newThisMonth} this month
            </div>
          </div>
        </div>

        <div className="relative">
          <svg
            viewBox={`0 0 ${chartW} ${chartH}`}
            className="w-full h-52 overflow-visible"
            role="img"
            aria-label="Customer office growth over 6 months"
          >
            <defs>
              <linearGradient id="growthFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={lineStroke} stopOpacity={isDark ? '0.25' : '0.16'} />
                <stop offset="100%" stopColor={lineStroke} stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {[0, 0.25, 0.5, 0.75, 1].map((t) => {
              const y = padT + plotH - t * plotH;
              const val = Math.round(t * maxCust);
              return (
                <g key={t}>
                  <line
                    x1={padL}
                    y1={y}
                    x2={chartW - padR}
                    y2={y}
                    stroke={gridStroke}
                    strokeDasharray="3 3"
                  />
                  <text
                    x={padL - 8}
                    y={y + 4}
                    textAnchor="end"
                    className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono tabular-nums"
                  >
                    {val}
                  </text>
                </g>
              );
            })}

            {areaPath && <path d={areaPath} fill="url(#growthFill)" />}
            {linePath && (
              <path
                d={linePath}
                fill="none"
                stroke={lineStroke}
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {growthPoints.map((pt, idx) => (
              <g
                key={pt.key}
                onMouseEnter={() => setHoveredGrowthIdx(idx)}
                onMouseLeave={() => setHoveredGrowthIdx(null)}
                className="cursor-pointer"
              >
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={hoveredGrowthIdx === idx ? 6 : 4}
                  fill={hoveredGrowthIdx === idx ? '#C59B38' : dotFill}
                  stroke={dotStroke}
                  strokeWidth="2"
                />
                <text
                  x={pt.x}
                  y={chartH - 6}
                  textAnchor="middle"
                  className="fill-slate-500 dark:fill-slate-400 text-[10px] font-medium"
                >
                  {pt.label}
                </text>
              </g>
            ))}
          </svg>

          {hoveredGrowthIdx !== null && growthPoints[hoveredGrowthIdx] && (
            <div className="mt-2 flex items-center justify-between text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-[#0B1524] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2">
              <span className="font-medium text-[#0B192C] dark:text-slate-100">
                {growthPoints[hoveredGrowthIdx].label}
              </span>
              <span className="font-mono tabular-nums">
                Total Offices: {growthPoints[hoveredGrowthIdx].cumulativeCustomers} · New:{' '}
                +{growthPoints[hoveredGrowthIdx].newCustomers}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Monthly Revenue Tracking Chart */}
      <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <h3 className="text-base font-semibold text-[#0B192C] dark:text-slate-100">
              Monthly Revenue Tracking
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Confirmed subscription payments across the last 6 months
            </p>
          </div>
          <div className="text-right">
            <div className="text-xl font-bold text-[#0B192C] dark:text-slate-100 font-mono tabular-nums">
              {formatCurrency(total6MoRevenue)}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              6-month total
            </div>
          </div>
        </div>

        <div className="relative">
          <svg
            viewBox={`0 0 ${chartW} ${chartH}`}
            className="w-full h-52 overflow-visible"
            role="img"
            aria-label="Monthly revenue tracking bar chart"
          >
            {[0, 0.25, 0.5, 0.75, 1].map((t) => {
              const y = padT + plotH - t * plotH;
              const val = Math.round((t * maxRev) / 100);
              return (
                <g key={t}>
                  <line
                    x1={padL}
                    y1={y}
                    x2={chartW - padR}
                    y2={y}
                    stroke={gridStroke}
                    strokeDasharray="3 3"
                  />
                  <text
                    x={padL - 8}
                    y={y + 4}
                    textAnchor="end"
                    className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono tabular-nums"
                  >
                    ${val}
                  </text>
                </g>
              );
            })}

            {series.map((pt, idx) => {
              const slotW = plotW / Math.max(1, series.length);
              const barW = Math.min(42, slotW * 0.55);
              const x = padL + idx * slotW + (slotW - barW) / 2;
              const barH = Math.max(2, (pt.revenueCents / maxRev) * plotH);
              const y = padT + plotH - barH;
              const isHovered = hoveredRevIdx === idx;
              return (
                <g
                  key={pt.key}
                  onMouseEnter={() => setHoveredRevIdx(idx)}
                  onMouseLeave={() => setHoveredRevIdx(null)}
                  className="cursor-pointer"
                >
                  <rect
                    x={x}
                    y={y}
                    width={barW}
                    height={barH}
                    rx={4}
                    fill={isHovered ? barHoverFill : '#C59B38'}
                  />
                  <text
                    x={x + barW / 2}
                    y={chartH - 6}
                    textAnchor="middle"
                    className="fill-slate-500 dark:fill-slate-400 text-[10px] font-medium"
                  >
                    {pt.label}
                  </text>
                </g>
              );
            })}
          </svg>

          {hoveredRevIdx !== null && series[hoveredRevIdx] && (
            <div className="mt-2 flex items-center justify-between text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-[#0B1524] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2">
              <span className="font-medium text-[#0B192C] dark:text-slate-100">
                {series[hoveredRevIdx].label}
              </span>
              <span className="font-mono tabular-nums">
                Revenue: {formatCurrency(series[hoveredRevIdx].revenueCents)} · Payments:{' '}
                {series[hoveredRevIdx].confirmedPayments}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
