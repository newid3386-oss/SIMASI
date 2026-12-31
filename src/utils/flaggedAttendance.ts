import {
  Absensi,
  AttendanceReviewStatus,
  BLUEPRINT_LIMITS,
  DayKey,
  SchoolConfig,
  StaffShiftOverride
} from '../types';
import {
  findActiveScheduleOverride,
  getDayKeyForDateString,
  normalizeDailySchedule,
  parseTimeToMinutes
} from './attendance';
import { findActiveStaffShift } from './staffSchedule';
import { extractDeviceTag } from './opsTools';

export type AttendanceFlagCode =
  | 'LUAR_AREA'
  | 'TERLAMBAT'
  | 'PULANG_CEPAT'
  | 'OFFLINE_QUEUE'
  | 'GPS_RENDAH'
  | 'TITIP_ABSEN_SUSPECT';

export interface AttendanceFlagReason {
  code: AttendanceFlagCode;
  label: string;
  severity: 'high' | 'medium';
}

export interface FlaggedAttendanceItem {
  record: Absensi;
  flags: AttendanceFlagReason[];
  reviewState: 'MENUNGGU' | AttendanceReviewStatus;
  earlyMinutes: number;
}

export interface FlaggedQueueSummary {
  total: number;
  pending: number;
  verified: number;
  flagged: number;
  outsideArea: number;
  late: number;
  earlyCheckout: number;
  offlineQueued: number;
  lowAccuracy: number;
  deviceShared: number;
}

export const FLAG_LABEL_MAP: Record<AttendanceFlagCode, string> = {
  LUAR_AREA: 'Luar Radius',
  TERLAMBAT: 'Terlambat',
  PULANG_CEPAT: 'Pulang Cepat',
  OFFLINE_QUEUE: 'Antrian Offline',
  GPS_RENDAH: 'Akurasi GPS Rendah',
  TITIP_ABSEN_SUSPECT: 'Indikasi Titip Absen'
};

export function detectAttendanceFlags(
  record: Absensi,
  config: Pick<
    SchoolConfig,
    'jamMasuk' | 'jamPulang' | 'toleransiMenit' | 'maxGpsAccuracyM' | 'dailySchedule' | 'scheduleOverrides'
  >,
  staffShifts?: StaffShiftOverride[]
): { flags: AttendanceFlagReason[]; earlyMinutes: number } {
  const flags: AttendanceFlagReason[] = [];
  let earlyMinutes = 0;

  if (record.statusLokasi === 'LUAR_AREA') {
    flags.push({
      code: 'LUAR_AREA',
      label: `Luar Radius (${record.jarakM} m)`,
      severity: 'high'
    });
  }

  if (record.jenis === 'MASUK' && record.statusKehadiran === 'TERLAMBAT') {
    flags.push({
      code: 'TERLAMBAT',
      label: `Terlambat ${record.terlambatMenit} mnt`,
      severity: record.terlambatMenit >= 30 ? 'high' : 'medium'
    });
  }

  if (
    record.jenis === 'PULANG' &&
    BLUEPRINT_LIMITS.DATE_PATTERN.test(record.tanggal) &&
    BLUEPRINT_LIMITS.TIME_PATTERN.test(record.waktuLokal)
  ) {
    const dayKey: DayKey = getDayKeyForDateString(record.tanggal);
    const schedule = normalizeDailySchedule(config.dailySchedule, {
      jamMasuk: config.jamMasuk || '07:00',
      jamPulang: config.jamPulang || '14:00',
      toleransiMenit: config.toleransiMenit ?? 15
    });
    const baseDay = schedule[dayKey];
    const staffShift = findActiveStaffShift({
      staffShifts,
      userId: record.userId,
      nama: record.nama,
      dateStr: record.tanggal,
      dayKey
    });
    const override =
      !staffShift && baseDay.aktif
        ? findActiveScheduleOverride(record.tanggal, config.scheduleOverrides)
        : null;
    const isDayActive = Boolean(staffShift) || baseDay.aktif;
    const expectedPulang =
      staffShift?.jamPulang || override?.jamPulang || baseDay.jamPulang || config.jamPulang || '14:00';
    if (isDayActive) {
      const diff = parseTimeToMinutes(expectedPulang) - parseTimeToMinutes(record.waktuLokal);
      if (diff > 0) {
        earlyMinutes = Math.min(720, diff);
        flags.push({
          code: 'PULANG_CEPAT',
          label: `Pulang Cepat ${earlyMinutes} mnt`,
          severity: earlyMinutes >= 30 ? 'high' : 'medium'
        });
      }
    }
  }

  if ((record.catatan || '').includes('[Offline Queue]')) {
    flags.push({
      code: 'OFFLINE_QUEUE',
      label: 'Antrian Offline',
      severity: 'medium'
    });
  }

  const maxAcc = Math.max(10, Number(config.maxGpsAccuracyM) || 100);
  const noteText = record.catatan || '';
  const hasIndoorOrCellularTag =
    noteText.includes('[Estimasi Seluler') ||
    noteText.includes('[Fallback Titik Sekolah') ||
    noteText.includes('[Mode Indoor');
  if (Number(record.akurasiM) > Math.round(maxAcc * 0.75) || hasIndoorOrCellularTag) {
    const labelPrefix = noteText.includes('[Fallback Titik Sekolah')
      ? 'Fallback Sekolah'
      : noteText.includes('[Estimasi Seluler')
        ? 'Estimasi Seluler'
        : 'GPS';
    flags.push({
      code: 'GPS_RENDAH',
      label: `${labelPrefix} ±${Math.round(record.akurasiM)} m`,
      severity: Number(record.akurasiM) > maxAcc ? 'high' : 'medium'
    });
  }

  return { flags, earlyMinutes };
}

