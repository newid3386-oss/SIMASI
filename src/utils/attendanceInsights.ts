import {
  Absensi,
  BLUEPRINT_LIMITS,
  DailyScheduleMap,
  DayKey,
  HariLibur,
  Pegawai,
  Pengajuan,
  RekapRow,
  StaffShiftOverride
} from '../types';
import { getDayKeyForDateString } from './attendance';
import { findActiveStaffShift } from './staffSchedule';

export interface PersonalStreakSummary {
  currentOnTimeStreak: number;
  bestOnTimeStreak: number;
  presentStreak: number;
  totalOnTimeInMonth: number;
  statusLabel: string;
}

export interface StaffStreakLeaderItem {
  pegawaiId: string;
  userId: string;
  nama: string;
  unit: string;
  currentOnTimeStreak: number;
  bestOnTimeStreak: number;
  presentStreak: number;
}

export type AttendanceAnomalyCode =
  | 'REPEATED_MONDAY_LATE'
  | 'REPEATED_FRIDAY_LATE'
  | 'MISSING_CHECKOUT_STREAK'
  | 'OUTSIDE_AREA_SPIKE'
  | 'POOR_GPS_PATTERN'
  | 'SUDDEN_DROP';

export type AttendanceAnomalySeverity = 'INFO' | 'WASPADA' | 'KRITIS';

export interface AttendanceAnomalyItem {
  id: string;
  code: AttendanceAnomalyCode;
  severity: AttendanceAnomalySeverity;
  scope: 'SCHOOL' | 'STAFF';
  pegawaiId?: string;
  nama?: string;
  unit?: string;
  title: string;
  detail: string;
  metricLabel: string;
}

export interface MonthlyInsightsReport {
  month: string;
  streaks: StaffStreakLeaderItem[];
  topOnTimeStreaks: StaffStreakLeaderItem[];
  anomalies: AttendanceAnomalyItem[];
  summary: {
    activeStreakCount: number;
    highestStreak: number;
    criticalCount: number;
    warningCount: number;
    infoCount: number;
  };
}

const DAY_INDEX_TO_KEY: DayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function getElapsedWorkingDates(params: {
  month: string;
  todayStr: string;
  userId?: string;
  pegawaiId?: string;
  nama?: string;
  dailySchedule?: DailyScheduleMap;
  staffShifts?: StaffShiftOverride[];
  liburList?: Array<Pick<HariLibur, 'tanggal'>>;
}): string[] {
  const { month, todayStr, userId, pegawaiId, nama, dailySchedule, staffShifts, liburList = [] } = params;
  if (!BLUEPRINT_LIMITS.MONTH_PATTERN.test(month)) return [];
  const [y, m] = month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const holidaySet = new Set(liburList.map(h => h.tanggal));

  let maxDay = daysInMonth;
  const todayMonth = BLUEPRINT_LIMITS.DATE_PATTERN.test(todayStr) ? todayStr.slice(0, 7) : '';
  if (todayMonth) {
    if (month > todayMonth) maxDay = 0;
    else if (month === todayMonth) maxDay = Math.min(daysInMonth, Number(todayStr.slice(8, 10)));
  }

  const dates: string[] = [];
  for (let d = 1; d <= maxDay; d++) {
    const dt = new Date(Date.UTC(y, m - 1, d));
    const dow = dt.getUTCDay();
    const dayKey = DAY_INDEX_TO_KEY[dow];
    const dateStr = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (holidaySet.has(dateStr)) continue;
    const staffShift = findActiveStaffShift({
      staffShifts,
      userId,
      pegawaiId,
      nama,
      dateStr,
      dayKey
    });
    const isActive = staffShift
      ? true
      : dailySchedule
        ? Boolean(dailySchedule[dayKey]?.aktif)
        : dow !== 0 && dow !== 6;
    if (isActive) {
      dates.push(dateStr);
    }
  }
  return dates;
}

/**
 * Computes consecutive on-time & attendance streaks across elapsed working days.
 * Approved leave days preserve the streak neutral-wise (do not break nor inflate),
 * whereas lateness or past unexcused absence breaks the on-time streak.
 */
