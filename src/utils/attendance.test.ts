import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAnnualTrends,
  buildDailyTrends,
  buildEmployeeDisciplineRanking,
  buildMonthlyRekap,
  buildPeriodRekap,
  buildPersonalCalendarMonth,
  buildPersonalReminderWhatsAppMessage,
  buildRekapUnitSummary,
  buildTodayMonitoring,
  buildTodayReminderWhatsAppMessage,
  buildUnitStats,
  calculateDayWorkMinutes,
  checkCorrectionScheduleConflicts,
  checkHolidayOrOffDay,
  checkLeaveScheduleConflicts,
  computeCorrectionAttendanceEval,
  computeDisciplineScore,
  computeLeaveQuotaSummary,
  computeScaledImageDimensions,
  computeTodayWorkDuration,
  CORRECTION_REASON_PRESETS,
  countWorkingDaysInMonth,
  countWorkingDaysInRange,
  EARLY_CHECKOUT_NOTE_MIN_LEN,
  evaluateCheckInStatus,
  evaluateEarlyCheckout,
  filterAbsensiLogs,
  filterPersonalLeaveRequests,
  findOverlappingLeaveRequest,
  formatFileSizeKb,
  formatWorkDuration,
  getCorrectionDecisionNotificationKey,
  getDecisionNotificationKey,
  getDisciplinePredicate,
  getEffectiveDaySchedule,
  getPeriodMonths,
  getUnseenCorrectionDecisions,
  getUnseenLeaveDecisions,
  haversineDistance,
  isAdminRole,
  isApproverRole,
  isManagementRole,
  isSafeAttachmentDataUrl,
  LEAVE_REASON_PRESETS,
  localDateTimeToIso,
  normalizeDailySchedule,
  paginateList,
  shouldShowCheckoutReminder,
  summarizeMonitoringRows,
  validateEarlyCheckoutNote,
  validateOutsideGeofenceNote
} from './attendance';
import {
  Absensi,
  BOOTSTRAPPED_ADMIN_EMAIL,
  DEFAULT_DAILY_SCHEDULE,
  isBootstrappedAdminEmail,
  KoreksiAbsen,
  Pegawai,
  Pengajuan,
  RekapRow,
  TodayMonitoringRow
} from '../types';

test('haversineDistance calculates zero at same point and ~111m per 0.001 lat', () => {
  assert.equal(haversineDistance(-6.1783, 106.6318, -6.1783, 106.6318), 0);
  const dist = haversineDistance(-6.1783, 106.6318, -6.1793, 106.6318);
  assert.ok(dist >= 105 && dist <= 115, `Expected ~111m, got ${dist}`);
});

test('evaluateCheckInStatus marks on-time within grace period and late after grace period', () => {
  // 07:15 WIB = 00:15 UTC (exact boundary with 07:00 + 15m tolerance)
  const onTimeBoundary = new Date('2026-05-04T00:15:00.000Z');
  const resOnTime = evaluateCheckInStatus(onTimeBoundary, '07:00', 15, 'Asia/Jakarta');
  assert.equal(resOnTime.tanggal, '2026-05-04');
  assert.equal(resOnTime.waktuLokal, '07:15');
  assert.equal(resOnTime.batasWaktu, '07:15');
  assert.equal(resOnTime.statusKehadiran, 'TEPAT_WAKTU');
  assert.equal(resOnTime.terlambatMenit, 0);

  // 07:28 WIB = 00:28 UTC -> 13 minutes past 07:15 deadline
  const lateTime = new Date('2026-05-04T00:28:00.000Z');
  const resLate = evaluateCheckInStatus(lateTime, '07:00', 15, 'Asia/Jakarta');
  assert.equal(resLate.statusKehadiran, 'TERLAMBAT');
  assert.equal(resLate.terlambatMenit, 13);
});

test('countWorkingDaysInMonth excludes weekends and national holidays', () => {
  // May 2026 has 21 weekdays; subtracting 2026-05-01 (Friday) gives 20 working days
  const days = countWorkingDaysInMonth('2026-05', [{ tanggal: '2026-05-01' }]);
  assert.equal(days, 20);
});

test('role helpers grant management and approval access to WAKIL_KEPALA_SEKOLAH', () => {
  assert.equal(isManagementRole('WAKIL_KEPALA_SEKOLAH'), true);
  assert.equal(isApproverRole('WAKIL_KEPALA_SEKOLAH'), true);
  assert.equal(isAdminRole('WAKIL_KEPALA_SEKOLAH'), false);
  assert.equal(isManagementRole('PEGAWAI'), false);
});

test('buildMonthlyRekap accurately counts on-time, late, late minutes, and leave', () => {
  const pegawai: Pegawai[] = [
    {
      pegawaiId: 'p1',
      userId: 'u1',
      nama: 'Siti Rahmawati',
      nipNik: '198504202010012002',
      jabatan: 'Guru Kelas 1A',
      unit: 'Dewan Guru',
      email: 'siti@example.com',
      telepon: '0812',
      status: 'AKTIF'
    }
  ];

  const absensi: Absensi[] = [
    {
      absenId: 'a1',
      tanggal: '2026-05-04',
      bulan: '2026-05',
      userId: 'u1',
      nama: 'Siti Rahmawati',
      unit: 'Dewan Guru',
      jabatan: 'Guru Kelas 1A',
      jenis: 'MASUK',
      waktuIso: '2026-05-04T00:05:00Z',
      waktuLokal: '07:05',
      statusKehadiran: 'TEPAT_WAKTU',
      terlambatMenit: 0,
      lat: -6.1783,
      lng: 106.6318,
      akurasiM: 12,
      jarakM: 5,
      statusLokasi: 'DALAM_AREA',
      fotoData: '',
      ttdData: '',
      catatan: '',
      device: 'test'
    },
    {
      absenId: 'a2',
      tanggal: '2026-05-05',
      bulan: '2026-05',
      userId: 'u1',
      nama: 'Siti Rahmawati',
      unit: 'Dewan Guru',
      jabatan: 'Guru Kelas 1A',
      jenis: 'MASUK',
      waktuIso: '2026-05-05T00:35:00Z',
      waktuLokal: '07:35',
      statusKehadiran: 'TERLAMBAT',
      terlambatMenit: 20,
      lat: -6.1783,
      lng: 106.6318,
      akurasiM: 10,
      jarakM: 10,
      statusLokasi: 'DALAM_AREA',
      fotoData: '',
      ttdData: '',
      catatan: '',
      device: 'test'
    }
  ];

  const pengajuan: Pengajuan[] = [
    {
      pengajuanId: 'req1',
      userId: 'u1',
      nama: 'Siti Rahmawati',
      unit: 'Dewan Guru',
      jenis: 'IZIN',
      tanggalMulai: '2026-05-06',
      tanggalSelesai: '2026-05-06',
      bulan: '2026-05',
      alasan: 'Urusan keluarga penting',
      status: 'DISETUJUI',
      catatanAdmin: '',
      diprosesOleh: 'Kepsek',
      fileName: '',
      fileData: ''
    }
  ];

  const rekap = buildMonthlyRekap(pegawai, absensi, pengajuan, '2026-05', [{ tanggal: '2026-05-01' }]);
  assert.equal(rekap.length, 1);
  assert.equal(rekap[0].totalHadir, 2);
  assert.equal(rekap[0].tepatWaktu, 1);
  assert.equal(rekap[0].terlambat, 1);
  assert.equal(rekap[0].totalTerlambatMenit, 20);
  assert.equal(rekap[0].totalIzin, 1);
  assert.equal(rekap[0].hariKerja, 20);
  assert.equal(rekap[0].persentase, 10);

  const unitStats = buildUnitStats(pegawai, absensi, '2026-05-05');
  assert.equal(unitStats[0].unit, 'Dewan Guru');
  assert.equal(unitStats[0].hadir, 1);
  assert.equal(unitStats[0].terlambat, 1);

  const daily = buildDailyTrends(absensi, pengajuan, 3, new Date('2026-05-06T03:00:00Z'));
  assert.equal(daily.length, 3);
  assert.equal(daily[0].tepatWaktu, 1);
  assert.equal(daily[1].terlambat, 1);
  assert.equal(daily[2].izin, 1);

  const annual = buildAnnualTrends(absensi, pengajuan, 6, new Date('2026-05-10T00:00:00Z'));
  assert.equal(annual.length, 6);
  const may = annual[annual.length - 1];
  assert.equal(may.periode, '2026-05');
  assert.equal(may.totalHadir, 2);
  assert.equal(may.tingkatKetepatan, 50);
});

