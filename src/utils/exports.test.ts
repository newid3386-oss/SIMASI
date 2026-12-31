import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {
  buildAbsensiLogsExcelBytes,
  buildAuditLogsExcelBytes,
  buildBlankAttendanceRows,
  buildDisciplineExcelBytes,
  buildExcelWorkbookBytes,
  buildMonitoringExcelBytes,
  buildPegawaiExcelBytes,
  buildPengajuanExcelBytes,
  formatAuditTimestamp,
  formatKepsekNipLine,
  formatPdfCityDateLine,
  formatPdfKopAddressLine
} from './exports';
import { EmployeeDisciplineRow } from './attendance';
import { parsePegawaiSpreadsheet } from './pegawaiImport';
import { Absensi, AuditLog, Pegawai, Pengajuan, RekapRow, TodayMonitoringRow, TodayMonitoringSummary } from '../types';

test('buildExcelWorkbookBytes produces a valid two-sheet XLSX workbook', () => {
  const rekap: RekapRow[] = [
    {
      pegawaiId: 'p1',
      nama: 'Budi Santoso, S.Pd',
      nipNik: '199008152015021004',
      jabatan: 'Guru Olahraga',
      unit: 'Dewan Guru',
      totalHadir: 18,
      tepatWaktu: 16,
      terlambat: 2,
      totalTerlambatMenit: 18,
      totalIzin: 1,
      totalAlpa: 1,
      hariKerja: 20,
      persentase: 90,
      totalKerjaMenit: 8100,
      rataRataKerjaMenit: 450,
      pulangCepatCount: 1,
      totalPulangCepatMenit: 20
    }
  ];

  const absensi: Absensi[] = [
    {
      absenId: 'a1',
      tanggal: '2026-05-04',
      bulan: '2026-05',
      userId: 'u1',
      nama: 'Budi Santoso, S.Pd',
      unit: 'Dewan Guru',
      jabatan: 'Guru Olahraga',
      jenis: 'MASUK',
      waktuIso: '2026-05-04T00:05:00Z',
      waktuLokal: '07:05',
      statusKehadiran: 'TEPAT_WAKTU',
      terlambatMenit: 0,
      lat: -6.1783,
      lng: 106.6318,
      akurasiM: 10,
      jarakM: 4,
      statusLokasi: 'DALAM_AREA',
      fotoData: '',
      ttdData: '',
      catatan: 'Apel pagi',
      device: 'test'
    }
  ];

  const buf = buildExcelWorkbookBytes(rekap, absensi, '2026-05', 'SD Negeri Tangerang 6');
  assert.ok(buf.byteLength > 1000, 'Expected valid XLSX byte buffer');

  const wb = XLSX.read(buf, { type: 'array' });
  assert.deepEqual(wb.SheetNames, ['Rekap Bulanan', 'Log Harian']);
  const summaryRows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['Rekap Bulanan'], { header: 1 });
  assert.equal(summaryRows[3]?.[13], 'Total Jam Kerja');
  assert.equal(summaryRows[4]?.[13], '135j 0m');
  assert.equal(summaryRows[4]?.[15], 1);
  assert.equal(summaryRows[4]?.[16], 20);
  assert.equal(summaryRows[3]?.[17], 'Skor Disiplin');
  assert.equal(typeof summaryRows[4]?.[17], 'number');
  assert.equal(typeof summaryRows[4]?.[18], 'string');
});

test('buildMonitoringExcelBytes produces a valid single-sheet daily monitoring XLSX workbook', () => {
  const rows: TodayMonitoringRow[] = [
    {
      pegawaiId: 'p1',
      userId: 'u1',
      nama: 'Dedi Kurniawan',
      nipNik: '198801012015011001',
      jabatan: 'Guru Kelas 4',
      unit: 'Dewan Guru',
      telepon: '081234567890',
      status: 'BELUM_ABSEN',
      terlambatMenit: 0
    },
    {
      pegawaiId: 'p2',
      userId: 'u2',
      nama: 'Siti Rahmawati',
      nipNik: '198504202010012002',
      jabatan: 'Guru Kelas 1A',
      unit: 'Dewan Guru',
      telepon: '081298765432',
      status: 'HADIR_TEPAT',
      masukWaktu: '07:02',
      terlambatMenit: 0,
      jarakM: 5
    }
  ];
  const summary: TodayMonitoringSummary = {
    total: 2,
    hadirTepat: 1,
    terlambat: 0,
    izin: 0,
    belumAbsen: 1
  };

  const buf = buildMonitoringExcelBytes(rows, summary, '2026-05-08', 'SD Negeri Tangerang 6');
  assert.ok(buf.byteLength > 1000, 'Expected valid monitoring XLSX byte buffer');

  const wb = XLSX.read(buf, { type: 'array' });
  assert.deepEqual(wb.SheetNames, ['Monitoring Harian']);
  const sheetRows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['Monitoring Harian'], {
    header: 1
  });
  assert.ok(String(sheetRows[0]?.[0] || '').includes('MONITORING KEHADIRAN HARIAN'));
  assert.equal(sheetRows[5]?.[1], 'Dedi Kurniawan');
  assert.equal(sheetRows[5]?.[6], 'Belum Absen');
  assert.equal(sheetRows[6]?.[6], 'Hadir Tepat Waktu');
});

