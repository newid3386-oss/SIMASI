import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Absensi,
  ApprovalDelegationConfig,
  DEFAULT_SCHOOL_CONFIG,
  Pegawai,
  Pengajuan,
  StaffShiftOverride
} from '../types';
import {
  buildMonthlyRekap,
  buildPersonalCalendarMonth,
  computeCorrectionAttendanceEval
} from './attendance';
import { buildBulkAttendanceCardsPdfBytes } from './attendanceCardPdf';
import {
  buildMonthlyInsightsReport,
  computePersonalAttendanceStreak,
  detectAttendanceAnomalies
} from './attendanceInsights';
import { detectAttendanceFlags } from './flaggedAttendance';
import {
  evaluateGpsCheckInEligibility,
  formatApproverWithDelegation,
  isDelegationActiveOnDate,
  pickBestGpsPosition,
  validateApprovalDelegationForm,
  validateStaffShiftForm
} from './opsTools';
import { resolveEffectiveStaffSchedule } from './staffSchedule';

function makeAbsensi(partial: Partial<Absensi>): Absensi {
  return {
    absenId: partial.absenId || 'abs_1',
    tanggal: partial.tanggal || '2026-04-06',
    bulan: partial.bulan || '2026-04',
    userId: partial.userId || 'u_1',
    nama: partial.nama || 'Budi Santoso',
    unit: partial.unit || 'Dewan Guru',
    jabatan: partial.jabatan || 'Guru Kelas',
    jenis: partial.jenis || 'MASUK',
    waktuIso: partial.waktuIso || '2026-04-06T00:00:00.000Z',
    waktuLokal: partial.waktuLokal || '06:50',
    statusKehadiran: partial.statusKehadiran || 'TEPAT_WAKTU',
    terlambatMenit: partial.terlambatMenit ?? 0,
    lat: partial.lat ?? -6.1783,
    lng: partial.lng ?? 106.6318,
    akurasiM: partial.akurasiM ?? 20,
    jarakM: partial.jarakM ?? 15,
    statusLokasi: partial.statusLokasi || 'DALAM_AREA',
    fotoData: '',
    ttdData: '',
    catatan: partial.catatan || '',
    device: 'TestDevice'
  };
}

const SAMPLE_PEGAWAI: Pegawai[] = [
  {
    pegawaiId: 'peg_1',
    userId: 'u_1',
    nama: 'Budi Santoso',
    nipNik: '198501012010011001',
    jabatan: 'Guru Kelas',
    unit: 'Dewan Guru',
    email: 'budi@sdntangerang6.sch.id',
    telepon: '08123456789',
    status: 'AKTIF'
  },
  {
    pegawaiId: 'peg_2',
    userId: 'u_2',
    nama: 'Siti Aminah',
    nipNik: '198702022011012002',
    jabatan: 'Penjaga Sekolah',
    unit: 'Sarpras',
    email: 'siti@sdntangerang6.sch.id',
    telepon: '08129876543',
    status: 'AKTIF'
  }
];

test('smarter indoor GPS fallback allows ±241m inside area and offers indoor overlap recovery', () => {
  // Exact scenario from screenshot: 0m distance inside 200m radius with ±241m accuracy
  const indoorDirect = evaluateGpsCheckInEligibility({
    distanceM: 0,
    schoolRadiusM: 200,
    accuracyM: 241,
    maxGpsAccuracyM: 100,
    allowOutsideGeofence: false
  });
  assert.equal(indoorDirect.allowed, true);
  assert.equal(indoorDirect.softWarning, true);
  assert.equal(indoorDirect.hardBlocked, false);

  // Coarse Wi-Fi indoor fix (±780m at 0m) offers 1-tap indoor fallback
  const coarsePrompt = evaluateGpsCheckInEligibility({
    distanceM: 0,
    schoolRadiusM: 200,
    accuracyM: 780,
    maxGpsAccuracyM: 100,
    allowOutsideGeofence: false
  });
  assert.equal(coarsePrompt.allowed, false);
  assert.equal(coarsePrompt.canUseIndoorFallback, true);
  assert.equal(coarsePrompt.hardBlocked, false);

  const coarseConfirmed = evaluateGpsCheckInEligibility({
    distanceM: 0,
    schoolRadiusM: 200,
    accuracyM: 780,
    maxGpsAccuracyM: 100,
    allowOutsideGeofence: false,
    indoorFallbackConfirmed: true
  });
  assert.equal(coarseConfirmed.allowed, true);
  assert.equal(coarseConfirmed.indoorFallbackActive, true);

  // Slight drift outside 200m radius where uncertainty circle overlaps school perimeter
  const overlapPrompt = evaluateGpsCheckInEligibility({
    distanceM: 240,
    schoolRadiusM: 200,
    accuracyM: 120,
    maxGpsAccuracyM: 100,
    allowOutsideGeofence: false
  });
  assert.equal(overlapPrompt.overlapInArea, true);
  assert.equal(overlapPrompt.canUseIndoorFallback, true);

  // Far outside school with accurate GPS must still hard block
  const farOutside = evaluateGpsCheckInEligibility({
    distanceM: 950,
    schoolRadiusM: 200,
    accuracyM: 25,
    maxGpsAccuracyM: 100,
    allowOutsideGeofence: false
  });
  assert.equal(farOutside.allowed, false);
  assert.equal(farOutside.hardBlocked, true);
  assert.equal(farOutside.canUseIndoorFallback, false);
});

