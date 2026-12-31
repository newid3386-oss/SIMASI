import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFlaggedAttendanceQueue,
  detectAttendanceFlags,
  filterFlaggedQueue,
  summarizeFlaggedQueue
} from './flaggedAttendance';
import { buildIndividualAttendanceCardPdfBytes } from './attendanceCardPdf';
import {
  Absensi,
  DEFAULT_DAILY_SCHEDULE,
  PersonalCalendarMonth,
  SchoolConfig
} from '../types';

const baseConfig: SchoolConfig = {
  schoolName: 'SD Negeri Tangerang 6',
  schoolAddress: 'Jl. Daan Mogot No. 1, Kota Tangerang',
  schoolNpsn: '20606789',
  schoolCity: 'Tangerang',
  kepsekNip: '197001011995011001',
  schoolLat: -6.1783,
  schoolLng: 106.6319,
  schoolRadiusM: 150,
  maxGpsAccuracyM: 100,
  jamMasuk: '07:00',
  jamPulang: '14:00',
  toleransiMenit: 15,
  kuotaCutiTahunan: 12,
  timezone: 'Asia/Jakarta',
  allowOutsideGeofence: false,
  requireLiveCameraOnly: true,
  dailySchedule: DEFAULT_DAILY_SCHEDULE,
  scheduleOverrides: [],
  updatedAt: '2026-01-01T00:00:00.000Z',
  updatedBy: 'admin_1'
};

function makeAbsensi(overrides: Partial<Absensi> = {}): Absensi {
  return {
    absenId: 'abs_1',
    tanggal: '2026-03-06', // Friday
    bulan: '2026-03',
    userId: 'user_1',
    nama: 'Budi Santoso',
    unit: 'Dewan Guru',
    jabatan: 'Guru Kelas',
    jenis: 'MASUK',
    waktuIso: '2026-03-06T00:00:00.000Z',
    waktuLokal: '06:55',
    statusKehadiran: 'TEPAT_WAKTU',
    terlambatMenit: 0,
    lat: -6.1783,
    lng: 106.6319,
    akurasiM: 15,
    jarakM: 10,
    statusLokasi: 'DALAM_AREA',
    fotoData: '',
    ttdData: '',
    catatan: '',
    device: 'TestBrowser',
    createdAt: '2026-03-06T00:00:00.000Z',
    ...overrides
  };
}