test('getEffectiveDaySchedule returns shorter Friday hours and inactive weekends', () => {
  const cfg = {
    jamMasuk: '07:00',
    jamPulang: '14:00',
    toleransiMenit: 15,
    timezone: 'Asia/Jakarta',
    dailySchedule: normalizeDailySchedule(DEFAULT_DAILY_SCHEDULE, {
      jamMasuk: '07:00',
      jamPulang: '14:00',
      toleransiMenit: 15
    })
  };
  // 2026-05-08 is Friday in WIB
  const friday = getEffectiveDaySchedule(cfg, new Date('2026-05-08T01:00:00Z'));
  assert.equal(friday.dayKey, 'fri');
  assert.equal(friday.aktif, true);
  assert.equal(friday.jamPulang, '11:30');

  // 2026-05-09 is Saturday in WIB
  const saturday = getEffectiveDaySchedule(cfg, new Date('2026-05-09T01:00:00Z'));
  assert.equal(saturday.dayKey, 'sat');
  assert.equal(saturday.aktif, false);
});

test('buildPersonalCalendarMonth classifies hadir, telat, izin, libur, off, alpa, and leading slots', () => {
  const absensi: Absensi[] = [
    {
      absenId: 'a1',
      tanggal: '2026-05-04',
      bulan: '2026-05',
      userId: 'u1',
      nama: 'Budi',
      unit: 'Dewan Guru',
      jabatan: 'Guru',
      jenis: 'MASUK',
      waktuIso: '2026-05-04T00:05:00Z',
      waktuLokal: '07:05',
      statusKehadiran: 'TEPAT_WAKTU',
      terlambatMenit: 0,
      lat: -6.1783,
      lng: 106.6318,
      akurasiM: 10,
      jarakM: 5,
      statusLokasi: 'DALAM_AREA',
      fotoData: '',
      ttdData: '',
      catatan: '',
      device: 'test'
    },
    {
      absenId: 'a2',
      tanggal: '2026-05-05',
      bulan: '2026-05',
      userId: 'u1',
      nama: 'Budi',
      unit: 'Dewan Guru',
      jabatan: 'Guru',
      jenis: 'MASUK',
      waktuIso: '2026-05-05T00:30:00Z',
      waktuLokal: '07:30',
      statusKehadiran: 'TERLAMBAT',
      terlambatMenit: 15,
      lat: -6.1783,
      lng: 106.6318,
      akurasiM: 10,
      jarakM: 5,
      statusLokasi: 'DALAM_AREA',
      fotoData: '',
      ttdData: '',
      catatan: '',
      device: 'test'
    }
  ];
  const pengajuan: Pengajuan[] = [
    {
      pengajuanId: 'r1',
      userId: 'u1',
      nama: 'Budi',
      unit: 'Dewan Guru',
      jenis: 'SAKIT',
      tanggalMulai: '2026-05-06',
      tanggalSelesai: '2026-05-06',
      bulan: '2026-05',
      alasan: 'Demam tinggi',
      status: 'DISETUJUI',
      catatanAdmin: '',
      diprosesOleh: 'Kepsek',
      fileName: '',
      fileData: ''
    }
  ];

  const cal = buildPersonalCalendarMonth({
    month: '2026-05',
    userId: 'u1',
    absensiList: absensi,
    pengajuanList: pengajuan,
    liburList: [{ liburId: 'l1', tanggal: '2026-05-01', keterangan: 'Hari Buruh' }],
    dailySchedule: DEFAULT_DAILY_SCHEDULE,
    todayStr: '2026-05-08'
  });

  // May 1, 2026 is Friday -> Mon=0, Tue=1, Wed=2, Thu=3 -> 4 empty leading slots
  assert.equal(cal.leadingEmptySlots, 4);
  assert.equal(cal.summary.workingDays, 20);
  assert.equal(cal.summary.libur, 1);
  assert.equal(cal.summary.hadir, 2);
  assert.equal(cal.summary.tepatWaktu, 1);
  assert.equal(cal.summary.terlambat, 1);
  assert.equal(cal.summary.totalTerlambatMenit, 15);
  assert.equal(cal.summary.izin, 1);
  // 2026-05-07 (Thu) is past without record -> ALPA = 1
  assert.equal(cal.summary.alpa, 1);
  assert.equal(cal.days.find(d => d.tanggal === '2026-05-01')?.status, 'LIBUR');
  assert.equal(cal.days.find(d => d.tanggal === '2026-05-02')?.status, 'OFF');
  assert.equal(cal.days.find(d => d.tanggal === '2026-05-06')?.status, 'IZIN');
  assert.equal(cal.days.find(d => d.tanggal === '2026-05-07')?.status, 'ALPA');
  assert.equal(cal.days.find(d => d.tanggal === '2026-05-08')?.status, 'BELUM');
});

test('buildTodayMonitoring sorts missing staff first and classifies late and approved leave', () => {
  const pegawai: Pegawai[] = [
    {
      pegawaiId: 'p1',
      userId: 'u1',
      nama: 'Ani',
      nipNik: '111',
      jabatan: 'Guru',
      unit: 'Dewan Guru',
      email: 'ani@example.com',
      telepon: '0811',
      status: 'AKTIF'
    },
    {
      pegawaiId: 'p2',
      userId: 'u2',
      nama: 'Budi',
      nipNik: '222',
      jabatan: 'Guru',
      unit: 'Dewan Guru',
      email: 'budi@example.com',
      telepon: '0812',
      status: 'AKTIF'
    },
    {
      pegawaiId: 'p3',
      userId: 'u3',
      nama: 'Citra',
      nipNik: '333',
      jabatan: 'TU',
      unit: 'Tata Usaha',
      email: 'citra@example.com',
      telepon: '0813',
      status: 'AKTIF'
    },
    {
      pegawaiId: 'p4',
      userId: 'u4',
      nama: 'Dedi',
      nipNik: '444',
      jabatan: 'Guru',
      unit: 'Dewan Guru',
      email: 'dedi@example.com',
      telepon: '',
      status: 'AKTIF'
    }
  ];

  const absensi: Absensi[] = [
    {
      absenId: 'a1',
      tanggal: '2026-05-08',
      bulan: '2026-05',
      userId: 'u1',
      nama: 'Ani',
      unit: 'Dewan Guru',
      jabatan: 'Guru',
      jenis: 'MASUK',
      waktuIso: '2026-05-08T00:05:00Z',
      waktuLokal: '07:05',
      statusKehadiran: 'TEPAT_WAKTU',
      terlambatMenit: 0,
      lat: -6.1783,
      lng: 106.6318,
      akurasiM: 10,
      jarakM: 5,
      statusLokasi: 'DALAM_AREA',
      fotoData: '',
      ttdData: '',
      catatan: '',
      device: 'test'
    },
    {
      absenId: 'a2',
      tanggal: '2026-05-08',
      bulan: '2026-05',
      userId: 'u2',
      nama: 'Budi',
      unit: 'Dewan Guru',
      jabatan: 'Guru',
      jenis: 'MASUK',
      waktuIso: '2026-05-08T00:30:00Z',
      waktuLokal: '07:30',
      statusKehadiran: 'TERLAMBAT',
      terlambatMenit: 15,
      lat: -6.1783,
      lng: 106.6318,
      akurasiM: 10,
      jarakM: 8,
      statusLokasi: 'DALAM_AREA',
      fotoData: '',
      ttdData: '',
      catatan: '',
      device: 'test'
    }
  ];

  const pengajuan: Pengajuan[] = [
    {
      pengajuanId: 'req1',
      userId: 'u3',
      nama: 'Citra',
      unit: 'Tata Usaha',
      jenis: 'SAKIT',
      tanggalMulai: '2026-05-08',
      tanggalSelesai: '2026-05-09',
      bulan: '2026-05',
      alasan: 'Sakit flu',
      status: 'DISETUJUI',
      catatanAdmin: 'Semoga lekas sembuh',
      diprosesOleh: 'Kepsek',
      fileName: '',
      fileData: ''
    }
  ];

  const result = buildTodayMonitoring(pegawai, absensi, pengajuan, '2026-05-08');
  assert.deepEqual(result.summary, {
    total: 4,
    hadirTepat: 1,
    terlambat: 1,
    izin: 1,
    belumAbsen: 1
  });
  assert.equal(result.rows[0].nama, 'Dedi');
  assert.equal(result.rows[0].status, 'BELUM_ABSEN');
  assert.equal(result.rows[1].nama, 'Budi');
  assert.equal(result.rows[1].status, 'TERLAMBAT');
  assert.equal(result.rows[2].nama, 'Citra');
  assert.equal(result.rows[2].status, 'IZIN');
  assert.equal(result.rows[3].nama, 'Ani');
  assert.equal(result.rows[3].status, 'HADIR_TEPAT');

  const msg = buildTodayReminderWhatsAppMessage(
    'SD Negeri Tangerang 6',
    '2026-05-08',
    ['Dedi'],
    '07:00',
    15
  );
  assert.ok(msg.includes('1. Dedi'));
  assert.ok(msg.includes('SD Negeri Tangerang 6'));
});

