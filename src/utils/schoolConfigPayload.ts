import {
  BLUEPRINT_LIMITS,
  DailyScheduleMap,
  DEFAULT_SCHOOL_CONFIG,
  ScheduleOverride,
  SchoolConfig
} from '../types';
import {
  normalizeDailySchedule,
  normalizeScheduleOverrides,
  sanitizeText
} from './attendance';

export interface SchoolConfigFirestorePayload {
  schoolName: string;
  schoolAddress: string;
  schoolNpsn: string;
  schoolCity: string;
  kepsekNip: string;
  schoolLat: number;
  schoolLng: number;
  schoolRadiusM: number;
  maxGpsAccuracyM: number;
  jamMasuk: string;
  jamPulang: string;
  toleransiMenit: number;
  allowOutsideGeofence: boolean;
  requireLiveCameraOnly: boolean;
  timezone: string;
  kuotaCutiTahunan: number;
  dailySchedule: DailyScheduleMap;
  scheduleOverrides: ScheduleOverride[];
  sheetsSpreadsheetId: string;
  sheetsAutoBackup: boolean;
  sheetsLastSyncAt: string;
  updatedBy: string;
}

export function buildSchoolConfigData(
  actorUid: string,
  nextConfig: Omit<SchoolConfig, 'updatedBy' | 'updatedAt'>,
  fallbackSheetId = '',
  fallbackAutoBackup = false
): {
  safeSheetId: string;
  safeAutoBackup: boolean;
  data: SchoolConfigFirestorePayload;
} {
  const safeSheetId = String(nextConfig.sheetsSpreadsheetId ?? fallbackSheetId)
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 128);
  const safeAutoBackup =
    typeof nextConfig.sheetsAutoBackup === 'boolean'
      ? nextConfig.sheetsAutoBackup
      : fallbackAutoBackup;
  const safeLastSync =
    typeof nextConfig.sheetsLastSyncAt === 'string'
      ? nextConfig.sheetsLastSyncAt.trim().slice(0, 40)
      : '';

  const rawName = sanitizeText(nextConfig.schoolName, BLUEPRINT_LIMITS.SCHOOL_NAME_MAX);
  const safeName = rawName.length >= 2 ? rawName : DEFAULT_SCHOOL_CONFIG.schoolName;
  const rawLat = Number(nextConfig.schoolLat);
  const safeLat = Number.isFinite(rawLat)
    ? Math.max(-90, Math.min(90, rawLat))
    : DEFAULT_SCHOOL_CONFIG.schoolLat;
  const rawLng = Number(nextConfig.schoolLng);
  const safeLng = Number.isFinite(rawLng)
    ? Math.max(-180, Math.min(180, rawLng))
    : DEFAULT_SCHOOL_CONFIG.schoolLng;
  const rawRadius = Number(nextConfig.schoolRadiusM);
  const safeRadius = Number.isFinite(rawRadius)
    ? Math.max(10, Math.min(10000, Math.round(rawRadius)))
    : DEFAULT_SCHOOL_CONFIG.schoolRadiusM;
  const rawAccuracy = Number(nextConfig.maxGpsAccuracyM);
  const safeAccuracy = Number.isFinite(rawAccuracy)
    ? Math.max(10, Math.min(2000, Math.round(rawAccuracy)))
    : DEFAULT_SCHOOL_CONFIG.maxGpsAccuracyM;
  const rawToleransi = Number(nextConfig.toleransiMenit);
  const safeToleransi = Number.isFinite(rawToleransi)
    ? Math.max(0, Math.min(120, Math.round(rawToleransi)))
    : DEFAULT_SCHOOL_CONFIG.toleransiMenit;
  const rawKuota = Number(nextConfig.kuotaCutiTahunan);
  const safeKuota = Number.isFinite(rawKuota)
    ? Math.max(0, Math.min(60, Math.round(rawKuota)))
    : DEFAULT_SCHOOL_CONFIG.kuotaCutiTahunan;
  const safeTimezone =
    sanitizeText(nextConfig.timezone || DEFAULT_SCHOOL_CONFIG.timezone, 64) ||
    DEFAULT_SCHOOL_CONFIG.timezone;

  const safeJamMasuk = BLUEPRINT_LIMITS.TIME_PATTERN.test(nextConfig.jamMasuk)
    ? nextConfig.jamMasuk
    : '07:00';
  const safeJamPulang = BLUEPRINT_LIMITS.TIME_PATTERN.test(nextConfig.jamPulang)
    ? nextConfig.jamPulang
    : '14:00';

  const safeDailySchedule = normalizeDailySchedule(nextConfig.dailySchedule, {
    jamMasuk: safeJamMasuk,
    jamPulang: safeJamPulang,
    toleransiMenit: safeToleransi
  });

  const safeUpdatedBy = sanitizeText(actorUid, 128);

  return {
    safeSheetId,
    safeAutoBackup,
    data: {
      schoolName: safeName,
      schoolAddress: sanitizeText(nextConfig.schoolAddress || '', BLUEPRINT_LIMITS.SCHOOL_ADDRESS_MAX),
      schoolNpsn: sanitizeText(nextConfig.schoolNpsn || '', BLUEPRINT_LIMITS.SCHOOL_NPSN_MAX),
      schoolCity:
        sanitizeText(nextConfig.schoolCity || '', BLUEPRINT_LIMITS.SCHOOL_CITY_MAX) ||
        DEFAULT_SCHOOL_CONFIG.schoolCity ||
        'Tangerang',
      kepsekNip: sanitizeText(nextConfig.kepsekNip || '', BLUEPRINT_LIMITS.NIP_MAX),
      schoolLat: safeLat,
      schoolLng: safeLng,
      schoolRadiusM: safeRadius,
      maxGpsAccuracyM: safeAccuracy,
      jamMasuk: safeJamMasuk,
      jamPulang: safeJamPulang,
      toleransiMenit: safeToleransi,
      allowOutsideGeofence: Boolean(nextConfig.allowOutsideGeofence),
      requireLiveCameraOnly: Boolean(nextConfig.requireLiveCameraOnly),
      timezone: safeTimezone,
      kuotaCutiTahunan: safeKuota,
      dailySchedule: safeDailySchedule,
      scheduleOverrides: normalizeScheduleOverrides(nextConfig.scheduleOverrides),
      sheetsSpreadsheetId: safeSheetId,
      sheetsAutoBackup: safeAutoBackup,
      sheetsLastSyncAt: safeLastSync,
      updatedBy: safeUpdatedBy
    }
  };
}

