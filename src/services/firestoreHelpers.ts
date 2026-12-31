import { getSheetsAccessToken } from '../firebase';
import {
  Absensi,
  AuditLog,
  HariLibur,
  KoreksiAbsen,
  Pegawai,
  Pengajuan,
  Pengumuman,
  SchoolConfig,
  UserProfile
} from '../types';
import { getLocalDateAndTime } from '../utils/attendance';
import { SheetTabName } from '../utils/sheets';
import { appendRowToSheet } from './sheetsService';
import {
  enqueueFailoverRecord,
  getStoredAutoBackup,
  getStoredSpreadsheetId
} from './failoverQueue';

export type SaveOutcome =
  | 'FIRESTORE'
  | 'FIRESTORE_AND_SHEETS'
  | 'SHEETS_FAILOVER'
  | 'LOCAL_QUEUE';

export type DataRefreshScope =
  | 'absensi'
  | 'pengajuan'
  | 'koreksi'
  | 'pegawai'
  | 'users'
  | 'libur'
  | 'pengumuman'
  | 'audit'
  | 'all';

export interface AppDataBundle {
  absensi: Absensi[];
  pengajuan: Pengajuan[];
  koreksiAbsen: KoreksiAbsen[];
  pegawai: Pegawai[];
  users: UserProfile[];
  libur: HariLibur[];
  pengumuman: Pengumuman[];
  auditLogs: AuditLog[];
}

export const SEED_CHECKED_UIDS = new Set<string>();
export const SEED_FLAG_KEY_PREFIX = 'smart_absensi_seed_done_';

export function getNinetyDayCutoffDate(): string {
  const d = new Date();
  d.setDate(d.getDate() - 90);
  return getLocalDateAndTime(d).tanggal;
}

export function getPreviousYearStartDate(): string {
  const y = new Date().getFullYear() - 1;
  return `${y}-01-01`;
}

export function normalizeKeyList(keys?: string[]): string[] {
  if (!Array.isArray(keys)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of keys) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim().slice(0, 160);
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out.slice(-100);
}

export function resolveSheetsConfig(config?: Partial<SchoolConfig>): {
  spreadsheetId: string;
  autoBackup: boolean;
} {
  const spreadsheetId = config?.sheetsSpreadsheetId || getStoredSpreadsheetId();
  const autoBackup =
    typeof config?.sheetsAutoBackup === 'boolean'
      ? config.sheetsAutoBackup
      : getStoredAutoBackup();
  return { spreadsheetId, autoBackup };
}

export async function mirrorOrFailover(
  tab: SheetTabName,
  label: string,
  row: (string | number)[],
  config: Partial<SchoolConfig> | undefined,
  isQuotaFailover: boolean
): Promise<SaveOutcome> {
  const { spreadsheetId, autoBackup } = resolveSheetsConfig(config);
  const accessToken = getSheetsAccessToken();

  if (isQuotaFailover) {
    if (spreadsheetId && accessToken) {
      try {
        await appendRowToSheet(accessToken, spreadsheetId, tab, row);
        return 'SHEETS_FAILOVER';
      } catch (sheetErr) {
        console.warn(`Sheets failover append (${tab}) failed, queuing locally:`, sheetErr);
      }
    }
    enqueueFailoverRecord(tab, label, row);
    return 'LOCAL_QUEUE';
  }

  if (autoBackup && spreadsheetId && accessToken) {
    try {
      await appendRowToSheet(accessToken, spreadsheetId, tab, row);
      return 'FIRESTORE_AND_SHEETS';
    } catch (sheetErr) {
      console.warn(`Sheets auto-mirror (${tab}) skipped:`, sheetErr);
    }
  }
  return 'FIRESTORE';
}