test('pickBestGpsPosition selects tightest accuracy and prefers fresher near-ties', () => {
  const picked = pickBestGpsPosition([
    { lat: -6.1, lng: 106.6, accuracy: 241, timestampMs: 1000 },
    { lat: -6.1783, lng: 106.6318, accuracy: 34, timestampMs: 2000 },
    { lat: -6.1784, lng: 106.6319, accuracy: 36, timestampMs: 5000 }
  ]);
  assert.equal(picked?.accuracy, 36);
  assert.equal(picked?.timestampMs, 5000);
});

test('per-staff shift override takes precedence across schedule, flags, correction, and rekap', () => {
  const shifts: StaffShiftOverride[] = [
    {
      id: 'shift_siti',
      pegawaiId: 'peg_2',
      userId: 'u_2',
      nama: 'Siti Aminah',
      label: 'Piket Buka Gerbang Pagi',
      jamMasuk: '06:15',
      jamPulang: '13:00',
      toleransiMenit: 10,
      startDate: '2026-04-01',
      endDate: '2026-04-30',
      days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
      active: true
    }
  ];

  // Saturday 2026-04-11 is normally OFF in DEFAULT_SCHOOL_CONFIG, but active for Siti
  const satSched = resolveEffectiveStaffSchedule({
    config: DEFAULT_SCHOOL_CONFIG,
    staffShifts: shifts,
    userId: 'u_2',
    pegawaiId: 'peg_2',
    nama: 'Siti Aminah',
    dateStr: '2026-04-11'
  });
  assert.equal(satSched.aktif, true);
  assert.equal(satSched.isStaffShift, true);
  assert.equal(satSched.jamMasuk, '06:15');
  assert.equal(satSched.jamPulang, '13:00');

  // Budi remains OFF on Saturday
  const budiSatSched = resolveEffectiveStaffSchedule({
    config: DEFAULT_SCHOOL_CONFIG,
    staffShifts: shifts,
    userId: 'u_1',
    pegawaiId: 'peg_1',
    nama: 'Budi Santoso',
    dateStr: '2026-04-11'
  });
  assert.equal(budiSatSched.aktif, false);
  assert.equal(budiSatSched.isStaffShift, false);

  // Siti checks out at 13:05 on Monday -> NOT early checkout under her 13:00 shift (school default is 14:00)
  const sitiPulangFlags = detectAttendanceFlags(
    makeAbsensi({
      userId: 'u_2',
      nama: 'Siti Aminah',
      jenis: 'PULANG',
      tanggal: '2026-04-06',
      waktuLokal: '13:05'
    }),
    DEFAULT_SCHOOL_CONFIG,
    shifts
  );
  assert.equal(
    sitiPulangFlags.flags.some(f => f.code === 'PULANG_CEPAT'),
    false
  );

  // Correction check-in for Siti at 06:30 (shift 06:15 + 10m = 06:25) -> TERLAMBAT 5m
  const corrEval = computeCorrectionAttendanceEval({
    tanggal: '2026-04-06',
    jenis: 'MASUK',
    waktuLokal: '06:30',
    config: DEFAULT_SCHOOL_CONFIG,
    staffShifts: shifts,
    userId: 'u_2',
    pegawaiId: 'peg_2',
    nama: 'Siti Aminah'
  });
  assert.equal(corrEval.statusKehadiran, 'TERLAMBAT');
  assert.equal(corrEval.terlambatMenit, 5);

  const rekap = buildMonthlyRekap(
    SAMPLE_PEGAWAI,
    [],
    [],
    '2026-04',
    [],
    DEFAULT_SCHOOL_CONFIG.dailySchedule,
    '2026-04-15',
    DEFAULT_SCHOOL_CONFIG.jamPulang,
    [],
    shifts
  );
  const budiRekap = rekap.find(r => r.pegawaiId === 'peg_1');
  const sitiRekap = rekap.find(r => r.pegawaiId === 'peg_2');
  assert.ok(budiRekap && sitiRekap);
  assert.ok(sitiRekap.hariKerja > budiRekap.hariKerja);
});