const SHEET_ID_RULE_PATTERN = /^[a-zA-Z0-9_-]*$/;
const SCHOOL_CONFIG_REQUIRED_KEYS = [
  'schoolName',
  'schoolLat',
  'schoolLng',
  'schoolRadiusM',
  'maxGpsAccuracyM',
  'jamMasuk',
  'jamPulang',
  'toleransiMenit',
  'allowOutsideGeofence',
  'timezone',
  'kuotaCutiTahunan',
  'updatedBy'
] as const;

const SCHOOL_CONFIG_ALLOWED_KEYS = new Set<string>([
  'schoolName',
  'schoolAddress',
  'schoolNpsn',
  'schoolCity',
  'kepsekNip',
  'schoolLat',
  'schoolLng',
  'schoolRadiusM',
  'maxGpsAccuracyM',
  'jamMasuk',
  'jamPulang',
  'toleransiMenit',
  'allowOutsideGeofence',
  'requireLiveCameraOnly',
  'timezone',
  'kuotaCutiTahunan',
  'dailySchedule',
  'scheduleOverrides',
  'sheetsSpreadsheetId',
  'sheetsAutoBackup',
  'sheetsLastSyncAt',
  'updatedBy'
]);

const DAY_KEYS_REQUIRED = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
const DAY_SCHEDULE_KEYS = ['aktif', 'jamMasuk', 'jamPulang', 'toleransiMenit'] as const;
const OVERRIDE_KEYS = [
  'id',
  'label',
  'startDate',
  'endDate',
  'jamMasuk',
  'jamPulang',
  'toleransiMenit'
] as const;