test('getUnseenLeaveDecisions only returns decided requests for target user not yet seen', () => {
  const list: Pengajuan[] = [
    {
      pengajuanId: 'r1',
      userId: 'u1',
      nama: 'Guru 1',
      unit: 'Dewan Guru',
      jenis: 'IZIN',
      tanggalMulai: '2026-05-05',
      tanggalSelesai: '2026-05-05',
      bulan: '2026-05',
      alasan: 'Acara keluarga',
      status: 'DISETUJUI',
      catatanAdmin: 'OK',
      diprosesOleh: 'Kepsek',
      fileName: '',
      fileData: ''
    },
    {
      pengajuanId: 'r2',
      userId: 'u1',
      nama: 'Guru 1',
      unit: 'Dewan Guru',
      jenis: 'CUTI',
      tanggalMulai: '2026-05-10',
      tanggalSelesai: '2026-05-11',
      bulan: '2026-05',
      alasan: 'Libur pribadi',
      status: 'DITOLAK',
      catatanAdmin: 'Jadwal ujian',
      diprosesOleh: 'Kepsek',
      fileName: '',
      fileData: ''
    },
    {
      pengajuanId: 'r3',
      userId: 'u1',
      nama: 'Guru 1',
      unit: 'Dewan Guru',
      jenis: 'SAKIT',
      tanggalMulai: '2026-05-12',
      tanggalSelesai: '2026-05-12',
      bulan: '2026-05',
      alasan: 'Demam',
      status: 'MENUNGGU',
      catatanAdmin: '',
      diprosesOleh: '',
      fileName: '',
      fileData: ''
    },
    {
      pengajuanId: 'r4',
      userId: 'u2',
      nama: 'Guru 2',
      unit: 'Dewan Guru',
      jenis: 'IZIN',
      tanggalMulai: '2026-05-05',
      tanggalSelesai: '2026-05-05',
      bulan: '2026-05',
      alasan: 'Urusan dinas',
      status: 'DISETUJUI',
      catatanAdmin: '',
      diprosesOleh: 'Kepsek',
      fileName: '',
      fileData: ''
    }
  ];

  const unseen = getUnseenLeaveDecisions(list, 'u1', [getDecisionNotificationKey(list[0])]);
  assert.equal(unseen.length, 1);
  assert.equal(unseen[0].pengajuanId, 'r2');
});

test('evaluateEarlyCheckout detects early checkout minutes accurately', () => {
  // Friday 10:45 WIB = 03:45 UTC; schedule 11:30 -> 45 minutes early
  const early = evaluateEarlyCheckout(new Date('2026-05-08T03:45:00Z'), '11:30', 'Asia/Jakarta');
  assert.equal(early.isEarly, true);
  assert.equal(early.pulangCepatMenit, 45);

  const onTime = evaluateEarlyCheckout(new Date('2026-05-08T04:30:00Z'), '11:30', 'Asia/Jakarta');
  assert.equal(onTime.isEarly, false);
  assert.equal(onTime.pulangCepatMenit, 0);
});

test('countWorkingDaysInRange, computeLeaveQuotaSummary, and findOverlappingLeaveRequest handle holidays and CUTI only', () => {
  // 2026-05-01 (Fri holiday), 2026-05-02 (Sat off), 2026-05-03 (Sun off), 2026-05-04 (Mon), 2026-05-05 (Tue)
  const libur = [{ tanggal: '2026-05-01' }];
  assert.equal(countWorkingDaysInRange('2026-05-01', '2026-05-05', libur, DEFAULT_DAILY_SCHEDULE), 2);

  const pengajuan: Pengajuan[] = [
    {
      pengajuanId: 'c1',
      userId: 'u1',
      nama: 'Siti',
      unit: 'Dewan Guru',
      jenis: 'CUTI',
      tanggalMulai: '2026-05-04',
      tanggalSelesai: '2026-05-06',
      bulan: '2026-05',
      alasan: 'Cuti keluarga',
      status: 'DISETUJUI',
      catatanAdmin: '',
      diprosesOleh: 'Kepsek',
      fileName: '',
      fileData: ''
    },
    {
      pengajuanId: 'c2',
      userId: 'u1',
      nama: 'Siti',
      unit: 'Dewan Guru',
      jenis: 'CUTI',
      tanggalMulai: '2026-05-11',
      tanggalSelesai: '2026-05-12',
      bulan: '2026-05',
      alasan: 'Rencana cuti',
      status: 'MENUNGGU',
      catatanAdmin: '',
      diprosesOleh: '',
      fileName: '',
      fileData: ''
    },
    {
      pengajuanId: 'i1',
      userId: 'u1',
      nama: 'Siti',
      unit: 'Dewan Guru',
      jenis: 'SAKIT',
      tanggalMulai: '2026-05-14',
      tanggalSelesai: '2026-05-15',
      bulan: '2026-05',
      alasan: 'Sakit gigi',
      status: 'DISETUJUI',
      catatanAdmin: '',
      diprosesOleh: 'Kepsek',
      fileName: '',
      fileData: ''
    }
  ];

  const quota = computeLeaveQuotaSummary({
    pengajuanList: pengajuan,
    userId: 'u1',
    year: '2026',
    kuotaTahunan: 12,
    liburList: libur,
    dailySchedule: DEFAULT_DAILY_SCHEDULE
  });
  assert.equal(quota.cutiTerpakaiHari, 3);
  assert.equal(quota.cutiMenungguHari, 2);
  assert.equal(quota.sisaCutiHari, 9);
  assert.equal(quota.izinSakitLainCount, 1);

  assert.equal(findOverlappingLeaveRequest(pengajuan, 'u1', '2026-05-06', '2026-05-07')?.pengajuanId, 'c1');
  assert.equal(findOverlappingLeaveRequest(pengajuan, 'u1', '2026-05-18', '2026-05-19'), null);
});

test('paginateList slices pages accurately and clamps bounds', () => {
  const empty = paginateList([], 2, 20);
  assert.equal(empty.items.length, 0);
  assert.equal(empty.page, 1);
  assert.equal(empty.totalPages, 1);
  assert.equal(empty.startIndex, 0);
  assert.equal(empty.endIndex, 0);

  const items = Array.from({ length: 45 }, (_, i) => `item-${i + 1}`);
  const p2 = paginateList(items, 2, 20);
  assert.equal(p2.totalPages, 3);
  assert.equal(p2.page, 2);
  assert.equal(p2.items.length, 20);
  assert.equal(p2.items[0], 'item-21');
  assert.equal(p2.startIndex, 21);
  assert.equal(p2.endIndex, 40);

  const clamped = paginateList(items, 99, 20);
  assert.equal(clamped.page, 3);
  assert.equal(clamped.items.length, 5);
  assert.equal(clamped.startIndex, 41);
  assert.equal(clamped.endIndex, 45);
});

test('summarizeMonitoringRows computes counts accurately for unit-scoped rows', () => {
  const rows: TodayMonitoringRow[] = [
    {
      pegawaiId: 'p1',
      userId: 'u1',
      nama: 'Guru A',
      nipNik: '1',
      jabatan: 'Guru',
      unit: 'Dewan Guru',
      telepon: '',
      status: 'BELUM_ABSEN',
      terlambatMenit: 0
    },
    {
      pegawaiId: 'p2',
      userId: 'u2',
      nama: 'Guru B',
      nipNik: '2',
      jabatan: 'Guru',
      unit: 'Dewan Guru',
      telepon: '',
      status: 'TERLAMBAT',
      terlambatMenit: 12
    },
    {
      pegawaiId: 'p3',
      userId: 'u3',
      nama: 'Guru C',
      nipNik: '3',
      jabatan: 'Guru',
      unit: 'Dewan Guru',
      telepon: '',
      status: 'HADIR_TEPAT',
      terlambatMenit: 0
    }
  ];
  assert.deepEqual(summarizeMonitoringRows(rows), {
    total: 3,
    hadirTepat: 1,
    terlambat: 1,
    izin: 0,
    belumAbsen: 1
  });
});

test('buildEmployeeDisciplineRanking sorts by discipline, most late, and most absent', () => {
  const baseRows: RekapRow[] = [
    {
      pegawaiId: 'p1',
      nama: 'Ani',
      nipNik: '111',
      jabatan: 'Guru',
      unit: 'Dewan Guru',
      totalHadir: 20,
      tepatWaktu: 15,
      terlambat: 5,
      totalTerlambatMenit: 75,
      totalIzin: 0,
      totalAlpa: 0,
      hariKerja: 20,
      persentase: 100
    },
    {
      pegawaiId: 'p2',
      nama: 'Budi',
      nipNik: '222',
      jabatan: 'Guru',
      unit: 'Dewan Guru',
      totalHadir: 20,
      tepatWaktu: 20,
      terlambat: 0,
      totalTerlambatMenit: 0,
      totalIzin: 0,
      totalAlpa: 0,
      hariKerja: 20,
      persentase: 100
    },
    {
      pegawaiId: 'p3',
      nama: 'Citra',
      nipNik: '333',
      jabatan: 'TU',
      unit: 'Tata Usaha',
      totalHadir: 17,
      tepatWaktu: 17,
      terlambat: 0,
      totalTerlambatMenit: 0,
      totalIzin: 0,
      totalAlpa: 3,
      hariKerja: 20,
      persentase: 85
    }
  ];

  const top = buildEmployeeDisciplineRanking(baseRows, 'TOP_DISCIPLINE');
  assert.equal(top[0].nama, 'Budi');
  assert.equal(top[0].rank, 1);
  assert.equal(top[0].ketepatanPct, 100);
  assert.equal(top[1].nama, 'Ani');
  assert.equal(top[1].ketepatanPct, 75);

  const late = buildEmployeeDisciplineRanking(baseRows, 'MOST_LATE');
  assert.equal(late[0].nama, 'Ani');
  assert.equal(late[0].totalTerlambatMenit, 75);

  const absent = buildEmployeeDisciplineRanking(baseRows, 'MOST_ABSENT');
  assert.equal(absent[0].nama, 'Citra');
  assert.equal(absent[0].totalAlpa, 3);
});