export function computePersonalAttendanceStreak(params: {
  month: string;
  todayStr: string;
  userId: string;
  pegawaiId?: string;
  matchNama?: string;
  absensiList: Absensi[];
  pengajuanList: Pengajuan[];
  liburList: Array<Pick<HariLibur, 'tanggal'>>;
  dailySchedule?: DailyScheduleMap;
  staffShifts?: StaffShiftOverride[];
}): PersonalStreakSummary {
  const {
    month,
    todayStr,
    userId,
    pegawaiId,
    matchNama,
    absensiList,
    pengajuanList,
    liburList,
    dailySchedule,
    staffShifts
  } = params;

  const workingDates = getElapsedWorkingDates({
    month,
    todayStr,
    userId,
    pegawaiId,
    nama: matchNama,
    dailySchedule,
    staffShifts,
    liburList
  });

  const matchesEmp = (recUid: string, recNama: string) =>
    Boolean((userId && recUid === userId) || (matchNama && recNama === matchNama));

  const masukByDate = new Map<string, Absensi>();
  for (const a of absensiList) {
    if (a.bulan !== month || a.jenis !== 'MASUK' || !matchesEmp(a.userId, a.nama)) continue;
    const prev = masukByDate.get(a.tanggal);
    if (!prev || (a.waktuLokal && prev.waktuLokal && a.waktuLokal < prev.waktuLokal)) {
      masukByDate.set(a.tanggal, a);
    }
  }

  const approvedLeaves = pengajuanList.filter(
    p => p.status === 'DISETUJUI' && matchesEmp(p.userId, p.nama)
  );
  const hasApprovedLeave = (dateStr: string) =>
    approvedLeaves.some(p => p.tanggalMulai <= dateStr && p.tanggalSelesai >= dateStr);

  let currentOnTimeStreak = 0;
  let bestOnTimeStreak = 0;
  let presentStreak = 0;
  let totalOnTimeInMonth = 0;

  for (const dateStr of workingDates) {
    const masuk = masukByDate.get(dateStr);
    if (masuk) {
      presentStreak++;
      if (masuk.statusKehadiran === 'TEPAT_WAKTU') {
        totalOnTimeInMonth++;
        currentOnTimeStreak++;
        if (currentOnTimeStreak > bestOnTimeStreak) {
          bestOnTimeStreak = currentOnTimeStreak;
        }
      } else {
        currentOnTimeStreak = 0;
      }
    } else if (hasApprovedLeave(dateStr)) {
      // Approved leave keeps streak intact without adding a new check-in
      continue;
    } else if (dateStr < todayStr) {
      // Past working day with neither check-in nor approved leave resets streaks
      currentOnTimeStreak = 0;
      presentStreak = 0;
    }
  }

  let statusLabel = 'Belum ada catatan bulan ini';
  if (currentOnTimeStreak >= 10) {
    statusLabel = `Teladan: ${currentOnTimeStreak} hari tepat waktu beruntun`;
  } else if (currentOnTimeStreak >= 5) {
    statusLabel = `Konsisten: ${currentOnTimeStreak} hari tepat waktu beruntun`;
  } else if (currentOnTimeStreak >= 2) {
    statusLabel = `${currentOnTimeStreak} hari tepat waktu beruntun`;
  } else if (bestOnTimeStreak >= 3) {
    statusLabel = `Rekor terbaik bulan ini ${bestOnTimeStreak} hari berturut-turut`;
  } else if (totalOnTimeInMonth > 0) {
    statusLabel = `${totalOnTimeInMonth} hari tepat waktu bulan ini`;
  }

  return {
    currentOnTimeStreak,
    bestOnTimeStreak,
    presentStreak,
    totalOnTimeInMonth,
    statusLabel
  };
}

export function computeStaffStreaks(params: {
  month: string;
  todayStr: string;
  pegawaiList: Pegawai[];
  absensiList: Absensi[];
  pengajuanList: Pengajuan[];
  liburList: Array<Pick<HariLibur, 'tanggal'>>;
  dailySchedule?: DailyScheduleMap;
  staffShifts?: StaffShiftOverride[];
}): StaffStreakLeaderItem[] {
  const active = params.pegawaiList.filter(p => p.status === 'AKTIF');
  return active
    .map(emp => {
      const s = computePersonalAttendanceStreak({
        month: params.month,
        todayStr: params.todayStr,
        userId: emp.userId || emp.pegawaiId,
        pegawaiId: emp.pegawaiId,
        matchNama: emp.nama,
        absensiList: params.absensiList,
        pengajuanList: params.pengajuanList,
        liburList: params.liburList,
        dailySchedule: params.dailySchedule,
        staffShifts: params.staffShifts
      });
      return {
        pegawaiId: emp.pegawaiId,
        userId: emp.userId,
        nama: emp.nama,
        unit: emp.unit || 'Umum',
        currentOnTimeStreak: s.currentOnTimeStreak,
        bestOnTimeStreak: s.bestOnTimeStreak,
        presentStreak: s.presentStreak
      };
    })
    .sort(
      (a, b) =>
        b.currentOnTimeStreak - a.currentOnTimeStreak ||
        b.bestOnTimeStreak - a.bestOnTimeStreak ||
        a.nama.localeCompare(b.nama)
    );
}