test('buildBlankAttendanceRows generates alternating signature slots and extra blank rows', () => {
  const rows = buildBlankAttendanceRows(
    [
      { nama: 'Ani', nipNik: '111', jabatan: 'Guru', unit: 'Dewan Guru' },
      { nama: 'Budi', nipNik: '222', jabatan: 'TU', unit: 'Tata Usaha' }
    ],
    3
  );
  assert.equal(rows.length, 5);
  assert.ok(rows[0][4].startsWith('1.'));
  assert.equal(rows[0][5], '');
  assert.equal(rows[1][4], '');
  assert.ok(rows[1][5].startsWith('2.'));
  assert.equal(rows[4][1], '');
  assert.ok(rows[4][4].startsWith('5.'));
});

test('buildPegawaiExcelBytes exports round-trip XLSX compatible with parsePegawaiSpreadsheet', () => {
  const list: Pegawai[] = [
    {
      pegawaiId: 'p1',
      userId: 'u1',
      nama: 'Ahmad Fauzi, S.Pd',
      nipNik: '198902102014021001',
      jabatan: 'Guru Kelas 6',
      unit: 'Dewan Guru',
      email: 'ahmad@sdntangerang6.sch.id',
      telepon: '08123456789',
      status: 'AKTIF'
    },
    {
      pegawaiId: 'p2',
      userId: '',
      nama: 'Rina Kusuma',
      nipNik: '199105152019032002',
      jabatan: 'Staf Tata Usaha',
      unit: 'Tata Usaha',
      email: '',
      telepon: '0856111222',
      status: 'NONAKTIF'
    }
  ];

  const bytes = buildPegawaiExcelBytes(list, 'SD Negeri Tangerang 6');
  const wb = XLSX.read(bytes, { type: 'array' });
  assert.deepEqual(wb.SheetNames, ['Data Pegawai', 'Info']);

  const reparsed = parsePegawaiSpreadsheet(bytes);
  assert.equal(reparsed.rows.length, 2);
  assert.equal(reparsed.invalidCount, 0);
  assert.equal(reparsed.rows[0].nama, 'Ahmad Fauzi, S.Pd');
  assert.equal(reparsed.rows[0].nipNik, '198902102014021001');
  assert.equal(reparsed.rows[1].status, 'NONAKTIF');
});

test('formatAuditTimestamp and buildAuditLogsExcelBytes handle multiple timestamp shapes', () => {
  assert.equal(formatAuditTimestamp(null), '-');
  assert.equal(formatAuditTimestamp('2026-05-08T01:15:30Z', 'Asia/Jakarta'), '2026-05-08 08:15:30');
  assert.equal(
    formatAuditTimestamp({ seconds: 1778202930 }, 'Asia/Jakarta').startsWith('2026-05-08'),
    true
  );
  assert.equal(
    formatAuditTimestamp({ toDate: () => new Date('2026-05-08T02:00:00Z') }, 'Asia/Jakarta'),
    '2026-05-08 09:00:00'
  );

  const logs: AuditLog[] = [
    {
      logId: 'l1',
      userId: 'u_admin',
      actorNama: 'Operator TU',
      aksi: 'UBAH_STATUS_AKUN',
      detail: 'Nonaktifkan user B',
      createdAt: '2026-05-08T01:15:30Z'
    }
  ];
  const buf = buildAuditLogsExcelBytes(logs, 'SD Negeri Tangerang 6', 'Asia/Jakarta');
  const wb = XLSX.read(buf, { type: 'array' });
  assert.deepEqual(wb.SheetNames, ['Log Audit']);
  const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['Log Audit'], { header: 1 });
  assert.equal(rows[3]?.[0], 'No');
  assert.equal(rows[4]?.[1], '2026-05-08 08:15:30');
  assert.equal(rows[4]?.[2], 'Operator TU');
  assert.equal(rows[4]?.[4], 'UBAH_STATUS_AKUN');
});