test('checkHolidayOrOffDay detects national holidays, weekly off days, and regular workdays', () => {
  const libur = [{ tanggal: '2026-08-17', keterangan: 'HUT Kemerdekaan RI' }];

  const nat = checkHolidayOrOffDay('2026-08-17', libur, { aktif: true, dayLabel: 'Senin' });
  assert.equal(nat.isHolidayOrOff, true);
  assert.equal(nat.isNationalHoliday, true);
  assert.equal(nat.isWeeklyOff, false);
  assert.ok(nat.reasonLabel.includes('HUT Kemerdekaan RI'));

  const off = checkHolidayOrOffDay('2026-08-16', libur, { aktif: false, dayLabel: 'Minggu' });
  assert.equal(off.isHolidayOrOff, true);
  assert.equal(off.isWeeklyOff, true);

  const work = checkHolidayOrOffDay('2026-08-18', libur, { aktif: true, dayLabel: 'Selasa' });
  assert.equal(work.isHolidayOrOff, false);
});

test('validateOutsideGeofenceNote requires a minimum note when outside radius and allowed', () => {
  assert.equal(
    validateOutsideGeofenceNote({ inArea: false, allowOutsideGeofence: true, catatan: '' }).valid,
    false
  );
  assert.equal(
    validateOutsideGeofenceNote({ inArea: false, allowOutsideGeofence: true, catatan: 'abcd' }).valid,
    false
  );
  assert.equal(
    validateOutsideGeofenceNote({ inArea: false, allowOutsideGeofence: true, catatan: 'Dinas di Dinas Pendidikan' }).valid,
    true
  );
  assert.equal(
    validateOutsideGeofenceNote({ inArea: true, allowOutsideGeofence: true, catatan: '' }).valid,
    true
  );
});

test('buildPersonalReminderWhatsAppMessage formats personalized school reminder text', () => {
  const text = buildPersonalReminderWhatsAppMessage({
    schoolName: 'SD Negeri Tangerang 6',
    tanggal: '2026-05-08',
    nama: 'Ibu Sari',
    unit: 'Dewan Guru',
    jamMasuk: '07:00',
    toleransiMenit: 15
  });
  assert.ok(text.includes('Ibu Sari (Dewan Guru)'));
  assert.ok(text.includes('SD Negeri Tangerang 6'));
  assert.ok(text.includes('2026-05-08'));
  assert.ok(text.includes('07:00 WIB'));
});

test('shouldShowCheckoutReminder triggers only when active, checked in, not checked out, and past jamPulang', () => {
  // Before checkout time (13:59 vs 14:00)
  const before = shouldShowCheckoutReminder({
    hasMasuk: true,
    hasPulang: false,
    daySchedule: { aktif: true, jamPulang: '14:00' },
    currentMinutesSinceMidnight: 13 * 60 + 59
  });
  assert.equal(before.show, false);
  assert.equal(before.pastMinutes, 0);

  // At or past checkout time (14:25 vs 14:00)
  const past = shouldShowCheckoutReminder({
    hasMasuk: true,
    hasPulang: false,
    daySchedule: { aktif: true, jamPulang: '14:00' },
    currentMinutesSinceMidnight: 14 * 60 + 25
  });
  assert.equal(past.show, true);
  assert.equal(past.jamPulang, '14:00');
  assert.equal(past.pastMinutes, 25);

  // Already checked out
  assert.equal(
    shouldShowCheckoutReminder({
      hasMasuk: true,
      hasPulang: true,
      daySchedule: { aktif: true, jamPulang: '14:00' },
      currentMinutesSinceMidnight: 15 * 60
    }).show,
    false
  );

  // Not checked in yet
  assert.equal(
    shouldShowCheckoutReminder({
      hasMasuk: false,
      hasPulang: false,
      daySchedule: { aktif: true, jamPulang: '14:00' },
      currentMinutesSinceMidnight: 15 * 60
    }).show,
    false
  );

  // Inactive day or inactive account
  assert.equal(
    shouldShowCheckoutReminder({
      hasMasuk: true,
      hasPulang: false,
      daySchedule: { aktif: false, jamPulang: '14:00' },
      currentMinutesSinceMidnight: 15 * 60
    }).show,
    false
  );
  assert.equal(
    shouldShowCheckoutReminder({
      hasMasuk: true,
      hasPulang: false,
      daySchedule: { aktif: true, jamPulang: '14:00' },
      currentMinutesSinceMidnight: 15 * 60,
      isAccountInactive: true
    }).show,
    false
  );
});

test('LEAVE_REASON_PRESETS covers all request types and filterPersonalLeaveRequests filters by status and type', () => {
  assert.ok(LEAVE_REASON_PRESETS.IZIN.length >= 2);
  assert.ok(LEAVE_REASON_PRESETS.SAKIT.length >= 2);
  assert.ok(LEAVE_REASON_PRESETS.CUTI.length >= 2);
  assert.ok(LEAVE_REASON_PRESETS.TUGAS_LUAR.length >= 2);

  const requests: Pengajuan[] = [
    {
      pengajuanId: 'r1',
      userId: 'u1',
      nama: 'Guru A',
      unit: 'Dewan Guru',
      jenis: 'IZIN',
      tanggalMulai: '2026-05-04',
      tanggalSelesai: '2026-05-04',
      bulan: '2026-05',
      alasan: 'Keperluan keluarga',
      status: 'MENUNGGU',
      catatanAdmin: '',
      diprosesOleh: '',
      fileName: '',
      fileData: ''
    },
    {
      pengajuanId: 'r2',
      userId: 'u1',
      nama: 'Guru A',
      unit: 'Dewan Guru',
      jenis: 'SAKIT',
      tanggalMulai: '2026-05-05',
      tanggalSelesai: '2026-05-05',
      bulan: '2026-05',
      alasan: 'Demam',
      status: 'DISETUJUI',
      catatanAdmin: 'OK',
      diprosesOleh: 'Kepsek',
      fileName: '',
      fileData: ''
    },
    {
      pengajuanId: 'r3',
      userId: 'u1',
      nama: 'Guru A',
      unit: 'Dewan Guru',
      jenis: 'IZIN',
      tanggalMulai: '2026-05-06',
      tanggalSelesai: '2026-05-06',
      bulan: '2026-05',
      alasan: 'Lainnya',
      status: 'DITOLAK',
      catatanAdmin: 'Bentrok',
      diprosesOleh: 'Kepsek',
      fileName: '',
      fileData: ''
    }
  ];

  assert.equal(filterPersonalLeaveRequests(requests, { status: 'ALL', jenis: 'ALL' }).length, 3);
  assert.equal(filterPersonalLeaveRequests(requests, { status: 'MENUNGGU', jenis: 'ALL' }).length, 1);
  assert.equal(filterPersonalLeaveRequests(requests, { status: 'ALL', jenis: 'IZIN' }).length, 2);
  const exact = filterPersonalLeaveRequests(requests, { status: 'DITOLAK', jenis: 'IZIN' });
  assert.equal(exact.length, 1);
  assert.equal(exact[0].pengajuanId, 'r3');
});

test('calculateDayWorkMinutes, formatWorkDuration, and computeTodayWorkDuration handle valid, ongoing, and missing pairs', () => {
  assert.equal(calculateDayWorkMinutes('07:05', '14:20'), 7 * 60 + 15);
  assert.equal(calculateDayWorkMinutes('14:00', '07:00'), 0);
  assert.equal(calculateDayWorkMinutes('', '14:00'), 0);

  assert.equal(formatWorkDuration(0), '-');
  assert.equal(formatWorkDuration(45), '45 mnt');
  assert.equal(formatWorkDuration(435), '7j 15m');

  const ongoing = computeTodayWorkDuration({
    masukWaktu: '07:00',
    pulangWaktu: null,
    currentTimeLokal: '11:30'
  });
  assert.equal(ongoing.isOngoing, true);
  assert.equal(ongoing.minutes, 270);
  assert.equal(ongoing.formatted, '4j 30m');

  const finished = computeTodayWorkDuration({
    masukWaktu: '07:00',
    pulangWaktu: '14:10',
    currentTimeLokal: '15:00'
  });
  assert.equal(finished.isOngoing, false);
  assert.equal(finished.minutes, 430);
  assert.equal(finished.formatted, '7j 10m');
});