test('bulk attendance cards PDF generates multi-page PDF bytes with custom branding', () => {
  const cal1 = buildPersonalCalendarMonth({
    month: '2026-04',
    userId: 'u_1',
    absensiList: [makeAbsensi({ userId: 'u_1', tanggal: '2026-04-06' })],
    pengajuanList: [],
    liburList: [],
    dailySchedule: DEFAULT_SCHOOL_CONFIG.dailySchedule,
    todayStr: '2026-04-15'
  });
  const cal2 = buildPersonalCalendarMonth({
    month: '2026-04',
    userId: 'u_2',
    absensiList: [makeAbsensi({ userId: 'u_2', nama: 'Siti Aminah', tanggal: '2026-04-06' })],
    pengajuanList: [],
    liburList: [],
    dailySchedule: DEFAULT_SCHOOL_CONFIG.dailySchedule,
    todayStr: '2026-04-15'
  });

  const buf = buildBulkAttendanceCardsPdfBytes(
    [
      { calendar: cal1, profile: SAMPLE_PEGAWAI[0], privateInfo: { nipNik: SAMPLE_PEGAWAI[0].nipNik } },
      { calendar: cal2, profile: SAMPLE_PEGAWAI[1], privateInfo: { nipNik: SAMPLE_PEGAWAI[1].nipNik } }
    ],
    DEFAULT_SCHOOL_CONFIG,
    { kepsekName: 'Drs. H. Ahmad', kepsekTitle: 'Plh. Kepala SD Negeri Tangerang 6' }
  );
  const header = new TextDecoder().decode(new Uint8Array(buf.slice(0, 8)));
  assert.ok(header.startsWith('%PDF-'));
  assert.ok(buf.byteLength > 3000);
});

