import { and, asc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { documents, tenants } from '../db/schema.ts';

export type TrendRange = '30d' | '90d' | '6m' | 'all';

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
  range: TrendRange;
  points: StorageTrendPoint[];
  summary: {
    periodAddedBytes: number;
    periodAddedCount: number;
    avgDailyBytes: number;
    headroomBytes: number;
    projectedDaysRemaining: number | null;
  };
}

export async function computeTenantStorageTrends(
  tenantId: number,
  range: TrendRange = '30d',
): Promise<StorageTrendResponse> {
  const [tenant] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);

  if (!tenant) {
    throw new Error('Tenant not found');
  }

  const limitBytes = Number(tenant.storageLimitBytes) || 5 * 1024 * 1024 * 1024;

  const allDocs = await db
    .select({
      id: documents.id,
      sizeBytes: documents.sizeBytes,
      createdAt: documents.createdAt,
      isTrashed: documents.isTrashed,
    })
    .from(documents)
    .where(and(eq(documents.tenantId, tenantId), eq(documents.isTrashed, false)))
    .orderBy(asc(documents.createdAt));

  const totalCurrentBytes = allDocs.reduce((acc, d) => acc + Number(d.sizeBytes || 0), 0);
  const totalDocuments = allDocs.length;
  const currentUsagePercent =
    limitBytes > 0 ? Math.min(100, Math.round((totalCurrentBytes / limitBytes) * 1000) / 10) : 0;

  const now = new Date();
  const dayMs = 24 * 60 * 60 * 1000;

  let startMs: number;
  let bucketIntervalDays = 1;

  if (range === '90d') {
    startMs = now.getTime() - 90 * dayMs;
    bucketIntervalDays = 3;
  } else if (range === '6m') {
    startMs = now.getTime() - 180 * dayMs;
    bucketIntervalDays = 7;
  } else if (range === 'all') {
    const earliestDocMs = allDocs[0] ? new Date(allDocs[0].createdAt).getTime() : now.getTime();
    const tenantCreatedMs = new Date(tenant.createdAt).getTime();
    const earliestMs = Math.min(earliestDocMs, tenantCreatedMs);
    const totalDays = Math.max(30, Math.ceil((now.getTime() - earliestMs) / dayMs));
    startMs = now.getTime() - totalDays * dayMs;
    bucketIntervalDays = Math.max(1, Math.round(totalDays / 30));
  } else {
    // Default 30d
    startMs = now.getTime() - 30 * dayMs;
    bucketIntervalDays = 1;
  }

  // Calculate pre-range baseline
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
  const points: StorageTrendPoint[] = [];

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

    const cumulativeMB = Math.round((runningBytes / (1024 * 1024)) * 10) / 10;
    const cumulativeGB = Math.round((runningBytes / (1024 * 1024 * 1024)) * 100) / 100;
    const usagePercent =
      limitBytes > 0 ? Math.min(100, Math.round((runningBytes / limitBytes) * 1000) / 10) : 0;

    const monthStr = bucketDate.toLocaleString('en-US', { month: 'short' });
    const dayNum = bucketDate.getDate();
    const label =
      bucketIntervalDays >= 7
        ? `${monthStr} ${dayNum}`
        : `${monthStr} ${dayNum}`;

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
      usagePercent,
    });

    currentBucketStart += bucketIntervalMs;
  }

  // Ensure the latest point exactly reflects the current state if not already close
  if (points.length > 0) {
    const lastPoint = points[points.length - 1];
    lastPoint.cumulativeBytes = totalCurrentBytes;
    lastPoint.cumulativeDocuments = totalDocuments;
    lastPoint.cumulativeMB = Math.round((totalCurrentBytes / (1024 * 1024)) * 10) / 10;
    lastPoint.cumulativeGB = Math.round((totalCurrentBytes / (1024 * 1024 * 1024)) * 100) / 100;
    lastPoint.usagePercent = currentUsagePercent;
  }

  const daysInRange = Math.max(1, Math.round((now.getTime() - startMs) / dayMs));
  const avgDailyBytes = Math.round(periodAddedBytes / daysInRange);
  const headroomBytes = Math.max(0, limitBytes - totalCurrentBytes);
  const projectedDaysRemaining =
    avgDailyBytes > 0 ? Math.floor(headroomBytes / avgDailyBytes) : null;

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
      projectedDaysRemaining,
    },
  };
}