test('buildMonthlyRekap and buildPersonalCalendarMonth compute effective work hours, early checkouts, and matchNama', () => {
  const emp: Pegawai = {
    pegawaiId: 'p1',
    userId: '',
    nama: 'Ahmad Fauzi',
    nipNik: '19880101',
    jabatan: 'Guru',
    unit: 'Dewan Guru',
    email: 'ahmad@example.com',
    telepon: '0812',
    status: 'AKTIF'
  };
  const absensi: Absensi[] = [
    {
      absenId: 'm1',
      tanggal: '2026-05-04',
      bulan: '2026-05',
      userId: 'u_ahmad',
      nama: 'Ahmad Fauzi',
      unit: 'Dewan Guru',
      jabatan: 'Guru',
      jenis: 'MASUK',
      waktuIso: '2026-05-04T00:00:00Z',
      waktuLokal: '07:00',
      statusKehadiran: 'TEPAT_WAKTU',
      terlambatMenit: 0,
      lat: -6.1783,
      lng: 106.6318,
      akurasiM: 10,
      jarakM: 5,
      statusLokasi: 'DALAM_AREA',
      fotoData: '',
      ttdData: '',
      catatan: '',
      device: 'test'
    },
    {
      absenId: 'p_1',
      tanggal: '2026-05-04',
      bulan: '2026-05',
      userId: 'u_ahmad',
      nama: 'Ahmad Fauzi',
      unit: 'Dewan Guru',
      jabatan: 'Guru',
      jenis: 'PULANG',
      waktuIso: '2026-05-04T06:30:00Z',
      waktuLokal: '13:30', // 30 mins earlier than Mon 14:00, duration 6h30m = 390m
      statusKehadiran: 'PULANG',
      terlambatMenit: 0,
      lat: -6.1783,
      lng: 106.6318,
      akurasiM: 10,
      jarakM: 5,
      statusLokasi: 'DALAM_AREA',
      fotoData: '',
      ttdData: '',
      catatan: '',
      device: 'test'
    }
  ];

  const rekap = buildMonthlyRekap([emp], absensi, [], '2026-05', [], DEFAULT_DAILY_SCHEDULE);
  assert.equal(rekap[0].totalKerjaMenit, 390);
  assert.equal(rekap[0].rataRataKerjaMenit, 390);
  assert.equal(rekap[0].pulangCepatCount, 1);
  assert.equal(rekap[0].totalPulangCepatMenit, 30);

  const cal = buildPersonalCalendarMonth({
    month: '2026-05',
    userId: '',
    matchNama: 'Ahmad Fauzi',
    absensiList: absensi,
    pengajuanList: [],
    liburList: [],
    dailySchedule: DEFAULT_DAILY_SCHEDULE,
    todayStr: '2026-05-05'
  });
  assert.equal(cal.summary.hadir, 1);
  assert.equal(cal.summary.totalKerjaMenit, 390);
  assert.equal(cal.days.find(d => d.tanggal === '2026-05-04')?.workMinutes, 390);
});

test('filterAbsensiLogs filters by date range, location status, type, and search text', () => {
  const logs: Absensi[] = [
    {
      absenId: 'a1',
      tanggal: '2026-05-04',
      bulan: '2026-05',
      userId: 'u1',
      nama: 'Ani',
      unit: 'Dewan Guru',
      jabatan: 'Guru',
      jenis: 'MASUK',
      waktuIso: '',
      waktuLokal: '07:05',
      statusKehadiran: 'TEPAT_WAKTU',
      terlambatMenit: 0,
      lat: 0,
      lng: 0,
      akurasiM: 10,
      jarakM: 12,
      statusLokasi: 'DALAM_AREA',
      fotoData: '',
      ttdData: '',
      catatan: 'Apel pagi',
      device: 'test'
    },
    {
      absenId: 'a2',
      tanggal: '2026-05-06',
      bulan: '2026-05',
      userId: 'u2',
      nama: 'Budi',
      unit: 'Tata Usaha',
      jabatan: 'Staf',
      jenis: 'PULANG',
      waktuIso: '',
      waktuLokal: '14:05',
      statusKehadiran: 'PULANG',
      terlambatMenit: 0,
      lat: 0,
      lng: 0,
      akurasiM: 15,
      jarakM: 420,
      statusLokasi: 'LUAR_AREA',
      fotoData: '',
      ttdData: '',
      catatan: 'Dinas luar ke kecamatan',
      device: 'test'
    },
    {
      absenId: 'a3',
      tanggal: '2026-05-10',
      bulan: '2026-05',
      userId: 'u1',
      nama: 'Ani',
      unit: 'Dewan Guru',
      jabatan: 'Guru',
      jenis: 'MASUK',
      waktuIso: '',
      waktuLokal: '07:20',
      statusKehadiran: 'TERLAMBAT',
      terlambatMenit: 5,
      lat: 0,
      lng: 0,
      akurasiM: 10,
      jarakM: 310,
      statusLokasi: 'LUAR_AREA',
      fotoData: '',
      ttdData: '',
      catatan: 'Kunjungan rumah siswa',
      device: 'test'
    }
  ];

  const ranged = filterAbsensiLogs(logs, { dateFrom: '2026-05-05', dateTo: '2026-05-08' });
  assert.equal(ranged.length, 1);
  assert.equal(ranged[0].absenId, 'a2');

  const outsideOnly = filterAbsensiLogs(logs, { statusLokasi: 'LUAR_AREA', search: 'siswa' });
  assert.equal(outsideOnly.length, 1);
  assert.equal(outsideOnly[0].absenId, 'a3');
});

test('validateEarlyCheckoutNote enforces short reason only on early PULANG checkouts', () => {
  assert.equal(
    validateEarlyCheckoutNote({ jenis: 'MASUK', isEarly: true, catatan: '' }).valid,
    true
  );
  assert.equal(
    validateEarlyCheckoutNote({ jenis: 'PULANG', isEarly: false, catatan: '' }).valid,
    true
  );
  const tooShort = validateEarlyCheckoutNote({ jenis: 'PULANG', isEarly: true, catatan: '  abc  ' });
  assert.equal(tooShort.valid, false);
  assert.ok(tooShort.reason?.includes(String(EARLY_CHECKOUT_NOTE_MIN_LEN)));

  const ok = validateEarlyCheckoutNote({ jenis: 'PULANG', isEarly: true, catatan: 'Mengantar anak sakit' });
  assert.equal(ok.valid, true);
});

test('computeScaledImageDimensions and formatFileSizeKb handle proportions and readable units', () => {
  const unchanged = computeScaledImageDimensions(800, 600, 1280);
  assert.deepEqual(unchanged, { width: 800, height: 600 });

  const scaledLandscape = computeScaledImageDimensions(2560, 1280, 1280);
  assert.deepEqual(scaledLandscape, { width: 1280, height: 640 });

  const scaledPortrait = computeScaledImageDimensions(1500, 3000, 1200);
  assert.deepEqual(scaledPortrait, { width: 600, height: 1200 });

  assert.equal(formatFileSizeKb(512), '1 KB');
  assert.equal(formatFileSizeKb(165 * 1024), '165 KB');
  assert.equal(formatFileSizeKb(1.5 * 1024 * 1024), '1.5 MB');
});

test('buildRekapUnitSummary aggregates metrics per unit and sorts alphabetically', () => {
  const rows: RekapRow[] = [
    {
      pegawaiId: 'p1',
      nama: 'Budi',
      nipNik: '111',
      jabatan: 'TU',
      unit: 'Tata Usaha',
      totalHadir: 18,
      tepatWaktu: 18,
      terlambat: 0,
      totalTerlambatMenit: 0,
      totalIzin: 1,
      totalAlpa: 1,
      hariKerja: 20,
      persentase: 90,
      totalKerjaMenit: 7200
    },
    {
      pegawaiId: 'p2',
      nama: 'Ani',
      nipNik: '222',
      jabatan: 'Guru',
      unit: 'Dewan Guru',
      totalHadir: 20,
      tepatWaktu: 16,
      terlambat: 4,
      totalTerlambatMenit: 45,
      totalIzin: 0,
      totalAlpa: 0,
      hariKerja: 20,
      persentase: 100,
      totalKerjaMenit: 8000
    },
    {
      pegawaiId: 'p3',
      nama: 'Citra',
      nipNik: '333',
      jabatan: 'Guru',
      unit: 'Dewan Guru',
      totalHadir: 16,
      tepatWaktu: 15,
      terlambat: 1,
      totalTerlambatMenit: 15,
      totalIzin: 2,
      totalAlpa: 2,
      hariKerja: 20,
      persentase: 80,
      totalKerjaMenit: 6400
    }
  ];

  const summary = buildRekapUnitSummary(rows);
  assert.equal(summary.length, 2);
  assert.equal(summary[0].unit, 'Dewan Guru');
  assert.equal(summary[0].jumlahPegawai, 2);
  assert.equal(summary[0].rataKehadiranPct, 90);
  assert.equal(summary[0].totalHadir, 36);
  assert.equal(summary[0].totalTerlambat, 5);
  assert.equal(summary[0].totalTerlambatMenit, 60);
  assert.equal(summary[0].totalIzin, 2);
  assert.equal(summary[0].totalAlpa, 2);
  assert.equal(summary[0].totalKerjaMenit, 14400);

  assert.equal(summary[1].unit, 'Tata Usaha');
  assert.equal(summary[1].jumlahPegawai, 1);
  assert.equal(summary[1].rataKehadiranPct, 90);
});

