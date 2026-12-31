import { Absensi, AuditLog, HariLibur, Pegawai, Pengajuan, Pengumuman } from '../types';
import { clearSheetsAccessToken } from '../firebase';
import {
  absensiToRow,
  auditLogToRow,
  formatSheetsApiError,
  isSheetsInsufficientScopeError,
  liburToRow,
  pegawaiToRow,
  pengajuanToRow,
  pengumumanToRow,
  SHEET_HEADERS,
  SHEET_TABS,
  SheetTabName
} from '../utils/sheets';

const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

// In-memory cache of spreadsheet IDs whose backup tabs are already verified
const verifiedTabsCache = new Map<string, Set<string>>();

export function clearVerifiedTabsCache(spreadsheetId?: string): void {
  if (spreadsheetId) {
    verifiedTabsCache.delete(spreadsheetId);
  } else {
    verifiedTabsCache.clear();
  }
}

export interface SpreadsheetInfo {
  spreadsheetId: string;
  title: string;
  sheetTitles: string[];
}

export class SheetsAuthError extends Error {
  constructor(message = 'Sesi izin Google Sheets berakhir atau izin belum lengkap. Silakan hubungkan ulang Google Sheets.') {
    super(message);
    this.name = 'SheetsAuthError';
  }
}

async function readErrorDetails(res: Response): Promise<{ message: string; reason: string }> {
  try {
    const data = await res.json();
    const message = typeof data?.error?.message === 'string' ? data.error.message : '';
    const detailsReason = Array.isArray(data?.error?.details)
      ? data.error.details.find((d: { reason?: string }) => typeof d?.reason === 'string')?.reason || ''
      : '';
    const errorsReason = Array.isArray(data?.error?.errors)
      ? data.error.errors.find((e: { reason?: string }) => typeof e?.reason === 'string')?.reason || ''
      : '';
    return { message, reason: detailsReason || errorsReason };
  } catch {
    return { message: '', reason: '' };
  }
}

async function sheetsFetch(url: string, accessToken: string, init: RequestInit = {}): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        ...(init.headers || {})
      }
    });
  } catch {
    throw new Error('Tidak dapat terhubung ke server Google Sheets. Periksa koneksi internet Anda lalu coba lagi.');
  }

  if (res.status === 401) {
    clearSheetsAccessToken();
    clearVerifiedTabsCache();
    throw new SheetsAuthError();
  }
  if (res.status === 403) {
    const cloned = res.clone();
    const { message, reason } = await readErrorDetails(cloned);
    if (isSheetsInsufficientScopeError(403, message, reason)) {
      clearSheetsAccessToken();
      clearVerifiedTabsCache();
      throw new SheetsAuthError(
        'Izin Google Sheets belum lengkap atau ditolak. Hubungkan ulang Google Sheets dan pastikan izin akses spreadsheet dicentang.'
      );
    }
  }
  return res;
}

async function parseError(res: Response, fallback: string, spreadsheetId?: string): Promise<Error> {
  const { message } = await readErrorDetails(res);
  if (spreadsheetId && (res.status === 404 || res.status === 400)) {
    clearVerifiedTabsCache(spreadsheetId);
  }
  return new Error(formatSheetsApiError(res.status, message, fallback));
}

function recordVerifiedTabs(spreadsheetId: string, titles: string[]): void {
  verifiedTabsCache.set(spreadsheetId, new Set(titles));
}

function hasAllBackupTabsCached(spreadsheetId: string): boolean {
  const cached = verifiedTabsCache.get(spreadsheetId);
  if (!cached) return false;
  return SHEET_TABS.every(tab => cached.has(tab));
}

export async function inspectSpreadsheet(
  accessToken: string,
  spreadsheetId: string
): Promise<SpreadsheetInfo> {
  const url = `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}?fields=properties.title,sheets.properties.title`;
  const res = await sheetsFetch(url, accessToken);
  if (!res.ok) {
    throw await parseError(
      res,
      'Tidak dapat membuka Spreadsheet tersebut. Pastikan ID benar dan dapat diakses.',
      spreadsheetId
    );
  }
  const data = await res.json();
  const sheetTitles: string[] = Array.isArray(data?.sheets)
    ? data.sheets
        .map((s: { properties?: { title?: string } }) => s?.properties?.title)
        .filter((t: unknown): t is string => typeof t === 'string')
    : [];

  recordVerifiedTabs(spreadsheetId, sheetTitles);

  return {
    spreadsheetId,
    title: data?.properties?.title || 'Spreadsheet Tanpa Judul',
    sheetTitles
  };
}

export async function ensureBackupTabs(
  accessToken: string,
  spreadsheetId: string
): Promise<SpreadsheetInfo> {
  const info = await inspectSpreadsheet(accessToken, spreadsheetId);
  const missingTabs = SHEET_TABS.filter(tab => !info.sheetTitles.includes(tab));

  if (missingTabs.length === 0) {
    return info;
  }

  const batchRes = await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        requests: missingTabs.map(title => ({
          addSheet: {
            properties: { title }
          }
        }))
      })
    }
  );
  if (!batchRes.ok) {
    throw await parseError(batchRes, 'Gagal membuat tab cadangan di Google Sheets.', spreadsheetId);
  }

  const headerRes = await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'RAW',
        data: missingTabs.map(tab => ({
          range: `'${tab}'!A1`,
          values: [SHEET_HEADERS[tab]]
        }))
      })
    }
  );
  if (!headerRes.ok) {
    throw await parseError(headerRes, 'Gagal menulis header tab cadangan di Google Sheets.', spreadsheetId);
  }

  const updatedTitles = [...new Set([...info.sheetTitles, ...missingTabs])];
  recordVerifiedTabs(spreadsheetId, updatedTitles);
  return {
    spreadsheetId,
    title: info.title,
    sheetTitles: updatedTitles
  };
}