export function validateSchoolConfigPayload(
  data: SchoolConfigFirestorePayload
): string[] {
  const issues: string[] = [];
  const rec = data as unknown as Record<string, unknown>;
  const keys = Object.keys(rec);

  for (const key of SCHOOL_CONFIG_REQUIRED_KEYS) {
    if (!(key in rec)) issues.push(`missing:${key}`);
  }
  for (const key of keys) {
    if (!SCHOOL_CONFIG_ALLOWED_KEYS.has(key)) issues.push(`unexpected:${key}`);
  }

  if (typeof data.schoolName !== 'string' || data.schoolName.length < 2 || data.schoolName.length > 120) {
    issues.push('schoolName');
  }
  if (typeof data.schoolAddress !== 'string' || data.schoolAddress.length > 240) {
    issues.push('schoolAddress');
  }
  if (typeof data.schoolNpsn !== 'string' || data.schoolNpsn.length > 32) {
    issues.push('schoolNpsn');
  }
  if (typeof data.schoolCity !== 'string' || data.schoolCity.length > 80) {
    issues.push('schoolCity');
  }
  if (typeof data.kepsekNip !== 'string' || data.kepsekNip.length > 40) {
    issues.push('kepsekNip');
  }
  if (typeof data.schoolLat !== 'number' || !Number.isFinite(data.schoolLat) || data.schoolLat < -90 || data.schoolLat > 90) {
    issues.push('schoolLat');
  }
  if (typeof data.schoolLng !== 'number' || !Number.isFinite(data.schoolLng) || data.schoolLng < -180 || data.schoolLng > 180) {
    issues.push('schoolLng');
  }
  if (typeof data.schoolRadiusM !== 'number' || !Number.isFinite(data.schoolRadiusM) || data.schoolRadiusM < 10 || data.schoolRadiusM > 10000) {
    issues.push('schoolRadiusM');
  }
  if (typeof data.maxGpsAccuracyM !== 'number' || !Number.isFinite(data.maxGpsAccuracyM) || data.maxGpsAccuracyM < 10 || data.maxGpsAccuracyM > 2000) {
    issues.push('maxGpsAccuracyM');
  }
  if (typeof data.jamMasuk !== 'string' || !BLUEPRINT_LIMITS.TIME_PATTERN.test(data.jamMasuk)) {
    issues.push('jamMasuk');
  }
  if (typeof data.jamPulang !== 'string' || !BLUEPRINT_LIMITS.TIME_PATTERN.test(data.jamPulang)) {
    issues.push('jamPulang');
  }
  if (typeof data.toleransiMenit !== 'number' || !Number.isFinite(data.toleransiMenit) || data.toleransiMenit < 0 || data.toleransiMenit > 120) {
    issues.push('toleransiMenit');
  }
  if (typeof data.allowOutsideGeofence !== 'boolean') {
    issues.push('allowOutsideGeofence');
  }
  if (typeof data.requireLiveCameraOnly !== 'boolean') {
    issues.push('requireLiveCameraOnly');
  }
  if (typeof data.timezone !== 'string' || data.timezone.length < 1 || data.timezone.length > 64) {
    issues.push('timezone');
  }
  if (typeof data.kuotaCutiTahunan !== 'number' || !Number.isFinite(data.kuotaCutiTahunan) || data.kuotaCutiTahunan < 0 || data.kuotaCutiTahunan > 60) {
    issues.push('kuotaCutiTahunan');
  }

  if (!data.dailySchedule || typeof data.dailySchedule !== 'object') {
    issues.push('dailySchedule');
  } else {
    const schedRec = data.dailySchedule as unknown as Record<string, Record<string, unknown>>;
    const schedKeys = Object.keys(schedRec);
    if (
      schedKeys.length !== DAY_KEYS_REQUIRED.length ||
      DAY_KEYS_REQUIRED.some(k => !(k in schedRec))
    ) {
      issues.push('dailySchedule.keys');
    } else {
      for (const dk of DAY_KEYS_REQUIRED) {
        const entry = schedRec[dk];
        const eKeys = entry && typeof entry === 'object' ? Object.keys(entry) : [];
        if (
          eKeys.length !== DAY_SCHEDULE_KEYS.length ||
          DAY_SCHEDULE_KEYS.some(k => !(k in entry)) ||
          typeof entry.aktif !== 'boolean' ||
          typeof entry.jamMasuk !== 'string' ||
          !BLUEPRINT_LIMITS.TIME_PATTERN.test(entry.jamMasuk) ||
          typeof entry.jamPulang !== 'string' ||
          !BLUEPRINT_LIMITS.TIME_PATTERN.test(entry.jamPulang) ||
          typeof entry.toleransiMenit !== 'number' ||
          !Number.isFinite(entry.toleransiMenit) ||
          entry.toleransiMenit < 0 ||
          entry.toleransiMenit > 120
        ) {
          issues.push(`dailySchedule.${dk}`);
        }
      }
    }
  }

  if (!Array.isArray(data.scheduleOverrides) || data.scheduleOverrides.length > 20) {
    issues.push('scheduleOverrides');
  } else if (data.scheduleOverrides.length > 0) {
    const ov = data.scheduleOverrides[0] as unknown as Record<string, unknown>;
    const ovKeys = ov && typeof ov === 'object' ? Object.keys(ov) : [];
    if (
      ovKeys.length !== OVERRIDE_KEYS.length ||
      OVERRIDE_KEYS.some(k => !(k in ov)) ||
      typeof ov.id !== 'string' ||
      !BLUEPRINT_LIMITS.ID_PATTERN.test(ov.id) ||
      typeof ov.label !== 'string' ||
      ov.label.length < 2 ||
      ov.label.length > 60 ||
      typeof ov.startDate !== 'string' ||
      !BLUEPRINT_LIMITS.DATE_PATTERN.test(ov.startDate) ||
      typeof ov.endDate !== 'string' ||
      !BLUEPRINT_LIMITS.DATE_PATTERN.test(ov.endDate) ||
      ov.endDate < ov.startDate ||
      typeof ov.jamMasuk !== 'string' ||
      !BLUEPRINT_LIMITS.TIME_PATTERN.test(ov.jamMasuk) ||
      typeof ov.jamPulang !== 'string' ||
      !BLUEPRINT_LIMITS.TIME_PATTERN.test(ov.jamPulang) ||
      typeof ov.toleransiMenit !== 'number' ||
      !Number.isFinite(ov.toleransiMenit) ||
      ov.toleransiMenit < 0 ||
      ov.toleransiMenit > 120
    ) {
      issues.push('scheduleOverrides[0]');
    }
  }

  if (
    typeof data.sheetsSpreadsheetId !== 'string' ||
    data.sheetsSpreadsheetId.length > 128 ||
    !SHEET_ID_RULE_PATTERN.test(data.sheetsSpreadsheetId)
  ) {
    issues.push('sheetsSpreadsheetId');
  }
  if (typeof data.sheetsAutoBackup !== 'boolean') {
    issues.push('sheetsAutoBackup');
  }
  if (typeof data.sheetsLastSyncAt !== 'string' || data.sheetsLastSyncAt.length > 40) {
    issues.push('sheetsLastSyncAt');
  }
  if (typeof data.updatedBy !== 'string' || data.updatedBy.length === 0 || data.updatedBy.length > 128) {
    issues.push('updatedBy');
  }

  return issues;
}