test('checkLeaveScheduleConflicts detects overlapping leave, holidays, existing attendance, and active corrections', () => {
  const pengajuan: Pengajuan[] = [
    {
      pengajuanId: 'p_exist',
      userId: 'u1',
      nama: 'Guru A',
      unit: 'Dewan Guru',
      jenis: 'IZIN',
      tanggalMulai: '2026-05-05',
      tanggalSelesai: '2026-05-06',
      bulan: '2026-05',
      alasan: 'Urusan keluarga',
      status: 'MENUNGGU',
      catatanAdmin: '',
      diprosesOleh: '',
      fileName: '',
      fileData: ''
    }
  ];
  const absensi: Absensi[] = [
    {
      absenId: 'a1',
      tanggal: '2026-05-04',
      bulan: '2026-05',
      userId: 'u1',
      nama: 'Guru A',
      unit: 'Dewan Guru',
      jabatan: 'Guru',
      jenis: 'MASUK',
      waktuIso: '',
      waktuLokal: '07:05',
      statusKehadiran: 'TEPAT_WAKTU',
      terlambatMenit: 0,
      lat: 0,
      lng: 0,
      akurasiM: 10,
      jarakM: 5,
      statusLokasi: 'DALAM_AREA',
      fotoData: '',
      ttdData: '',
      catatan: '',
      device: 'test'
    }
  ];
  const koreksi: KoreksiAbsen[] = [
    {
      koreksiId: 'k1',
      userId: 'u1',
      nama: 'Guru A',
      unit: 'Dewan Guru',
      jabatan: 'Guru',
      tanggal: '2026-05-07',
      bulan: '2026-05',
      jenis: 'PULANG',
      waktuLokal: '14:00',
      alasan: 'Lupa absen pulang',
      fileName: 'bukti.jpg',
      fileData: 'data:image/jpeg;base64,abc',
      status: 'MENUNGGU',
      catatanAdmin: '',
      diprosesOleh: '',
      absenId: ''
    }
  ];

  // Holiday-only weekend + national holiday -> 0 working days warning
  const weekendRes = checkLeaveScheduleConflicts({
    userId: 'u1',
    tanggalMulai: '2026-05-01',
    tanggalSelesai: '2026-05-03',
    pengajuanList: pengajuan,
    absensiList: absensi,
    koreksiList: koreksi,
    liburList: [{ tanggal: '2026-05-01', keterangan: 'Hari Buruh' }],
    dailySchedule: DEFAULT_DAILY_SCHEDULE
  });
  assert.equal(weekendRes.workingDays, 0);
  assert.equal(weekendRes.hasBlockingConflict, false);
  assert.ok(weekendRes.warnings.some(w => w.includes('0 hari kerja efektif')));

  // Overlapping range May 4..7 -> blocks on p_exist and warns on attendance, correction, and holiday
  const fullConflict = checkLeaveScheduleConflicts({
    userId: 'u1',
    tanggalMulai: '2026-05-01',
    tanggalSelesai: '2026-05-07',
    pengajuanList: pengajuan,
    absensiList: absensi,
    koreksiList: koreksi,
    liburList: [{ tanggal: '2026-05-01', keterangan: 'Hari Buruh' }],
    dailySchedule: DEFAULT_DAILY_SCHEDULE
  });
  assert.equal(fullConflict.hasBlockingConflict, true);
  assert.equal(fullConflict.overlappingLeave?.pengajuanId, 'p_exist');
  assert.deepEqual(fullConflict.existingAttendanceDates, ['2026-05-04']);
  assert.deepEqual(fullConflict.pendingCorrectionDates, ['2026-05-07']);
  assert.equal(fullConflict.holidayDates.length, 1);
  assert.ok(fullConflict.warnings.length >= 3);
});

test('checkCorrectionScheduleConflicts enforces future/duplicate blocks and warns on approved leave or holiday', () => {
  assert.ok(CORRECTION_REASON_PRESETS.length >= 3);

  const absensi: Absensi[] = [
    {
      absenId: 'a1',
      tanggal: '2026-05-04',
      bulan: '2026-05',
      userId: 'u1',
      nama: 'Budi',
      unit: 'Dewan Guru',
      jabatan: 'Guru',
      jenis: 'MASUK',
      waktuIso: '',
      waktuLokal: '07:05',
      statusKehadiran: 'TEPAT_WAKTU',
      terlambatMenit: 0,
      lat: 0,
      lng: 0,
      akurasiM: 10,
      jarakM: 5,
      statusLokasi: 'DALAM_AREA',
      fotoData: '',
      ttdData: '',
      catatan: '',
      device: 'test'
    }
  ];
  const koreksi: KoreksiAbsen[] = [
    {
      koreksiId: 'k1',
      userId: 'u1',
      nama: 'Budi',
      unit: 'Dewan Guru',
      jabatan: 'Guru',
      tanggal: '2026-05-05',
      bulan: '2026-05',
      jenis: 'MASUK',
      waktuLokal: '07:10',
      alasan: 'Sinyal gangguan',
      fileName: 'bukti.jpg',
      fileData: 'data:image/jpeg;base64,abc',
      status: 'MENUNGGU',
      catatanAdmin: '',
      diprosesOleh: '',
      absenId: ''
    },
    {
      koreksiId: 'k2',
      userId: 'u1',
      nama: 'Budi',
      unit: 'Dewan Guru',
      jabatan: 'Guru',
      tanggal: '2026-05-06',
      bulan: '2026-05',
      jenis: 'MASUK',
      waktuLokal: '07:10',
      alasan: 'Ditolak sebelumnya',
      fileName: 'bukti.jpg',
      fileData: 'data:image/jpeg;base64,abc',
      status: 'DITOLAK',
      catatanAdmin: 'Foto buram',
      diprosesOleh: 'Admin',
      absenId: ''
    }
  ];
  const pengajuan: Pengajuan[] = [
    {
      pengajuanId: 'l1',
      userId: 'u1',
      nama: 'Budi',
      unit: 'Dewan Guru',
      jenis: 'SAKIT',
      tanggalMulai: '2026-05-06',
      tanggalSelesai: '2026-05-06',
      bulan: '2026-05',
      alasan: 'Sakit',
      status: 'DISETUJUI',
      catatanAdmin: '',
      diprosesOleh: 'Kepsek',
      fileName: '',
      fileData: ''
    }
  ];
  const libur = [{ tanggal: '2026-05-01', keterangan: 'Hari Buruh' }];

  // Duplicate attendance
  const dupAbs = checkCorrectionScheduleConflicts({
    userId: 'u1',
    tanggal: '2026-05-04',
    jenis: 'MASUK',
    todayStr: '2026-05-08',
    absensiList: absensi,
    koreksiList: koreksi,
    pengajuanList: pengajuan,
    liburList: libur,
    dailySchedule: DEFAULT_DAILY_SCHEDULE
  });
  assert.equal(dupAbs.hasBlockingConflict, true);
  assert.equal(dupAbs.duplicateAbsensi?.absenId, 'a1');

  // Duplicate active correction
  const dupKor = checkCorrectionScheduleConflicts({
    userId: 'u1',
    tanggal: '2026-05-05',
    jenis: 'MASUK',
    todayStr: '2026-05-08',
    absensiList: absensi,
    koreksiList: koreksi,
    pengajuanList: pengajuan,
    liburList: libur,
    dailySchedule: DEFAULT_DAILY_SCHEDULE
  });
  assert.equal(dupKor.hasBlockingConflict, true);
  assert.equal(dupKor.duplicateKoreksi?.koreksiId, 'k1');

  // Rejected correction on May 6 does NOT block re-submission, but approved leave triggers warning
  const reSubmitWithLeaveWarning = checkCorrectionScheduleConflicts({
    userId: 'u1',
    tanggal: '2026-05-06',
    jenis: 'MASUK',
    todayStr: '2026-05-08',
    absensiList: absensi,
    koreksiList: koreksi,
    pengajuanList: pengajuan,
    liburList: libur,
    dailySchedule: DEFAULT_DAILY_SCHEDULE
  });
  assert.equal(reSubmitWithLeaveWarning.hasBlockingConflict, false);
  assert.equal(reSubmitWithLeaveWarning.approvedLeave?.pengajuanId, 'l1');
  assert.ok(reSubmitWithLeaveWarning.warnings.some(w => w.includes('DISETUJUI')));

  // Future date blocks
  const future = checkCorrectionScheduleConflicts({
    userId: 'u1',
    tanggal: '2026-05-10',
    jenis: 'MASUK',
    todayStr: '2026-05-08',
    absensiList: absensi,
    koreksiList: koreksi,
    pengajuanList: pengajuan,
    liburList: libur,
    dailySchedule: DEFAULT_DAILY_SCHEDULE
  });
  assert.equal(future.hasBlockingConflict, true);

  // Holiday warning
  const hol = checkCorrectionScheduleConflicts({
    userId: 'u1',
    tanggal: '2026-05-01',
    jenis: 'PULANG',
    todayStr: '2026-05-08',
    absensiList: absensi,
    koreksiList: koreksi,
    pengajuanList: pengajuan,
    liburList: libur,
    dailySchedule: DEFAULT_DAILY_SCHEDULE
  });
  assert.equal(hol.hasBlockingConflict, false);
  assert.equal(hol.holidayOrOff?.isHolidayOrOff, true);
});

