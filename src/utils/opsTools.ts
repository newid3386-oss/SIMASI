import { Absensi, ApprovalDelegationConfig, DayKey, Pegawai, Pengajuan, SchoolConfig } from '../types';
import { getLocalDateAndTime, haversineDistance, parseTimeToMinutes } from './attendance';

export const QR_GATE_PREFIX = 'SDNT6';
const MONTH_PATTERN = /^\d{4}-\d{2}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Returns true when a YYYY-MM period is present in the locked list. */
export function isMonthLocked(month: string, lockedMonths: readonly string[]): boolean {
  if (!MONTH_PATTERN.test(month)) return false;
  return lockedMonths.includes(month);
}

/** Sanitizes, deduplicates, sorts, and caps locked months (<= 120 items). */
export function sanitizeLockedMonths(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const valid = raw
    .filter((m): m is string => typeof m === 'string' && MONTH_PATTERN.test(m.trim()))
    .map(m => m.trim());
  return Array.from(new Set(valid)).sort().slice(-120);
}

/** Toggles a month in/out of the locked months list and returns a new sorted array. */
export function toggleLockedMonth(month: string, lockedMonths: readonly string[]): string[] {
  if (!MONTH_PATTERN.test(month)) return sanitizeLockedMonths(lockedMonths);
  const current = new Set(sanitizeLockedMonths(lockedMonths));
  if (current.has(month)) {
    current.delete(month);
  } else {
    current.add(month);
  }
  return Array.from(current).sort().slice(-120);
}

/** Generates a random alphanumeric secret seed suitable for rotating school-gate QR codes. */
export function generateQrSecret(length = 16): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const safeLen = Math.max(8, Math.min(32, Math.floor(length)));
  const bytes = new Uint8Array(safeLen);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < safeLen; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = '';
  for (let i = 0; i < safeLen; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

/**
 * Deterministic 6-digit daily code derived from (secretCode, YYYY-MM-DD).
 * Uses a pure FNV-1a-style double-mix hash so it runs identically in browsers and Node tests.
 */
export function computeDailyQrCode(secretCode: string, dateStr: string): string {
  const cleanSecret = (secretCode || '').trim();
  if (cleanSecret.length < 6 || !DATE_PATTERN.test(dateStr)) {
    return '';
  }
  const input = `${QR_GATE_PREFIX}::${cleanSecret}::${dateStr}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch + ((i + 1) * 31);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  const mixed = ((h1 ^ (h2 >>> 7)) >>> 0) % 1000000;
  return String(mixed).padStart(6, '0');
}

/** Formats the payload encoded inside the printed/displayed school-gate QR code. */
export function buildQrGatePayload(dateStr: string, dailyCode: string): string {
  return `${QR_GATE_PREFIX}|${dateStr}|${dailyCode}`;
}

export const QR_ROTATION_INTERVAL_MS = 30_000;
export const QR_DYNAMIC_PREFIX = 'SDNT6R';

/** Returns the active 30-second rotation time-slot index for a given timestamp. */
export function getQrRotationSlot(nowMs = Date.now()): number {
  return Math.floor(Math.max(0, nowMs) / QR_ROTATION_INTERVAL_MS);
}

/** Returns remaining seconds (1..30) before the current 30-second slot rotates. */
export function getQrSlotRemainingSeconds(nowMs = Date.now()): number {
  const safeMs = Math.max(0, nowMs);
  const elapsedSec = Math.floor((safeMs % QR_ROTATION_INTERVAL_MS) / 1000);
  return Math.max(1, 30 - elapsedSec);
}

/** Deterministic 6-digit code derived from (secretCode, YYYY-MM-DD, 30-second slot). */
export function computeRotatingQrCode(secretCode: string, dateStr: string, slot: number): string {
  const cleanSecret = (secretCode || '').trim();
  if (cleanSecret.length < 6 || !DATE_PATTERN.test(dateStr) || !Number.isFinite(slot) || slot < 0) {
    return '';
  }
  const input = `${QR_DYNAMIC_PREFIX}::${cleanSecret}::${dateStr}::${Math.floor(slot)}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch + ((i + 1) * 31);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  const mixed = ((h1 ^ (h2 >>> 7)) >>> 0) % 1000000;
  return String(mixed).padStart(6, '0');
}

/** Formats the 30-second rotating payload encoded inside the school-gate kiosk QR code. */
export function buildRotatingQrPayload(dateStr: string, slot: number, code: string): string {
  return `${QR_DYNAMIC_PREFIX}|${dateStr}|${Math.floor(slot)}|${code}`;
}

/** Parses rotating (`SDNT6R|YYYY-MM-DD|slot|123456`), static daily (`SDNT6|YYYY-MM-DD|123456`), or raw 6-digit code. */
export function parseRotatingQrInput(raw: string): {
  kind: 'ROTATING' | 'DAILY' | 'CODE';
  date?: string;
  slot?: number;
  code: string;
} | null {
  const trimmed = (raw || '').trim().toUpperCase();
  if (!trimmed) return null;
  if (trimmed.includes('|')) {
    const parts = trimmed.split('|').map(p => p.trim());
    if (parts.length === 4 && parts[0] === QR_DYNAMIC_PREFIX) {
      if (!DATE_PATTERN.test(parts[1]) || !/^\d+$/.test(parts[2]) || !/^\d{6}$/.test(parts[3])) {
        return null;
      }
      return {
        kind: 'ROTATING',
        date: parts[1],
        slot: Number(parts[2]),
        code: parts[3]
      };
    }
    if (parts.length === 3 && parts[0] === QR_GATE_PREFIX) {
      if (!DATE_PATTERN.test(parts[1]) || !/^\d{6}$/.test(parts[2])) return null;
      return { kind: 'DAILY', date: parts[1], code: parts[2] };
    }
    return null;
  }
  const digits = trimmed.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(digits)) return null;
  return { kind: 'CODE', code: digits };
}

/**
 * Verifies scanned QR text or typed 6-digit code against rotating 30-second slots (±1 slot tolerance)
 * and optionally daily static codes as fallback.
 */