export interface SchoolConfigFormValues {
  schoolName: string;
  schoolLat: string;
  schoolLng: string;
  schoolRadiusM: string;
  maxGpsAccuracyM: string;
  jamMasuk: string;
  jamPulang: string;
  toleransiMenit: string;
  kuotaCutiTahunan: string;
}

export function validateSchoolConfigFormInput(form: SchoolConfigFormValues): string | null {
  const name = form.schoolName.trim();
  if (name.length < 2 || name.length > BLUEPRINT_LIMITS.SCHOOL_NAME_MAX) {
    return `Nama sekolah harus terdiri dari 2–${BLUEPRINT_LIMITS.SCHOOL_NAME_MAX} karakter.`;
  }
  if (!BLUEPRINT_LIMITS.TIME_PATTERN.test(form.jamMasuk)) {
    return 'Format Jam Masuk tidak valid (gunakan HH:MM).';
  }
  if (!BLUEPRINT_LIMITS.TIME_PATTERN.test(form.jamPulang)) {
    return 'Format Jam Pulang tidak valid (gunakan HH:MM).';
  }

  const checkNum = (
    raw: string,
    label: string,
    min: number,
    max: number
  ): string | null => {
    if (String(raw ?? '').trim() === '') {
      return `${label} wajib diisi.`;
    }
    const num = Number(raw);
    if (!Number.isFinite(num) || num < min || num > max) {
      return `${label} harus berupa angka antara ${min} sampai ${max}.`;
    }
    return null;
  };

  return (
    checkNum(form.toleransiMenit, 'Toleransi keterlambatan (menit)', 0, 120) ||
    checkNum(form.schoolLat, 'Latitude sekolah', -90, 90) ||
    checkNum(form.schoolLng, 'Longitude sekolah', -180, 180) ||
    checkNum(form.schoolRadiusM, 'Radius geofence (m)', 10, 10000) ||
    checkNum(form.maxGpsAccuracyM, 'Maks. akurasi GPS (m)', 10, 2000) ||
    checkNum(form.kuotaCutiTahunan, 'Kuota cuti tahunan', 0, 60)
  );
}

export function formatFirestoreActionError(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : String(error || '');
  const lower = raw.toLowerCase();
  if (lower.includes('quota exceeded') || lower.includes('resource-exhausted')) {
    return 'Batas kuota harian database Firestore tercapai. Coba kembali setelah reset kuota.';
  }
  if (lower.includes('missing or insufficient permissions') || lower.includes('permission-denied')) {
    return 'Izin penyimpanan ke database ditolak. Pastikan Anda masuk dengan akun Admin/Super Admin terverifikasi lalu muat ulang halaman.';
  }
  if (raw.startsWith('{') || raw.includes('"authInfo"')) {
    return fallback;
  }
  return raw || fallback;
}