export function detectAttendanceAnomalies(params: {
  month: string;
  todayStr: string;
  pegawaiList: Pegawai[];
  absensiList: Absensi[];
  rekapRows?: RekapRow[];
}): AttendanceAnomalyItem[] {
  const { month, todayStr, pegawaiList, absensiList, rekapRows = [] } = params;
  const active = pegawaiList.filter(p => p.status === 'AKTIF');
  const monthLogs = absensiList.filter(a => a.bulan === month);
  const anomalies: AttendanceAnomalyItem[] = [];

  for (const emp of active) {
    const matchesEmp = (recUid: string, recNama: string) =>
      Boolean((emp.userId && recUid === emp.userId) || recNama === emp.nama);

    const empMasuk = monthLogs.filter(a => a.jenis === 'MASUK' && matchesEmp(a.userId, a.nama));
    const empPulang = monthLogs.filter(a => a.jenis === 'PULANG' && matchesEmp(a.userId, a.nama));
    const pulangDates = new Set(empPulang.map(p => p.tanggal));

    // 1. Repeated Monday or Friday lateness (>= 2 occurrences)
    let mondayLate = 0;
    let fridayLate = 0;
    for (const m of empMasuk) {
      if (m.statusKehadiran !== 'TERLAMBAT') continue;
      const dk = getDayKeyForDateString(m.tanggal);
      if (dk === 'mon') mondayLate++;
      if (dk === 'fri') fridayLate++;
    }
    if (mondayLate >= 2) {
      anomalies.push({
        id: `mon-late-${emp.pegawaiId}`,
        code: 'REPEATED_MONDAY_LATE',
        severity: mondayLate >= 3 ? 'KRITIS' : 'WASPADA',
        scope: 'STAFF',
        pegawaiId: emp.pegawaiId,
        nama: emp.nama,
        unit: emp.unit,
        title: `Pola Telat Hari Senin (${emp.nama})`,
        detail: `${emp.nama} tercatat terlambat ${mondayLate} kali pada hari Senin bulan ${month}.`,
        metricLabel: `${mondayLate}x Senin`
      });
    }
    if (fridayLate >= 2) {
      anomalies.push({
        id: `fri-late-${emp.pegawaiId}`,
        code: 'REPEATED_FRIDAY_LATE',
        severity: fridayLate >= 3 ? 'KRITIS' : 'WASPADA',
        scope: 'STAFF',
        pegawaiId: emp.pegawaiId,
        nama: emp.nama,
        unit: emp.unit,
        title: `Pola Telat Hari Jumat (${emp.nama})`,
        detail: `${emp.nama} tercatat terlambat ${fridayLate} kali pada hari Jumat bulan ${month}.`,
        metricLabel: `${fridayLate}x Jumat`
      });
    }

    // 2. Repeated missing checkout on past working days (>= 2 days with MASUK but no PULANG)
    const missingCheckoutDates = Array.from(
      new Set(
        empMasuk
          .filter(m => m.tanggal < todayStr && !pulangDates.has(m.tanggal))
          .map(m => m.tanggal)
      )
    );
    if (missingCheckoutDates.length >= 2) {
      anomalies.push({
        id: `miss-out-${emp.pegawaiId}`,
        code: 'MISSING_CHECKOUT_STREAK',
        severity: missingCheckoutDates.length >= 4 ? 'KRITIS' : 'WASPADA',
        scope: 'STAFF',
        pegawaiId: emp.pegawaiId,
        nama: emp.nama,
        unit: emp.unit,
        title: `Absen Pulang Terlewat (${emp.nama})`,
        detail: `${missingCheckoutDates.length} hari tercatat absen masuk tanpa catatan absen pulang.`,
        metricLabel: `${missingCheckoutDates.length} hari`
      });
    }

    // 3. Outside-area spike (>= 2 check-ins outside geofence without QR tag)
    const outsideNonQr = empMasuk.filter(
      m => m.statusLokasi === 'LUAR_AREA' && !(m.catatan || '').includes('[QR Gerbang')
    );
    if (outsideNonQr.length >= 2) {
      anomalies.push({
        id: `outside-${emp.pegawaiId}`,
        code: 'OUTSIDE_AREA_SPIKE',
        severity: outsideNonQr.length >= 4 ? 'KRITIS' : 'WASPADA',
        scope: 'STAFF',
        pegawaiId: emp.pegawaiId,
        nama: emp.nama,
        unit: emp.unit,
        title: `Lonjakan Absen Luar Radius (${emp.nama})`,
        detail: `${outsideNonQr.length} kali absen masuk tercatat di luar radius sekolah bulan ini.`,
        metricLabel: `${outsideNonQr.length}x luar area`
      });
    }

    // 4. Recurring poor GPS accuracy indoors (>= 3 coarse fixes > 150m)
    const poorGpsCount = empMasuk.filter(m => Number(m.akurasiM) > 150).length;
    if (poorGpsCount >= 3) {
      anomalies.push({
        id: `gps-${emp.pegawaiId}`,
        code: 'POOR_GPS_PATTERN',
        severity: 'INFO',
        scope: 'STAFF',
        pegawaiId: emp.pegawaiId,
        nama: emp.nama,
        unit: emp.unit,
        title: `Sinyal GPS Lemah Berulang (${emp.nama})`,
        detail: `${poorGpsCount} catatan masuk memiliki akurasi > ±150 m; disarankan QR Gerbang saat pagi.`,
        metricLabel: `${poorGpsCount}x GPS >150m`
      });
    }
  }

  // 5. School-wide sudden discipline drop check against low attendance rate
  if (rekapRows.length >= 3) {
    const lowAttendanceCount = rekapRows.filter(r => r.persentase < 75 && r.hariKerja >= 5).length;
    if (lowAttendanceCount >= Math.max(2, Math.ceil(rekapRows.length * 0.3))) {
      anomalies.push({
        id: `school-drop-${month}`,
        code: 'SUDDEN_DROP',
        severity: 'KRITIS',
        scope: 'SCHOOL',
        title: 'Penurunan Tingkat Kehadiran Sekolah',
        detail: `${lowAttendanceCount} dari ${rekapRows.length} pegawai berada di bawah 75% kehadiran pada periode ${month}.`,
        metricLabel: `${lowAttendanceCount} pegawai`
      });
    }
  }

  const sevWeight: Record<AttendanceAnomalySeverity, number> = {
    KRITIS: 0,
    WASPADA: 1,
    INFO: 2
  };
  return anomalies.sort(
    (a, b) =>
      sevWeight[a.severity] - sevWeight[b.severity] ||
      (a.scope === 'SCHOOL' ? -1 : 1) ||
      a.title.localeCompare(b.title)
  );
}