export function verifyRotatingQrGateInput(
  rawInput: string,
  secretCode: string,
  todayDateStr: string,
  nowMs = Date.now(),
  options?: { allowDailyFallback?: boolean }
): { valid: boolean; mode?: 'ROTATING_30S' | 'DAILY_CODE'; reason?: string } {
  const dailyExpected = computeDailyQrCode(secretCode, todayDateStr);
  if (!dailyExpected) {
    return { valid: false, reason: 'Konfigurasi QR Gerbang sekolah belum aktif.' };
  }
  const parsed = parseRotatingQrInput(rawInput);
  if (!parsed) {
    return {
      valid: false,
      reason: 'Format kode QR tidak valid. Pindai QR Kios atau masukkan 6 digit kode yang tampil.'
    };
  }
  if (parsed.date && parsed.date !== todayDateStr) {
    return {
      valid: false,
      reason: `QR Code ini berlaku untuk tanggal ${parsed.date}, bukan hari ini (${todayDateStr}).`
    };
  }

  const currentSlot = getQrRotationSlot(nowMs);
  const graceSlots = [currentSlot, Math.max(0, currentSlot - 1), currentSlot + 1];
  const allowDailyFallback = options?.allowDailyFallback !== false;

  if (parsed.kind === 'ROTATING' && parsed.slot !== undefined) {
    const slotDiff = Math.abs(parsed.slot - currentSlot);
    const expectedForSlot = computeRotatingQrCode(secretCode, todayDateStr, parsed.slot);
    if (parsed.code !== expectedForSlot) {
      return { valid: false, reason: 'Tanda tangan kode QR Kios tidak cocok dengan kunci sekolah.' };
    }
    if (slotDiff > 1) {
      return {
        valid: false,
        reason:
          'Kode QR Kios sudah kedaluwarsa (>30 detik). Pindai atau masukkan kode terbaru yang tampil di tablet sekolah.'
      };
    }
    return { valid: true, mode: 'ROTATING_30S' };
  }

  if (parsed.kind === 'DAILY') {
    if (!allowDailyFallback) {
      return {
        valid: false,
        reason: 'Kios mewajibkan QR dinamis 30 detik terbaru.'
      };
    }
    if (parsed.code !== dailyExpected) {
      return { valid: false, reason: 'Kode QR Gerbang harian tidak cocok atau sudah diperbarui admin.' };
    }
    return { valid: true, mode: 'DAILY_CODE' };
  }

  // Raw 6-digit code: prioritize active rotating slots first, then daily code if enabled.
  for (const s of graceSlots) {
    if (parsed.code === computeRotatingQrCode(secretCode, todayDateStr, s)) {
      return { valid: true, mode: 'ROTATING_30S' };
    }
  }
  if (allowDailyFallback && parsed.code === dailyExpected) {
    return { valid: true, mode: 'DAILY_CODE' };
  }
  // Check whether typed 6 digits was a recently expired rotating slot (up to 10 minutes ago)
  for (let back = 2; back <= 20; back++) {
    const oldSlot = currentSlot - back;
    if (oldSlot < 0) break;
    if (parsed.code === computeRotatingQrCode(secretCode, todayDateStr, oldSlot)) {
      return {
        valid: false,
        reason:
          'Kode 6 digit kios sudah kedaluwarsa (>30 detik). Lihat kode terbaru di layar tablet sekolah.'
      };
    }
  }
  return { valid: false, reason: 'Kode QR Gerbang tidak cocok atau sudah kedaluwarsa.' };
}

/** Parses either a full QR payload (`SDNT6|YYYY-MM-DD|123456`) or a raw 6-digit code. */
export function parseQrGateInput(raw: string): { date?: string; code: string } | null {
  const trimmed = (raw || '').trim().toUpperCase();
  if (!trimmed) return null;
  if (trimmed.includes('|')) {
    const parts = trimmed.split('|').map(p => p.trim());
    if (parts.length !== 3 || parts[0] !== QR_GATE_PREFIX) return null;
    if (!DATE_PATTERN.test(parts[1]) || !/^\d{6}$/.test(parts[2])) return null;
    return { date: parts[1], code: parts[2] };
  }
  const digits = trimmed.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(digits)) return null;
  return { code: digits };
}

/** Verifies scanned QR text or typed 6-digit code against today's school-gate secret. */
export function verifyQrGateInput(
  rawInput: string,
  secretCode: string,
  todayDateStr: string
): { valid: boolean; reason?: string } {
  const expected = computeDailyQrCode(secretCode, todayDateStr);
  if (!expected) {
    return { valid: false, reason: 'Konfigurasi QR Gerbang sekolah belum aktif.' };
  }
  const parsed = parseQrGateInput(rawInput);
  if (!parsed) {
    return { valid: false, reason: 'Format kode QR tidak valid. Masukkan 6 digit kode gerbang hari ini.' };
  }
  if (parsed.date && parsed.date !== todayDateStr) {
    return {
      valid: false,
      reason: `QR Code ini berlaku untuk tanggal ${parsed.date}, bukan hari ini (${todayDateStr}).`
    };
  }
  if (parsed.code !== expected) {
    return { valid: false, reason: 'Kode QR Gerbang tidak cocok atau sudah diperbarui admin.' };
  }
  return { valid: true };
}


