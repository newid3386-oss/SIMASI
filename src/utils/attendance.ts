import {
  Absensi,
  AnnouncementPriority,
  AnnualTrendPoint,
  BLUEPRINT_LIMITS,
  DAY_KEYS,
  DAY_LABELS,
  DailyScheduleMap,
  DailyTrendPoint,
  DEFAULT_DAILY_SCHEDULE,
  DayKey,
  DaySchedule,
  DisciplinePredicate,
  EarlyCheckoutEvaluation,
  HariLibur,
  KoreksiAbsen,
  LeaveQuotaSummary,
  Pegawai,
  Pengajuan,
  Pengumuman,
  PersonalCalendarDay,
  PersonalCalendarMonth,
  PersonalDayStatus,
  RekapPeriodType,
  RekapRow,
  RequestStatus,
  RequestType,
  ScheduleOverride,
  SchoolConfig,
  StaffShiftOverride,
  TodayMonitoringExtendedSummary,
  TodayMonitoringRow,
  TodayMonitoringStatus,
  TodayMonitoringSummary,
  UnitStat,
  UserRole
} from '../types';
import { findActiveStaffShift } from './staffSchedule';

export function isSuperAdminRole(role?: UserRole | string): boolean {
  return role === 'SUPERADMIN';
}

export function isAdminRole(role?: UserRole | string): boolean {
  return role === 'SUPERADMIN' || role === 'ADMIN';
}

export function isManagementRole(role?: UserRole | string): boolean {
  return (
    role === 'SUPERADMIN' ||
    role === 'ADMIN' ||
    role === 'KEPALA_SEKOLAH' ||
    role === 'WAKIL_KEPALA_SEKOLAH'
  );
}

export function isApproverRole(role?: UserRole | string): boolean {
  return isManagementRole(role);
}

export function haversineDistance(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

export function getLocalDateAndTime(date: Date, timezone = 'Asia/Jakarta'): {
  tanggal: string;
  bulan: string;
  jamMenit: string;
  minutesSinceMidnight: number;
} {
  const dateParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);

  const year = dateParts.find(p => p.type === 'year')?.value || '2026';
  const month = dateParts.find(p => p.type === 'month')?.value || '01';
  const day = dateParts.find(p => p.type === 'day')?.value || '01';

  const timeParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(date);

  const rawHour = Number(timeParts.find(p => p.type === 'hour')?.value || '0');
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(timeParts.find(p => p.type === 'minute')?.value || '0');

  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    tanggal: `${year}-${month}-${day}`,
    bulan: `${year}-${month}`,
    jamMenit: `${pad(hour)}:${pad(minute)}`,
    minutesSinceMidnight: hour * 60 + minute
  };
}

export function localDateTimeToIso(
  tanggal: string,
  waktuLokal: string,
  timezone = 'Asia/Jakarta'
): string {
  if (!BLUEPRINT_LIMITS.DATE_PATTERN.test(tanggal) || !BLUEPRINT_LIMITS.TIME_PATTERN.test(waktuLokal)) {
    return `${tanggal}T${waktuLokal}:00.000Z`;
  }
  const [y, m, d] = tanggal.split('-').map(Number);
  const [hh, mm] = waktuLokal.split(':').map(Number);
  const naiveUtcMs = Date.UTC(y, m - 1, d, hh, mm, 0);
  try {
    // Compute the timezone offset at the target local moment via Intl
    const localAtNaive = getLocalDateAndTime(new Date(naiveUtcMs), timezone);
    const [ly, lm, ld] = localAtNaive.tanggal.split('-').map(Number);
    const [lhh, lmm] = localAtNaive.jamMenit.split(':').map(Number);
    const localAsUtcMs = Date.UTC(ly, lm - 1, ld, lhh, lmm, 0);
    const offsetMs = localAsUtcMs - naiveUtcMs;
    return new Date(naiveUtcMs - offsetMs).toISOString();
  } catch {
    return new Date(naiveUtcMs).toISOString();
  }
}

export function isSafeAttachmentDataUrl(url?: string): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  return /^data:(image\/(png|jpeg|jpg|webp|gif)|application\/pdf);base64,/i.test(trimmed);
}

export function parseTimeToMinutes(timeStr: string): number {
  if (!BLUEPRINT_LIMITS.TIME_PATTERN.test(timeStr)) return 7 * 60;
  const [h, m] = timeStr.split(':').map(Number);
  return h * 60 + m;
}

export function formatMinutesToTime(totalMinutes: number): string {
  const clamped = ((totalMinutes % 1440) + 1440) % 1440;
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export interface LatenessEvaluation {
  tanggal: string;
  bulan: string;
  waktuLokal: string;
  batasWaktu: string;
  statusKehadiran: 'TEPAT_WAKTU' | 'TERLAMBAT';
  terlambatMenit: number;
}

export function evaluateCheckInStatus(
  nowDate: Date,
  jamMasuk: string,
  toleransiMenit: number,
  timezone = 'Asia/Jakarta'
): LatenessEvaluation {
  const local = getLocalDateAndTime(nowDate, timezone);
  const targetMinutes = parseTimeToMinutes(jamMasuk);
  const tolerance = Math.max(0, Math.min(120, Math.round(toleransiMenit || 0)));
  const deadlineMinutes = targetMinutes + tolerance;

  const isLate = local.minutesSinceMidnight > deadlineMinutes;
  const terlambatMenit = isLate
    ? Math.min(720, local.minutesSinceMidnight - deadlineMinutes)
    : 0;

  return {
    tanggal: local.tanggal,
    bulan: local.bulan,
    waktuLokal: local.jamMenit,
    batasWaktu: formatMinutesToTime(deadlineMinutes),
    statusKehadiran: isLate ? 'TERLAMBAT' : 'TEPAT_WAKTU',
    terlambatMenit
  };
}

export function evaluateEarlyCheckout(
  nowDate: Date,
  jamPulang: string,
  timezone = 'Asia/Jakarta'
): EarlyCheckoutEvaluation {
  const local = getLocalDateAndTime(nowDate, timezone);
  const targetMinutes = parseTimeToMinutes(jamPulang);
  const diff = targetMinutes - local.minutesSinceMidnight;
  const isEarly = diff > 0;
  return {
    isEarly,
    pulangCepatMenit: isEarly ? Math.min(720, diff) : 0,
    jamPulang,
    waktuLokal: local.jamMenit
  };
}

const WEEKDAY_TO_KEY: Record<string, DayKey> = {
  Mon: 'mon',
  Tue: 'tue',
  Wed: 'wed',
  Thu: 'thu',
  Fri: 'fri',
  Sat: 'sat',
  Sun: 'sun'
};

export function normalizeDailySchedule(
  schedule: Partial<DailyScheduleMap> | undefined,
  fallback: { jamMasuk: string; jamPulang: string; toleransiMenit: number }
): DailyScheduleMap {
  const result = {} as DailyScheduleMap;
  for (const key of DAY_KEYS) {
    const raw = schedule?.[key];
    const defaultEntry = DEFAULT_DAILY_SCHEDULE[key];
    result[key] = {
      aktif: typeof raw?.aktif === 'boolean' ? raw.aktif : defaultEntry.aktif,
      jamMasuk:
        raw?.jamMasuk && BLUEPRINT_LIMITS.TIME_PATTERN.test(raw.jamMasuk)
          ? raw.jamMasuk
          : fallback.jamMasuk || defaultEntry.jamMasuk,
      jamPulang:
        raw?.jamPulang && BLUEPRINT_LIMITS.TIME_PATTERN.test(raw.jamPulang)
          ? raw.jamPulang
          : key === 'fri'
            ? defaultEntry.jamPulang
            : fallback.jamPulang || defaultEntry.jamPulang,
      toleransiMenit: Number.isFinite(Number(raw?.toleransiMenit))
        ? Math.max(0, Math.min(120, Math.round(Number(raw?.toleransiMenit))))
        : Math.max(0, Math.min(120, Math.round(Number(fallback.toleransiMenit) || 0)))
    };
  }
  return result;
}

export function getDayKeyForDate(date: Date, timezone = 'Asia/Jakarta'): DayKey {
  const wd = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    weekday: 'short'
  }).format(date);
  return WEEKDAY_TO_KEY[wd] || 'mon';
}

export function getDayKeyForDateString(dateStr: string): DayKey {
  if (!BLUEPRINT_LIMITS.DATE_PATTERN.test(dateStr)) return 'mon';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const map: DayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  return map[dow] || 'mon';
}

