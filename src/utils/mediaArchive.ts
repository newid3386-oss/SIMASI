import { Absensi } from '../types';

export const TARGET_SELFIE_MAX_BYTES = 55 * 1024;
export const TARGET_SELFIE_QUALITY_STEPS = [0.68, 0.58, 0.48, 0.4, 0.34] as const;

/**
 * Estimates decoded byte length of a base64 data URL string.
 */
export function estimateDataUrlBytes(dataUrl?: string): number {
  if (!dataUrl || typeof dataUrl !== 'string') return 0;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return 0;
  const base64Part = dataUrl.slice(commaIdx + 1).replace(/\s+/g, '');
  if (!base64Part) return 0;
  const padding = base64Part.endsWith('==') ? 2 : base64Part.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((base64Part.length * 3) / 4) - padding);
}

/**
 * Picks the first encoded JPEG data URL that satisfies maxBytes, or returns
 * the smallest candidate produced.
 */
export function pickCompressedDataUrl(
  encodeAttempt: (quality: number) => string,
  maxBytes = TARGET_SELFIE_MAX_BYTES,
  qualitySteps: readonly number[] = TARGET_SELFIE_QUALITY_STEPS
): string {
  let smallest = '';
  let smallestBytes = Number.POSITIVE_INFINITY;
  for (const quality of qualitySteps) {
    const url = encodeAttempt(quality);
    if (!url) continue;
    const size = estimateDataUrlBytes(url);
    if (size <= maxBytes) {
      return url;
    }
    if (size < smallestBytes) {
      smallest = url;
      smallestBytes = size;
    }
  }
  return smallest;
}

export interface ArchiveSummary {
  retentionDays: number;
  cutoffDate: string;
  totalLoaded: number;
  oldRecordCount: number;
  oldRecordIds: string[];
  estimatedTotalMediaBytes: number;
  estimatedOldMediaBytes: number;
  avgSelfieBytes: number;
}

export function computeCutoffDate(retentionDays: number, refDate = new Date()): string {
  const safeDays = Math.max(30, Math.min(3650, Math.round(retentionDays || 180)));
  const d = new Date(refDate.getTime() - safeDays * 86400000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function computeArchiveSummary(
  absensi: Absensi[],
  retentionDays: number,
  refDate = new Date()
): ArchiveSummary {
  const safeDays = Math.max(30, Math.min(3650, Math.round(retentionDays || 180)));
  const cutoffDate = computeCutoffDate(safeDays, refDate);
  let estimatedTotalMediaBytes = 0;
  let estimatedOldMediaBytes = 0;
  let selfieCount = 0;
  let totalSelfieBytes = 0;
  const oldRecordIds: string[] = [];

  for (const rec of absensi) {
    const fotoBytes = estimateDataUrlBytes(rec.fotoData);
    const ttdBytes = estimateDataUrlBytes(rec.ttdData);
    const recMedia = fotoBytes + ttdBytes;
    estimatedTotalMediaBytes += recMedia;
    if (fotoBytes > 0) {
      selfieCount++;
      totalSelfieBytes += fotoBytes;
    }
    if (rec.tanggal && rec.tanggal < cutoffDate) {
      oldRecordIds.push(rec.absenId);
      estimatedOldMediaBytes += recMedia;
    }
  }

  return {
    retentionDays: safeDays,
    cutoffDate,
    totalLoaded: absensi.length,
    oldRecordCount: oldRecordIds.length,
    oldRecordIds,
    estimatedTotalMediaBytes,
    estimatedOldMediaBytes,
    avgSelfieBytes: selfieCount > 0 ? Math.round(totalSelfieBytes / selfieCount) : 0
  };
}

export function buildArchiveExportPayload(
  absensi: Absensi[],
  schoolName: string,
  cutoffDate: string,
  retentionDays: number
): Record<string, unknown> {
  const archived = absensi.filter(a => a.tanggal && a.tanggal < cutoffDate);
  return {
    app: 'Smart Absensi',
    type: 'ARSIP_ABSENSI_LAMA',
    schoolName,
    retentionDays,
    cutoffDate,
    exportedAt: new Date().toISOString(),
    recordCount: archived.length,
    records: archived
  };
}