/** Normalizes Indonesian phone numbers and constructs a one-tap WhatsApp deep link. */
export function buildWhatsAppDirectUrl(phone: string | undefined, message: string): string {
  const digits = (phone || '').replace(/[^0-9]/g, '');
  if (!digits || digits.length < 8) return '';
  const normalized = digits.startsWith('0')
    ? `62${digits.slice(1)}`
    : digits.startsWith('8')
      ? `62${digits}`
      : digits;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

/** Formats YYYY-MM-DD shifted by deltaDays without local DST bugs. */
export function shiftDateKey(dateStr: string, deltaDays: number): string {
  if (!DATE_PATTERN.test(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export interface WeeklyRecapSummary {
  startDate: string;
  endDate: string;
  activeStaffCount: number;
  totalCheckIns: number;
  onTimeCount: number;
  lateCount: number;
  outsideAreaCount: number;
  approvedLeaveDays: number;
  pendingApprovalCount: number;
  onTimeRatePercent: number;
  topLateStaff: Array<{ nama: string; count: number }>;
}

export function computeWeeklyPrincipalRecap(params: {
  endDate: string;
  pegawai: Pegawai[];
  absensi: Absensi[];
  pengajuan: Pengajuan[];
}): WeeklyRecapSummary {
  const { endDate, pegawai, absensi, pengajuan } = params;
  const startDate = shiftDateKey(endDate, -6);
  const activeStaffCount = pegawai.filter(p => p.status === 'AKTIF').length;

  const weekMasuk = absensi.filter(
    a => a.jenis === 'MASUK' && a.tanggal >= startDate && a.tanggal <= endDate
  );
  const onTimeCount = weekMasuk.filter(a => a.statusKehadiran === 'TEPAT_WAKTU').length;
  const lateRecords = weekMasuk.filter(a => a.statusKehadiran === 'TERLAMBAT');
  const lateCount = lateRecords.length;
  const outsideAreaCount = weekMasuk.filter(a => a.statusLokasi === 'LUAR_AREA').length;

  const lateMap = new Map<string, number>();
  for (const r of lateRecords) {
    lateMap.set(r.nama, (lateMap.get(r.nama) || 0) + 1);
  }
  const topLateStaff = Array.from(lateMap.entries())
    .map(([nama, count]) => ({ nama, count }))
    .sort((a, b) => b.count - a.count || a.nama.localeCompare(b.nama))
    .slice(0, 3);

  const approvedLeaveDays = pengajuan.filter(
    p => p.status === 'DISETUJUI' && p.tanggalSelesai >= startDate && p.tanggalMulai <= endDate
  ).length;
  const pendingApprovalCount = pengajuan.filter(p => p.status === 'MENUNGGU').length;

  const totalCheckIns = weekMasuk.length;
  const onTimeRatePercent =
    totalCheckIns > 0 ? Math.round((onTimeCount / totalCheckIns) * 100) : 0;

  return {
    startDate,
    endDate,
    activeStaffCount,
    totalCheckIns,
    onTimeCount,
    lateCount,
    outsideAreaCount,
    approvedLeaveDays,
    pendingApprovalCount,
    onTimeRatePercent,
    topLateStaff
  };
}

/** Builds a clean Indonesian weekly summary message ready to send to Kepala Sekolah via WhatsApp. */
export function buildWeeklyPrincipalRecapMessage(params: {
  config: SchoolConfig;
  endDate: string;
  pegawai: Pegawai[];
  absensi: Absensi[];
  pengajuan: Pengajuan[];
}): string {
  const s = computeWeeklyPrincipalRecap(params);
  const lines = [
    `*RINGKASAN KEHADIRAN MINGGUAN*`,
    `${params.config.schoolName}`,
    `Periode: ${s.startDate} s.d. ${s.endDate}`,
    ``,
    `• Pegawai Aktif: ${s.activeStaffCount} orang`,
    `• Total Absen Masuk: ${s.totalCheckIns} catatan`,
    `• Tepat Waktu: ${s.onTimeCount} (${s.onTimeRatePercent}%)`,
    `• Terlambat: ${s.lateCount}`,
    `• Di Luar Area Sekolah: ${s.outsideAreaCount}`,
    `• Izin/Sakit/Cuti Disetujui: ${s.approvedLeaveDays} pengajuan`,
    `• Menunggu Persetujuan: ${s.pendingApprovalCount} pengajuan`
  ];

  if (s.topLateStaff.length > 0) {
    lines.push(``);
    lines.push(`*Perhatian Keterlambatan (7 Hari Terakhir):*`);
    for (const item of s.topLateStaff) {
      lines.push(`- ${item.nama}: ${item.count}x terlambat`);
    }
  } else {
    lines.push(``);
    lines.push(`Seluruh kehadiran 7 hari terakhir tercatat tepat waktu.`);
  }

  lines.push(``);
  lines.push(`Terima kasih atas perhatian dan arahannya.`);
  return lines.join('\n');
}

export interface AttendanceReminderState {
  kind: 'MASUK' | 'PULANG' | null;
  title: string;
  body: string;
  targetTime: string;
}

/** Evaluates whether to show a gentle check-in or check-out browser/in-app reminder right now. */
export function computeAttendanceReminderState(params: {
  now: Date;
  timezone: string;
  isWorkDay: boolean;
  isHoliday: boolean;
  jamMasuk: string;
  jamPulang: string;
  hasMasuk: boolean;
  hasPulang: boolean;
}): AttendanceReminderState {
  if (!params.isWorkDay || params.isHoliday) {
    return { kind: null, title: '', body: '', targetTime: '' };
  }
  const { minutesSinceMidnight: nowMin } = getLocalDateAndTime(params.now, params.timezone);
  const masukMin = parseTimeToMinutes(params.jamMasuk);
  const pulangMin = parseTimeToMinutes(params.jamPulang);

  if (!params.hasMasuk && nowMin >= masukMin - 15 && nowMin <= masukMin + 90) {
    const diff = nowMin - masukMin;
    return {
      kind: 'MASUK',
      title: diff < 0 ? 'Sebentar lagi jam masuk' : 'Waktunya absen masuk',
      body:
        diff < 0
          ? `Jadwal masuk pukul ${params.jamMasuk}. Siapkan GPS dan selfie sebelum terlambat.`
          : `Sudah lewat ${diff} menit dari jadwal masuk (${params.jamMasuk}). Segera lakukan absen masuk.`,
      targetTime: params.jamMasuk
    };
  }

  if (params.hasMasuk && !params.hasPulang && nowMin >= pulangMin - 5 && nowMin <= pulangMin + 180) {
    const diff = Math.max(0, nowMin - pulangMin);
    return {
      kind: 'PULANG',
      title: diff === 0 ? 'Waktunya absen pulang' : 'Pengingat absen pulang',
      body: `Jadwal pulang pukul ${params.jamPulang}. Jangan lupa mencatat absen pulang hari ini.`,
      targetTime: params.jamPulang
    };
  }

  return { kind: null, title: '', body: '', targetTime: '' };
}

const REMINDER_PREF_PREFIX = 'smart_absensi_browser_reminder_';
const REMINDER_SENT_PREFIX = 'smart_absensi_browser_reminder_sent_';

export function getBrowserReminderEnabled(uid: string): boolean {
  if (!uid || typeof localStorage === 'undefined') return false;
  try {
    return localStorage.getItem(`${REMINDER_PREF_PREFIX}${uid}`) === '1';
  } catch {
    return false;
  }
}

export function setBrowserReminderEnabled(uid: string, enabled: boolean): void {
  if (!uid || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(`${REMINDER_PREF_PREFIX}${uid}`, enabled ? '1' : '0');
  } catch {
    // ignore storage quota errors
  }
}

export function hasReminderFiredToday(uid: string, dateStr: string, kind: 'MASUK' | 'PULANG'): boolean {
  if (!uid || typeof localStorage === 'undefined') return true;
  try {
    return localStorage.getItem(`${REMINDER_SENT_PREFIX}${uid}_${dateStr}_${kind}`) === '1';
  } catch {
    return true;
  }
}

export function markReminderFiredToday(uid: string, dateStr: string, kind: 'MASUK' | 'PULANG'): void {
  if (!uid || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(`${REMINDER_SENT_PREFIX}${uid}_${dateStr}_${kind}`, '1');
  } catch {
    // ignore storage quota errors
  }
}

export function formatGeolocationError(err: { code?: number; message?: string } | null | undefined): string {
  switch (err?.code) {
    case 1:
      return 'Izin lokasi ditolak oleh browser. Aktifkan izin lokasi di pengaturan situs atau gunakan QR Gerbang jika tersedia.';
    case 2:
      return 'Lokasi belum dapat dideteksi. Pastikan GPS perangkat aktif dan jaringan stabil.';
    case 3:
      return 'Waktu pencarian lokasi habis. Silakan pindah ke area lebih terbuka lalu tekan Ambil GPS lagi.';
    default:
      return err?.message
        ? `Gagal membaca GPS (${err.message}). Silakan coba lagi.`
        : 'Gagal membaca GPS. Pastikan layanan lokasi perangkat aktif.';
  }
}

export interface GpsFixSample {
  lat: number;
  lng: number;
  accuracy: number;
  timestampMs?: number;
}

const GOOD_GPS_CACHE_PREFIX = 'smart_absensi_good_gps_';
const GOOD_GPS_MAX_AGE_MS = 15 * 60 * 1000;
export const MORNING_GOOD_GPS_MAX_AGE_MS = 45 * 60 * 1000;

export type SmartGpsResolutionSource =
  | 'GPS_PRESISI'
  | 'GPS_MULTI_SAMPLE'
  | 'CELLULAR_INDOOR_ESTIMATE'
  | 'SMART_CACHE_ANCHOR'
  | 'AUTO_CACHE_FALLBACK';

export interface SmartIndoorPositionEstimate {
  lat: number;
  lng: number;
  accuracy: number;
  sampleCount: number;
  usedCount: number;
  method: 'SINGLE' | 'MULTI_SAMPLE_CENTROID';
}

export interface SmartGpsResolutionResult {
  resolved: boolean;
  lat: number;
  lng: number;
  accuracy: number;
  source: SmartGpsResolutionSource | null;
  autoIndoorActivated: boolean;
  sampleCount: number;
  title: string;
  description: string;
  noteTag: string;
}

/** Returns true during the busy morning school arrival window (05:00–10:30 local time). */
export function isMorningAttendanceWindow(
  now: Date = new Date(),
  timezone = 'Asia/Jakarta'
): boolean {
  const local = getLocalDateAndTime(now, timezone);
  return local.minutesSinceMidnight >= 5 * 60 && local.minutesSinceMidnight <= 10 * 60 + 30;
}

/** Selects the GPS sample with lowest horizontal accuracy (breaking near-ties by latest timestamp). */
export function pickBestGpsPosition<T extends GpsFixSample>(samples: readonly T[]): T | null {
  if (!Array.isArray(samples) || samples.length === 0) return null;
  let best: T | null = null;
  for (const s of samples) {
    if (
      !s ||
      !Number.isFinite(s.lat) ||
      !Number.isFinite(s.lng) ||
      !Number.isFinite(s.accuracy) ||
      s.accuracy <= 0
    ) {
      continue;
    }
    if (!best) {
      best = s;
      continue;
    }
    const accDiff = s.accuracy - best.accuracy;
    if (accDiff < -3) {
      best = s;
    } else if (Math.abs(accDiff) <= 3 && (s.timestampMs || 0) >= (best.timestampMs || 0)) {
      best = s;
    }
  }
  return best;
}

/**
 * Combines multiple noisy indoor GPS / Wi-Fi / cellular samples using inverse-variance
 * weighting (1 / accuracy^2), rejecting gross coarse outliers when tighter fixes exist.
 */
export function estimateSmartIndoorPosition(
  samples: readonly GpsFixSample[]
): SmartIndoorPositionEstimate | null {
  if (!Array.isArray(samples) || samples.length === 0) return null;
  const valid = samples.filter(
    s =>
      s &&
      Number.isFinite(s.lat) &&
      Number.isFinite(s.lng) &&
      Math.abs(s.lat) <= 90 &&
      Math.abs(s.lng) <= 180 &&
      Number.isFinite(s.accuracy) &&
      s.accuracy > 0
  );
  if (valid.length === 0) return null;

  let minAcc = Infinity;
  for (const s of valid) {
    if (s.accuracy < minAcc) minAcc = s.accuracy;
  }
  const outlierCutoff = Math.max(minAcc * 4, 1500);
  const filtered = valid.filter(s => s.accuracy <= outlierCutoff);
  const used = filtered.length > 0 ? filtered : valid;

  if (used.length === 1) {
    return {
      lat: used[0].lat,
      lng: used[0].lng,
      accuracy: Math.max(1, Math.round(used[0].accuracy)),
      sampleCount: valid.length,
      usedCount: 1,
      method: 'SINGLE'
    };
  }

  let sumW = 0;
  let sumLat = 0;
  let sumLng = 0;
  for (const s of used) {
    const sigma = Math.max(5, s.accuracy);
    const w = 1 / (sigma * sigma);
    sumW += w;
    sumLat += s.lat * w;
    sumLng += s.lng * w;
  }

  const fusedRawAcc = sumW > 0 ? Math.sqrt(1 / sumW) : minAcc;
  const clampedAcc = Math.max(
    Math.max(5, Math.round(minAcc * 0.65)),
    Math.min(Math.round(minAcc), Math.round(fusedRawAcc))
  );

  return {
    lat: Number((sumLat / sumW).toFixed(6)),
    lng: Number((sumLng / sumW).toFixed(6)),
    accuracy: clampedAcc,
    sampleCount: valid.length,
    usedCount: used.length,
    method: 'MULTI_SAMPLE_CENTROID'
  };
}

export function saveCachedGoodGpsFix(uid: string, fix: GpsFixSample): void {
  if (!uid || typeof localStorage === 'undefined') return;
  if (!Number.isFinite(fix.lat) || !Number.isFinite(fix.lng) || !Number.isFinite(fix.accuracy)) return;
  try {
    localStorage.setItem(
      `${GOOD_GPS_CACHE_PREFIX}${uid}`,
      JSON.stringify({
        lat: fix.lat,
        lng: fix.lng,
        accuracy: fix.accuracy,
        timestampMs: fix.timestampMs || Date.now()
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

export function getCachedGoodGpsFix(
  uid: string,
  maxAccuracyM = 150,
  nowMs = Date.now(),
  maxAgeMs = GOOD_GPS_MAX_AGE_MS
): (GpsFixSample & { ageMinutes: number }) | null {
  if (!uid || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`${GOOD_GPS_CACHE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<GpsFixSample>;
    if (
      typeof parsed.lat !== 'number' ||
      typeof parsed.lng !== 'number' ||
      typeof parsed.accuracy !== 'number' ||
      typeof parsed.timestampMs !== 'number'
    ) {
      return null;
    }
    const ageMs = nowMs - parsed.timestampMs;
    if (ageMs < 0 || ageMs > maxAgeMs || parsed.accuracy > maxAccuracyM) {
      return null;
    }
    return {
      lat: parsed.lat,
      lng: parsed.lng,
      accuracy: parsed.accuracy,
      timestampMs: parsed.timestampMs,
      ageMinutes: Math.max(0, Math.round(ageMs / 60000))
    };
  } catch {
    return null;
  }
}

export interface GpsEligibilityResult {
  allowed: boolean;
  inArea: boolean;
  overlapInArea: boolean;
  softWarning: boolean;
  hardBlocked: boolean;
  canUseIndoorFallback: boolean;
  indoorFallbackActive: boolean;
  softMaxAccuracyM: number;
  indoorFallbackMaxAccuracyM: number;
  reason: string;
}

/**
 * Evaluates whether a GPS fix can be accepted for attendance submission.
 * - Inside schoolRadiusM: allows coarse indoor/Wi-Fi fixes up to max(maxGpsAccuracyM * 5, 500) m
 *   automatically with a soft warning (entered in review queue, zero staff lockout).
 * - When indoors with extreme Wi-Fi/cell drift (<= max(maxGpsAccuracyM * 10, 1200) m) or when the
 *   GPS uncertainty circle overlaps the school perimeter, offers a one-tap indoor fallback
 *   ("Mode Indoor + Tinjauan") alongside QR Gate instead of dead-end hard blocking.
 */
export function evaluateGpsCheckInEligibility(params: {
  distanceM: number;
  schoolRadiusM: number;
  accuracyM: number;
  maxGpsAccuracyM: number;
  allowOutsideGeofence: boolean;
  verifiedByQrCode?: boolean;
  indoorFallbackConfirmed?: boolean;
}): GpsEligibilityResult {
  const safeRadius = Math.max(10, Number(params.schoolRadiusM) || 200);
  const safeMaxAcc = Math.max(10, Number(params.maxGpsAccuracyM) || 100);
  const safeDist = Math.max(0, Number(params.distanceM) || 0);
  const safeAcc = Math.max(1, Number(params.accuracyM) || 1);
  const directInArea = safeDist <= safeRadius;
  const overlapInArea =
    !directInArea && (safeDist - safeAcc <= safeRadius || safeDist <= safeRadius + 75);
  const inArea = Boolean(params.verifiedByQrCode) || directInArea;
  const softMaxAccuracyM = Math.max(safeMaxAcc * 5, 500);
  const indoorFallbackMaxAccuracyM = Math.max(safeMaxAcc * 10, 1200);

  if (params.verifiedByQrCode) {
    return {
      allowed: true,
      inArea: true,
      overlapInArea: false,
      softWarning: false,
      hardBlocked: false,
      canUseIndoorFallback: false,
      indoorFallbackActive: false,
      softMaxAccuracyM,
      indoorFallbackMaxAccuracyM,
      reason: ''
    };
  }

  if (directInArea) {
    if (safeAcc <= safeMaxAcc) {
      return {
        allowed: true,
        inArea: true,
        overlapInArea: false,
        softWarning: false,
        hardBlocked: false,
        canUseIndoorFallback: false,
        indoorFallbackActive: false,
        softMaxAccuracyM,
        indoorFallbackMaxAccuracyM,
        reason: ''
      };
    }
    if (safeAcc <= softMaxAccuracyM) {
      return {
        allowed: true,
        inArea: true,
        overlapInArea: false,
        softWarning: true,
        hardBlocked: false,
        canUseIndoorFallback: false,
        indoorFallbackActive: false,
        softMaxAccuracyM,
        indoorFallbackMaxAccuracyM,
        reason: ''
      };
    }
    if (safeAcc <= indoorFallbackMaxAccuracyM) {
      if (params.indoorFallbackConfirmed) {
        return {
          allowed: true,
          inArea: true,
          overlapInArea: false,
          softWarning: true,
          hardBlocked: false,
          canUseIndoorFallback: true,
          indoorFallbackActive: true,
          softMaxAccuracyM,
          indoorFallbackMaxAccuracyM,
          reason: ''
        };
      }
      return {
        allowed: false,
        inArea: true,
        overlapInArea: false,
        softWarning: false,
        hardBlocked: false,
        canUseIndoorFallback: true,
        indoorFallbackActive: false,
        softMaxAccuracyM,
        indoorFallbackMaxAccuracyM,
        reason: `Akurasi GPS di dalam ruangan lemah (±${Math.round(safeAcc)} m). Aktifkan Mode Indoor (+Tinjauan), pindah ke area terbuka, atau pakai QR Gerbang.`
      };
    }
    return {
      allowed: false,
      inArea: true,
      overlapInArea: false,
      softWarning: false,
      hardBlocked: true,
      canUseIndoorFallback: false,
      indoorFallbackActive: false,
      softMaxAccuracyM,
      indoorFallbackMaxAccuracyM,
      reason: `Akurasi GPS terlalu rendah (±${Math.round(safeAcc)} m). Batas maksimal indoor ±${indoorFallbackMaxAccuracyM} m.`
    };
  }

  // Outside direct geofence radius, check if GPS accuracy radius overlaps school area (indoor Wi-Fi drift)
  if (overlapInArea && safeAcc <= indoorFallbackMaxAccuracyM) {
    if (params.indoorFallbackConfirmed) {
      return {
        allowed: true,
        inArea: false,
        overlapInArea: true,
        softWarning: true,
        hardBlocked: false,
        canUseIndoorFallback: true,
        indoorFallbackActive: true,
        softMaxAccuracyM,
        indoorFallbackMaxAccuracyM,
        reason: ''
      };
    }
    if (!params.allowOutsideGeofence || safeAcc > safeMaxAcc) {
      return {
        allowed: false,
        inArea: false,
        overlapInArea: true,
        softWarning: false,
        hardBlocked: false,
        canUseIndoorFallback: true,
        indoorFallbackActive: false,
        softMaxAccuracyM,
        indoorFallbackMaxAccuracyM,
        reason: `Jarak terbaca ${Math.round(safeDist)} m dengan akurasi ±${Math.round(safeAcc)} m (masih menjangkau area sekolah). Aktifkan Mode Indoor (+Tinjauan), perbarui GPS, atau gunakan QR Gerbang.`
      };
    }
  }

  if (safeAcc > safeMaxAcc) {
    return {
      allowed: false,
      inArea: false,
      overlapInArea: false,
      softWarning: false,
      hardBlocked: true,
      canUseIndoorFallback: false,
      indoorFallbackActive: false,
      softMaxAccuracyM,
      indoorFallbackMaxAccuracyM,
      reason: `Akurasi GPS terlalu rendah (±${Math.round(safeAcc)} m) untuk lokasi di luar area sekolah. Maksimal ±${safeMaxAcc} m.`
    };
  }

  if (!params.allowOutsideGeofence) {
    return {
      allowed: false,
      inArea: false,
      overlapInArea: false,
      softWarning: false,
      hardBlocked: true,
      canUseIndoorFallback: false,
      indoorFallbackActive: false,
      indoorFallbackMaxAccuracyM,
      softMaxAccuracyM,
      reason: `Anda berada di luar area sekolah (${Math.round(safeDist)} m dari sekolah). Maksimal radius ${safeRadius} m.`
    };
  }

  return {
    allowed: true,
    inArea: false,
    overlapInArea: false,
    softWarning: false,
    hardBlocked: false,
    canUseIndoorFallback: false,
    indoorFallbackActive: false,
    softMaxAccuracyM,
    indoorFallbackMaxAccuracyM,
    reason: ''
  };
}

/**
 * Automatically resolves the best trustworthy location when indoor morning GPS
 * suffers from poor accuracy, Wi-Fi/cellular tower drift, or indoor timeout:
 * 1. Combines multiple live samples using inverse-variance weighted centroid.
 * 2. Blends coarse cellular fixes with a consistent verified in-school cache anchor.
 * 3. Automatically activates indoor/cellular estimation when overlapping school geofence.
 * 4. Automatically falls back to recent in-school cache on GPS timeout/unavailable (never on permission denial).
 * 5. Never spoofs genuine outside-school precision fixes.
 */
export function resolveSmartGpsFallback(params: {
  liveSamples: readonly GpsFixSample[];
  cachedFix: (GpsFixSample & { ageMinutes?: number }) | null;
  schoolLat: number;
  schoolLng: number;
  schoolRadiusM: number;
  maxGpsAccuracyM: number;
  allowOutsideGeofence: boolean;
  isMorningWindow?: boolean;
  networkHint?: { effectiveType?: string; rtt?: number; downlink?: number } | null;
  fallbackErrorCode?: number | null;
}): SmartGpsResolutionResult {
  const safeRadius = Math.max(10, Number(params.schoolRadiusM) || 200);
  const safeMaxAcc = Math.max(10, Number(params.maxGpsAccuracyM) || 100);
  const indoorFallbackMaxAccuracyM = Math.max(safeMaxAcc * 10, 1200);

  const cached = params.cachedFix;
  const cachedValid = Boolean(
    cached &&
      Number.isFinite(cached.lat) &&
      Number.isFinite(cached.lng) &&
      Math.abs(cached.lat) <= 90 &&
      Math.abs(cached.lng) <= 180 &&
      Number.isFinite(cached.accuracy) &&
      cached.accuracy > 0
  );
  const cachedDist =
    cachedValid && cached
      ? haversineDistance(cached.lat, cached.lng, params.schoolLat, params.schoolLng)
      : Infinity;
  const cachedInsideSchool = cachedValid && cachedDist <= safeRadius;

  const smartLive = estimateSmartIndoorPosition(params.liveSamples);
  const netSuffix = params.networkHint?.effectiveType
    ? ` (${String(params.networkHint.effectiveType).toUpperCase()})`
    : '';

  if (smartLive) {
    const liveDist = haversineDistance(
      smartLive.lat,
      smartLive.lng,
      params.schoolLat,
      params.schoolLng
    );
    const evalLive = evaluateGpsCheckInEligibility({
      distanceM: liveDist,
      schoolRadiusM: safeRadius,
      accuracyM: smartLive.accuracy,
      maxGpsAccuracyM: safeMaxAcc,
      allowOutsideGeofence: params.allowOutsideGeofence,
      indoorFallbackConfirmed: false
    });

    const cachedConsistentWithLive = Boolean(
      cachedInsideSchool &&
        cached &&
        haversineDistance(smartLive.lat, smartLive.lng, cached.lat, cached.lng) <=
          smartLive.accuracy + safeRadius + 100
    );

    if (evalLive.allowed && !evalLive.softWarning) {
      const isMulti = smartLive.method === 'MULTI_SAMPLE_CENTROID';
      return {
        resolved: true,
        lat: smartLive.lat,
        lng: smartLive.lng,
        accuracy: smartLive.accuracy,
        source: isMulti ? 'GPS_MULTI_SAMPLE' : 'GPS_PRESISI',
        autoIndoorActivated: false,
        sampleCount: smartLive.usedCount,
        title: isMulti
          ? `GPS Terkalibrasi (${smartLive.usedCount} sampel)`
          : 'GPS Presisi Terverifikasi',
        description: isMulti
          ? `Posisi dirata-ratakan berbobot dari ${smartLive.usedCount} bacaan sinyal (±${smartLive.accuracy} m).`
          : `Lokasi akurat terbaca langsung (±${smartLive.accuracy} m).`,
        noteTag: ''
      };
    }

    if (evalLive.allowed && evalLive.softWarning) {
      if (cachedConsistentWithLive && cached && smartLive.accuracy > safeMaxAcc * 1.5) {
        const cacheSigma = Math.max(60, Math.round(cached.accuracy * 2));
        const fused = estimateSmartIndoorPosition([
          smartLive,
          { lat: cached.lat, lng: cached.lng, accuracy: cacheSigma }
        ]);
        const lat = fused ? fused.lat : cached.lat;
        const lng = fused ? fused.lng : cached.lng;
        const honestAcc = Math.min(
          indoorFallbackMaxAccuracyM,
          Math.max(fused ? fused.accuracy : cacheSigma, Math.round(safeMaxAcc * 1.15))
        );
        return {
          resolved: true,
          lat,
          lng,
          accuracy: honestAcc,
          source: 'SMART_CACHE_ANCHOR',
          autoIndoorActivated: true,
          sampleCount: smartLive.usedCount,
          title: `Estimasi Seluler + Titik Sekolah Otomatis (±${honestAcc} m)`,
          description: `Sinyal Wi-Fi/seluler${netSuffix} dipadukan otomatis dengan titik akurat sekolah terakhir untuk menjaga presisi dalam ruangan.`,
          noteTag: `[Estimasi Seluler+Titik Sekolah ±${honestAcc}m]`
        };
      }

      return {
        resolved: true,
        lat: smartLive.lat,
        lng: smartLive.lng,
        accuracy: smartLive.accuracy,
        source: 'CELLULAR_INDOOR_ESTIMATE',
        autoIndoorActivated: false,
        sampleCount: smartLive.usedCount,
        title: `Estimasi Sinyal Indoor / Seluler (±${smartLive.accuracy} m)`,
        description: `Posisi dalam area sekolah terbaca lewat jaringan Wi-Fi/seluler${netSuffix}. Absensi dapat langsung disimpan (masuk Tinjauan).`,
        noteTag: `[Estimasi Seluler/Indoor ±${smartLive.accuracy}m]`
      };
    }

    if (!evalLive.allowed && evalLive.canUseIndoorFallback) {
      if (cachedConsistentWithLive && cached) {
        const cacheSigma = Math.max(80, Math.round(cached.accuracy * 2.5));
        const fused = estimateSmartIndoorPosition([
          smartLive,
          { lat: cached.lat, lng: cached.lng, accuracy: cacheSigma }
        ]);
        const lat = fused ? fused.lat : cached.lat;
        const lng = fused ? fused.lng : cached.lng;
        const honestAcc = Math.min(
          indoorFallbackMaxAccuracyM,
          Math.max(fused ? fused.accuracy : cacheSigma, Math.round(safeMaxAcc * 1.25))
        );
        return {
          resolved: true,
          lat,
          lng,
          accuracy: honestAcc,
          source: 'SMART_CACHE_ANCHOR',
          autoIndoorActivated: true,
          sampleCount: smartLive.usedCount,
          title: `Estimasi Seluler + Titik Sekolah Otomatis (±${honestAcc} m)`,
          description: `Akurasi dalam ruangan lemah; sistem memadukan sinyal seluler${netSuffix} dengan titik akurat sekolah terakhir agar absensi pagi tetap lancar.`,
          noteTag: `[Estimasi Seluler+Titik Sekolah ±${honestAcc}m]`
        };
      }

      return {
        resolved: true,
        lat: smartLive.lat,
        lng: smartLive.lng,
        accuracy: smartLive.accuracy,
        source: 'CELLULAR_INDOOR_ESTIMATE',
        autoIndoorActivated: true,
        sampleCount: smartLive.usedCount,
        title: `Estimasi Seluler / Indoor Otomatis (±${smartLive.accuracy} m)`,
        description: `Sinyal dalam ruangan${netSuffix} masih menjangkau radius sekolah. Mode Estimasi Indoor aktif otomatis dan ditandai untuk Tinjauan Admin.`,
        noteTag: `[Estimasi Seluler/Indoor ±${smartLive.accuracy}m]`
      };
    }

    if (
      smartLive.accuracy > indoorFallbackMaxAccuracyM &&
      cachedConsistentWithLive &&
      cached
    ) {
      const cacheSigma = Math.max(90, Math.round(cached.accuracy * 3));
      const fused = estimateSmartIndoorPosition([
        smartLive,
        { lat: cached.lat, lng: cached.lng, accuracy: cacheSigma }
      ]);
      const lat = fused ? fused.lat : cached.lat;
      const lng = fused ? fused.lng : cached.lng;
      const honestAcc = Math.min(
        indoorFallbackMaxAccuracyM,
        Math.max(150, Math.round(smartLive.accuracy * 0.25))
      );
      return {
        resolved: true,
        lat,
        lng,
        accuracy: honestAcc,
        source: 'SMART_CACHE_ANCHOR',
        autoIndoorActivated: true,
        sampleCount: smartLive.usedCount,
        title: `Estimasi Seluler + Titik Sekolah Otomatis (±${honestAcc} m)`,
        description: `Menara seluler${netSuffix} mengirim radius lebar (±${smartLive.accuracy} m) yang mencakup titik akurat sekolah Anda sebelumnya.`,
        noteTag: `[Estimasi Seluler+Titik Sekolah ±${honestAcc}m]`
      };
    }

    return {
      resolved: false,
      lat: smartLive.lat,
      lng: smartLive.lng,
      accuracy: smartLive.accuracy,
      source: null,
      autoIndoorActivated: false,
      sampleCount: smartLive.usedCount,
      title: '',
      description: '',
      noteTag: ''
    };
  }

  if (params.fallbackErrorCode !== 1 && cachedInsideSchool && cached) {
    const honestAcc = Math.min(
      indoorFallbackMaxAccuracyM,
      Math.max(Math.round(cached.accuracy * 2), params.isMorningWindow ? 120 : 150)
    );
    return {
      resolved: true,
      lat: cached.lat,
      lng: cached.lng,
      accuracy: honestAcc,
      source: 'AUTO_CACHE_FALLBACK',
      autoIndoorActivated: true,
      sampleCount: 0,
      title: `Fallback Titik Sekolah Otomatis (±${honestAcc} m)`,
      description: `GPS langsung gagal merespons di dalam ruangan; sistem memakai titik akurat sekolah Anda (${cached.ageMinutes ?? 0} mnt lalu) dengan penanda Tinjauan.`,
      noteTag: `[Fallback Titik Sekolah ±${honestAcc}m]`
    };
  }

  return {
    resolved: false,
    lat: 0,
    lng: 0,
    accuracy: 0,
    source: null,
    autoIndoorActivated: false,
    sampleCount: 0,
    title: '',
    description: '',
    noteTag: ''
  };
}

const TIME_HHMM_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const SIMPLE_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface FormValidationResult<F extends string = string> {
  valid: boolean;
  reason: string;
  field?: F;
}

/** Extracts a non-empty user-facing error message from an unknown thrown value. */
export function extractActionErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error) {
    const msg = error.message.trim();
    if (msg && msg !== '[object Object]') return msg;
  } else if (typeof error === 'string') {
    const msg = error.trim();
    if (msg && msg !== '[object Object]') return msg;
  } else if (error && typeof error === 'object' && 'message' in error) {
    const raw = String((error as { message?: unknown }).message ?? '').trim();
    if (raw && raw !== '[object Object]') return raw;
  }
  return fallback;
}

export function validateAttendanceSubmissionInput(params: {
  isInactive: boolean;
  hasEffectiveGps: boolean;
  gpsEligibilityAllowed: boolean;
  gpsEligibilityReason?: string;
  outsideNoteValid: boolean;
  outsideNoteReason?: string;
  earlyNoteValid: boolean;
  earlyNoteReason?: string;
  hasPhotoData: boolean;
  hasSignature: boolean;
}): FormValidationResult<'account' | 'gps' | 'catatan' | 'photo' | 'signature'> {
  if (params.isInactive) {
    return {
      valid: false,
      field: 'account',
      reason: 'Akun Anda berstatus Nonaktif. Pencatatan absensi dinonaktifkan sementara.'
    };
  }
  if (!params.hasEffectiveGps) {
    return {
      valid: false,
      field: 'gps',
      reason: 'Ambil lokasi GPS terlebih dahulu (atau verifikasi QR Gerbang jika sinyal lemah).'
    };
  }
  if (!params.gpsEligibilityAllowed) {
    return {
      valid: false,
      field: 'gps',
      reason: params.gpsEligibilityReason || 'Lokasi GPS belum memenuhi syarat untuk menyimpan absensi.'
    };
  }
  if (!params.outsideNoteValid) {
    return {
      valid: false,
      field: 'catatan',
      reason: params.outsideNoteReason || 'Catatan alasan luar radius wajib diisi minimal 5 karakter.'
    };
  }
  if (!params.earlyNoteValid) {
    return {
      valid: false,
      field: 'catatan',
      reason: params.earlyNoteReason || 'Catatan alasan pulang lebih awal wajib diisi minimal 5 karakter.'
    };
  }
  if (!params.hasPhotoData) {
    return {
      valid: false,
      field: 'photo',
      reason: 'Foto selfie kehadiran wajib dilampirkan.'
    };
  }
  if (!params.hasSignature) {
    return {
      valid: false,
      field: 'signature',
      reason: 'Tanda tangan digital wajib digambar.'
    };
  }
  return { valid: true, reason: '' };
}

export function validateLeaveRequestForm(params: {
  isInactive: boolean;
  mulai: string;
  selesai: string;
  alasan: string;
  overlappingLabel?: string;
  quotaExceededReason?: string;
}): FormValidationResult<'account' | 'mulai' | 'selesai' | 'alasan'> {
  if (params.isInactive) {
    return {
      valid: false,
      field: 'account',
      reason: 'Akun berstatus Nonaktif tidak dapat mengirim pengajuan baru.'
    };
  }
  if (!DATE_PATTERN.test((params.mulai || '').trim())) {
    return { valid: false, field: 'mulai', reason: 'Tanggal mulai wajib dipilih dengan format yang valid.' };
  }
  if (!DATE_PATTERN.test((params.selesai || '').trim())) {
    return { valid: false, field: 'selesai', reason: 'Tanggal selesai wajib dipilih dengan format yang valid.' };
  }
  if (params.selesai < params.mulai) {
    return {
      valid: false,
      field: 'selesai',
      reason: 'Tanggal selesai tidak boleh lebih awal dari tanggal mulai.'
    };
  }
  if (params.overlappingLabel) {
    return {
      valid: false,
      field: 'mulai',
      reason: params.overlappingLabel
    };
  }
  if (params.quotaExceededReason) {
    return {
      valid: false,
      field: 'selesai',
      reason: params.quotaExceededReason
    };
  }
  if ((params.alasan || '').trim().length < 5) {
    return {
      valid: false,
      field: 'alasan',
      reason: 'Alasan pengajuan wajib diisi minimal 5 karakter (bukan hanya spasi).'
    };
  }
  return { valid: true, reason: '' };
}

export function validateCorrectionRequestForm(params: {
  isInactive: boolean;
  tanggal: string;
  todayStr?: string;
  waktuLokal: string;
  alasan: string;
  hasFileData: boolean;
  blockingConflictReason?: string;
}): FormValidationResult<'account' | 'tanggal' | 'waktuLokal' | 'alasan' | 'file'> {
  if (params.isInactive) {
    return {
      valid: false,
      field: 'account',
      reason: 'Akun berstatus Nonaktif tidak dapat mengajukan klaim koreksi absen.'
    };
  }
  const cleanDate = (params.tanggal || '').trim();
  if (!DATE_PATTERN.test(cleanDate)) {
    return { valid: false, field: 'tanggal', reason: 'Tanggal koreksi wajib dipilih.' };
  }
  if (params.todayStr && cleanDate > params.todayStr) {
    return {
      valid: false,
      field: 'tanggal',
      reason: 'Tanggal koreksi tidak boleh melebihi tanggal hari ini.'
    };
  }
  if (!TIME_HHMM_PATTERN.test((params.waktuLokal || '').trim())) {
    return { valid: false, field: 'waktuLokal', reason: 'Jam kehadiran usulan wajib diisi (format JJ:MM).' };
  }
  if (params.blockingConflictReason) {
    return {
      valid: false,
      field: 'tanggal',
      reason: params.blockingConflictReason
    };
  }
  if ((params.alasan || '').trim().length < 5) {
    return {
      valid: false,
      field: 'alasan',
      reason: 'Alasan koreksi absen wajib diisi minimal 5 karakter (bukan hanya spasi).'
    };
  }
  if (!params.hasFileData) {
    return {
      valid: false,
      field: 'file',
      reason: 'Bukti pendukung (foto/PDF) wajib dilampirkan untuk pengajuan klaim koreksi absen.'
    };
  }
  return { valid: true, reason: '' };
}

export function validatePersonalProfileForm(params: {
  nama: string;
}): FormValidationResult<'nama'> {
  if ((params.nama || '').trim().length < 2) {
    return {
      valid: false,
      field: 'nama',
      reason: 'Nama lengkap wajib diisi minimal 2 karakter (tidak boleh hanya spasi).'
    };
  }
  return { valid: true, reason: '' };
}

export function validateEmployeeForm(params: {
  nama: string;
  nipNik: string;
  email?: string;
}): FormValidationResult<'nama' | 'nipNik' | 'email'> {
  if ((params.nama || '').trim().length < 2) {
    return {
      valid: false,
      field: 'nama',
      reason: 'Nama lengkap pegawai wajib diisi minimal 2 karakter.'
    };
  }
  if ((params.nipNik || '').trim().length < 1) {
    return {
      valid: false,
      field: 'nipNik',
      reason: 'NIP / NIK pegawai wajib diisi (tidak boleh kosong atau hanya spasi).'
    };
  }
  const cleanEmail = (params.email || '').trim();
  if (cleanEmail && !SIMPLE_EMAIL_PATTERN.test(cleanEmail)) {
    return {
      valid: false,
      field: 'email',
      reason: 'Format email Google pegawai tidak valid.'
    };
  }
  return { valid: true, reason: '' };
}

export function validateAnnouncementForm(params: {
  judul: string;
  isi: string;
}): FormValidationResult<'judul' | 'isi'> {
  if ((params.judul || '').trim().length < 3) {
    return {
      valid: false,
      field: 'judul',
      reason: 'Judul pengumuman wajib diisi minimal 3 karakter.'
    };
  }
  if ((params.isi || '').trim().length < 5) {
    return {
      valid: false,
      field: 'isi',
      reason: 'Isi pengumuman wajib diisi minimal 5 karakter.'
    };
  }
  return { valid: true, reason: '' };
}

export function validateHolidayForm(params: {
  tanggal: string;
  keterangan: string;
}): FormValidationResult<'tanggal' | 'keterangan'> {
  if (!DATE_PATTERN.test((params.tanggal || '').trim())) {
    return {
      valid: false,
      field: 'tanggal',
      reason: 'Tanggal hari libur wajib dipilih.'
    };
  }
  if ((params.keterangan || '').trim().length < 2) {
    return {
      valid: false,
      field: 'keterangan',
      reason: 'Keterangan hari libur wajib diisi minimal 2 karakter.'
    };
  }
  return { valid: true, reason: '' };
}

export function validateQuickCorrectionForm(params: {
  waktuLokal: string;
  alasan: string;
}): FormValidationResult<'waktuLokal' | 'alasan'> {
  if (!TIME_HHMM_PATTERN.test((params.waktuLokal || '').trim())) {
    return {
      valid: false,
      field: 'waktuLokal',
      reason: 'Jam koreksi wajib diisi dengan format JJ:MM yang valid.'
    };
  }
  if ((params.alasan || '').trim().length < 5) {
    return {
      valid: false,
      field: 'alasan',
      reason: 'Alasan koreksi wajib diisi minimal 5 karakter (bukan hanya spasi).'
    };
  }
  return { valid: true, reason: '' };
}

export function isDelegationActiveOnDate(
  delegation: ApprovalDelegationConfig | null | undefined,
  dateStr: string,
  uid?: string
): boolean {
  if (!delegation || !delegation.enabled) return false;
  if (!delegation.delegateUid) return false;
  if (!DATE_PATTERN.test(dateStr)) return false;
  if (!DATE_PATTERN.test(delegation.startDate) || !DATE_PATTERN.test(delegation.endDate)) {
    return false;
  }
  if (dateStr < delegation.startDate || dateStr > delegation.endDate) return false;
  if (uid !== undefined) {
    return delegation.delegateUid === uid;
  }
  return true;
}

export function formatApproverWithDelegation(actorNama: string, isDelegateActive: boolean): string {
  const cleanName = (actorNama || 'Pejabat Sekolah').trim();
  if (!isDelegateActive) {
    return cleanName.slice(0, 120);
  }
  const suffix = ' (Plh. Kepsek)';
  return `${cleanName.slice(0, 120 - suffix.length)}${suffix}`;
}

export function validateApprovalDelegationForm(params: {
  delegateUid: string;
  startDate: string;
  endDate: string;
  reason: string;
}): FormValidationResult<'delegateUid' | 'startDate' | 'endDate' | 'reason'> {
  if (!(params.delegateUid || '').trim()) {
    return {
      valid: false,
      field: 'delegateUid',
      reason: 'Pilih pegawai yang diberi mandat Plh. Kepala Sekolah.'
    };
  }
  if (!DATE_PATTERN.test((params.startDate || '').trim())) {
    return {
      valid: false,
      field: 'startDate',
      reason: 'Tanggal mulai delegasi wajib dipilih.'
    };
  }
  if (!DATE_PATTERN.test((params.endDate || '').trim())) {
    return {
      valid: false,
      field: 'endDate',
      reason: 'Tanggal berakhir delegasi wajib dipilih.'
    };
  }
  if (params.endDate < params.startDate) {
    return {
      valid: false,
      field: 'endDate',
      reason: 'Tanggal berakhir delegasi tidak boleh lebih awal dari tanggal mulai.'
    };
  }
  if ((params.reason || '').trim().length < 5) {
    return {
      valid: false,
      field: 'reason',
      reason: 'Alasan atau dasar penugasan Plh. wajib diisi minimal 5 karakter.'
    };
  }
  return { valid: true, reason: '' };
}

export function validateStaffShiftForm(params: {
  pegawaiId: string;
  label: string;
  startDate: string;
  endDate: string;
  jamMasuk: string;
  jamPulang: string;
  toleransiMenit: number | string;
  days: DayKey[];
}): FormValidationResult<'pegawaiId' | 'label' | 'startDate' | 'endDate' | 'jamMasuk' | 'jamPulang' | 'toleransiMenit' | 'days'> {
  if (!(params.pegawaiId || '').trim()) {
    return {
      valid: false,
      field: 'pegawaiId',
      reason: 'Pilih pegawai yang akan diatur jadwal shift khususnya.'
    };
  }
  if ((params.label || '').trim().length < 2) {
    return {
      valid: false,
      field: 'label',
      reason: 'Nama shift atau tugas khusus wajib diisi minimal 2 karakter.'
    };
  }
  if (!DATE_PATTERN.test((params.startDate || '').trim())) {
    return {
      valid: false,
      field: 'startDate',
      reason: 'Tanggal mulai shift wajib dipilih.'
    };
  }
  if (!DATE_PATTERN.test((params.endDate || '').trim())) {
    return {
      valid: false,
      field: 'endDate',
      reason: 'Tanggal selesai shift wajib dipilih.'
    };
  }
  if (params.endDate < params.startDate) {
    return {
      valid: false,
      field: 'endDate',
      reason: 'Tanggal selesai tidak boleh sebelum tanggal mulai.'
    };
  }
  if (!TIME_HHMM_PATTERN.test((params.jamMasuk || '').trim())) {
    return {
      valid: false,
      field: 'jamMasuk',
      reason: 'Jam masuk shift harus menggunakan format JJ:MM.'
    };
  }
  if (!TIME_HHMM_PATTERN.test((params.jamPulang || '').trim())) {
    return {
      valid: false,
      field: 'jamPulang',
      reason: 'Jam pulang shift harus menggunakan format JJ:MM.'
    };
  }
  if (params.jamPulang <= params.jamMasuk) {
    return {
      valid: false,
      field: 'jamPulang',
      reason: 'Jam pulang shift harus lebih akhir dari jam masuk.'
    };
  }
  const tol = Number(params.toleransiMenit);
  if (!Number.isFinite(tol) || tol < 0 || tol > 120) {
    return {
      valid: false,
      field: 'toleransiMenit',
      reason: 'Toleransi keterlambatan harus antara 0 hingga 120 menit.'
    };
  }
  if (!Array.isArray(params.days) || params.days.length === 0) {
    return {
      valid: false,
      field: 'days',
      reason: 'Pilih minimal 1 hari kerja untuk shift khusus ini.'
    };
  }
  return { valid: true, reason: '' };
}

export const CLIENT_DEVICE_ID_STORAGE_KEY = 'smasi_device_id';

/** Generates an 8-character uppercase alphanumeric device fingerprint identifier. */
export function generateShortDeviceId(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(8);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 8; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let id = '';
  for (let i = 0; i < 8; i++) {
    id += chars[bytes[i] % chars.length];
  }
  return id;
}

/** Reads or initializes the persistent device identifier in browser localStorage. */
export function getOrCreateClientDeviceId(): string {
  try {
    if (typeof localStorage !== 'undefined') {
      const existing = (localStorage.getItem(CLIENT_DEVICE_ID_STORAGE_KEY) || '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '');
      if (existing.length >= 6 && existing.length <= 24) {
        return existing;
      }
      const created = generateShortDeviceId();
      localStorage.setItem(CLIENT_DEVICE_ID_STORAGE_KEY, created);
      return created;
    }
  } catch {
    // Fallback if storage is disabled
  }
  return generateShortDeviceId();
}

/** Appends `[DEV:XXXXXXXX]` safely inside BLUEPRINT_LIMITS.DEVICE_MAX (300 chars). */
export function formatDeviceWithTag(
  userAgent: string,
  deviceId: string,
  maxLen = 300
): string {
  const cleanId = (deviceId || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 24);
  const cleanUa = String(userAgent || 'Browser')
    .replace(/\[DEV:[A-Z0-9_-]{4,24}\]/gi, '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!cleanId) {
    return (cleanUa || 'Browser').slice(0, maxLen);
  }
  const suffix = ` [DEV:${cleanId}]`;
  const allowedUaLen = Math.max(0, maxLen - suffix.length);
  const truncatedUa = (cleanUa || 'Browser').slice(0, allowedUaLen).trim();
  return `${truncatedUa}${suffix}`.slice(0, maxLen);
}

/** Extracts normalized `DEV:XXXXXXXX` tag from an attendance `device` string, or empty string if absent. */
export function extractDeviceTag(deviceStr?: string): string {
  const match = String(deviceStr || '').match(/\[DEV:([A-Z0-9_-]{4,24})\]/i);
  if (!match?.[1]) return '';
  return `DEV:${match[1].toUpperCase()}`;
}