export function normalizeScheduleOverrides(
  overrides?: ScheduleOverride[]
): ScheduleOverride[] {
  if (!Array.isArray(overrides)) return [];
  const valid: ScheduleOverride[] = [];
  const seen = new Set<string>();
  for (const raw of overrides) {
    if (!raw || typeof raw !== 'object') continue;
    const id = String(raw.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
    const label = String(raw.label || '').trim().slice(0, 60);
    const startDate = String(raw.startDate || '').trim();
    const endDate = String(raw.endDate || '').trim();
    const jamMasuk = String(raw.jamMasuk || '').trim();
    const jamPulang = String(raw.jamPulang || '').trim();
    const toleransiMenit = Number.isFinite(Number(raw.toleransiMenit))
      ? Math.max(0, Math.min(120, Math.round(Number(raw.toleransiMenit))))
      : 15;
    if (
      !id ||
      seen.has(id) ||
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
    valid.push({ id, label, startDate, endDate, jamMasuk, jamPulang, toleransiMenit });
  }
  return valid
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
    .slice(0, 20);
}

export function findActiveScheduleOverride(
  dateStr: string,
  overrides?: ScheduleOverride[]
): ScheduleOverride | null {
  if (!BLUEPRINT_LIMITS.DATE_PATTERN.test(dateStr) || !Array.isArray(overrides)) return null;
  for (const ov of overrides) {
    if (
      ov &&
      BLUEPRINT_LIMITS.DATE_PATTERN.test(ov.startDate) &&
      BLUEPRINT_LIMITS.DATE_PATTERN.test(ov.endDate) &&
      dateStr >= ov.startDate &&
      dateStr <= ov.endDate
    ) {
      return ov;
    }
  }
  return null;
}

export function normalizeEmailKey(email?: string): string {
  return String(email || '').trim().toLowerCase();
}

export function selectUnlinkedPegawaiMatch(
  records: Pegawai[],
  verifiedEmail: string
): Pegawai | null {
  const target = normalizeEmailKey(verifiedEmail);
  if (!target) return null;
  return (
    records.find(
      p => !p.userId && normalizeEmailKey(p.email) === target
    ) || null
  );
}

export function getEffectiveDaySchedule(
  config: Pick<
    SchoolConfig,
    'jamMasuk' | 'jamPulang' | 'toleransiMenit' | 'timezone' | 'dailySchedule' | 'scheduleOverrides'
  >,
  date: Date = new Date()
): DaySchedule & { dayKey: DayKey; dayLabel: string; overrideLabel?: string } {
  const tz = config.timezone || 'Asia/Jakarta';
  const dayKey = getDayKeyForDate(date, tz);
  const local = getLocalDateAndTime(date, tz);
  const schedule = config.dailySchedule
    ? normalizeDailySchedule(config.dailySchedule, config)
    : null;
  const isWeekend = dayKey === 'sat' || dayKey === 'sun';
  const baseEntry: DaySchedule = schedule?.[dayKey] || {
    aktif: !isWeekend,
    jamMasuk: config.jamMasuk || '07:00',
    jamPulang: config.jamPulang || '14:00',
    toleransiMenit: Number.isFinite(config.toleransiMenit) ? config.toleransiMenit : 15
  };

  const activeOverride = baseEntry.aktif
    ? findActiveScheduleOverride(local.tanggal, config.scheduleOverrides)
    : null;

  if (activeOverride) {
    return {
      aktif: true,
      jamMasuk: activeOverride.jamMasuk,
      jamPulang: activeOverride.jamPulang,
      toleransiMenit: activeOverride.toleransiMenit,
      dayKey,
      dayLabel: DAY_LABELS[dayKey],
      overrideLabel: activeOverride.label
    };
  }

  return { ...baseEntry, dayKey, dayLabel: DAY_LABELS[dayKey] };
}

export function countWorkingDaysInMonth(
  month: string,
  liburList: Array<Pick<HariLibur, 'tanggal'>> = [],
  dailySchedule?: DailyScheduleMap
): number {
  if (!BLUEPRINT_LIMITS.MONTH_PATTERN.test(month)) return 20;
  const [y, m] = month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const holidaySet = new Set(liburList.map(l => l.tanggal));
  let working = 0;

  for (let day = 1; day <= daysInMonth; day++) {
    const dt = new Date(Date.UTC(y, m - 1, day));
    const dow = dt.getUTCDay();
    const keyMap: DayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
    const dayKey = keyMap[dow];
    const isActive = dailySchedule ? Boolean(dailySchedule[dayKey]?.aktif) : dow !== 0 && dow !== 6;
    if (!isActive) continue;
    const dateStr = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (holidaySet.has(dateStr)) continue;
    working++;
  }

  return Math.max(1, working);
}

export function countWorkingDaysInRange(
  startDate: string,
  endDate: string,
  liburList: Array<Pick<HariLibur, 'tanggal'>> = [],
  dailySchedule?: DailyScheduleMap
): number {
  if (
    !BLUEPRINT_LIMITS.DATE_PATTERN.test(startDate) ||
    !BLUEPRINT_LIMITS.DATE_PATTERN.test(endDate) ||
    endDate < startDate
  ) {
    return 0;
  }
  const holidaySet = new Set(liburList.map(l => l.tanggal));
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  let cur = Date.UTC(sy, sm - 1, sd);
  const end = Date.UTC(ey, em - 1, ed);
  const keyMap: DayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  let count = 0;
  // Cap iteration at 366 days to stay safe against extreme inputs
  let guard = 0;
  while (cur <= end && guard < 366) {
    const dt = new Date(cur);
    const dow = dt.getUTCDay();
    const dayKey = keyMap[dow];
    const isActive = dailySchedule ? Boolean(dailySchedule[dayKey]?.aktif) : dow !== 0 && dow !== 6;
    if (isActive) {
      const ds = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
        dt.getUTCDate()
      ).padStart(2, '0')}`;
      if (!holidaySet.has(ds)) {
        count++;
      }
    }
    cur += 86400000;
    guard++;
  }
  return count;
}

export function computeLeaveQuotaSummary(params: {
  pengajuanList: Pengajuan[];
  userId: string;
  year: string;
  kuotaTahunan: number;
  liburList?: Array<Pick<HariLibur, 'tanggal'>>;
  dailySchedule?: DailyScheduleMap;
}): LeaveQuotaSummary {
  const { pengajuanList, userId, year, kuotaTahunan, liburList = [], dailySchedule } = params;
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  const mine = pengajuanList.filter(p => p.userId === userId);

  let cutiTerpakaiHari = 0;
  let cutiMenungguHari = 0;
  let izinSakitLainCount = 0;

  for (const req of mine) {
    if (req.tanggalSelesai < yearStart || req.tanggalMulai > yearEnd) continue;
    if (req.jenis === 'CUTI') {
      const clampedStart = req.tanggalMulai < yearStart ? yearStart : req.tanggalMulai;
      const clampedEnd = req.tanggalSelesai > yearEnd ? yearEnd : req.tanggalSelesai;
      const days = countWorkingDaysInRange(clampedStart, clampedEnd, liburList, dailySchedule);
      if (req.status === 'DISETUJUI') {
        cutiTerpakaiHari += days;
      } else if (req.status === 'MENUNGGU') {
        cutiMenungguHari += days;
      }
    } else if (req.status === 'DISETUJUI') {
      izinSakitLainCount++;
    }
  }

  const safeKuota = Math.max(0, Math.round(Number(kuotaTahunan) || 0));
  return {
    year,
    kuotaTahunan: safeKuota,
    cutiTerpakaiHari,
    cutiMenungguHari,
    sisaCutiHari: Math.max(0, safeKuota - cutiTerpakaiHari),
    izinSakitLainCount
  };
}

export function findOverlappingLeaveRequest(
  pengajuanList: Pengajuan[],
  userId: string,
  startDate: string,
  endDate: string
): Pengajuan | null {
  if (!userId || !startDate || !endDate || endDate < startDate) return null;
  return (
    pengajuanList.find(
      p =>
        p.userId === userId &&
        (p.status === 'MENUNGGU' || p.status === 'DISETUJUI') &&
        p.tanggalMulai <= endDate &&
        p.tanggalSelesai >= startDate
    ) || null
  );
}

export function calculateDayWorkMinutes(
  masukWaktu?: string | null,
  pulangWaktu?: string | null
): number {
  if (!masukWaktu || !pulangWaktu) return 0;
  if (
    !BLUEPRINT_LIMITS.TIME_PATTERN.test(masukWaktu) ||
    !BLUEPRINT_LIMITS.TIME_PATTERN.test(pulangWaktu)
  ) {
    return 0;
  }
  const masukMin = parseTimeToMinutes(masukWaktu);
  const pulangMin = parseTimeToMinutes(pulangWaktu);
  return pulangMin > masukMin ? pulangMin - masukMin : 0;
}

export function formatWorkDuration(totalMinutes?: number): string {
  const mins = Math.max(0, Math.round(Number(totalMinutes) || 0));
  if (mins <= 0) return '-';
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  if (hours === 0) return `${rem} mnt`;
  return `${hours}j ${rem}m`;
}

export function computeTodayWorkDuration(params: {
  masukWaktu?: string | null;
  pulangWaktu?: string | null;
  currentTimeLokal: string;
}): { minutes: number; formatted: string; isOngoing: boolean } {
  if (!params.masukWaktu) {
    return { minutes: 0, formatted: '-', isOngoing: false };
  }
  if (params.pulangWaktu) {
    const mins = calculateDayWorkMinutes(params.masukWaktu, params.pulangWaktu);
    return { minutes: mins, formatted: formatWorkDuration(mins), isOngoing: false };
  }
  const ongoingMins = calculateDayWorkMinutes(params.masukWaktu, params.currentTimeLokal);
  return {
    minutes: ongoingMins,
    formatted: formatWorkDuration(ongoingMins),
    isOngoing: true
  };
}

export function buildPersonalCalendarMonth(params: {
  month: string;
  userId: string;
  pegawaiId?: string;
  matchNama?: string;
  absensiList: Absensi[];
  pengajuanList: Pengajuan[];
  liburList: HariLibur[];
  dailySchedule?: DailyScheduleMap;
  staffShifts?: StaffShiftOverride[];
  todayStr: string;
}): PersonalCalendarMonth {
  const { month, userId, pegawaiId, matchNama, absensiList, pengajuanList, liburList, dailySchedule, staffShifts, todayStr } = params;
  const safeMonth = BLUEPRINT_LIMITS.MONTH_PATTERN.test(month) ? month : todayStr.slice(0, 7);
  const [y, m] = safeMonth.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();

  // Leading empty slots for Monday-first calendar grid (0=Mon ... 6=Sun)
  const firstDow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const leadingEmptySlots = firstDow === 0 ? 6 : firstDow - 1;

  const matchesUser = (recUserId: string, recNama: string) =>
    Boolean((userId && recUserId === userId) || (matchNama && recNama === matchNama));

  const holidayMap = new Map(liburList.map(h => [h.tanggal, h.keterangan]));
  const userAbsensi = absensiList.filter(a => a.bulan === safeMonth && matchesUser(a.userId, a.nama));
  const userLeaves = pengajuanList.filter(p => p.status === 'DISETUJUI' && matchesUser(p.userId, p.nama));

  const keyMap: DayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const days: PersonalCalendarDay[] = [];

  let workingDays = 0;
  let hadir = 0;
  let tepatWaktu = 0;
  let terlambat = 0;
  let totalTerlambatMenit = 0;
  let izin = 0;
  let libur = 0;
  let alpa = 0;
  let totalKerjaMenit = 0;
  let pairedDays = 0;

  for (let d = 1; d <= daysInMonth; d++) {
    const tanggal = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    const dayKey = keyMap[dow];
    const staffShift = findActiveStaffShift({
      staffShifts,
      userId,
      pegawaiId,
      nama: matchNama,
      dateStr: tanggal,
      dayKey
    });
    const isActive = staffShift
      ? true
      : dailySchedule
        ? Boolean(dailySchedule[dayKey]?.aktif)
        : dow !== 0 && dow !== 6;
    const holidayLabel = holidayMap.get(tanggal);
    const masuk = userAbsensi.find(a => a.tanggal === tanggal && a.jenis === 'MASUK') || null;
    const pulang = userAbsensi.find(a => a.tanggal === tanggal && a.jenis === 'PULANG') || null;
    const workMinutes = calculateDayWorkMinutes(masuk?.waktuLokal, pulang?.waktuLokal);
    if (workMinutes > 0) {
      totalKerjaMenit += workMinutes;
      pairedDays++;
    }
    const leave =
      userLeaves.find(p => p.tanggalMulai <= tanggal && p.tanggalSelesai >= tanggal) || null;

    let status: PersonalDayStatus;
    if (holidayLabel) {
      status = 'LIBUR';
      libur++;
    } else if (!isActive) {
      status = 'OFF';
    } else {
      workingDays++;
      if (masuk) {
        hadir++;
        if (masuk.statusKehadiran === 'TERLAMBAT') {
          status = 'TERLAMBAT';
          terlambat++;
          totalTerlambatMenit += Number(masuk.terlambatMenit) || 0;
        } else {
          status = 'TEPAT_WAKTU';
          tepatWaktu++;
        }
      } else if (leave) {
        status = 'IZIN';
        izin++;
      } else if (tanggal < todayStr) {
        status = 'ALPA';
        alpa++;
      } else {
        status = 'BELUM';
      }
    }

    days.push({
      tanggal,
      dayNumber: d,
      dayKey,
      status,
      holidayLabel,
      masuk,
      pulang,
      leave,
      workMinutes
    });
  }

  const denom = Math.max(1, workingDays);
  const persentase = Math.min(100, Math.round((hadir / denom) * 100));
  const rataRataKerjaMenit = pairedDays > 0 ? Math.round(totalKerjaMenit / pairedDays) : 0;

  return {
    month: safeMonth,
    days,
    leadingEmptySlots,
    summary: {
      workingDays,
      hadir,
      tepatWaktu,
      terlambat,
      totalTerlambatMenit,
      izin,
      libur,
      alpa,
      persentase,
      totalKerjaMenit,
      rataRataKerjaMenit
    }
  };
}

export function buildMonthlyRekap(
  pegawaiList: Pegawai[],
  absensiList: Absensi[],
  pengajuanList: Pengajuan[],
  month: string,
  liburList: Array<Pick<HariLibur, 'tanggal'>> = [],
  dailySchedule?: DailyScheduleMap,
  todayStr?: string,
  defaultJamPulang = '14:00',
  scheduleOverrides?: ScheduleOverride[],
  staffShifts?: StaffShiftOverride[]
): RekapRow[] {
  const defaultHariKerja = countWorkingDaysInMonth(month, liburList, dailySchedule);
  const active = pegawaiList.filter(p => p.status === 'AKTIF');

  const holidaySet = new Set(liburList.map(l => l.tanggal));
  const keyMap: DayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const validMonth = BLUEPRINT_LIMITS.MONTH_PATTERN.test(month);

  let monthStart = '';
  let monthEnd = '';
  let elapsedCutoff = '';
  let maxElapsedDay = 31;
  let parsedYear = 0;
  let parsedMonth = 0;
  let daysInMonth = 0;
  const defaultMonthWorkingDates: string[] = [];
  const defaultElapsedWorkingDates: string[] = [];

  if (validMonth) {
    const [y, m] = month.split('-').map(Number);
    parsedYear = y;
    parsedMonth = m;
    daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    monthStart = `${month}-01`;
    monthEnd = `${month}-${String(daysInMonth).padStart(2, '0')}`;

    const todayMonth = todayStr ? todayStr.slice(0, 7) : '';
    maxElapsedDay = daysInMonth;
    if (todayStr && todayMonth) {
      if (month > todayMonth) {
        maxElapsedDay = 0;
      } else if (month === todayMonth) {
        maxElapsedDay = Math.min(daysInMonth, Number(todayStr.slice(8, 10)) - 1);
      }
    }
    elapsedCutoff =
      maxElapsedDay > 0 ? `${month}-${String(maxElapsedDay).padStart(2, '0')}` : '';

    for (let d = 1; d <= daysInMonth; d++) {
      const dt = new Date(Date.UTC(y, m - 1, d));
      const dow = dt.getUTCDay();
      const dayKey = keyMap[dow];
      const isActive = dailySchedule ? Boolean(dailySchedule[dayKey]?.aktif) : dow !== 0 && dow !== 6;
      if (!isActive) continue;
      const dateStr = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      if (holidaySet.has(dateStr)) continue;
      defaultMonthWorkingDates.push(dateStr);
      if (d <= maxElapsedDay) {
        defaultElapsedWorkingDates.push(dateStr);
      }
    }
  }

  return active.map(emp => {
    const matchesEmp = (recUserId: string, recNama: string) =>
      Boolean((emp.userId && recUserId === emp.userId) || recNama === emp.nama);

    const hasCustomShift =
      Boolean(staffShifts?.length) &&
      Boolean(
        staffShifts?.some(
          s =>
            s.active &&
            ((emp.userId && s.userId === emp.userId) ||
              (emp.pegawaiId && s.pegawaiId === emp.pegawaiId) ||
              s.nama.trim().toLowerCase() === emp.nama.trim().toLowerCase())
        )
      );

    let empWorkingDates = defaultMonthWorkingDates;
    let empElapsedDates = defaultElapsedWorkingDates;
    let hariKerja = defaultHariKerja;

    if (validMonth && hasCustomShift) {
      empWorkingDates = [];
      empElapsedDates = [];
      for (let d = 1; d <= daysInMonth; d++) {
        const dt = new Date(Date.UTC(parsedYear, parsedMonth - 1, d));
        const dow = dt.getUTCDay();
        const dayKey = keyMap[dow];
        const dateStr = `${parsedYear}-${String(parsedMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        if (holidaySet.has(dateStr)) continue;
        const staffShift = findActiveStaffShift({
          staffShifts,
          userId: emp.userId,
          pegawaiId: emp.pegawaiId,
          nama: emp.nama,
          dateStr,
          dayKey
        });
        const isActive = staffShift
          ? true
          : dailySchedule
            ? Boolean(dailySchedule[dayKey]?.aktif)
            : dow !== 0 && dow !== 6;
        if (!isActive) continue;
        empWorkingDates.push(dateStr);
        if (d <= maxElapsedDay) {
          empElapsedDates.push(dateStr);
        }
      }
      hariKerja = Math.max(1, empWorkingDates.length);
    }

    const empMasukRaw = absensiList.filter(
      a => a.jenis === 'MASUK' && a.bulan === month && matchesEmp(a.userId, a.nama)
    );
    const empPulang = absensiList.filter(
      a => a.jenis === 'PULANG' && a.bulan === month && matchesEmp(a.userId, a.nama)
    );

    // Deduplicate MASUK per tanggal (keep earliest entry per day)
    const masukByDate = new Map<string, Absensi>();
    for (const m of empMasukRaw) {
      const existing = masukByDate.get(m.tanggal);
      if (!existing || (m.waktuLokal && existing.waktuLokal && m.waktuLokal < existing.waktuLokal)) {
        masukByDate.set(m.tanggal, m);
      }
    }
    const empMasuk = Array.from(masukByDate.values());

    const tepatWaktu = empMasuk.filter(a => a.statusKehadiran === 'TEPAT_WAKTU').length;
    const terlambatRows = empMasuk.filter(a => a.statusKehadiran === 'TERLAMBAT');
    const terlambat = terlambatRows.length;
    const totalTerlambatMenit = terlambatRows.reduce(
      (sum, row) => sum + (Number(row.terlambatMenit) || 0),
      0
    );
    const totalHadir = empMasuk.length;

    const approvedLeaves = pengajuanList.filter(
      p => p.status === 'DISETUJUI' && matchesEmp(p.userId, p.nama)
    );

    let totalIzin = 0;
    let totalAlpa = 0;

    if (validMonth) {
      const leaveDatesSet = new Set<string>();
      for (const req of approvedLeaves) {
        if (req.tanggalSelesai < monthStart || req.tanggalMulai > monthEnd) continue;
        for (const wd of empWorkingDates) {
          if (wd >= req.tanggalMulai && wd <= req.tanggalSelesai) {
            leaveDatesSet.add(wd);
          }
        }
      }
      totalIzin = leaveDatesSet.size;
      for (const wd of empElapsedDates) {
        if (elapsedCutoff && wd > elapsedCutoff) continue;
        if (!masukByDate.has(wd) && !leaveDatesSet.has(wd)) {
          totalAlpa++;
        }
      }
    } else {
      totalIzin = approvedLeaves.filter(p => p.tanggalMulai.startsWith(month)).length;
      totalAlpa = Math.max(0, hariKerja - totalHadir - totalIzin);
    }

    // Pair MASUK and PULANG per day to compute effective work duration
    let totalKerjaMenit = 0;
    let pairedDays = 0;
    const pulangByDate = new Map<string, Absensi>();
    for (const p of empPulang) {
      if (!pulangByDate.has(p.tanggal) || p.waktuLokal > (pulangByDate.get(p.tanggal)?.waktuLokal || '')) {
        pulangByDate.set(p.tanggal, p);
      }
    }
    for (const m of empMasuk) {
      const p = pulangByDate.get(m.tanggal);
      const mins = calculateDayWorkMinutes(m.waktuLokal, p?.waktuLokal);
      if (mins > 0) {
        totalKerjaMenit += mins;
        pairedDays++;
      }
    }
    const rataRataKerjaMenit = pairedDays > 0 ? Math.round(totalKerjaMenit / pairedDays) : 0;

    // Early checkout aggregation against each day's effective jamPulang (staffShift -> schoolOverride -> dailySchedule)
    let pulangCepatCount = 0;
    let totalPulangCepatMenit = 0;
    for (const p of pulangByDate.values()) {
      if (!BLUEPRINT_LIMITS.DATE_PATTERN.test(p.tanggal) || !BLUEPRINT_LIMITS.TIME_PATTERN.test(p.waktuLokal)) {
        continue;
      }
      const [yy, mm, dd] = p.tanggal.split('-').map(Number);
      const dow = new Date(Date.UTC(yy, mm - 1, dd)).getUTCDay();
      const dayKey = keyMap[dow];
      const staffShift = findActiveStaffShift({
        staffShifts,
        userId: emp.userId,
        pegawaiId: emp.pegawaiId,
        nama: emp.nama,
        dateStr: p.tanggal,
        dayKey
      });
      const baseDay = dailySchedule?.[dayKey];
      const isActive = staffShift
        ? true
        : baseDay
          ? Boolean(baseDay.aktif)
          : dow !== 0 && dow !== 6;
      const activeOverride =
        !staffShift && isActive ? findActiveScheduleOverride(p.tanggal, scheduleOverrides) : null;
      const scheduledPulang =
        staffShift?.jamPulang || activeOverride?.jamPulang || baseDay?.jamPulang || defaultJamPulang;
      if (!isActive) continue;
      const targetMin = parseTimeToMinutes(scheduledPulang);
      const actualMin = parseTimeToMinutes(p.waktuLokal);
      if (actualMin < targetMin) {
        pulangCepatCount++;
        totalPulangCepatMenit += targetMin - actualMin;
      }
    }

    const persentase = Math.min(100, Math.round((totalHadir / hariKerja) * 100));
    const skorDisiplin = computeDisciplineScore({
      persentase,
      tepatWaktu,
      totalHadir,
      terlambat,
      totalTerlambatMenit,
      totalAlpa,
      pulangCepatCount,
      totalIzin
    });

    return {
      pegawaiId: emp.pegawaiId,
      nama: emp.nama,
      nipNik: emp.nipNik,
      jabatan: emp.jabatan,
      unit: emp.unit || 'Umum',
      totalHadir,
      tepatWaktu,
      terlambat,
      totalTerlambatMenit,
      totalIzin,
      totalAlpa,
      hariKerja,
      persentase,
      totalKerjaMenit,
      rataRataKerjaMenit,
      pulangCepatCount,
      totalPulangCepatMenit,
      skorDisiplin,
      predikatDisiplin: getDisciplinePredicate(skorDisiplin)
    };
  });
}