describe('flagged attendance detection', () => {
  it('returns no flags for clean on-time check-in', () => {
    const result = detectAttendanceFlags(makeAbsensi(), baseConfig);
    assert.deepEqual(result.flags, []);
    assert.equal(result.earlyMinutes, 0);
  });

  it('detects LUAR_AREA, TERLAMBAT, OFFLINE_QUEUE, and GPS_RENDAH flags with expected severities', () => {
    const rec = makeAbsensi({
      statusLokasi: 'LUAR_AREA',
      jarakM: 320,
      statusKehadiran: 'TERLAMBAT',
      terlambatMenit: 35,
      catatan: '[Offline Queue] Sinyal lemah',
      akurasiM: 120
    });
    const { flags } = detectAttendanceFlags(rec, baseConfig);
    const byCode = new Map(flags.map(f => [f.code, f]));

    assert.equal(byCode.get('LUAR_AREA')?.severity, 'high');
    assert.equal(byCode.get('TERLAMBAT')?.severity, 'high');
    assert.equal(byCode.get('OFFLINE_QUEUE')?.severity, 'medium');
    assert.equal(byCode.get('GPS_RENDAH')?.severity, 'high');

    const fallbackRec = makeAbsensi({
      akurasiM: 60,
      catatan: '[Fallback Titik Sekolah ±60m] Masuk pagi'
    });
    const fallbackRes = detectAttendanceFlags(fallbackRec, baseConfig);
    assert.equal(fallbackRes.flags[0]?.code, 'GPS_RENDAH');
    assert.match(fallbackRes.flags[0]?.label || '', /Fallback Sekolah/);
  });

  it('detects PULANG_CEPAT respecting active schedule overrides', () => {
    const configWithOverride: SchoolConfig = {
      ...baseConfig,
      scheduleOverrides: [
        {
          id: 'ov_ramadan',
          label: 'Jadwal Ramadan',
          startDate: '2026-03-01',
          endDate: '2026-03-31',
          jamMasuk: '08:00',
          jamPulang: '12:30',
          toleransiMenit: 10
        }
      ]
    };

    // 12:10 vs override jamPulang 12:30 => 20m early (medium)
    const earlyRec = makeAbsensi({
      jenis: 'PULANG',
      statusKehadiran: 'PULANG',
      waktuLokal: '12:10'
    });
    const earlyRes = detectAttendanceFlags(earlyRec, configWithOverride);
    assert.equal(earlyRes.earlyMinutes, 20);
    assert.equal(earlyRes.flags[0]?.code, 'PULANG_CEPAT');
    assert.equal(earlyRes.flags[0]?.severity, 'medium');

    // 12:35 vs override jamPulang 12:30 => on time, no flag
    const onTimeRec = makeAbsensi({
      jenis: 'PULANG',
      statusKehadiran: 'PULANG',
      waktuLokal: '12:35'
    });
    const onTimeRes = detectAttendanceFlags(onTimeRec, configWithOverride);
    assert.equal(onTimeRes.earlyMinutes, 0);
    assert.equal(onTimeRes.flags.length, 0);
  });

  it('sorts queue by reviewState, then severity, then newest first, and summarizes/filters accurately', () => {
    const verified = makeAbsensi({
      absenId: 'abs_ver',
      nama: 'Ani',
      statusLokasi: 'LUAR_AREA',
      jarakM: 220,
      reviewStatus: 'TERVERIFIKASI',
      waktuIso: '2026-03-06T03:00:00.000Z'
    });
    const marked = makeAbsensi({
      absenId: 'abs_mark',
      nama: 'Citra',
      statusKehadiran: 'TERLAMBAT',
      terlambatMenit: 10,
      reviewStatus: 'DITANDAI',
      waktuIso: '2026-03-06T02:00:00.000Z'
    });
    const pendingLow = makeAbsensi({
      absenId: 'abs_pend_low',
      nama: 'Dewi',
      statusKehadiran: 'TERLAMBAT',
      terlambatMenit: 10,
      waktuIso: '2026-03-06T04:00:00.000Z'
    });
    const pendingHigh = makeAbsensi({
      absenId: 'abs_pend_high',
      nama: 'Eko',
      unit: 'Tendik',
      statusLokasi: 'LUAR_AREA',
      jarakM: 500,
      reviewNote: 'Tugas luar',
      waktuIso: '2026-03-06T01:00:00.000Z'
    });
    const clean = makeAbsensi({ absenId: 'abs_clean', nama: 'Clean' });

    const queue = buildFlaggedAttendanceQueue(
      [verified, marked, pendingLow, pendingHigh, clean],
      baseConfig
    );
    assert.deepEqual(
      queue.map(q => q.record.absenId),
      ['abs_pend_high', 'abs_pend_low', 'abs_mark', 'abs_ver']
    );

    const summary = summarizeFlaggedQueue(queue);
    assert.equal(summary.total, 4);
    assert.equal(summary.pending, 2);
    assert.equal(summary.verified, 1);
    assert.equal(summary.flagged, 1);
    assert.equal(summary.outsideArea, 2);
    assert.equal(summary.late, 2);

    assert.equal(filterFlaggedQueue(queue, { reviewState: 'MENUNGGU' }).length, 2);
    assert.equal(filterFlaggedQueue(queue, { flagCode: 'LUAR_AREA' }).length, 2);
    assert.equal(filterFlaggedQueue(queue, { search: 'tugas luar' }).length, 1);
    assert.equal(filterFlaggedQueue(queue, { search: 'tendik', flagCode: 'LUAR_AREA' }).length, 1);
  });

  it('detects TITIP_ABSEN_SUSPECT only when two distinct accounts share a device tag on the same date', () => {
    const sameUserMasuk = makeAbsensi({
      absenId: 'u1_m',
      userId: 'user_1',
      nama: 'Budi Santoso',
      device: 'Chrome Android [DEV:ABCD1234]'
    });
    const sameUserPulang = makeAbsensi({
      absenId: 'u1_p',
      userId: 'user_1',
      nama: 'Budi Santoso',
      jenis: 'PULANG',
      statusKehadiran: 'PULANG',
      waktuLokal: '14:15',
      device: 'Chrome Android [DEV:ABCD1234]'
    });
    const otherDayUser = makeAbsensi({
      absenId: 'u2_otherday',
      tanggal: '2026-03-07',
      userId: 'user_2',
      nama: 'Siti Aminah',
      device: 'Chrome Android [DEV:ABCD1234]'
    });

    // Different days or same user must NOT trigger shared-device flag
    assert.equal(
      buildFlaggedAttendanceQueue([sameUserMasuk, sameUserPulang, otherDayUser], baseConfig).length,
      0
    );

    const sameDayOtherUser = makeAbsensi({
      absenId: 'u2_sameday',
      tanggal: '2026-03-06',
      userId: 'user_2',
      nama: 'Siti Aminah',
      device: 'Chrome Android [DEV:ABCD1234]'
    });
    const queue = buildFlaggedAttendanceQueue([sameUserMasuk, sameDayOtherUser], baseConfig);
    assert.equal(queue.length, 2);
    assert.equal(queue[0].flags.some(f => f.code === 'TITIP_ABSEN_SUSPECT'), true);
    assert.equal(summarizeFlaggedQueue(queue).deviceShared, 2);
  });
});

describe('individual attendance card PDF', () => {
  it('generates a valid non-empty PDF starting with %PDF-', () => {
    const calendar: PersonalCalendarMonth = {
      month: '2026-03',
      leadingEmptySlots: 6,
      days: [
        {
          tanggal: '2026-03-02',
          dayNumber: 2,
          dayKey: 'mon',
          status: 'TEPAT_WAKTU',
          workMinutes: 420,
          masuk: makeAbsensi({
            tanggal: '2026-03-02',
            waktuLokal: '06:55',
            reviewStatus: 'TERVERIFIKASI'
          }),
          pulang: makeAbsensi({
            absenId: 'abs_p',
            tanggal: '2026-03-02',
            jenis: 'PULANG',
            statusKehadiran: 'PULANG',
            waktuLokal: '14:05'
          })
        }
      ],
      summary: {
        workingDays: 22,
        hadir: 20,
        tepatWaktu: 18,
        terlambat: 2,
        izin: 1,
        alpa: 1,
        libur: 2,
        totalKerjaMenit: 8400,
        totalTerlambatMenit: 25,
        persentase: 95
      }
    };

    const bytes = buildIndividualAttendanceCardPdfBytes(
      calendar,
      { nama: 'Budi Santoso', jabatan: 'Guru Kelas', unit: 'Dewan Guru' },
      { nipNik: '198501012010011002' },
      baseConfig,
      { kepsekName: 'Drs. H. Ahmad' }
    );
    const header = new TextDecoder().decode(new Uint8Array(bytes.slice(0, 5)));
    assert.equal(header, '%PDF-');
    assert.ok(bytes.byteLength > 2000);
  });
});
