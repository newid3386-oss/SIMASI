import { SheetTabName } from '../utils/sheets';
import { appendRowToSheet, SheetsAuthError } from './sheetsService';

export interface FailoverQueueItem {
  queueId: string;
  tab: SheetTabName;
  label: string;
  row: (string | number)[];
  queuedAt: string;
}

const QUEUE_KEY = 'smart_absensi_sheets_failover_queue';
const SHEET_ID_KEY = 'smart_absensi_sheets_id';
const AUTO_BACKUP_KEY = 'smart_absensi_sheets_auto';

export function getStoredSpreadsheetId(): string {
  try {
    return localStorage.getItem(SHEET_ID_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredSpreadsheetId(id: string): void {
  try {
    if (id) localStorage.setItem(SHEET_ID_KEY, id);
    else localStorage.removeItem(SHEET_ID_KEY);
  } catch {
    // ignore storage errors
  }
}

export function getStoredAutoBackup(): boolean {
  try {
    return localStorage.getItem(AUTO_BACKUP_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setStoredAutoBackup(enabled: boolean): void {
  try {
    localStorage.setItem(AUTO_BACKUP_KEY, String(enabled));
  } catch {
    // ignore storage errors
  }
}

export function readFailoverQueue(): FailoverQueueItem[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function enqueueFailoverRecord(
  tab: SheetTabName,
  label: string,
  row: (string | number)[]
): FailoverQueueItem[] {
  const queue = readFailoverQueue();
  const nextItem: FailoverQueueItem = {
    queueId: `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    tab,
    label,
    row,
    queuedAt: new Date().toISOString()
  };
  const updated = [...queue, nextItem].slice(-200);
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(updated));
  } catch {
    // ignore quota errors
  }
  return updated;
}

export function clearFailoverQueue(): void {
  try {
    localStorage.removeItem(QUEUE_KEY);
  } catch {
    // ignore
  }
}

export async function flushFailoverQueue(
  accessToken: string,
  spreadsheetId: string
): Promise<{
  sent: number;
  remaining: FailoverQueueItem[];
  lastError?: string;
  authError?: boolean;
}> {
  const queue = readFailoverQueue();
  if (queue.length === 0) return { sent: 0, remaining: [] };

  let sent = 0;
  let lastError: string | undefined;
  let authError = false;
  const remaining: FailoverQueueItem[] = [];

  for (let i = 0; i < queue.length; i++) {
    const item = queue[i];
    try {
      await appendRowToSheet(accessToken, spreadsheetId, item.tab, item.row);
      sent++;
    } catch (error) {
      authError = error instanceof SheetsAuthError;
      lastError =
        error instanceof Error
          ? error.message
          : 'Gagal mengirim data antrian failover ke Google Sheets.';
      remaining.push(...queue.slice(i));
      break;
    }
  }

  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
  } catch {
    // ignore
  }
  return { sent, remaining, lastError, authError };
}
