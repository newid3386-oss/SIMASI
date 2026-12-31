import test from 'node:test';
import assert from 'node:assert/strict';
import {
  absensiToRow,
  buildSpreadsheetUrl,
  extractSpreadsheetId,
  formatGoogleAuthError,
  formatSheetsApiError,
  isFirestoreQuotaError,
  isSheetsInsufficientScopeError,
  pegawaiToRow,
  sanitizeSheetCell,
  SHEET_HEADERS
} from './sheets';
import { Absensi, Pegawai } from '../types';

test('isFirestoreQuotaError detects quota and resource-exhausted errors cleanly', () => {
  assert.equal(isFirestoreQuotaError(new Error('Quota exceeded.')), true);
  assert.equal(
    isFirestoreQuotaError(
      new Error('Quota exceeded for quota metric Free daily write units per project')
    ),
    true
  );
  assert.equal(isFirestoreQuotaError('FirebaseError: resource-exhausted'), true);
  assert.equal(isFirestoreQuotaError(new Error('Missing or insufficient permissions.')), false);
});

test('extractSpreadsheetId parses full Google Sheets URLs and raw IDs', () => {
  const id = '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms';
  assert.equal(
    extractSpreadsheetId(`https://docs.google.com/spreadsheets/d/${id}/edit#gid=0`),
    id
  );
  assert.equal(extractSpreadsheetId(id), id);
  assert.equal(extractSpreadsheetId('short'), null);
  assert.equal(extractSpreadsheetId(''), null);
  assert.equal(
    buildSpreadsheetUrl(id),
    `https://docs.google.com/spreadsheets/d/${id}/edit`
  );
});

test('absensiToRow matches SHEET_HEADERS length and omits raw base64 blobs', () => {
  const rec: Absensi = {
    absenId: 'abs_1',
    tanggal: '2026-05-04',
    bulan: '2026-05',
    userId: 'usr_1',
    nama: 'Siti Rahmawati',
    unit: 'Dewan Guru',
    jabatan: 'Guru Kelas',
    jenis: 'MASUK',
    waktuIso: '2026-05-04T00:05:00.000Z',
    waktuLokal: '07:05',
    statusKehadiran: 'TEPAT_WAKTU',
    terlambatMenit: 0,
    lat: -6.1783,
    lng: 106.6318,
    akurasiM: 10,
    jarakM: 12,
    statusLokasi: 'DALAM_AREA',
    fotoData: 'data:image/jpeg;base64,/9j/longpayload',
    ttdData: 'data:image/png;base64,iVBORlongpayload',
    catatan: 'Hadir pagi',
    device: 'Chrome'
  };
  const row = absensiToRow(rec, 'SHEETS_FAILOVER');
  assert.equal(row.length, SHEET_HEADERS.Absensi.length);
  assert.equal(row[16], 'YA');
  assert.equal(row[17], 'YA');
  assert.equal(row[19], 'SHEETS_FAILOVER');
});

test('sanitizeSheetCell escapes formula-leading characters while preserving safe text', () => {
  assert.equal(sanitizeSheetCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(sanitizeSheetCell('+628123456789'), "'+628123456789");
  assert.equal(sanitizeSheetCell(' -1+1'), "' -1+1");
  assert.equal(sanitizeSheetCell('@cmd'), "'@cmd");
  assert.equal(sanitizeSheetCell('Hadir pagi'), 'Hadir pagi');

  const emp: Pegawai = {
    pegawaiId: 'peg_1',
    userId: 'u_1',
    nama: 'Budi',
    nipNik: '19880101',
    jabatan: 'Guru',
    unit: 'Dewan Guru',
    email: 'budi@example.com',
    telepon: '+628123456789',
    status: 'AKTIF'
  };
  const empRow = pegawaiToRow(emp, 'FIRESTORE');
  assert.equal(empRow[7], "'+628123456789");
});

test('formatGoogleAuthError translates Firebase and OAuth errors into Indonesian', () => {
  assert.match(
    formatGoogleAuthError({ code: 'auth/popup-blocked', message: 'Popup blocked' }),
    /diblokir/i
  );
  assert.match(
    formatGoogleAuthError({ code: 'auth/user-mismatch', message: 'Mismatch' }),
    /berbeda/i
  );
  assert.match(
    formatGoogleAuthError({ code: 'auth/unauthorized-domain', message: 'Bad domain' }),
    /Authorized Domains/i
  );
  assert.match(
    formatGoogleAuthError(new Error('OAuth error: access_denied')),
    /403 access_denied/i
  );
  assert.equal(formatGoogleAuthError(new Error('Pesan khusus')), 'Pesan khusus');
});

test('isSheetsInsufficientScopeError detects 401 and insufficient-scope 403 responses', () => {
  assert.equal(isSheetsInsufficientScopeError(401), true);
  assert.equal(
    isSheetsInsufficientScopeError(403, 'Request had insufficient authentication scopes.'),
    true
  );
  assert.equal(
    isSheetsInsufficientScopeError(403, 'Insufficient Permission', 'ACCESS_TOKEN_SCOPE_INSUFFICIENT'),
    true
  );
  assert.equal(
    isSheetsInsufficientScopeError(403, 'The caller does not have permission'),
    false
  );
  assert.equal(isSheetsInsufficientScopeError(404, 'Requested entity was not found.'), false);
});

test('formatSheetsApiError returns actionable Indonesian guidance for 403, 404, and 429', () => {
  assert.match(
    formatSheetsApiError(403, 'Request had insufficient authentication scopes.', 'fallback'),
    /Hubungkan Google Sheets/i
  );
  assert.match(
    formatSheetsApiError(403, 'The caller does not have permission', 'fallback'),
    /izin edit/i
  );
  assert.match(
    formatSheetsApiError(404, 'Requested entity was not found.', 'fallback'),
    /tidak ditemukan/i
  );
  assert.match(
    formatSheetsApiError(429, 'Quota exceeded', 'fallback'),
    /Batas permintaan/i
  );
});