test('computeCorrectionAttendanceEval and getUnseenCorrectionDecisions evaluate schedules and unseen notifications', () => {
  const cfg = {
    jamMasuk: '07:00',
    jamPulang: '14:00',
    toleransiMenit: 15,
    dailySchedule: DEFAULT_DAILY_SCHEDULE
  };

  // Monday 07:10 -> TEPAT_WAKTU
  const onTime = computeCorrectionAttendanceEval({
    tanggal: '2026-05-04',
    jenis: 'MASUK',
    waktuLokal: '07:10',
    config: cfg
  });
  assert.equal(onTime.statusKehadiran, 'TEPAT_WAKTU');
  assert.equal(onTime.terlambatMenit, 0);

  // Monday 07:35 -> 20 minutes late past 07:15
  const late = computeCorrectionAttendanceEval({
    tanggal: '2026-05-04',
    jenis: 'MASUK',
    waktuLokal: '07:35',
    config: cfg
  });
  assert.equal(late.statusKehadiran, 'TERLAMBAT');
  assert.equal(late.terlambatMenit, 20);

  // Friday 11:00 vs Friday jamPulang 11:30 -> 30 minutes early checkout
  const fridayEarly = computeCorrectionAttendanceEval({
    tanggal: '2026-05-08',
    jenis: 'PULANG',
    waktuLokal: '11:00',
    config: cfg
  });
  assert.equal(fridayEarly.statusKehadiran, 'PULANG');
  assert.equal(fridayEarly.pulangCepatMenit, 30);
  assert.equal(fridayEarly.jamPulangJadwal, '11:30');

  const koreksiList: KoreksiAbsen[] = [
    {
      koreksiId: 'k_ok',
      userId: 'u1',
      nama: 'Guru 1',
      unit: 'Dewan Guru',
      jabatan: 'Guru',
      tanggal: '2026-05-04',
      bulan: '2026-05',
      jenis: 'MASUK',
      waktuLokal: '07:05',
      alasan: 'Lupa absen',
      fileName: 'a.jpg',
      fileData: 'data:image/jpeg;base64,a',
      status: 'DISETUJUI',
      catatanAdmin: 'Tercatat',
      diprosesOleh: 'Admin',
      absenId: 'abs_k_ok'
    },
    {
      koreksiId: 'k_no',
      userId: 'u1',
      nama: 'Guru 1',
      unit: 'Dewan Guru',
      jabatan: 'Guru',
      tanggal: '2026-05-05',
      bulan: '2026-05',
      jenis: 'PULANG',
      waktuLokal: '14:00',
      alasan: 'Sinyal',
      fileName: 'b.jpg',
      fileData: 'data:image/jpeg;base64,b',
      status: 'DITOLAK',
      catatanAdmin: 'Bukti tidak jelas',
      diprosesOleh: 'Kepsek',
      absenId: ''
    },
    {
      koreksiId: 'k_wait',
      userId: 'u1',
      nama: 'Guru 1',
      unit: 'Dewan Guru',
      jabatan: 'Guru',
      tanggal: '2026-05-06',
      bulan: '2026-05',
      jenis: 'MASUK',
      waktuLokal: '07:00',
      alasan: 'Lupa',
      fileName: 'c.jpg',
      fileData: 'data:image/jpeg;base64,c',
      status: 'MENUNGGU',
      catatanAdmin: '',
      diprosesOleh: '',
      absenId: ''
    }
  ];

  const unseen = getUnseenCorrectionDecisions(koreksiList, 'u1', [
    getCorrectionDecisionNotificationKey(koreksiList[0])
  ]);
  assert.equal(unseen.length, 1);
  assert.equal(unseen[0].koreksiId, 'k_no');
});

test('buildMonthlyRekap handles multi-day/cross-month leaves, duplicate MASUK deduplication, and scheduleOverrides', () => {
  const emp: Pegawai = {
    pegawaiId: 'p_rekap',
    userId: 'u_rekap',
    nama: 'Dewi Lestari',
    nipNik: '19870202',
    jabatan: 'Guru Kelas',
    unit: 'Dewan Guru',
    email: 'dewi@example.com',
    telepon: '0812',
    status: 'AKTIF'
  };

  // Two duplicate MASUK logs on 2026-05-04 + one PULANG on 2026-05-04 at 12:30 (during override 13:00 pulang)
  const absensi: Absensi[] = [
    {
      absenId: 'dup_1',
      tanggal: '2026-05-04',
      bulan: '2026-05',
      userId: 'u_rekap',
      nama: 'Dewi Lestari',
      unit: 'Dewan Guru',
      jabatan: 'Guru Kelas',
      jenis: 'MASUK',
      waktuIso: '2026-05-04T00:05:00Z',
      waktuLokal: '07:05',
      statusKehadiran: 'TEPAT_WAKTU',
      terlambatMenit: 0,
      lat: -6.1783,
      lng: 106.6318,
      akurasiM: 10,
      jarakM: 5,
      statusLokasi: 'DALAM_AREA',
      fotoData: '',
      ttdData: '',
      catatan: '',
      device: 'test'
    },
    {
      absenId: 'dup_2',
      tanggal: '2026-05-04',
      bulan: '2026-05',
      userId: 'u_rekap',
      nama: 'Dewi Lestari',
      unit: 'Dewan Guru',
      jabatan: 'Guru Kelas',
      jenis: 'MASUK',
      waktuIso: '2026-05-04T00:06:00Z',
      waktuLokal: '07:06',
      statusKehadiran: 'TEPAT_WAKTU',
      terlambatMenit: 0,
      lat: -6.1783,
      lng: 106.6318,
      akurasiM: 10,
      jarakM: 5,
      statusLokasi: 'DALAM_AREA',
      fotoData: '',
      ttdData: '',
      catatan: '',
      device: 'test'
    },
    {
      absenId: 'pul_1',
      tanggal: '2026-05-04',
      bulan: '2026-05',
      userId: 'u_rekap',
      nama: 'Dewi Lestari',
      unit: 'Dewan Guru',
      jabatan: 'Guru Kelas',
      jenis: 'PULANG',
      waktuIso: '2026-05-04T05:30:00Z',
      waktuLokal: '12:30',
      statusKehadiran: 'PULANG',
      terlambatMenit: 0,
      lat: -6.1783,
      lng: 106.6318,
      akurasiM: 10,
      jarakM: 5,
      statusLokasi: 'DALAM_AREA',
      fotoData: '',
      ttdData: '',
      catatan: '',
      device: 'test'
    }
  ];

  // Cross-month approved leave: Apr 29 - May 06 (with May 1 holiday) -> May 4 (hadir?), May 5 & May 6 are working days in May
  // Total working days covered in May: May 4, 5, 6 = 3 days
  // Plus a future approved leave on May 25 (must NOT erase elapsed Alpa when todayStr = 2026-05-08!)
  const pengajuan: Pengajuan[] = [
    {
      pengajuanId: 'leave_cross',
      userId: 'u_rekap',
      nama: 'Dewi Lestari',
      unit: 'Dewan Guru',
      jenis: 'CUTI',
      tanggalMulai: '2026-04-29',
      tanggalSelesai: '2026-05-06',
      bulan: '2026-04',
      alasan: 'Cuti lintas bulan',
      status: 'DISETUJUI',
      catatanAdmin: '',
      diprosesOleh: 'Kepsek',
      fileName: '',
      fileData: ''
    },
    {
      pengajuanId: 'leave_future',
      userId: 'u_rekap',
      nama: 'Dewi Lestari',
      unit: 'Dewan Guru',
      jenis: 'IZIN',
      tanggalMulai: '2026-05-25',
      tanggalSelesai: '2026-05-25',
      bulan: '2026-05',
      alasan: 'Izin akhir bulan',
      status: 'DISETUJUI',
      catatanAdmin: '',
      diprosesOleh: 'Kepsek',
      fileName: '',
      fileData: ''
    }
  ];

  const overrides = [
    {
      id: 'ov_ramadan',
      label: 'Jam Khusus',
      startDate: '2026-05-04',
      endDate: '2026-05-08',
      jamMasuk: '07:30',
      jamPulang: '13:00',
      toleransiMenit: 10
    }
  ];

  // Elapsed working days before 2026-05-08 (with 2026-05-01 holiday): May 4, 5, 6, 7 = 4 days
  // Attended: May 4. Approved leave: May 4, 5, 6. Unexcused elapsed day: May 7 -> totalAlpa = 1
  const rekap = buildMonthlyRekap(
    [emp],
    absensi,
    pengajuan,
    '2026-05',
    [{ tanggal: '2026-05-01' }],
    DEFAULT_DAILY_SCHEDULE,
    '2026-05-08',
    '14:00',
    overrides
  );

  assert.equal(rekap[0].totalHadir, 1); // deduplicated from 2 MASUK logs on 2026-05-04
  assert.equal(rekap[0].totalIzin, 4); // May 4, 5, 6, and 25
  assert.equal(rekap[0].totalAlpa, 1); // May 7 only
  assert.equal(rekap[0].pulangCepatCount, 1);
  assert.equal(rekap[0].totalPulangCepatMenit, 30); // 12:30 vs override 13:00 (not 14:00)

  const corrEval = computeCorrectionAttendanceEval({
    tanggal: '2026-05-04',
    jenis: 'MASUK',
    waktuLokal: '07:35',
    config: {
      jamMasuk: '07:00',
      jamPulang: '14:00',
      toleransiMenit: 15,
      dailySchedule: DEFAULT_DAILY_SCHEDULE,
      scheduleOverrides: overrides
    }
  });
  assert.equal(corrEval.statusKehadiran, 'TEPAT_WAKTU'); // within 07:30 + 10m = 07:40
  assert.equal(corrEval.jamPulangJadwal, '13:00');
});