export async function createBackupSpreadsheet(
  accessToken: string,
  title: string
): Promise<SpreadsheetInfo> {
  const createRes = await sheetsFetch(SHEETS_API_BASE, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      properties: { title },
      sheets: SHEET_TABS.map(tab => ({
        properties: { title: tab }
      }))
    })
  });
  if (!createRes.ok) {
    throw await parseError(createRes, 'Gagal membuat Google Spreadsheet baru.');
  }
  const created = await createRes.json();
  const spreadsheetId = created?.spreadsheetId as string;
  if (!spreadsheetId) {
    throw new Error('Google Sheets tidak mengembalikan ID spreadsheet.');
  }

  const headerRes = await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'RAW',
        data: SHEET_TABS.map(tab => ({
          range: `'${tab}'!A1`,
          values: [SHEET_HEADERS[tab]]
        }))
      })
    }
  );
  if (!headerRes.ok) {
    throw await parseError(headerRes, 'Gagal menyiapkan header kolom pada Spreadsheet baru.', spreadsheetId);
  }

  const sheetTitles = [...SHEET_TABS];
  recordVerifiedTabs(spreadsheetId, sheetTitles);

  return {
    spreadsheetId,
    title: created?.properties?.title || title,
    sheetTitles
  };
}

export async function appendRowToSheet(
  accessToken: string,
  spreadsheetId: string,
  tabName: SheetTabName,
  row: (string | number)[]
): Promise<void> {
  if (!hasAllBackupTabsCached(spreadsheetId)) {
    await ensureBackupTabs(accessToken, spreadsheetId);
  }
  const range = encodeURIComponent(`'${tabName}'!A1`);
  const url = `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${range}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`;
  const res = await sheetsFetch(url, accessToken, {
    method: 'POST',
    body: JSON.stringify({ values: [row] })
  });
  if (!res.ok) {
    throw await parseError(res, `Gagal menyimpan baris baru ke tab ${tabName}.`, spreadsheetId);
  }
}

export async function syncAllDataToSheet(
  accessToken: string,
  spreadsheetId: string,
  snapshot: {
    absensi: Absensi[];
    pengajuan: Pengajuan[];
    pegawai: Pegawai[];
    libur: HariLibur[];
    pengumuman: Pengumuman[];
    auditLogs: AuditLog[];
  }
): Promise<{ syncedAt: string; totalRows: number }> {
  await ensureBackupTabs(accessToken, spreadsheetId);

  // Clear existing ranges first so stale deleted rows do not remain
  const clearRes = await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchClear`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        ranges: SHEET_TABS.map(tab => `'${tab}'!A1:Z5000`)
      })
    }
  );
  if (!clearRes.ok) {
    throw await parseError(clearRes, 'Gagal membersihkan isi tab sebelum sinkronisasi penuh.', spreadsheetId);
  }

  const data = [
    {
      range: `'Absensi'!A1`,
      values: [SHEET_HEADERS.Absensi, ...snapshot.absensi.map(r => absensiToRow(r, 'FIRESTORE'))]
    },
    {
      range: `'Pengajuan'!A1`,
      values: [SHEET_HEADERS.Pengajuan, ...snapshot.pengajuan.map(r => pengajuanToRow(r, 'FIRESTORE'))]
    },
    {
      range: `'Pegawai'!A1`,
      values: [SHEET_HEADERS.Pegawai, ...snapshot.pegawai.map(r => pegawaiToRow(r, 'FIRESTORE'))]
    },
    {
      range: `'Libur'!A1`,
      values: [SHEET_HEADERS.Libur, ...snapshot.libur.map(r => liburToRow(r, 'FIRESTORE'))]
    },
    {
      range: `'Pengumuman'!A1`,
      values: [SHEET_HEADERS.Pengumuman, ...snapshot.pengumuman.map(r => pengumumanToRow(r, 'FIRESTORE'))]
    },
    {
      range: `'AuditLog'!A1`,
      values: [SHEET_HEADERS.AuditLog, ...snapshot.auditLogs.map(auditLogToRow)]
    }
  ];

  const writeRes = await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'RAW',
        data
      })
    }
  );
  if (!writeRes.ok) {
    throw await parseError(writeRes, 'Gagal menyinkronkan data ke Google Sheets.', spreadsheetId);
  }

  const totalRows =
    snapshot.absensi.length +
    snapshot.pengajuan.length +
    snapshot.pegawai.length +
    snapshot.libur.length +
    snapshot.pengumuman.length +
    snapshot.auditLogs.length;

  return { syncedAt: new Date().toISOString(), totalRows };
}
