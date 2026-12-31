import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPegawaiTemplateBytes,
  formatSelfieWatermarkLines,
  normalizeNipNik,
  normalizePegawaiStatus,
  parsePegawaiSpreadsheet
} from './pegawaiImport';

test('normalizeNipNik and normalizePegawaiStatus handle common spreadsheet values', () => {
  assert.equal(normalizeNipNik('198504202010012002.0'), '198504202010012002');
  assert.equal(normalizeNipNik(' 1990 0815-01 '), '19900815-01');
  assert.equal(normalizePegawaiStatus('NON AKTIF'), 'NONAKTIF');
  assert.equal(normalizePegawaiStatus('Pensiun'), 'NONAKTIF');
  assert.equal(normalizePegawaiStatus('Mutasi'), 'NONAKTIF');
  assert.equal(normalizePegawaiStatus('AKTIF'), 'AKTIF');
  assert.equal(normalizePegawaiStatus(''), 'AKTIF');
});

test('parsePegawaiSpreadsheet handles CSV aliases, updates, duplicates, and validation errors', () => {
  const csv = [
    'Nama Lengkap,NIP / NIK,Jabatan,Unit Kerja,Email,No. HP,Status',
    'Siti Rahmawati,198504202010012002,Guru Kelas 1A,Dewan Guru,siti@sekolah.id,08123456,AKTIF',
    'Budi Baru,199102022019031001,Guru PJOK,Dewan Guru,budi@sekolah.id,08129999,AKTIF',
    'Duplikat Budi,199102022019031001,Guru PJOK,Dewan Guru,,,AKTIF',
    'A,12,Guru,Dewan Guru,email-salah,,NONAKTIF'
  ].join('\n');

  const existing = [{ pegawaiId: 'peg_siti', nipNik: '198504202010012002' }];
  const res = parsePegawaiSpreadsheet(csv, existing, 'string');

  assert.equal(res.rows.length, 4);
  assert.equal(res.validUpdateCount, 1);
  assert.equal(res.validCreateCount, 1);
  assert.equal(res.invalidCount, 2);

  assert.equal(res.rows[0].action, 'UPDATE');
  assert.equal(res.rows[0].existingPegawaiId, 'peg_siti');
  assert.equal(res.rows[1].action, 'CREATE');
  assert.equal(res.rows[2].action, 'INVALID');
  assert.ok(res.rows[2].errors.some(e => e.toLowerCase().includes('duplikat')));
  assert.equal(res.rows[3].action, 'INVALID');
  assert.ok(res.rows[3].errors.length >= 2);
});

test('buildPegawaiTemplateBytes generates a valid XLSX that round-trips cleanly', () => {
  const bytes = buildPegawaiTemplateBytes();
  assert.ok(bytes.byteLength > 1000, 'Expected valid template workbook');

  const parsed = parsePegawaiSpreadsheet(bytes, [], 'array');
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.validCreateCount, 2);
  assert.equal(parsed.invalidCount, 0);
  assert.equal(parsed.rows[0].status, 'AKTIF');
});

test('formatSelfieWatermarkLines renders timestamp, identity, and GPS status clearly', () => {
  const withGps = formatSelfieWatermarkLines({
    schoolName: 'SD Negeri Tangerang 6',
    userName: 'Siti Rahmawati',
    jenis: 'MASUK',
    tanggal: '2026-05-08',
    waktuLokal: '07:05',
    timezone: 'Asia/Jakarta',
    lat: -6.178312,
    lng: 106.631845,
    distanceM: 12,
    inArea: true
  });
  assert.equal(withGps.length, 3);
  assert.ok(withGps[0].includes('MASUK'));
  assert.ok(withGps[0].includes('2026-05-08 07:05'));
  assert.ok(withGps[1].includes('Siti Rahmawati'));
  assert.ok(withGps[2].includes('-6.17831'));
  assert.ok(withGps[2].includes('Dalam Area'));

  const noGps = formatSelfieWatermarkLines({
    schoolName: 'SD Negeri Tangerang 6',
    userName: 'Siti Rahmawati',
    jenis: 'PULANG',
    tanggal: '2026-05-08',
    waktuLokal: '11:30',
    timezone: 'Asia/Jakarta'
  });
  assert.equal(noGps[2], 'Lokasi GPS belum diambil');
});