export function buildFlaggedAttendanceQueue(
  absensiList: Absensi[],
  config: Pick<
    SchoolConfig,
    'jamMasuk' | 'jamPulang' | 'toleransiMenit' | 'maxGpsAccuracyM' | 'dailySchedule' | 'scheduleOverrides'
  >,
  staffShifts?: StaffShiftOverride[]
): FlaggedAttendanceItem[] {
  // Cross-account same-day device sharing detection (anti-titip absen)
  const sharedDeviceUsers = new Map<string, Set<string>>();
  for (const record of absensiList) {
    const tag = extractDeviceTag(record.device);
    if (!tag || !record.tanggal) continue;
    const identity = (record.userId || record.nama || '').trim().toLowerCase();
    if (!identity) continue;
    const key = `${record.tanggal}::${tag}`;
    const existing = sharedDeviceUsers.get(key) || new Set<string>();
    existing.add(identity);
    sharedDeviceUsers.set(key, existing);
  }

  const items: FlaggedAttendanceItem[] = [];
  for (const record of absensiList) {
    const { flags, earlyMinutes } = detectAttendanceFlags(record, config, staffShifts);
    const tag = extractDeviceTag(record.device);
    if (tag && record.tanggal) {
      const usersOnDevice = sharedDeviceUsers.get(`${record.tanggal}::${tag}`);
      if (usersOnDevice && usersOnDevice.size >= 2) {
        flags.push({
          code: 'TITIP_ABSEN_SUSPECT',
          label: `Perangkat Sama (${usersOnDevice.size} Akun • ${tag})`,
          severity: 'high'
        });
      }
    }
    if (flags.length === 0) continue;
    items.push({
      record,
      flags,
      reviewState: record.reviewStatus || 'MENUNGGU',
      earlyMinutes
    });
  }

  const stateOrder: Record<FlaggedAttendanceItem['reviewState'], number> = {
    MENUNGGU: 0,
    DITANDAI: 1,
    TERVERIFIKASI: 2
  };

  items.sort((a, b) => {
    const sDiff = stateOrder[a.reviewState] - stateOrder[b.reviewState];
    if (sDiff !== 0) return sDiff;
    const highA = a.flags.some(f => f.severity === 'high') ? 0 : 1;
    const highB = b.flags.some(f => f.severity === 'high') ? 0 : 1;
    if (highA !== highB) return highA - highB;
    return (b.record.waktuIso || '').localeCompare(a.record.waktuIso || '');
  });

  return items;
}

export function summarizeFlaggedQueue(items: FlaggedAttendanceItem[]): FlaggedQueueSummary {
  let pending = 0;
  let verified = 0;
  let flagged = 0;
  let outsideArea = 0;
  let late = 0;
  let earlyCheckout = 0;
  let offlineQueued = 0;
  let lowAccuracy = 0;
  let deviceShared = 0;

  for (const item of items) {
    if (item.reviewState === 'MENUNGGU') pending++;
    else if (item.reviewState === 'TERVERIFIKASI') verified++;
    else flagged++;

    for (const flag of item.flags) {
      if (flag.code === 'LUAR_AREA') outsideArea++;
      else if (flag.code === 'TERLAMBAT') late++;
      else if (flag.code === 'PULANG_CEPAT') earlyCheckout++;
      else if (flag.code === 'OFFLINE_QUEUE') offlineQueued++;
      else if (flag.code === 'GPS_RENDAH') lowAccuracy++;
      else if (flag.code === 'TITIP_ABSEN_SUSPECT') deviceShared++;
    }
  }

  return {
    total: items.length,
    pending,
    verified,
    flagged,
    outsideArea,
    late,
    earlyCheckout,
    offlineQueued,
    lowAccuracy,
    deviceShared
  };
}

export function filterFlaggedQueue(
  items: FlaggedAttendanceItem[],
  filters: {
    reviewState?: 'ALL' | 'MENUNGGU' | AttendanceReviewStatus;
    flagCode?: 'ALL' | AttendanceFlagCode;
    search?: string;
  }
): FlaggedAttendanceItem[] {
  const q = (filters.search || '').trim().toLowerCase();
  return items.filter(item => {
    if (filters.reviewState && filters.reviewState !== 'ALL' && item.reviewState !== filters.reviewState) {
      return false;
    }
    if (
      filters.flagCode &&
      filters.flagCode !== 'ALL' &&
      !item.flags.some(f => f.code === filters.flagCode)
    ) {
      return false;
    }
    if (q) {
      const hay = `${item.record.nama} ${item.record.unit} ${item.record.tanggal} ${item.record.catatan} ${item.record.device || ''} ${item.record.reviewNote || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}