export function buildTodayMonitoring(
  pegawaiList: Pegawai[],
  absensiList: Absensi[],
  pengajuanList: Pengajuan[],
  todayDate: string
): { rows: TodayMonitoringRow[]; summary: TodayMonitoringSummary } {
  const active = pegawaiList.filter(p => p.status === 'AKTIF');
  const todayLogs = absensiList.filter(a => a.tanggal === todayDate);
  const activeLeaves = pengajuanList.filter(
    p => p.status === 'DISETUJUI' && p.tanggalMulai <= todayDate && p.tanggalSelesai >= todayDate
  );

  let hadirTepat = 0;
  let terlambat = 0;
  let izin = 0;
  let belumAbsen = 0;

  const rows: TodayMonitoringRow[] = active.map(emp => {
    const matchesEmp = (userId: string, nama: string) =>
      Boolean((emp.userId && userId === emp.userId) || nama === emp.nama);

    const masuk = todayLogs.find(a => a.jenis === 'MASUK' && matchesEmp(a.userId, a.nama));
    const pulang = todayLogs.find(a => a.jenis === 'PULANG' && matchesEmp(a.userId, a.nama));
    const leave = activeLeaves.find(p => matchesEmp(p.userId, p.nama));

    let status: TodayMonitoringStatus;
    if (masuk) {
      if (masuk.statusKehadiran === 'TERLAMBAT') {
        status = 'TERLAMBAT';
        terlambat++;
      } else {
        status = 'HADIR_TEPAT';
        hadirTepat++;
      }
    } else if (leave) {
      status = 'IZIN';
      izin++;
    } else {
      status = 'BELUM_ABSEN';
      belumAbsen++;
    }

    const kerjaMenit =
      masuk && pulang ? calculateDayWorkMinutes(masuk.waktuLokal, pulang.waktuLokal) : 0;
    const luarRadius = Boolean(
      masuk?.statusLokasi === 'LUAR_AREA' || pulang?.statusLokasi === 'LUAR_AREA'
    );

    return {
      pegawaiId: emp.pegawaiId,
      userId: emp.userId,
      nama: emp.nama,
      nipNik: emp.nipNik,
      jabatan: emp.jabatan,
      unit: emp.unit || 'Umum',
      telepon: emp.telepon || '',
      status,
      masukWaktu: masuk?.waktuLokal,
      pulangWaktu: pulang?.waktuLokal,
      terlambatMenit: masuk?.terlambatMenit || 0,
      jarakM: masuk?.jarakM,
      statusLokasiMasuk: masuk?.statusLokasi,
      statusLokasiPulang: pulang?.statusLokasi,
      sudahPulang: Boolean(pulang),
      belumPulang: Boolean(masuk) && !pulang,
      luarRadius,
      kerjaMenit: kerjaMenit > 0 ? kerjaMenit : undefined,
      leaveJenis: leave?.jenis,
      leaveAlasan: leave?.alasan
    };
  });

  const order: Record<TodayMonitoringStatus, number> = {
    BELUM_ABSEN: 0,
    TERLAMBAT: 1,
    IZIN: 2,
    HADIR_TEPAT: 3
  };
  rows.sort((a, b) => order[a.status] - order[b.status] || a.nama.localeCompare(b.nama));

  return {
    rows,
    summary: {
      total: active.length,
      hadirTepat,
      terlambat,
      izin,
      belumAbsen
    }
  };
}

