import {
  BLUEPRINT_LIMITS,
  DAY_KEYS,
  DAY_LABELS,
  DayKey,
  DaySchedule,
  SchoolConfig,
  StaffShiftOverride
} from '../types';
import {
  findActiveScheduleOverride,
  getDayKeyForDate,
  getDayKeyForDateString,
  getLocalDateAndTime,
  normalizeDailySchedule
} from './attendance';

export interface EffectiveStaffSchedule extends DaySchedule {
  dayKey: DayKey;
  dayLabel: string;
  overrideLabel?: string;
  staffShiftLabel?: string;
  isStaffShift: boolean;
}

const VALID_DAY_SET = new Set<DayKey>(DAY_KEYS);

export function normalizeStaffShifts(shifts?: StaffShiftOverride[]): StaffShiftOverride[] {
  if (!Array.isArray(shifts)) return [];
  const valid: StaffShiftOverride[] = [];
  const seen = new Set<string>();

  for (const raw of shifts) {
    if (!raw || typeof raw !== 'object') continue;
    const id = String(raw.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
    const pegawaiId = String(raw.pegawaiId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
    const userId = String(raw.userId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
    const nama = String(raw.nama || '').trim().slice(0, BLUEPRINT_LIMITS.NAMA_MAX);
    const label = String(raw.label || '').trim().slice(0, 60);
    const jamMasuk = String(raw.jamMasuk || '').trim();
    const jamPulang = String(raw.jamPulang || '').trim();
    const startDate = String(raw.startDate || '').trim();
    const endDate = String(raw.endDate || '').trim();
    const toleransiMenit = Number.isFinite(Number(raw.toleransiMenit))
      ? Math.max(0, Math.min(120, Math.round(Number(raw.toleransiMenit))))
      : 15;
    const days = Array.isArray(raw.days)
      ? Array.from(new Set(raw.days.filter((d): d is DayKey => VALID_DAY_SET.has(d))))
      : [];
    const active = typeof raw.active === 'boolean' ? raw.active : true;

    if (
      !id ||
      seen.has(id) ||
      (!pegawaiId && !userId && !nama) ||
      label.length < 2 ||
      !BLUEPRINT_LIMITS.DATE_PATTERN.test(startDate) ||
      !BLUEPRINT_LIMITS.DATE_PATTERN.test(endDate) ||
      endDate < startDate ||
      !BLUEPRINT_LIMITS.TIME_PATTERN.test(jamMasuk) ||
      !BLUEPRINT_LIMITS.TIME_PATTERN.test(jamPulang)
    ) {
      continue;
    }

    seen.add(id);
    valid.push({
      id,
      pegawaiId,
      userId,
      nama,
      label,
      jamMasuk,
      jamPulang,
      toleransiMenit,
      startDate,
      endDate,
      days,
      active
    });
  }

  return valid
    .sort((a, b) => a.startDate.localeCompare(b.startDate) || a.nama.localeCompare(b.nama))
    .slice(0, 120);
}

export function findActiveStaffShift(params: {
  staffShifts?: StaffShiftOverride[];
  userId?: string;
  pegawaiId?: string;
  nama?: string;
  dateStr: string;
  dayKey?: DayKey;
}): StaffShiftOverride | null {
  const { staffShifts, userId, pegawaiId, nama, dateStr } = params;
  if (!Array.isArray(staffShifts) || !BLUEPRINT_LIMITS.DATE_PATTERN.test(dateStr)) {
    return null;
  }
  const dayKey = params.dayKey || getDayKeyForDateString(dateStr);
  const cleanNama = (nama || '').trim().toLowerCase();

  for (const shift of staffShifts) {
    if (!shift || !shift.active) continue;
    if (dateStr < shift.startDate || dateStr > shift.endDate) continue;
    if (Array.isArray(shift.days) && shift.days.length > 0 && !shift.days.includes(dayKey)) {
      continue;
    }
    const matchesIdentity =
      (userId && shift.userId && shift.userId === userId) ||
      (pegawaiId && shift.pegawaiId && shift.pegawaiId === pegawaiId) ||
      (cleanNama && shift.nama && shift.nama.trim().toLowerCase() === cleanNama);

    if (matchesIdentity) {
      return shift;
    }
  }
  return null;
}

export function resolveEffectiveStaffSchedule(params: {
  config: Pick<
    SchoolConfig,
    'jamMasuk' | 'jamPulang' | 'toleransiMenit' | 'timezone' | 'dailySchedule' | 'scheduleOverrides'
  >;
  staffShifts?: StaffShiftOverride[];
  userId?: string;
  pegawaiId?: string;
  nama?: string;
  date?: Date;
  dateStr?: string;
}): EffectiveStaffSchedule {
  const { config, staffShifts, userId, pegawaiId, nama } = params;
  const tz = config.timezone || 'Asia/Jakarta';
  const resolvedDateStr = params.dateStr || getLocalDateAndTime(params.date || new Date(), tz).tanggal;
  const dayKey = params.date
    ? getDayKeyForDate(params.date, tz)
    : getDayKeyForDateString(resolvedDateStr);

  const schedule = config.dailySchedule ? normalizeDailySchedule(config.dailySchedule, config) : null;
  const isWeekend = dayKey === 'sat' || dayKey === 'sun';
  const baseEntry: DaySchedule = schedule?.[dayKey] || {
    aktif: !isWeekend,
    jamMasuk: config.jamMasuk || '07:00',
    jamPulang: config.jamPulang || '14:00',
    toleransiMenit: Number.isFinite(config.toleransiMenit) ? config.toleransiMenit : 15
  };

  // Precedence 1: Per-staff duty/shift override
  const activeStaffShift = findActiveStaffShift({
    staffShifts,
    userId,
    pegawaiId,
    nama,
    dateStr: resolvedDateStr,
    dayKey
  });
  if (activeStaffShift) {
    return {
      aktif: true,
      jamMasuk: activeStaffShift.jamMasuk,
      jamPulang: activeStaffShift.jamPulang,
      toleransiMenit: activeStaffShift.toleransiMenit,
      dayKey,
      dayLabel: DAY_LABELS[dayKey],
      overrideLabel: activeStaffShift.label,
      staffShiftLabel: activeStaffShift.label,
      isStaffShift: true
    };
  }

  // Precedence 2: School-wide date-range schedule override (e.g. Ramadan / ujian)
  const schoolOverride = baseEntry.aktif
    ? findActiveScheduleOverride(resolvedDateStr, config.scheduleOverrides)
    : null;
  if (schoolOverride) {
    return {
      aktif: true,
      jamMasuk: schoolOverride.jamMasuk,
      jamPulang: schoolOverride.jamPulang,
      toleransiMenit: schoolOverride.toleransiMenit,
      dayKey,
      dayLabel: DAY_LABELS[dayKey],
      overrideLabel: schoolOverride.label,
      isStaffShift: false
    };
  }

  // Precedence 3: Weekly daily schedule
  return {
    ...baseEntry,
    dayKey,
    dayLabel: DAY_LABELS[dayKey],
    isStaffShift: false
  };
}