test('attendance streaks and anomalies identify patterns accurately', () => {
  const absensi: Absensi[] = [
    // Budi: Mon 06-Apr on time, Tue 07-Apr on time, Wed 08-Apr approved leave, Thu 09-Apr on time -> streak 3
    makeAbsensi({ absenId: 'a1', tanggal: '2026-04-06', userId: 'u_1', statusKehadiran: 'TEPAT_WAKTU' }),
    makeAbsensi({ absenId: 'a2', tanggal: '2026-04-07', userId: 'u_1', statusKehadiran: 'TEPAT_WAKTU' }),
    makeAbsensi({ absenId: 'a3', tanggal: '2026-04-09', userId: 'u_1', statusKehadiran: 'TEPAT_WAKTU' }),
    makeAbsensi({ absenId: 'a4', tanggal: '2026-04-06', jenis: 'PULANG', userId: 'u_1', waktuLokal: '14:05', statusKehadiran: 'PULANG' }),
    makeAbsensi({ absenId: 'a5', tanggal: '2026-04-07', jenis: 'PULANG', userId: 'u_1', waktuLokal: '14:10', statusKehadiran: 'PULANG' }),
    makeAbsensi({ absenId: 'a6', tanggal: '2026-04-09', jenis: 'PULANG', userId: 'u_1', waktuLokal: '14:02', statusKehadiran: 'PULANG' }),

    // Siti: late on two Mondays (06-Apr & 13-Apr), missing checkouts on both, coarse GPS
    makeAbsensi({
      absenId: 's1',
      userId: 'u_2',
      nama: 'Siti Aminah',
      tanggal: '2026-04-06',
      statusKehadiran: 'TERLAMBAT',
      terlambatMenit: 18,
      akurasiM: 220,
      statusLokasi: 'LUAR_AREA'
    }),
    makeAbsensi({
      absenId: 's2',
      userId: 'u_2',
      nama: 'Siti Aminah',
      tanggal: '2026-04-13',
      statusKehadiran: 'TERLAMBAT',
      terlambatMenit: 25,
      akurasiM: 190,
      statusLokasi: 'LUAR_AREA'
    }),
    makeAbsensi({
      absenId: 's3',
      userId: 'u_2',
      nama: 'Siti Aminah',
      tanggal: '2026-04-14',
      statusKehadiran: 'TEPAT_WAKTU',
      akurasiM: 260
    })
  ];

  const pengajuan: Pengajuan[] = [
    {
      pengajuanId: 'req_1',
      userId: 'u_1',
      nama: 'Budi Santoso',
      unit: 'Dewan Guru',
      jenis: 'IZIN',
      tanggalMulai: '2026-04-08',
      tanggalSelesai: '2026-04-08',
      bulan: '2026-04',
      alasan: 'Keperluan keluarga resmi',
      status: 'DISETUJUI',
      catatanAdmin: '',
      diprosesOleh: 'Kepsek',
      fileName: '',
      fileData: ''
    }
  ];

  const budiStreak = computePersonalAttendanceStreak({
    month: '2026-04',
    todayStr: '2026-04-09',
    userId: 'u_1',
    pegawaiId: 'peg_1',
    matchNama: 'Budi Santoso',
    absensiList: absensi,
    pengajuanList: pengajuan,
    liburList: [],
    dailySchedule: DEFAULT_SCHOOL_CONFIG.dailySchedule
  });
  assert.equal(budiStreak.currentOnTimeStreak, 3);
  assert.equal(budiStreak.bestOnTimeStreak, 3);

  const anomalies = detectAttendanceAnomalies({
    month: '2026-04',
    todayStr: '2026-04-15',
    pegawaiList: SAMPLE_PEGAWAI,
    absensiList: absensi
  });
  assert.ok(anomalies.some(a => a.code === 'REPEATED_MONDAY_LATE' && a.pegawaiId === 'peg_2'));
  assert.ok(anomalies.some(a => a.code === 'MISSING_CHECKOUT_STREAK' && a.pegawaiId === 'peg_2'));
  assert.ok(anomalies.some(a => a.code === 'OUTSIDE_AREA_SPIKE' && a.pegawaiId === 'peg_2'));
  assert.ok(anomalies.some(a => a.code === 'POOR_GPS_PATTERN' && a.pegawaiId === 'peg_2'));

  const extendedAbsensi: Absensi[] = [
    ...absensi,
    makeAbsensi({ absenId: 'a7', tanggal: '2026-04-10', userId: 'u_1', statusKehadiran: 'TEPAT_WAKTU' }),
    makeAbsensi({ absenId: 'a8', tanggal: '2026-04-13', userId: 'u_1', statusKehadiran: 'TEPAT_WAKTU' }),
    makeAbsensi({ absenId: 'a9', tanggal: '2026-04-14', userId: 'u_1', statusKehadiran: 'TEPAT_WAKTU' })
  ];
  const report = buildMonthlyInsightsReport({
    month: '2026-04',
    todayStr: '2026-04-15',
    pegawaiList: SAMPLE_PEGAWAI,
    absensiList: extendedAbsensi,
    pengajuanList: pengajuan,
    liburList: [],
    dailySchedule: DEFAULT_SCHOOL_CONFIG.dailySchedule
  });
  assert.ok(report.anomalies.length >= 4);
  assert.equal(report.streaks[0].pegawaiId, 'peg_1');
  assert.equal(report.streaks[0].currentOnTimeStreak, 6);
});

test('approval delegation window & validators enforce constraints', () => {
  const del: ApprovalDelegationConfig = {
    enabled: true,
    delegateUid: 'u_1',
    delegateNama: 'Budi Santoso',
    delegateRole: 'PEGAWAI',
    delegatorNama: 'Kepala Sekolah',
    startDate: '2026-04-10',
    endDate: '2026-04-15',
    reason: 'Dinas luar kota Kepala Sekolah',
    updatedBy: 'admin_1'
  };
  assert.equal(isDelegationActiveOnDate(del, '2026-04-12', 'u_1'), true);
  assert.equal(isDelegationActiveOnDate(del, '2026-04-12', 'u_2'), false);
  assert.equal(isDelegationActiveOnDate(del, '2026-04-16', 'u_1'), false);

  const label = formatApproverWithDelegation('A'.repeat(130), true);
  assert.ok(label.length <= 120);
  assert.ok(label.endsWith('(Plh. Kepsek)'));

  assert.equal(
    validateApprovalDelegationForm({
      delegateUid: 'u_1',
      startDate: '2026-04-15',
      endDate: '2026-04-10',
      reason: 'Rapat kerja dinas'
    }).valid,
    false
  );

  assert.equal(
    validateStaffShiftForm({
      pegawaiId: 'peg_1',
      label: 'Piket Pagi',
      startDate: '2026-04-01',
      endDate: '2026-04-30',
      jamMasuk: '06:30',
      jamPulang: '13:30',
      toleransiMenit: 15,
      days: ['mon', 'wed', 'fri']
    }).valid,
    true
  );
});