export function getDecisionNotificationKey(req: Pick<Pengajuan, 'pengajuanId' | 'status'>): string {
  return `${req.pengajuanId}:${req.status}`;
}

export function getUnseenLeaveDecisions(
  pengajuanList: Pengajuan[],
  userId: string,
  seenKeys: string[]
): Pengajuan[] {
  if (!userId) return [];
  const seenSet = new Set(seenKeys);
  return pengajuanList.filter(
    p =>
      p.userId === userId &&
      (p.status === 'DISETUJUI' || p.status === 'DITOLAK') &&
      !seenSet.has(getDecisionNotificationKey(p))
  );
}

export function buildTodayReminderWhatsAppMessage(
  schoolName: string,
  todayDate: string,
  missingNames: string[],
  jamMasuk: string,
  toleransiMenit: number
): string {
  const listText =
    missingNames.length > 0
      ? missingNames.slice(0, 20).map((n, i) => `${i + 1}. ${n}`).join('\n')
      : '-';
  const extra = missingNames.length > 20 ? `\n...dan ${missingNames.length - 20} pegawai lainnya.` : '';
  return `Assalamu'alaikum / Selamat pagi Bapak/Ibu Guru & Staf ${schoolName}.\n\nPengingat absensi masuk tanggal ${todayDate} (jam masuk ${jamMasuk} WIB, toleransi ${toleransiMenit} menit). Data pegawai yang belum tercatat absen masuk hari ini:\n${listText}${extra}\n\nMohon segera melakukan absensi melalui aplikasi Smart Absensi. Terima kasih.`;
}

export function buildDailyTrends(
  absensiList: Absensi[],
  pengajuanList: Pengajuan[],
  days = 7,
  refDate = new Date(),
  timezone = 'Asia/Jakarta'
): DailyTrendPoint[] {
  const result: DailyTrendPoint[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(refDate.getTime() - i * 86400000);
    const { tanggal } = getLocalDateAndTime(d, timezone);
    const label = new Intl.DateTimeFormat('id-ID', {
      timeZone: timezone,
      weekday: 'short',
      day: '2-digit'
    }).format(d);

    const masuk = absensiList.filter(a => a.tanggal === tanggal && a.jenis === 'MASUK');
    const tepatWaktu = masuk.filter(a => a.statusKehadiran === 'TEPAT_WAKTU').length;
    const terlambat = masuk.filter(a => a.statusKehadiran === 'TERLAMBAT').length;
    const pulang = absensiList.filter(a => a.tanggal === tanggal && a.jenis === 'PULANG').length;
    const izin = pengajuanList.filter(
      p => p.status === 'DISETUJUI' && p.tanggalMulai <= tanggal && p.tanggalSelesai >= tanggal
    ).length;

    result.push({
      tanggal,
      label,
      tepatWaktu,
      terlambat,
      totalMasuk: masuk.length,
      pulang,
      izin
    });
  }
  return result;
}

export function buildAnnualTrends(
  absensiList: Absensi[],
  pengajuanList: Pengajuan[],
  monthsCount = 12,
  refDate = new Date(),
  timezone = 'Asia/Jakarta'
): AnnualTrendPoint[] {
  const result: AnnualTrendPoint[] = [];
  const localRef = getLocalDateAndTime(refDate, timezone);
  const [baseYear, baseMonthNum] = localRef.bulan.split('-').map(Number);
  const baseMonth = (baseMonthNum || 1) - 1;

  for (let i = monthsCount - 1; i >= 0; i--) {
    const dt = new Date(Date.UTC(baseYear, baseMonth - i, 1));
    const periode = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
    const label = new Intl.DateTimeFormat('id-ID', {
      timeZone: 'UTC',
      month: 'short',
      year: '2-digit'
    }).format(dt);

    const masuk = absensiList.filter(a => a.bulan === periode && a.jenis === 'MASUK');
    const tepatWaktu = masuk.filter(a => a.statusKehadiran === 'TEPAT_WAKTU').length;
    const terlambat = masuk.filter(a => a.statusKehadiran === 'TERLAMBAT').length;
    const izin = pengajuanList.filter(
      p => p.status === 'DISETUJUI' && p.tanggalMulai.startsWith(periode)
    ).length;
    const tingkatKetepatan =
      masuk.length > 0 ? Math.round((tepatWaktu / masuk.length) * 100) : 0;

    result.push({
      periode,
      label,
      tepatWaktu,
      terlambat,
      totalHadir: masuk.length,
      izin,
      tingkatKetepatan
    });
  }
  return result;
}

export function buildUnitStats(
  pegawaiList: Pegawai[],
  absensiList: Absensi[],
  targetDate: string
): UnitStat[] {
  const active = pegawaiList.filter(p => p.status === 'AKTIF');
  const units = Array.from(new Set(active.map(p => p.unit || 'Umum'))).sort();

  return units.map(unit => {
    const emps = active.filter(p => (p.unit || 'Umum') === unit);
    const total = emps.length;
    const userIds = new Set(emps.map(e => e.userId).filter(Boolean));
    const names = new Set(emps.map(e => e.nama));

    const masukHariIni = absensiList.filter(
      a =>
        a.tanggal === targetDate &&
        a.jenis === 'MASUK' &&
        (userIds.has(a.userId) || names.has(a.nama))
    );

    const tepatWaktu = masukHariIni.filter(a => a.statusKehadiran === 'TEPAT_WAKTU').length;
    const terlambat = masukHariIni.filter(a => a.statusKehadiran === 'TERLAMBAT').length;
    const hadir = masukHariIni.length;
    const rate = total > 0 ? Math.min(100, Math.round((hadir / total) * 100)) : 0;

    return {
      unit,
      total,
      hadir,
      tepatWaktu,
      terlambat,
      rate
    };
  });
}

export function sanitizeText(value: string, maxLen: number): string {
  return String(value || '').trim().slice(0, maxLen);
}

