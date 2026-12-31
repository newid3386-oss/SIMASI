import assert from 'node:assert/strict';
import test from 'node:test';
import { BLUEPRINT_LIMITS, DAY_KEYS, DEFAULT_SCHOOL_CONFIG } from '../types';
import {
  buildSchoolConfigData,
  formatFirestoreActionError,
  validateSchoolConfigFormInput,
  validateSchoolConfigPayload
} from './schoolConfigPayload';

const REQUIRED_KEYS = [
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
];

const ALLOWED_KEYS = new Set([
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

test('buildSchoolConfigData satisfies all Firestore SchoolConfig rule constraints for default config', () => {
  const built = buildSchoolConfigData('uid_admin_1', DEFAULT_SCHOOL_CONFIG);
  const keys = Object.keys(built.data);

  for (const req of REQUIRED_KEYS) {
    assert.ok(keys.includes(req), `Missing required key ${req}`);
  }
  for (const k of keys) {
    assert.ok(ALLOWED_KEYS.has(k), `Unexpected key ${k}`);
    assert.notEqual(
      (built.data as unknown as Record<string, unknown>)[k],
      undefined,
      `Undefined value at ${k}`
    );
  }

  assert.ok(built.data.schoolName.length >= 2 && built.data.schoolName.length <= 120);
  assert.ok(built.data.schoolLat >= -90 && built.data.schoolLat <= 90);
  assert.ok(built.data.schoolLng >= -180 && built.data.schoolLng <= 180);
  assert.ok(built.data.schoolRadiusM >= 10 && built.data.schoolRadiusM <= 10000);
  assert.ok(built.data.maxGpsAccuracyM >= 10 && built.data.maxGpsAccuracyM <= 2000);
  assert.match(built.data.jamMasuk, BLUEPRINT_LIMITS.TIME_PATTERN);
  assert.match(built.data.jamPulang, BLUEPRINT_LIMITS.TIME_PATTERN);
  assert.ok(built.data.toleransiMenit >= 0 && built.data.toleransiMenit <= 120);
  assert.ok(built.data.kuotaCutiTahunan >= 0 && built.data.kuotaCutiTahunan <= 60);
  assert.match(built.data.sheetsSpreadsheetId, /^[a-zA-Z0-9_-]*$/);
  assert.equal(Object.keys(built.data.dailySchedule).length, 7);
  for (const dayKey of DAY_KEYS) {
    const day = built.data.dailySchedule[dayKey];
    assert.equal(typeof day.aktif, 'boolean');
    assert.match(day.jamMasuk, BLUEPRINT_LIMITS.TIME_PATTERN);
    assert.match(day.jamPulang, BLUEPRINT_LIMITS.TIME_PATTERN);
    assert.ok(day.toleransiMenit >= 0 && day.toleransiMenit <= 120);
  }
});

test('buildSchoolConfigData clamps invalid inputs and strips bad characters/types', () => {
  const built = buildSchoolConfigData('uid_admin_2', {
    ...DEFAULT_SCHOOL_CONFIG,
    schoolName: 'A',
    schoolLat: Number.NaN,
    schoolLng: 999,
    schoolRadiusM: 1,
    maxGpsAccuracyM: 99999,
    jamMasuk: '99:99',
    jamPulang: 'bad',
    toleransiMenit: -10,
    kuotaCutiTahunan: 500,
    sheetsSpreadsheetId: 'sheet-id_123!@#$%^&*()',
    sheetsLastSyncAt: ({ bad: true } as unknown) as string,
    scheduleOverrides: [
      {
        id: 'sch_ramadan-1',
        label: 'Ramadan 1447H',
        startDate: '2026-03-01',
        endDate: '2026-03-30',
        jamMasuk: '07:30',
        jamPulang: '13:00',
        toleransiMenit: 10
      },
      {
        id: '',
        label: 'Invalid',
        startDate: '2026-04-05',
        endDate: '2026-04-01',
        jamMasuk: '07:00',
        jamPulang: '14:00',
        toleransiMenit: 15
      }
    ]
  });

  assert.equal(built.data.schoolName, DEFAULT_SCHOOL_CONFIG.schoolName);
  assert.equal(built.data.schoolLat, DEFAULT_SCHOOL_CONFIG.schoolLat);
  assert.equal(built.data.schoolLng, 180);
  assert.equal(built.data.schoolRadiusM, 10);
  assert.equal(built.data.maxGpsAccuracyM, 2000);
  assert.equal(built.data.jamMasuk, '07:00');
  assert.equal(built.data.jamPulang, '14:00');
  assert.equal(built.data.toleransiMenit, 0);
  assert.equal(built.data.kuotaCutiTahunan, 60);
  assert.equal(built.data.sheetsSpreadsheetId, 'sheet-id_123');
  assert.equal(built.data.sheetsLastSyncAt, '');
  assert.equal(built.data.scheduleOverrides.length, 1);
  assert.match(built.data.scheduleOverrides[0].id, BLUEPRINT_LIMITS.ID_PATTERN);
  assert.deepEqual(validateSchoolConfigPayload(built.data), []);
});

test('validateSchoolConfigPayload reports exact rule violations', () => {
  const built = buildSchoolConfigData('uid_admin_3', DEFAULT_SCHOOL_CONFIG);
  assert.deepEqual(validateSchoolConfigPayload(built.data), []);
  const bad = {
    ...built.data,
    schoolName: 'X',
    sheetsSpreadsheetId: 'bad id with spaces'
  };
  const issues = validateSchoolConfigPayload(bad);
  assert.ok(issues.includes('schoolName'));
  assert.ok(issues.includes('sheetsSpreadsheetId'));
});

test('validateSchoolConfigFormInput rejects blank or out-of-range inputs instead of silently coercing to 0', () => {
  const valid = {
    schoolName: 'SD Negeri Tangerang 6',
    schoolLat: '-6.1783',
    schoolLng: '106.6318',
    schoolRadiusM: '200',
    maxGpsAccuracyM: '100',
    jamMasuk: '07:00',
    jamPulang: '14:00',
    toleransiMenit: '15',
    kuotaCutiTahunan: '12'
  };
  assert.equal(validateSchoolConfigFormInput(valid), null);
  assert.ok(validateSchoolConfigFormInput({ ...valid, schoolName: 'A' }));
  assert.ok(validateSchoolConfigFormInput({ ...valid, schoolLat: '' }));
  assert.ok(validateSchoolConfigFormInput({ ...valid, schoolLng: '999' }));
  assert.ok(validateSchoolConfigFormInput({ ...valid, schoolRadiusM: '' }));
  assert.ok(validateSchoolConfigFormInput({ ...valid, maxGpsAccuracyM: '5' }));
  assert.ok(validateSchoolConfigFormInput({ ...valid, jamMasuk: '' }));
  assert.ok(validateSchoolConfigFormInput({ ...valid, toleransiMenit: '200' }));
});

test('formatFirestoreActionError returns clear Indonesian messages instead of raw JSON', () => {
  const perm = formatFirestoreActionError(
    new Error('{"error":"Missing or insufficient permissions.","authInfo":{}}'),
    'Gagal menyimpan konfigurasi.'
  );
  assert.ok(!perm.startsWith('{'));
  assert.match(perm, /Izin penyimpanan/i);

  const quota = formatFirestoreActionError(
    new Error('Quota exceeded for quota metric'),
    'Gagal menyimpan konfigurasi.'
  );
  assert.match(quota, /kuota/i);

  const genericJson = formatFirestoreActionError(
    new Error('{"error":"Unknown","authInfo":{}}'),
    'Gagal menyimpan konfigurasi.'
  );
  assert.equal(genericJson, 'Gagal menyimpan konfigurasi.');
});

