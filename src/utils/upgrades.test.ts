import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  findActiveScheduleOverride,
  getEffectiveDaySchedule,
  normalizeEmailKey,
  normalizeScheduleOverrides,
  selectUnlinkedPegawaiMatch
} from './attendance';
import {
  buildOfflinePreviewRecord,
  enqueueOfflineAttendance,
  flushOfflineAttendanceQueue,
  isTransientNetworkError,
  OFFLINE_ATTENDANCE_QUEUE_KEY,
  readOfflineAttendanceQueue,
  removeOfflineAttendanceItem
} from '../services/offlineAttendanceQueue';
import { DEFAULT_DAILY_SCHEDULE, Pegawai, SchoolConfig, UserProfile } from '../types';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    get length() {
      return store.size;
    }
  };
}

const baseConfig: SchoolConfig = {
  schoolName: 'SD Negeri Tangerang 6',
  schoolAddress: 'Jl. Daan Mogot No. 1, Kota Tangerang',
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
  requireLiveCameraOnly: false,
  dailySchedule: DEFAULT_DAILY_SCHEDULE,
  scheduleOverrides: [],
  updatedAt: '2026-01-01T00:00:00.000Z',
  updatedBy: 'admin_1'
};

const baseProfile: UserProfile = {
  uid: 'user_abc',
  nama: 'Budi Santoso',
  role: 'PEGAWAI',
  jabatan: 'Guru Kelas',
  unit: 'Dewan Guru',
  status: 'AKTIF',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z'
};

describe('schedule overrides', () => {
  it('normalizes valid overrides, clamps tolerance, dedupes ids, sorts by startDate, and caps at 20', () => {
    const raw = [
      {
        id: 'ov_late',
        label: '  Ujian Akhir  ',
        startDate: '2026-06-08',
        endDate: '2026-06-12',
        jamMasuk: '07:30',
        jamPulang: '12:00',
        toleransiMenit: 200
      },
      {
        id: 'ov_early',
        label: 'Ramadan',
        startDate: '2026-03-01',
        endDate: '2026-03-25',
        jamMasuk: '08:00',
        jamPulang: '13:00',
        toleransiMenit: -5
      },
      {
        id: 'ov_early',
        label: 'Duplicate ID',
        startDate: '2026-04-01',
        endDate: '2026-04-05',
        jamMasuk: '07:00',
        jamPulang: '14:00',
        toleransiMenit: 10
      },
      {
        id: 'ov_bad_range',
        label: 'Reversed',
        startDate: '2026-05-10',
        endDate: '2026-05-01',
        jamMasuk: '07:00',
        jamPulang: '14:00',
        toleransiMenit: 10
      },
      {
        id: 'ov_bad_time',
        label: 'Bad Time',
        startDate: '2026-05-01',
        endDate: '2026-05-05',
        jamMasuk: '25:00',
        jamPulang: '14:00',
        toleransiMenit: 10
      },
      {
        id: 'ov_short_label',
        label: 'X',
        startDate: '2026-05-01',
        endDate: '2026-05-05',
        jamMasuk: '07:00',
        jamPulang: '14:00',
        toleransiMenit: 10
      }
    ];

    const normalized = normalizeScheduleOverrides(raw);
    assert.equal(normalized.length, 2);
    assert.equal(normalized[0].id, 'ov_early');
    assert.equal(normalized[0].toleransiMenit, 0);
    assert.equal(normalized[1].id, 'ov_late');
    assert.equal(normalized[1].label, 'Ujian Akhir');
    assert.equal(normalized[1].toleransiMenit, 120);

    const many = Array.from({ length: 25 }, (_, i) => ({
      id: `ov_${i}`,
      label: `Jadwal ${i}`,
      startDate: `2026-07-${String((i % 28) + 1).padStart(2, '0')}`,
      endDate: `2026-07-${String((i % 28) + 1).padStart(2, '0')}`,
      jamMasuk: '07:15',
      jamPulang: '13:30',
      toleransiMenit: 10
    }));
    assert.equal(normalizeScheduleOverrides(many).length, 20);
  });

  it('matches schedule override inclusively on start and end dates', () => {
    const overrides = [
      {
        id: 'ov_ramadan',
        label: 'Jadwal Ramadan',
        startDate: '2026-03-02',
        endDate: '2026-03-20',
        jamMasuk: '08:00',
        jamPulang: '13:00',
        toleransiMenit: 10
      }
    ];
    assert.equal(findActiveScheduleOverride('2026-03-01', overrides), null);
    assert.equal(findActiveScheduleOverride('2026-03-02', overrides)?.id, 'ov_ramadan');
    assert.equal(findActiveScheduleOverride('2026-03-10', overrides)?.id, 'ov_ramadan');
    assert.equal(findActiveScheduleOverride('2026-03-20', overrides)?.id, 'ov_ramadan');
    assert.equal(findActiveScheduleOverride('2026-03-21', overrides), null);
  });

  it('applies override on active weekday and ignores it on inactive weekend', () => {
    const configWithOverride = {
      ...baseConfig,
      scheduleOverrides: [
        {
          id: 'ov_pts',
          label: 'Pekan PTS',
          startDate: '2026-03-06',
          endDate: '2026-03-08',
          jamMasuk: '07:45',
          jamPulang: '11:30',
          toleransiMenit: 5
        }
      ]
    };

    // Friday 2026-03-06 07:00 WIB (00:00 UTC)
    const friday = new Date('2026-03-06T01:00:00.000Z');
    const friSchedule = getEffectiveDaySchedule(configWithOverride, friday);
    assert.equal(friSchedule.aktif, true);
    assert.equal(friSchedule.jamMasuk, '07:45');
    assert.equal(friSchedule.jamPulang, '11:30');
    assert.equal(friSchedule.toleransiMenit, 5);
    assert.equal(friSchedule.overrideLabel, 'Pekan PTS');

    // Saturday 2026-03-07 08:00 WIB (01:00 UTC) — inactive weekend
    const saturday = new Date('2026-03-07T01:00:00.000Z');
    const satSchedule = getEffectiveDaySchedule(configWithOverride, saturday);
    assert.equal(satSchedule.aktif, false);
    assert.equal(satSchedule.overrideLabel, undefined);
  });
});