export function generateSafeId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || 'rec';
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${cleanPrefix}_${rand}`.slice(0, 128);
}

export function formatRoleLabel(role: UserRole | string): string {
  switch (role) {
    case 'SUPERADMIN':
      return 'Super Admin';
    case 'ADMIN':
      return 'Admin TU';
    case 'KEPALA_SEKOLAH':
      return 'Kepala Sekolah';
    case 'WAKIL_KEPALA_SEKOLAH':
      return 'Wakil Kepala Sekolah';
    default:
      return 'Guru / Pegawai';
  }
}

export interface PaginatedResult<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
}

export function paginateList<T>(
  list: T[],
  requestedPage: number,
  pageSize = 20
): PaginatedResult<T> {
  const safeSize = Math.max(1, Math.round(pageSize));
  const totalItems = list.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const page = Math.min(totalPages, Math.max(1, Math.round(requestedPage || 1)));
  const start = (page - 1) * safeSize;
  const items = list.slice(start, start + safeSize);
  return {
    items,
    page,
    pageSize: safeSize,
    totalItems,
    totalPages,
    startIndex: totalItems === 0 ? 0 : start + 1,
    endIndex: totalItems === 0 ? 0 : Math.min(totalItems, start + items.length)
  };
}

export function summarizeMonitoringRows(
  rows: TodayMonitoringRow[]
): TodayMonitoringSummary {
  let hadirTepat = 0;
  let terlambat = 0;
  let izin = 0;
  let belumAbsen = 0;

  for (const r of rows) {
    if (r.status === 'HADIR_TEPAT') hadirTepat++;
    else if (r.status === 'TERLAMBAT') terlambat++;
    else if (r.status === 'IZIN') izin++;
    else belumAbsen++;
  }

  return {
    total: rows.length,
    hadirTepat,
    terlambat,
    izin,
    belumAbsen
  };
}

export type DisciplineSortMode = 'TOP_DISCIPLINE' | 'MOST_LATE' | 'MOST_ABSENT';

export interface EmployeeDisciplineRow extends RekapRow {
  rank: number;
  ketepatanPct: number;
  skorDisiplin: number;
  predikat: DisciplinePredicate;
  predikatDisiplin: DisciplinePredicate;
}

export function getDisciplinePredicate(score: number): DisciplinePredicate {
  if (score >= 90) return 'Sangat Baik';
  if (score >= 75) return 'Baik';
  if (score >= 60) return 'Cukup';
  return 'Perlu Pembinaan';
}

export function computeDisciplineScore(params: {
  persentase: number;
  tepatWaktu: number;
  totalHadir: number;
  terlambat: number;
  totalTerlambatMenit: number;
  totalAlpa: number;
  pulangCepatCount?: number;
  totalIzin?: number;
}): number {
  const ketepatanPct =
    params.totalHadir > 0
      ? Math.min(100, Math.round((params.tepatWaktu / params.totalHadir) * 100))
      : (params.totalIzin || 0) > 0 && params.totalAlpa === 0
        ? 100
        : 0;

  const base = Math.round(params.persentase * 0.6 + ketepatanPct * 0.4);
  const alpaPenalty = Math.min(25, Math.max(0, params.totalAlpa) * 8);
  const latePenalty = Math.min(
    15,
    Math.floor(Math.max(0, params.totalTerlambatMenit) / 20) + Math.max(0, params.terlambat - 1)
  );
  const earlyPenalty = Math.min(10, Math.max(0, params.pulangCepatCount || 0) * 2);

  return Math.max(0, Math.min(100, base - alpaPenalty - latePenalty - earlyPenalty));
}

export function getPeriodMonths(
  year: string,
  periodType: RekapPeriodType,
  selectedMonth?: string
): {
  periodType: RekapPeriodType;
  year: string;
  months: string[];
  label: string;
  shortCode: string;
} {
  const cleanYear = /^\d{4}$/.test(year) ? year : '2026';
  if (periodType === 'SEMESTER_GENAP') {
    return {
      periodType,
      year: cleanYear,
      months: ['01', '02', '03', '04', '05', '06'].map(m => `${cleanYear}-${m}`),
      label: `Semester Genap (Jan–Jun) ${cleanYear}`,
      shortCode: `${cleanYear}-S2-Genap`
    };
  }
  if (periodType === 'SEMESTER_GANJIL') {
    return {
      periodType,
      year: cleanYear,
      months: ['07', '08', '09', '10', '11', '12'].map(m => `${cleanYear}-${m}`),
      label: `Semester Ganjil (Jul–Des) ${cleanYear}`,
      shortCode: `${cleanYear}-S1-Ganjil`
    };
  }
  if (periodType === 'TAHUNAN') {
    return {
      periodType,
      year: cleanYear,
      months: ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'].map(
        m => `${cleanYear}-${m}`
      ),
      label: `Tahun Penuh ${cleanYear}`,
      shortCode: `${cleanYear}-Tahunan`
    };
  }
  const safeMonth =
    selectedMonth && BLUEPRINT_LIMITS.MONTH_PATTERN.test(selectedMonth)
      ? selectedMonth
      : `${cleanYear}-01`;
  const [yy, mm] = safeMonth.split('-').map(Number);
  const label = new Intl.DateTimeFormat('id-ID', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC'
  }).format(new Date(Date.UTC(yy, (mm || 1) - 1, 1)));
  return {
    periodType: 'BULANAN',
    year: String(yy),
    months: [safeMonth],
    label,
    shortCode: safeMonth
  };
}

export function buildPeriodRekap(params: {
  pegawaiList: Pegawai[];
  absensiList: Absensi[];
  pengajuanList: Pengajuan[];
  months: string[];
  liburList?: Array<Pick<HariLibur, 'tanggal'>>;
  dailySchedule?: DailyScheduleMap;
  todayStr?: string;
  defaultJamPulang?: string;
  scheduleOverrides?: ScheduleOverride[];
  staffShifts?: StaffShiftOverride[];
}): RekapRow[] {
  const validMonths = Array.from(new Set(params.months.filter(m => BLUEPRINT_LIMITS.MONTH_PATTERN.test(m)))).sort();
  if (validMonths.length === 0) return [];
  if (validMonths.length === 1) {
    return buildMonthlyRekap(
      params.pegawaiList,
      params.absensiList,
      params.pengajuanList,
      validMonths[0],
      params.liburList || [],
      params.dailySchedule,
      params.todayStr,
      params.defaultJamPulang || '14:00',
      params.scheduleOverrides,
      params.staffShifts
    );
  }

  const acc = new Map<
    string,
    {
      base: RekapRow;
      totalKerjaMenit: number;
      estimatedPairedDays: number;
    }
  >();

  for (const month of validMonths) {
    const monthly = buildMonthlyRekap(
      params.pegawaiList,
      params.absensiList,
      params.pengajuanList,
      month,
      params.liburList || [],
      params.dailySchedule,
      params.todayStr,
      params.defaultJamPulang || '14:00',
      params.scheduleOverrides,
      params.staffShifts
    );
    for (const row of monthly) {
      const monthKerja = row.totalKerjaMenit || 0;
      const monthAvg = row.rataRataKerjaMenit || 0;
      const estPaired = monthAvg > 0 && monthKerja > 0 ? Math.max(1, Math.round(monthKerja / monthAvg)) : 0;

      const existing = acc.get(row.pegawaiId);
      if (!existing) {
        acc.set(row.pegawaiId, {
          base: { ...row },
          totalKerjaMenit: monthKerja,
          estimatedPairedDays: estPaired
        });
      } else {
        existing.base.totalHadir += row.totalHadir;
        existing.base.tepatWaktu += row.tepatWaktu;
        existing.base.terlambat += row.terlambat;
        existing.base.totalTerlambatMenit += row.totalTerlambatMenit;
        existing.base.totalIzin += row.totalIzin;
        existing.base.totalAlpa += row.totalAlpa;
        existing.base.hariKerja += row.hariKerja;
        existing.base.pulangCepatCount = (existing.base.pulangCepatCount || 0) + (row.pulangCepatCount || 0);
        existing.base.totalPulangCepatMenit =
          (existing.base.totalPulangCepatMenit || 0) + (row.totalPulangCepatMenit || 0);
        existing.totalKerjaMenit += monthKerja;
        existing.estimatedPairedDays += estPaired;
      }
    }
  }

  return Array.from(acc.values()).map(({ base, totalKerjaMenit, estimatedPairedDays }) => {
    const hariKerja = Math.max(1, base.hariKerja);
    const persentase = Math.min(100, Math.round((base.totalHadir / hariKerja) * 100));
    const rataRataKerjaMenit =
      estimatedPairedDays > 0 ? Math.round(totalKerjaMenit / estimatedPairedDays) : 0;
    const skorDisiplin = computeDisciplineScore({
      persentase,
      tepatWaktu: base.tepatWaktu,
      totalHadir: base.totalHadir,
      terlambat: base.terlambat,
      totalTerlambatMenit: base.totalTerlambatMenit,
      totalAlpa: base.totalAlpa,
      pulangCepatCount: base.pulangCepatCount,
      totalIzin: base.totalIzin
    });
    return {
      ...base,
      persentase,
      totalKerjaMenit,
      rataRataKerjaMenit,
      skorDisiplin,
      predikatDisiplin: getDisciplinePredicate(skorDisiplin)
    };
  });
}

export function buildEmployeeDisciplineRanking(
  rekapRows: RekapRow[],
  sortBy: DisciplineSortMode = 'TOP_DISCIPLINE'
): EmployeeDisciplineRow[] {
  const enriched = rekapRows.map(row => {
    const ketepatanPct =
      row.totalHadir > 0
        ? Math.min(100, Math.round((row.tepatWaktu / row.totalHadir) * 100))
        : row.totalIzin > 0 && row.totalAlpa === 0
          ? 100
          : 0;
    const skorDisiplin =
      row.skorDisiplin ??
      computeDisciplineScore({
        persentase: row.persentase,
        tepatWaktu: row.tepatWaktu,
        totalHadir: row.totalHadir,
        terlambat: row.terlambat,
        totalTerlambatMenit: row.totalTerlambatMenit,
        totalAlpa: row.totalAlpa,
        pulangCepatCount: row.pulangCepatCount,
        totalIzin: row.totalIzin
      });
    const predikat = row.predikatDisiplin ?? getDisciplinePredicate(skorDisiplin);
    return {
      ...row,
      rank: 0,
      ketepatanPct,
      skorDisiplin,
      predikat,
      predikatDisiplin: predikat
    };
  });

  enriched.sort((a, b) => {
    if (sortBy === 'MOST_LATE') {
      return (
        b.totalTerlambatMenit - a.totalTerlambatMenit ||
        b.terlambat - a.terlambat ||
        a.nama.localeCompare(b.nama)
      );
    }
    if (sortBy === 'MOST_ABSENT') {
      return (
        b.totalAlpa - a.totalAlpa ||
        a.persentase - b.persentase ||
        a.nama.localeCompare(b.nama)
      );
    }
    // TOP_DISCIPLINE: highest discipline score, highest attendance %, highest on-time %, fewest late minutes, fewest alpa
    return (
      b.skorDisiplin - a.skorDisiplin ||
      b.persentase - a.persentase ||
      b.ketepatanPct - a.ketepatanPct ||
      a.totalTerlambatMenit - b.totalTerlambatMenit ||
      a.totalAlpa - b.totalAlpa ||
      a.nama.localeCompare(b.nama)
    );
  });

  return enriched.map((row, idx) => ({
    ...row,
    rank: idx + 1
  }));
}

export interface HolidayOrOffStatus {
  isHolidayOrOff: boolean;
  isNationalHoliday: boolean;
  isWeeklyOff: boolean;
  holidayName: string;
  reasonLabel: string;
}

export function checkHolidayOrOffDay(
  dateStr: string,
  liburList: Array<Pick<HariLibur, 'tanggal' | 'keterangan'>>,
  daySchedule?: { aktif: boolean; dayLabel?: string }
): HolidayOrOffStatus {
  const holiday = liburList.find(l => l.tanggal === dateStr);
  const isNationalHoliday = Boolean(holiday);
  const isWeeklyOff = daySchedule ? !daySchedule.aktif : false;
  const holidayName = holiday?.keterangan?.trim() || '';

  if (isNationalHoliday && isWeeklyOff) {
    return {
      isHolidayOrOff: true,
      isNationalHoliday: true,
      isWeeklyOff: true,
      holidayName,
      reasonLabel: `Hari Libur (${holidayName}) & Hari Non-Aktif (${daySchedule?.dayLabel || 'Akhir Pekan'})`
    };
  }
  if (isNationalHoliday) {
    return {
      isHolidayOrOff: true,
      isNationalHoliday: true,
      isWeeklyOff: false,
      holidayName,
      reasonLabel: `Hari Libur: ${holidayName}`
    };
  }
  if (isWeeklyOff) {
    return {
      isHolidayOrOff: true,
      isNationalHoliday: false,
      isWeeklyOff: true,
      holidayName: '',
      reasonLabel: `Hari Non-Aktif / Libur Rutin (${daySchedule?.dayLabel || 'Jadwal Sekolah'})`
    };
  }
  return {
    isHolidayOrOff: false,
    isNationalHoliday: false,
    isWeeklyOff: false,
    holidayName: '',
    reasonLabel: ''
  };
}

export const OUTSIDE_GEOFENCE_NOTE_MIN_LEN = 5;

export function validateOutsideGeofenceNote(params: {
  inArea: boolean;
  allowOutsideGeofence: boolean;
  catatan: string;
}): { valid: boolean; reason?: string } {
  if (!params.inArea && params.allowOutsideGeofence) {
    const clean = params.catatan.trim();
    if (clean.length < OUTSIDE_GEOFENCE_NOTE_MIN_LEN) {
      return {
        valid: false,
        reason: `Posisi Anda berada di luar radius sekolah. Kolom catatan wajib diisi alasan/lokasi tugas minimal ${OUTSIDE_GEOFENCE_NOTE_MIN_LEN} karakter.`
      };
    }
  }
  return { valid: true };
}

export function buildPersonalReminderWhatsAppMessage(params: {
  schoolName: string;
  tanggal: string;
  nama: string;
  unit?: string;
  jamMasuk: string;
  toleransiMenit: number;
}): string {
  const unitSuffix = params.unit ? ` (${params.unit})` : '';
  return `Assalamu'alaikum / Selamat pagi ${params.nama}${unitSuffix}. Mengingatkan absensi masuk hari ini (${params.tanggal}) di ${params.schoolName} paling lambat pukul ${params.jamMasuk} WIB (toleransi ${params.toleransiMenit} menit). Mohon segera mencatat kehadiran melalui aplikasi Smart Absensi. Terima kasih.`;
}