export function buildMonthlyInsightsReport(params: {
  month: string;
  todayStr: string;
  pegawaiList: Pegawai[];
  absensiList: Absensi[];
  pengajuanList: Pengajuan[];
  liburList: Array<Pick<HariLibur, 'tanggal'>>;
  rekapRows?: RekapRow[];
  dailySchedule?: DailyScheduleMap;
  staffShifts?: StaffShiftOverride[];
}): MonthlyInsightsReport {
  const streaks = computeStaffStreaks({
    month: params.month,
    todayStr: params.todayStr,
    pegawaiList: params.pegawaiList,
    absensiList: params.absensiList,
    pengajuanList: params.pengajuanList,
    liburList: params.liburList,
    dailySchedule: params.dailySchedule,
    staffShifts: params.staffShifts
  });

  const topOnTimeStreaks = streaks.filter(s => s.currentOnTimeStreak >= 2 || s.bestOnTimeStreak >= 3).slice(0, 6);
  const anomalies = detectAttendanceAnomalies({
    month: params.month,
    todayStr: params.todayStr,
    pegawaiList: params.pegawaiList,
    absensiList: params.absensiList,
    rekapRows: params.rekapRows
  });

  return {
    month: params.month,
    streaks,
    topOnTimeStreaks,
    anomalies,
    summary: {
      activeStreakCount: streaks.filter(s => s.currentOnTimeStreak >= 2).length,
      highestStreak: streaks[0]?.bestOnTimeStreak || 0,
      criticalCount: anomalies.filter(a => a.severity === 'KRITIS').length,
      warningCount: anomalies.filter(a => a.severity === 'WASPADA').length,
      infoCount: anomalies.filter(a => a.severity === 'INFO').length
    }
  };
}