test('localDateTimeToIso converts WIB/WITA/WIT local times to accurate UTC ISO strings', () => {
  // 07:00 WIB (UTC+7) == 00:00Z
  assert.equal(localDateTimeToIso('2026-05-04', '07:00', 'Asia/Jakarta'), '2026-05-04T00:00:00.000Z');
  // 07:00 WITA (UTC+8) == 2026-05-03T23:00:00.000Z
  assert.equal(localDateTimeToIso('2026-05-04', '07:00', 'Asia/Makassar'), '2026-05-03T23:00:00.000Z');
  // 07:00 WIT (UTC+9) == 2026-05-03T22:00:00.000Z
  assert.equal(localDateTimeToIso('2026-05-04', '07:00', 'Asia/Jayapura'), '2026-05-03T22:00:00.000Z');
});

test('isSafeAttachmentDataUrl allows only image and PDF base64 data URLs', () => {
  assert.equal(isSafeAttachmentDataUrl('data:image/jpeg;base64,/9j/4AAQ'), true);
  assert.equal(isSafeAttachmentDataUrl('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(isSafeAttachmentDataUrl('data:application/pdf;base64,JVBERi0='), true);
  assert.equal(isSafeAttachmentDataUrl('javascript:alert(1)'), false);
  assert.equal(isSafeAttachmentDataUrl('data:text/html;base64,PHNjcmlwdD4='), false);
  assert.equal(isSafeAttachmentDataUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
  assert.equal(isSafeAttachmentDataUrl(''), false);
  assert.equal(isSafeAttachmentDataUrl(undefined), false);
});

test('buildAnnualTrends resolves current month using school timezone across year boundary', () => {
  // 2026-12-31T19:00:00Z is already 2027-01-01 02:00 WIB (Asia/Jakarta)
  const trendsWib = buildAnnualTrends([], [], 2, new Date('2026-12-31T19:00:00.000Z'), 'Asia/Jakarta');
  assert.deepEqual(
    trendsWib.map(t => t.periode),
    ['2026-12', '2027-01']
  );

  // Same instant in UTC is still 2026-12
  const trendsUtc = buildAnnualTrends([], [], 2, new Date('2026-12-31T19:00:00.000Z'), 'UTC');
  assert.deepEqual(
    trendsUtc.map(t => t.periode),
    ['2026-11', '2026-12']
  );
});

test('isBootstrappedAdminEmail matches newid3386@gmail.com case-insensitively and rejects legacy admin email', () => {
  assert.equal(BOOTSTRAPPED_ADMIN_EMAIL, 'newid3386@gmail.com');
  assert.equal(isBootstrappedAdminEmail('newid3386@gmail.com'), true);
  assert.equal(isBootstrappedAdminEmail('  NewID3386@Gmail.Com '), true);
  assert.equal(isBootstrappedAdminEmail('sdnegeritangerang@gmail.com'), false);
  assert.equal(isBootstrappedAdminEmail(''), false);
  assert.equal(isBootstrappedAdminEmail(null), false);
});

test('computeDisciplineScore, getDisciplinePredicate, getPeriodMonths, and buildPeriodRekap aggregate multi-month stats accurately', () => {
  assert.equal(
    computeDisciplineScore({
      persentase: 100,
      tepatWaktu: 20,
      totalHadir: 20,
      terlambat: 0,
      totalTerlambatMenit: 0,
      totalAlpa: 0,
      pulangCepatCount: 0
    }),
    100
  );
  assert.equal(getDisciplinePredicate(92), 'Sangat Baik');
  assert.equal(getDisciplinePredicate(80), 'Baik');
  assert.equal(getDisciplinePredicate(65), 'Cukup');
  assert.equal(getDisciplinePredicate(45), 'Perlu Pembinaan');

  const genap = getPeriodMonths('2026', 'SEMESTER_GENAP');
  assert.equal(genap.months.length, 6);
  assert.equal(genap.months[0], '2026-01');
  assert.equal(genap.months[5], '2026-06');

  const ganjil = getPeriodMonths('2026', 'SEMESTER_GANJIL');
  assert.equal(ganjil.months[0], '2026-07');
  assert.equal(ganjil.months[5], '2026-12');

  const tahunan = getPeriodMonths('2026', 'TAHUNAN');
  assert.equal(tahunan.months.length, 12);

  const emp: Pegawai = {
    pegawaiId: 'p_sem',
    userId: 'u_sem',
    nama: 'Ahmad Fauzi',
    nipNik: '19880101',
    jabatan: 'Guru Kelas',
    unit: 'Dewan Guru',
    email: 'ahmad@example.com',
    telepon: '0812',
    status: 'AKTIF'
  };

  const logs: Absensi[] = [
    {
      absenId: 'm1', tanggal: '2026-01-05', bulan: '2026-01', userId: 'u_sem', nama: 'Ahmad Fauzi',
      unit: 'Dewan Guru', jabatan: 'Guru Kelas', jenis: 'MASUK', waktuIso: '2026-01-05T00:00:00Z',
      waktuLokal: '06:50', statusKehadiran: 'TEPAT_WAKTU', terlambatMenit: 0,
      lat: 0, lng: 0, akurasiM: 10, jarakM: 5, statusLokasi: 'DALAM_AREA', fotoData: '', ttdData: '', catatan: '', device: ''
    },
    {
      absenId: 'm2', tanggal: '2026-02-02', bulan: '2026-02', userId: 'u_sem', nama: 'Ahmad Fauzi',
      unit: 'Dewan Guru', jabatan: 'Guru Kelas', jenis: 'MASUK', waktuIso: '2026-02-02T00:30:00Z',
      waktuLokal: '07:30', statusKehadiran: 'TERLAMBAT', terlambatMenit: 15,
      lat: 0, lng: 0, akurasiM: 10, jarakM: 5, statusLokasi: 'DALAM_AREA', fotoData: '', ttdData: '', catatan: '', device: ''
    }
  ];

  const periodRows = buildPeriodRekap({
    pegawaiList: [emp],
    absensiList: logs,
    pengajuanList: [],
    months: ['2026-01', '2026-02'],
    dailySchedule: DEFAULT_DAILY_SCHEDULE,
    todayStr: '2026-03-01'
  });

  assert.equal(periodRows.length, 1);
  assert.equal(periodRows[0].totalHadir, 2);
  assert.equal(periodRows[0].tepatWaktu, 1);
  assert.equal(periodRows[0].terlambat, 1);
  assert.equal(periodRows[0].totalTerlambatMenit, 15);
  assert.equal(typeof periodRows[0].skorDisiplin, 'number');
  assert.ok(periodRows[0].predikatDisiplin);

  const ranked = buildEmployeeDisciplineRanking(periodRows);
  assert.equal(ranked[0].skorDisiplin, periodRows[0].skorDisiplin);
  assert.equal(ranked[0].predikat, periodRows[0].predikatDisiplin);
});