export interface CheckoutReminderResult {
  show: boolean;
  jamPulang: string;
  pastMinutes: number;
}

export function shouldShowCheckoutReminder(params: {
  hasMasuk: boolean;
  hasPulang: boolean;
  daySchedule: Pick<DaySchedule, 'aktif' | 'jamPulang'>;
  currentMinutesSinceMidnight: number;
  isAccountInactive?: boolean;
}): CheckoutReminderResult {
  const jamPulang = params.daySchedule.jamPulang || '14:00';
  if (
    params.isAccountInactive ||
    !params.daySchedule.aktif ||
    !params.hasMasuk ||
    params.hasPulang
  ) {
    return { show: false, jamPulang, pastMinutes: 0 };
  }
  const targetMinutes = parseTimeToMinutes(jamPulang);
  if (params.currentMinutesSinceMidnight < targetMinutes) {
    return { show: false, jamPulang, pastMinutes: 0 };
  }
  return {
    show: true,
    jamPulang,
    pastMinutes: params.currentMinutesSinceMidnight - targetMinutes
  };
}

export const LEAVE_REASON_PRESETS: Record<RequestType, readonly string[]> = {
  IZIN: [
    'Keperluan keluarga mendesak',
    'Mengurus administrasi kependudukan / bank',
    'Menghadiri acara keluarga'
  ],
  SAKIT: [
    'Sakit demam / flu (istirahat di rumah)',
    'Kontrol kesehatan ke fasilitas medis',
    'Pemulihan kondisi kesehatan pasca pemeriksaan'
  ],
  CUTI: [
    'Cuti tahunan keperluan keluarga',
    'Cuti mendampingi keluarga yang sakit',
    'Cuti keperluan pribadi terencana'
  ],
  TUGAS_LUAR: [
    'Rapat dinas / KKG di Dinas Pendidikan',
    'Pendampingan lomba atau kegiatan siswa',
    'Mengikuti workshop / pelatihan kedinasan'
  ]
};

export function filterPersonalLeaveRequests(
  requests: Pengajuan[],
  filters: {
    status?: RequestStatus | 'ALL';
    jenis?: RequestType | 'ALL';
  }
): Pengajuan[] {
  return requests.filter(req => {
    if (filters.status && filters.status !== 'ALL' && req.status !== filters.status) {
      return false;
    }
    if (filters.jenis && filters.jenis !== 'ALL' && req.jenis !== filters.jenis) {
      return false;
    }
    return true;
  });
}