test('buildAbsensiLogsExcelBytes and buildPengajuanExcelBytes build valid XLSX sheets', () => {
  const logs: Absensi[] = [
    {
      absenId: 'abs1',
      tanggal: '2026-05-08',
      bulan: '2026-05',
      userId: 'u1',
      nama: 'Siti Rahmawati',
      unit: 'Dewan Guru',
      jabatan: 'Guru Kelas 1A',
      jenis: 'MASUK',
      waktuIso: '2026-05-08T00:02:00Z',
      waktuLokal: '07:02',
      statusKehadiran: 'TEPAT_WAKTU',
      terlambatMenit: 0,
      lat: -6.1783,
      lng: 106.6318,
      akurasiM: 12,
      jarakM: 5,
      statusLokasi: 'DALAM_AREA',
      fotoData: '',
      ttdData: '',
      catatan: 'Apel pagi',
      device: 'Chrome'
    }
  ];
  const logsBuf = buildAbsensiLogsExcelBytes(logs, 'SD Negeri Tangerang 6');
  const logsWb = XLSX.read(logsBuf, { type: 'array' });
  assert.deepEqual(logsWb.SheetNames, ['Log Absensi']);
  const logRows = XLSX.utils.sheet_to_json<unknown[]>(logsWb.Sheets['Log Absensi'], { header: 1 });
  assert.equal(logRows[3]?.[3], 'Nama Pegawai');
  assert.equal(logRows[4]?.[3], 'Siti Rahmawati');
  assert.equal(logRows[4]?.[7], 'TEPAT_WAKTU');

  const requests: Pengajuan[] = [
    {
      pengajuanId: 'req1',
      userId: 'u1',
      nama: 'Siti Rahmawati',
      unit: 'Dewan Guru',
      jenis: 'CUTI',
      tanggalMulai: '2026-05-11',
      tanggalSelesai: '2026-05-12',
      bulan: '2026-05',
      alasan: 'Urusan keluarga',
      status: 'DISETUJUI',
      catatanAdmin: 'Silakan',
      diprosesOleh: 'Kepala Sekolah',
      fileName: '',
      fileData: ''
    }
  ];
  const reqBuf = buildPengajuanExcelBytes(requests, 'SD Negeri Tangerang 6');
  const reqWb = XLSX.read(reqBuf, { type: 'array' });
  assert.deepEqual(reqWb.SheetNames, ['Riwayat Pengajuan']);
  const reqRows = XLSX.utils.sheet_to_json<unknown[]>(reqWb.Sheets['Riwayat Pengajuan'], { header: 1 });
  assert.equal(reqRows[3]?.[6], 'Status');
  assert.equal(reqRows[4]?.[6], 'DISETUJUI');
  assert.equal(reqRows[4]?.[8], 'Kepala Sekolah');
});

test('buildDisciplineExcelBytes builds valid Disiplin Pegawai Excel sheet', () => {
  const rows: EmployeeDisciplineRow[] = [
    {
      rank: 1,
      pegawaiId: 'p1',
      nama: 'Budi Santoso, S.Pd',
      nipNik: '199008152015021004',
      jabatan: 'Guru Olahraga',
      unit: 'Dewan Guru',
      totalHadir: 20,
      tepatWaktu: 19,
      terlambat: 1,
      totalTerlambatMenit: 10,
      totalIzin: 0,
      totalAlpa: 0,
      hariKerja: 20,
      persentase: 100,
      ketepatanPct: 95,
      skorDisiplin: 96,
      predikat: 'Sangat Baik',
      predikatDisiplin: 'Sangat Baik'
    }
  ];

  const buf = buildDisciplineExcelBytes(rows, '2026-05', 'SD Negeri Tangerang 6');
  const wb = XLSX.read(buf, { type: 'array' });
  assert.deepEqual(wb.SheetNames, ['Disiplin Pegawai']);
  const sheetRows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['Disiplin Pegawai'], {
    header: 1
  });
  assert.ok(String(sheetRows[0]?.[0] || '').includes('REKAP PERINGKAT DISIPLIN PEGAWAI'));
  assert.equal(sheetRows[4]?.[0], 1);
  assert.equal(sheetRows[4]?.[1], 'Budi Santoso, S.Pd');
  assert.equal(sheetRows[4]?.[13], 95);
  assert.equal(typeof sheetRows[4]?.[14], 'number');
  assert.equal(sheetRows[4]?.[15], 'Sangat Baik');
});

test('PDF school identity helpers format NPSN, city signature line, and Kepsek NIP safely', () => {
  assert.equal(
    formatPdfKopAddressLine({ schoolAddress: 'Jl. Veteran No. 1', schoolNpsn: '20606884' }),
    'Jl. Veteran No. 1 • NPSN: 20606884'
  );
  assert.equal(
    formatPdfKopAddressLine({ schoolAddress: 'Jl. Veteran No. 1', schoolNpsn: '' }),
    'Jl. Veteran No. 1'
  );
  assert.equal(
    formatPdfKopAddressLine({ schoolAddress: '', schoolNpsn: '20606884' }),
    'NPSN: 20606884'
  );

  assert.equal(
    formatPdfCityDateLine({ schoolCity: 'Kota Tangerang' }, '29 Desember 2026'),
    'Kota Tangerang, 29 Desember 2026'
  );
  assert.equal(
    formatPdfCityDateLine({ schoolCity: '' }, '29 Desember 2026'),
    'Tangerang, 29 Desember 2026'
  );

  assert.equal(formatKepsekNipLine({ kepsekNip: '197001011995011001' }), 'NIP. 197001011995011001');
  assert.equal(formatKepsekNipLine({ kepsekNip: '  ' }), '');
});