describe('pegawai email auto-link matching', () => {
  it('normalizes email keys consistently', () => {
    assert.equal(normalizeEmailKey('  Guru.Kelas@SDN6.sch.id '), 'guru.kelas@sdn6.sch.id');
    assert.equal(normalizeEmailKey(undefined), '');
  });

  it('selects only an unlinked pegawai matching the verified email', () => {
    const baseEmp: Pegawai = {
      pegawaiId: 'peg_1',
      userId: '',
      nama: 'Ani Wijaya',
      nipNik: '19850101',
      jabatan: 'Guru',
      unit: 'Dewan Guru',
      email: 'ani@sdn6.sch.id',
      telepon: '081234567890',
      status: 'AKTIF',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z'
    };
    const linkedEmp: Pegawai = {
      ...baseEmp,
      pegawaiId: 'peg_2',
      userId: 'uid_existing',
      email: 'sudah@sdn6.sch.id'
    };

    assert.equal(selectUnlinkedPegawaiMatch([baseEmp, linkedEmp], 'ANI@sdn6.sch.id')?.pegawaiId, 'peg_1');
    assert.equal(selectUnlinkedPegawaiMatch([baseEmp, linkedEmp], 'sudah@sdn6.sch.id'), null);
    assert.equal(selectUnlinkedPegawaiMatch([baseEmp, linkedEmp], 'lain@sdn6.sch.id'), null);
  });
});

describe('offline attendance queue', () => {
  beforeEach(() => {
    const mem = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: mem,
      configurable: true,
      writable: true
    });
    Object.defineProperty(globalThis, 'navigator', {
      value: { onLine: true },
      configurable: true,
      writable: true
    });
  });

  it('detects transient network errors and offline state', () => {
    assert.equal(isTransientNetworkError({ code: 'unavailable' }), true);
    assert.equal(isTransientNetworkError(new Error('Failed to fetch')), true);
    assert.equal(isTransientNetworkError(new Error('validation failed')), false);

    Object.defineProperty(globalThis, 'navigator', {
      value: { onLine: false },
      configurable: true,
      writable: true
    });
    assert.equal(isTransientNetworkError(new Error('anything')), true);
  });

  it('enqueues, reads, builds preview record, and removes items cleanly', () => {
    const item = enqueueOfflineAttendance({
      profile: baseProfile,
      config: baseConfig,
      payload: {
        jenis: 'MASUK',
        lat: baseConfig.schoolLat,
        lng: baseConfig.schoolLng,
        accuracy: 12.4,
        fotoData: 'data:image/jpeg;base64,abc',
        ttdData: 'data:image/png;base64,xyz',
        catatan: 'Tugas pagi',
        device: 'TestBrowser'
      }
    });

    const list = readOfflineAttendanceQueue(baseProfile.uid);
    assert.equal(list.length, 1);
    assert.equal(list[0].queueId, item.queueId);
    assert.equal(list[0].preview.statusLokasi, 'DALAM_AREA');

    const preview = buildOfflinePreviewRecord(item, baseProfile);
    assert.equal(preview.absenId, item.queueId);
    assert.equal(preview.akurasiM, 12);
    assert.match(preview.catatan, /\[Offline Queue\] Tugas pagi/);

    removeOfflineAttendanceItem(item.queueId);
    assert.equal(readOfflineAttendanceQueue().length, 0);
  });

  it('flushes queued items, skips duplicates, and halts on transient failure', async () => {
    const first = enqueueOfflineAttendance({
      profile: baseProfile,
      config: baseConfig,
      payload: {
        jenis: 'MASUK',
        lat: baseConfig.schoolLat,
        lng: baseConfig.schoolLng,
        accuracy: 10,
        fotoData: 'foto1',
        ttdData: 'ttd1',
        catatan: '',
        device: 'Test'
      }
    });
    enqueueOfflineAttendance({
      profile: baseProfile,
      config: baseConfig,
      payload: {
        jenis: 'PULANG',
        lat: baseConfig.schoolLat,
        lng: baseConfig.schoolLng,
        accuracy: 10,
        fotoData: 'foto2',
        ttdData: 'ttd2',
        catatan: '',
        device: 'Test'
      }
    });

    // Duplicate existing MASUK on the same date should be skipped; PULANG hits transient error and stays queued
    const duplicateExisting = buildOfflinePreviewRecord(first, baseProfile);
    const result = await flushOfflineAttendanceQueue({
      profile: baseProfile,
      config: baseConfig,
      existingToday: [duplicateExisting],
      submitFn: async () => {
        throw Object.assign(new Error('client is offline'), { code: 'unavailable' });
      }
    });

    assert.equal(result.sent, 0);
    assert.equal(result.skippedDuplicate, 1);
    assert.equal(result.failed, 0);
    assert.equal(result.remaining, 1);
    assert.equal(readOfflineAttendanceQueue(baseProfile.uid).length, 1);

    // Ensure malformed JSON in storage does not throw
    globalThis.localStorage.setItem(OFFLINE_ATTENDANCE_QUEUE_KEY, '{bad json');
    assert.deepEqual(readOfflineAttendanceQueue(), []);
  });
});