export function filterAbsensiLogs(
  logs: Absensi[],
  filters: {
    search?: string;
    dateFrom?: string;
    dateTo?: string;
    jenis?: string;
    statusKehadiran?: string;
    statusLokasi?: string;
  }
): Absensi[] {
  const q = (filters.search || '').trim().toLowerCase();
  const from = filters.dateFrom || '';
  const to = filters.dateTo || '';
  return logs.filter(a => {
    if (from && a.tanggal < from) return false;
    if (to && a.tanggal > to) return false;
    if (filters.jenis && filters.jenis !== 'ALL' && a.jenis !== filters.jenis) return false;
    if (
      filters.statusKehadiran &&
      filters.statusKehadiran !== 'ALL' &&
      a.statusKehadiran !== filters.statusKehadiran
    ) {
      return false;
    }
    if (
      filters.statusLokasi &&
      filters.statusLokasi !== 'ALL' &&
      a.statusLokasi !== filters.statusLokasi
    ) {
      return false;
    }
    if (q && !`${a.nama} ${a.unit} ${a.catatan}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

export const EARLY_CHECKOUT_NOTE_MIN_LEN = 5;

export function validateEarlyCheckoutNote(params: {
  jenis: 'MASUK' | 'PULANG';
  isEarly: boolean;
  catatan: string;
}): { valid: boolean; reason?: string } {
  if (params.jenis !== 'PULANG' || !params.isEarly) {
    return { valid: true };
  }
  const trimmed = params.catatan.trim();
  if (trimmed.length < EARLY_CHECKOUT_NOTE_MIN_LEN) {
    return {
      valid: false,
      reason: `Absen pulang lebih awal wajib menyertakan alasan singkat minimal ${EARLY_CHECKOUT_NOTE_MIN_LEN} karakter pada kolom catatan.`
    };
  }
  return { valid: true };
}

export function computeScaledImageDimensions(
  srcWidth: number,
  srcHeight: number,
  maxDimension = 1280
): { width: number; height: number } {
  const w = Math.max(1, Math.round(srcWidth || 1));
  const h = Math.max(1, Math.round(srcHeight || 1));
  const maxSide = Math.max(w, h);
  if (maxSide <= maxDimension) {
    return { width: w, height: h };
  }
  const scale = maxDimension / maxSide;
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale))
  };
}

export function formatFileSizeKb(bytes: number): string {
  const safeBytes = Math.max(0, Number(bytes) || 0);
  if (safeBytes >= 1024 * 1024) {
    return `${(safeBytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(safeBytes / 1024))} KB`;
}

export interface RekapUnitSummaryRow {
  unit: string;
  jumlahPegawai: number;
  rataKehadiranPct: number;
  totalHadir: number;
  totalTerlambat: number;
  totalTerlambatMenit: number;
  totalIzin: number;
  totalAlpa: number;
  totalKerjaMenit: number;
}

export function buildRekapUnitSummary(rekapRows: RekapRow[]): RekapUnitSummaryRow[] {
  const groups = new Map<string, RekapRow[]>();
  for (const row of rekapRows) {
    const key = row.unit || 'Umum';
    const list = groups.get(key) || [];
    list.push(row);
    groups.set(key, list);
  }
  return Array.from(groups.entries())
    .map(([unit, rows]) => {
      const jumlahPegawai = rows.length;
      const rataKehadiranPct = Math.round(
        rows.reduce((sum, r) => sum + r.persentase, 0) / Math.max(1, jumlahPegawai)
      );
      return {
        unit,
        jumlahPegawai,
        rataKehadiranPct,
        totalHadir: rows.reduce((sum, r) => sum + r.totalHadir, 0),
        totalTerlambat: rows.reduce((sum, r) => sum + r.terlambat, 0),
        totalTerlambatMenit: rows.reduce((sum, r) => sum + r.totalTerlambatMenit, 0),
        totalIzin: rows.reduce((sum, r) => sum + r.totalIzin, 0),
        totalAlpa: rows.reduce((sum, r) => sum + r.totalAlpa, 0),
        totalKerjaMenit: rows.reduce((sum, r) => sum + (r.totalKerjaMenit || 0), 0)
      };
    })
    .sort((a, b) => a.unit.localeCompare(b.unit));
}

export const CORRECTION_REASON_PRESETS: readonly string[] = [
  'Lupa menekan tombol absen saat tiba atau pulang',
  'Kendala sinyal internet / GPS tidak terkunci saat jam masuk',
  'Kamera perangkat bermasalah ketika melakukan absensi',
  'Langsung mendampingi kegiatan sekolah di lapangan'
];

export interface LeaveScheduleConflictResult {
  overlappingLeave: Pengajuan | null;
  existingAttendanceDates: string[];
  pendingCorrectionDates: string[];
  holidayDates: { tanggal: string; keterangan: string }[];
  workingDays: number;
  hasBlockingConflict: boolean;
  warnings: string[];
}

export function checkLeaveScheduleConflicts(params: {
  userId: string;
  tanggalMulai: string;
  tanggalSelesai: string;
  pengajuanList: Pengajuan[];
  absensiList: Absensi[];
  koreksiList?: KoreksiAbsen[];
  liburList: Pick<HariLibur, 'tanggal' | 'keterangan'>[];
  dailySchedule?: DailyScheduleMap;
}): LeaveScheduleConflictResult {
  const {
    userId,
    tanggalMulai,
    tanggalSelesai,
    pengajuanList,
    absensiList,
    koreksiList = [],
    liburList,
    dailySchedule
  } = params;

  if (!tanggalMulai || !tanggalSelesai || tanggalSelesai < tanggalMulai) {
    return {
      overlappingLeave: null,
      existingAttendanceDates: [],
      pendingCorrectionDates: [],
      holidayDates: [],
      workingDays: 0,
      hasBlockingConflict: false,
      warnings: []
    };
  }

  const overlappingLeave = findOverlappingLeaveRequest(
    pengajuanList,
    userId,
    tanggalMulai,
    tanggalSelesai
  );
  const workingDays = countWorkingDaysInRange(
    tanggalMulai,
    tanggalSelesai,
    liburList,
    dailySchedule
  );

  const liburMap = new Map(liburList.map(h => [h.tanggal, h.keterangan]));
  const absensiDatesSet = new Set(
    absensiList.filter(a => a.userId === userId).map(a => a.tanggal)
  );
  const koreksiDatesSet = new Set(
    koreksiList
      .filter(k => k.userId === userId && k.status !== 'DITOLAK')
      .map(k => k.tanggal)
  );

  const existingAttendanceDates: string[] = [];
  const pendingCorrectionDates: string[] = [];
  const holidayDates: { tanggal: string; keterangan: string }[] = [];

  const [sy, sm, sd] = tanggalMulai.split('-').map(Number);
  const [ey, em, ed] = tanggalSelesai.split('-').map(Number);
  const start = new Date(Date.UTC(sy, (sm || 1) - 1, sd || 1));
  const end = new Date(Date.UTC(ey, (em || 1) - 1, ed || 1));

  let guard = 0;
  for (let d = new Date(start); d <= end && guard < 90; d.setUTCDate(d.getUTCDate() + 1), guard++) {
    const key = d.toISOString().slice(0, 10);
    const holidayLabel = liburMap.get(key);
    if (holidayLabel !== undefined) {
      holidayDates.push({ tanggal: key, keterangan: holidayLabel || 'Hari Libur' });
    }
    if (absensiDatesSet.has(key)) {
      existingAttendanceDates.push(key);
    }
    if (koreksiDatesSet.has(key)) {
      pendingCorrectionDates.push(key);
    }
  }

  const warnings: string[] = [];
  if (workingDays === 0) {
    warnings.push(
      'Rentang tanggal yang dipilih seluruhnya jatuh pada hari libur atau akhir pekan (0 hari kerja efektif).'
    );
  } else if (holidayDates.length > 0) {
    warnings.push(
      `Rentang ini mencakup ${holidayDates.length} hari libur nasional (${holidayDates
        .slice(0, 2)
        .map(h => `${h.tanggal} ${h.keterangan}`)
        .join(', ')}${holidayDates.length > 2 ? ', ...' : ''}).`
    );
  }
  if (existingAttendanceDates.length > 0) {
    warnings.push(
      `Bentrok catatan hadir: Anda sudah memiliki absensi pada ${existingAttendanceDates.slice(0, 3).join(', ')}${existingAttendanceDates.length > 3 ? ` (+${existingAttendanceDates.length - 3} tgl)` : ''}.`
    );
  }
  if (pendingCorrectionDates.length > 0) {
    warnings.push(
      `Bentrok klaim koreksi absen aktif pada ${pendingCorrectionDates.slice(0, 3).join(', ')}.`
    );
  }

  return {
    overlappingLeave,
    existingAttendanceDates,
    pendingCorrectionDates,
    holidayDates,
    workingDays,
    hasBlockingConflict: Boolean(overlappingLeave),
    warnings
  };
}

export interface CorrectionConflictResult {
  hasBlockingConflict: boolean;
  blockingReasons: string[];
  warnings: string[];
  duplicateAbsensi: Absensi | null;
  duplicateKoreksi: KoreksiAbsen | null;
  approvedLeave: Pengajuan | null;
  holidayOrOff: HolidayOrOffStatus | null;
}

export function checkCorrectionScheduleConflicts(params: {
  userId: string;
  tanggal: string;
  jenis: 'MASUK' | 'PULANG';
  todayStr: string;
  absensiList: Absensi[];
  koreksiList: KoreksiAbsen[];
  pengajuanList: Pengajuan[];
  liburList: Pick<HariLibur, 'tanggal' | 'keterangan'>[];
  dailySchedule?: DailyScheduleMap;
}): CorrectionConflictResult {
  const {
    userId,
    tanggal,
    jenis,
    todayStr,
    absensiList,
    koreksiList,
    pengajuanList,
    liburList,
    dailySchedule
  } = params;

  if (!BLUEPRINT_LIMITS.DATE_PATTERN.test(tanggal)) {
    return {
      hasBlockingConflict: false,
      blockingReasons: [],
      warnings: [],
      duplicateAbsensi: null,
      duplicateKoreksi: null,
      approvedLeave: null,
      holidayOrOff: null
    };
  }

  const blockingReasons: string[] = [];
  const warnings: string[] = [];

  if (todayStr && tanggal > todayStr) {
    blockingReasons.push(`Tanggal klaim (${tanggal}) tidak boleh melebihi hari ini (${todayStr}).`);
  }

  const duplicateAbsensi =
    absensiList.find(a => a.userId === userId && a.tanggal === tanggal && a.jenis === jenis) || null;
  if (duplicateAbsensi) {
    blockingReasons.push(
      `Absen ${jenis} pada ${tanggal} sudah tercatat pada pukul ${duplicateAbsensi.waktuLokal} WIB.`
    );
  }

  const duplicateKoreksi =
    koreksiList.find(
      k => k.userId === userId && k.tanggal === tanggal && k.jenis === jenis && k.status !== 'DITOLAK'
    ) || null;
  if (duplicateKoreksi) {
    blockingReasons.push(
      `Sudah ada klaim koreksi ${jenis} pada ${tanggal} dengan status ${duplicateKoreksi.status}.`
    );
  }

  const approvedLeave =
    pengajuanList.find(
      p =>
        p.userId === userId &&
        p.status === 'DISETUJUI' &&
        p.tanggalMulai <= tanggal &&
        p.tanggalSelesai >= tanggal
    ) || null;
  if (approvedLeave) {
    warnings.push(
      `Bentrok jadwal izin: Anda tercatat memiliki pengajuan ${approvedLeave.jenis} DISETUJUI pada ${approvedLeave.tanggalMulai} s.d. ${approvedLeave.tanggalSelesai}.`
    );
  }

  const normalized = normalizeDailySchedule(dailySchedule, {
    jamMasuk: '07:00',
    jamPulang: '14:00',
    toleransiMenit: 15
  });
  const dayKey = getDayKeyForDateString(tanggal);
  const daySchedule = normalized[dayKey];
  const holidayOrOff = checkHolidayOrOffDay(tanggal, liburList, {
    aktif: daySchedule.aktif,
    dayLabel: DAY_LABELS[dayKey]
  });
  if (holidayOrOff.isHolidayOrOff) {
    warnings.push(`Perhatian hari non-aktif: ${holidayOrOff.reasonLabel}.`);
  }

  return {
    hasBlockingConflict: blockingReasons.length > 0,
    blockingReasons,
    warnings,
    duplicateAbsensi,
    duplicateKoreksi,
    approvedLeave,
    holidayOrOff
  };
}

export function computeCorrectionAttendanceEval(params: {
  tanggal: string;
  jenis: 'MASUK' | 'PULANG';
  waktuLokal: string;
  config: Pick<SchoolConfig, 'dailySchedule' | 'jamMasuk' | 'jamPulang' | 'toleransiMenit'> & {
    scheduleOverrides?: ScheduleOverride[];
  };
  staffShifts?: StaffShiftOverride[];
  userId?: string;
  pegawaiId?: string;
  nama?: string;
}): {
  statusKehadiran: Absensi['statusKehadiran'];
  terlambatMenit: number;
  pulangCepatMenit: number;
  jamPulangJadwal: string;
} {
  const normalized = normalizeDailySchedule(params.config.dailySchedule, params.config);
  const dayKey = getDayKeyForDateString(params.tanggal);
  const baseDay = normalized[dayKey];
  const staffShift = findActiveStaffShift({
    staffShifts: params.staffShifts,
    userId: params.userId,
    pegawaiId: params.pegawaiId,
    nama: params.nama,
    dateStr: params.tanggal,
    dayKey
  });
  const activeOverride =
    !staffShift && baseDay.aktif
      ? findActiveScheduleOverride(params.tanggal, params.config.scheduleOverrides)
      : null;
  const sched = staffShift
    ? {
        aktif: true,
        jamMasuk: staffShift.jamMasuk,
        jamPulang: staffShift.jamPulang,
        toleransiMenit: staffShift.toleransiMenit
      }
    : activeOverride
      ? {
          aktif: true,
          jamMasuk: activeOverride.jamMasuk,
          jamPulang: activeOverride.jamPulang,
          toleransiMenit: activeOverride.toleransiMenit
        }
      : baseDay;
  const actualMin = parseTimeToMinutes(params.waktuLokal);
  const deadlineMin =
    parseTimeToMinutes(sched.jamMasuk) + Math.max(0, Math.round(sched.toleransiMenit));

  if (params.jenis === 'MASUK') {
    if (actualMin > deadlineMin) {
      return {
        statusKehadiran: 'TERLAMBAT',
        terlambatMenit: Math.min(720, actualMin - deadlineMin),
        pulangCepatMenit: 0,
        jamPulangJadwal: sched.jamPulang
      };
    }
    return {
      statusKehadiran: 'TEPAT_WAKTU',
      terlambatMenit: 0,
      pulangCepatMenit: 0,
      jamPulangJadwal: sched.jamPulang
    };
  }

  const targetPulangMin = parseTimeToMinutes(sched.jamPulang);
  const pulangCepatMenit =
    sched.aktif && actualMin < targetPulangMin ? Math.min(720, targetPulangMin - actualMin) : 0;

  return {
    statusKehadiran: 'PULANG',
    terlambatMenit: 0,
    pulangCepatMenit,
    jamPulangJadwal: sched.jamPulang
  };
}

export function getCorrectionDecisionNotificationKey(item: Pick<KoreksiAbsen, 'koreksiId' | 'status'>): string {
  return `${item.koreksiId}:${item.status}`;
}

export function getUnseenCorrectionDecisions(
  koreksiList: KoreksiAbsen[],
  userId: string,
  seenKeys: string[]
): KoreksiAbsen[] {
  const seen = new Set(seenKeys);
  return koreksiList.filter(
    item =>
      item.userId === userId &&
      (item.status === 'DISETUJUI' || item.status === 'DITOLAK') &&
      !seen.has(getCorrectionDecisionNotificationKey(item))
  );
}

export type MonitoringConditionFilter = 'ALL' | 'BELUM_PULANG' | 'SUDAH_PULANG' | 'LUAR_RADIUS';

export function summarizeMonitoringExtended(
  rows: TodayMonitoringRow[]
): TodayMonitoringExtendedSummary {
  const base = summarizeMonitoringRows(rows);
  let belumPulang = 0;
  let sudahPulang = 0;
  let luarRadius = 0;

  for (const r of rows) {
    const hasMasuk = Boolean(r.masukWaktu) || r.status === 'HADIR_TEPAT' || r.status === 'TERLAMBAT';
    const hasPulang = r.sudahPulang ?? Boolean(r.pulangWaktu);
    const isBelumPulang = r.belumPulang ?? (hasMasuk && !hasPulang);
    const isLuarRadius =
      r.luarRadius ??
      (r.statusLokasiMasuk === 'LUAR_AREA' || r.statusLokasiPulang === 'LUAR_AREA');

    if (hasPulang) sudahPulang++;
    if (isBelumPulang) belumPulang++;
    if (isLuarRadius) luarRadius++;
  }

  return {
    ...base,
    belumPulang,
    sudahPulang,
    luarRadius
  };
}

export function filterMonitoringRows(
  rows: TodayMonitoringRow[],
  filters: {
    search?: string;
    unit?: string;
    status?: string;
    condition?: MonitoringConditionFilter;
  }
): TodayMonitoringRow[] {
  const q = (filters.search || '').trim().toLowerCase();
  const unit = filters.unit || 'ALL';
  const status = filters.status || 'ALL';
  const condition = filters.condition || 'ALL';

  return rows.filter(r => {
    if (unit !== 'ALL' && r.unit !== unit) return false;
    if (status !== 'ALL' && r.status !== status) return false;
    const hasMasuk = Boolean(r.masukWaktu) || r.status === 'HADIR_TEPAT' || r.status === 'TERLAMBAT';
    const hasPulang = r.sudahPulang ?? Boolean(r.pulangWaktu);
    const isBelumPulang = r.belumPulang ?? (hasMasuk && !hasPulang);
    const isLuarRadius =
      r.luarRadius ??
      (r.statusLokasiMasuk === 'LUAR_AREA' || r.statusLokasiPulang === 'LUAR_AREA');

    if (condition === 'BELUM_PULANG' && !isBelumPulang) return false;
    if (condition === 'SUDAH_PULANG' && !hasPulang) return false;
    if (condition === 'LUAR_RADIUS' && !isLuarRadius) return false;

    if (q && !`${r.nama} ${r.nipNik} ${r.jabatan}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

export function buildTodayCheckoutReminderWhatsAppMessage(
  schoolName: string,
  todayDate: string,
  pendingCheckoutNames: string[],
  jamPulang: string
): string {
  const listText =
    pendingCheckoutNames.length > 0
      ? pendingCheckoutNames.slice(0, 20).map((n, i) => `${i + 1}. ${n}`).join('\n')
      : '-';
  const extra =
    pendingCheckoutNames.length > 20
      ? `\n...dan ${pendingCheckoutNames.length - 20} pegawai lainnya.`
      : '';
  return `Assalamu'alaikum / Selamat sore Bapak/Ibu Guru & Staf ${schoolName}.\n\nPengingat absen pulang tanggal ${todayDate} (jadwal pulang ${jamPulang} WIB). Data pegawai yang sudah absen masuk namun belum tercatat absen pulang:\n${listText}${extra}\n\nMohon segera melakukan absensi pulang sebelum meninggalkan sekolah. Terima kasih.`;
}

export function buildPersonalCheckoutReminderWhatsAppMessage(params: {
  schoolName: string;
  tanggal: string;
  nama: string;
  unit: string;
  masukWaktu?: string;
  jamPulang: string;
}): string {
  const { schoolName, tanggal, nama, unit, masukWaktu, jamPulang } = params;
  return `Assalamu'alaikum / Selamat sore Bapak/Ibu ${nama} (${unit}).\n\nKami dari ${schoolName} mengingatkan agar tidak lupa melakukan *Absen Pulang* hari ini (${tanggal}). Jadwal pulang pukul ${jamPulang} WIB${masukWaktu ? ` (Anda tercatat masuk pukul ${masukWaktu} WIB)` : ''}.\n\nSilakan catat absen pulang melalui aplikasi Smart Absensi. Terima kasih.`;
}

export interface PersonalAbsensiFilterOptions {
  userId: string;
  matchNama?: string;
  dateFrom?: string;
  dateTo?: string;
  jenis?: 'ALL' | 'MASUK' | 'PULANG';
  statusKehadiran?: 'ALL' | 'TEPAT_WAKTU' | 'TERLAMBAT' | 'PULANG';
  statusLokasi?: 'ALL' | 'DALAM_AREA' | 'LUAR_AREA';
  search?: string;
}

export function filterPersonalAbsensiHistory(
  absensiList: Absensi[],
  options: PersonalAbsensiFilterOptions
): Absensi[] {
  const {
    userId,
    matchNama,
    dateFrom = '',
    dateTo = '',
    jenis = 'ALL',
    statusKehadiran = 'ALL',
    statusLokasi = 'ALL',
    search = ''
  } = options;
  const q = search.trim().toLowerCase();

  return absensiList
    .filter(a => {
      const belongsToUser =
        (userId && a.userId === userId) || (matchNama && a.nama === matchNama);
      if (!belongsToUser) return false;
      if (dateFrom && a.tanggal < dateFrom) return false;
      if (dateTo && a.tanggal > dateTo) return false;
      if (jenis !== 'ALL' && a.jenis !== jenis) return false;
      if (statusKehadiran !== 'ALL' && a.statusKehadiran !== statusKehadiran) return false;
      if (statusLokasi !== 'ALL' && a.statusLokasi !== statusLokasi) return false;
      if (
        q &&
        !`${a.tanggal} ${a.waktuLokal} ${a.catatan} ${a.device} ${a.statusKehadiran}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    })
    .sort((a, b) => `${b.tanggal} ${b.waktuLokal}`.localeCompare(`${a.tanggal} ${a.waktuLokal}`));
}

export function summarizePersonalAbsensiHistory(logs: Absensi[]): {
  total: number;
  masuk: number;
  pulang: number;
  tepatWaktu: number;
  terlambat: number;
  luarArea: number;
} {
  let masuk = 0;
  let pulang = 0;
  let tepatWaktu = 0;
  let terlambat = 0;
  let luarArea = 0;

  for (const a of logs) {
    if (a.jenis === 'MASUK') masuk++;
    else pulang++;
    if (a.statusKehadiran === 'TEPAT_WAKTU') tepatWaktu++;
    if (a.statusKehadiran === 'TERLAMBAT') terlambat++;
    if (a.statusLokasi === 'LUAR_AREA') luarArea++;
  }

  return {
    total: logs.length,
    masuk,
    pulang,
    tepatWaktu,
    terlambat,
    luarArea
  };
}

const ANNOUNCEMENT_PRIORITY_WEIGHT: Record<AnnouncementPriority, number> = {
  MENDESAK: 0,
  PENTING: 1,
  BIASA: 2
};

export function sortAnnouncements(list: Pengumuman[]): Pengumuman[] {
  return [...list].sort((a, b) => {
    const pinDiff = (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0);
    if (pinDiff !== 0) return pinDiff;

    const prioA = ANNOUNCEMENT_PRIORITY_WEIGHT[a.prioritas || 'BIASA'] ?? 2;
    const prioB = ANNOUNCEMENT_PRIORITY_WEIGHT[b.prioritas || 'BIASA'] ?? 2;
    if (prioA !== prioB) return prioA - prioB;

    return (b.tanggal || '').localeCompare(a.tanggal || '');
  });
}

export function getAnnouncementReadStats(
  item: Pick<Pengumuman, 'readBy'>,
  pegawaiList: Pegawai[]
): {
  readCount: number;
  linkedActiveCount: number;
  readPercent: number;
  readNames: string[];
  unreadNames: string[];
} {
  const readSet = new Set(Array.isArray(item.readBy) ? item.readBy : []);
  const activeLinked = pegawaiList.filter(p => p.status === 'AKTIF' && Boolean(p.userId));
  const readNames: string[] = [];
  const unreadNames: string[] = [];

  for (const emp of activeLinked) {
    if (readSet.has(emp.userId)) {
      readNames.push(emp.nama);
    } else {
      unreadNames.push(emp.nama);
    }
  }

  const readCount = Math.max(readSet.size, readNames.length);
  const linkedActiveCount = activeLinked.length;
  const readPercent =
    linkedActiveCount > 0 ? Math.min(100, Math.round((readNames.length / linkedActiveCount) * 100)) : 0;

  return {
    readCount,
    linkedActiveCount,
    readPercent,
    readNames: readNames.sort(),
    unreadNames: unreadNames.sort()
  };
}

export type DisciplineAlertSeverity = 'KRITIS' | 'WASPADA';

export interface LatePatternAlert {
  pegawaiId: string;
  nama: string;
  nipNik: string;
  unit: string;
  jabatan: string;
  severity: DisciplineAlertSeverity;
  terlambat: number;
  totalTerlambatMenit: number;
  totalAlpa: number;
  persentase: number;
  reasons: string[];
}

/**
 * Flags staff members showing recurring lateness or unexcused absences in a month.
 * - KRITIS: late >= 5x, OR total late minutes >= 60, OR alpa >= 2 days
 * - WASPADA: late >= 3x, OR total late minutes >= 30, OR alpa >= 1 day
 */
export function buildLatePatternAlerts(rekapRows: RekapRow[]): LatePatternAlert[] {
  const alerts: LatePatternAlert[] = [];

  for (const row of rekapRows) {
    const reasons: string[] = [];
    const isCritical =
      row.terlambat >= 5 || row.totalTerlambatMenit >= 60 || row.totalAlpa >= 2;
    const isWarning =
      row.terlambat >= 3 || row.totalTerlambatMenit >= 30 || row.totalAlpa >= 1;

    if (!isCritical && !isWarning) continue;

    if (row.terlambat >= 3) {
      reasons.push(`Terlambat ${row.terlambat}x dalam sebulan`);
    }
    if (row.totalTerlambatMenit >= 30) {
      reasons.push(`Total telat ${row.totalTerlambatMenit} menit`);
    }
    if (row.totalAlpa >= 1) {
      reasons.push(`${row.totalAlpa} hari tanpa keterangan`);
    }

    alerts.push({
      pegawaiId: row.pegawaiId,
      nama: row.nama,
      nipNik: row.nipNik,
      unit: row.unit,
      jabatan: row.jabatan,
      severity: isCritical ? 'KRITIS' : 'WASPADA',
      terlambat: row.terlambat,
      totalTerlambatMenit: row.totalTerlambatMenit,
      totalAlpa: row.totalAlpa,
      persentase: row.persentase,
      reasons
    });
  }

  return alerts.sort((a, b) => {
    const sevDiff = (a.severity === 'KRITIS' ? 0 : 1) - (b.severity === 'KRITIS' ? 0 : 1);
    if (sevDiff !== 0) return sevDiff;
    return (
      b.totalAlpa - a.totalAlpa ||
      b.totalTerlambatMenit - a.totalTerlambatMenit ||
      b.terlambat - a.terlambat ||
      a.nama.localeCompare(b.nama)
    );
  });
}

export function buildDisciplineCoachingWhatsAppMessage(
  schoolName: string,
  month: string,
  alert: LatePatternAlert
): string {
  const details = alert.reasons.join(', ');
  return `Assalamu'alaikum / Selamat pagi Bapak/Ibu ${alert.nama} (${alert.unit}).\n\nBerdasarkan rekap kehadiran ${schoolName} periode ${month}, tercatat pola kedisiplinan yang perlu diperhatikan bersama: ${details} (kehadiran ${alert.persentase}%).\n\nMohon perhatiannya agar ke depannya kehadiran dapat lebih tepat waktu. Apabila terdapat kendala teknis atau tugas kedinasan, silakan koordinasikan dengan Admin TU atau Kepala Sekolah. Terima kasih.`;
}

export function formatAuditTimestamp(createdAt: unknown, timezone = 'Asia/Jakarta'): string {
  if (!createdAt) return '-';
  let date: Date | null = null;
  if (typeof createdAt === 'string' || typeof createdAt === 'number') {
    const parsed = new Date(createdAt);
    if (!Number.isNaN(parsed.getTime())) date = parsed;
  } else if (typeof createdAt === 'object') {
    const ts = createdAt as { seconds?: number; toDate?: () => Date };
    if (typeof ts.toDate === 'function') {
      date = ts.toDate();
    } else if (typeof ts.seconds === 'number') {
      date = new Date(ts.seconds * 1000);
    }
  }
  if (!date) return '-';
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).format(date);
}


