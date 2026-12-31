import { Absensi, AuditLog, HariLibur, Pegawai, Pengajuan, Pengumuman } from '../types';

export type SheetTabName =
  | 'Absensi'
  | 'Pengajuan'
  | 'Pegawai'
  | 'Libur'
  | 'Pengumuman'
  | 'AuditLog';

export const SHEET_TABS: readonly SheetTabName[] = [
  'Absensi',
  'Pengajuan',
  'Pegawai',
  'Libur',
  'Pengumuman',
  'AuditLog'
] as const;

export const SHEET_HEADERS: Record<SheetTabName, string[]> = {
  Absensi: [
    'ID',
    'Tanggal',
    'Bulan',
    'Waktu',
    'User ID',
    'Nama',
    'Unit',
    'Jabatan',
    'Jenis',
    'Status Kehadiran',
    'Terlambat (Menit)',
    'Latitude',
    'Longitude',
    'Akurasi (m)',
    'Jarak (m)',
    'Status Lokasi',
    'Ada Foto',
    'Ada TTD',
    'Catatan',
    'Sumber Simpan',
    'Timestamp ISO'
  ],
  Pengajuan: [
    'ID',
    'User ID',
    'Nama',
    'Unit',
    'Jenis',
    'Tanggal Mulai',
    'Tanggal Selesai',
    'Alasan',
    'Status',
    'Catatan Admin',
    'Diproses Oleh',
    'Nama File Lampiran',
    'Sumber Simpan'
  ],
  Pegawai: [
    'Pegawai ID',
    'User ID',
    'Nama',
    'NIP / NIK',
    'Jabatan',
    'Unit',
    'Email',
    'Telepon',
    'Status',
    'Sumber Simpan'
  ],
  Libur: ['Libur ID', 'Tanggal', 'Keterangan', 'Sumber Simpan'],
  Pengumuman: ['ID', 'Tanggal', 'Judul', 'Isi', 'Pembuat', 'Created By', 'Sumber Simpan'],
  AuditLog: ['Log ID', 'User ID', 'Pelaku', 'Aksi', 'Detail', 'Timestamp']
};

export function isFirestoreQuotaError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : JSON.stringify(error || '');
  const lower = message.toLowerCase();
  return (
    lower.includes('resource-exhausted') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota exceeded') ||
    lower.includes('free daily write units') ||
    lower.includes('free daily read units') ||
    lower.includes('free daily real-time') ||
    lower.includes('daily limit') ||
    lower.includes('maximum number of databases')
  );
}

export function extractSpreadsheetId(input: string): string | null {
  const raw = String(input || '').trim();
  if (!raw) return null;

  // Match full Google Sheets URL: https://docs.google.com/spreadsheets/d/<ID>/...
  const urlMatch = raw.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{10,128})/);
  if (urlMatch?.[1]) {
    return urlMatch[1];
  }

  // Raw spreadsheet ID
  if (/^[a-zA-Z0-9_-]{10,128}$/.test(raw)) {
    return raw;
  }

  return null;
}

export function buildSpreadsheetUrl(spreadsheetId: string): string {
  return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/edit`;
}

export function formatGoogleAuthError(
  error: unknown,
  fallback = 'Gagal terhubung ke akun Google.'
): string {
  const errObj = error as { code?: string; message?: string } | null | undefined;
  const code = typeof errObj?.code === 'string' ? errObj.code.toLowerCase() : '';
  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof errObj?.message === 'string'
        ? errObj.message
        : typeof error === 'string'
          ? error
          : '';
  const lower = rawMessage.toLowerCase();

  if (lower.includes('access_denied') || code.includes('access_denied')) {
    return 'Izin Google ditolak (403 access_denied). Pastikan akun Google Anda sudah terdaftar sebagai Test User pada layar persetujuan OAuth di Google Cloud Console.';
  }
  if (code === 'auth/popup-blocked' || lower.includes('popup-blocked')) {
    return 'Jendela login Google diblokir oleh browser. Izinkan pop-up untuk situs ini lalu coba lagi.';
  }
  if (code === 'auth/popup-closed-by-user' || lower.includes('popup-closed-by-user')) {
    return 'Jendela login Google ditutup sebelum proses selesai. Silakan coba lagi.';
  }
  if (code === 'auth/cancelled-popup-request' || lower.includes('cancelled-popup-request')) {
    return 'Permintaan login sebelumnya dibatalkan karena ada jendela login lain yang dibuka.';
  }
  if (code === 'auth/unauthorized-domain' || lower.includes('unauthorized-domain')) {
    return 'Domain aplikasi ini belum diizinkan pada Firebase Authentication (Authorized Domains). Hubungi pengelola untuk menambahkan domain ini.';
  }
  if (code === 'auth/user-mismatch' || lower.includes('user-mismatch')) {
    return 'Akun Google yang dipilih berbeda dengan akun yang sedang login. Pilih akun Google yang sama saat menghubungkan ulang Google Sheets.';
  }
  if (code === 'auth/account-exists-with-different-credential') {
    return 'Email ini sudah terdaftar dengan metode masuk yang berbeda. Gunakan akun Google yang sesuai.';
  }
  if (code === 'auth/network-request-failed' || lower.includes('network-request-failed')) {
    return 'Koneksi internet bermasalah saat menghubungi Google. Periksa jaringan Anda lalu coba lagi.';
  }
  if (code === 'auth/too-many-requests' || lower.includes('too-many-requests')) {
    return 'Terlalu banyak percobaan login dalam waktu singkat. Tunggu beberapa saat lalu coba lagi.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Metode masuk Google belum diaktifkan pada proyek Firebase ini.';
  }
  if (code === 'auth/internal-error' || lower.includes('internal-error')) {
    return 'Terjadi kendala sementara pada layanan login Google. Muat ulang halaman lalu coba kembali.';
  }

  return rawMessage || fallback;
}

export function isSheetsInsufficientScopeError(
  status: number,
  bodyMessage = '',
  reason = ''
): boolean {
  if (status === 401) return true;
  if (status !== 403) return false;
  const combined = `${bodyMessage} ${reason}`.toLowerCase();
  return (
    combined.includes('insufficient authentication scopes') ||
    combined.includes('access_token_scope_insufficient') ||
    combined.includes('insufficientpermissions') ||
    combined.includes('insufficient permission')
  );
}

export function formatSheetsApiError(
  status: number,
  bodyMessage: string,
  fallback: string
): string {
  const lower = (bodyMessage || '').toLowerCase();
  if (isSheetsInsufficientScopeError(status, bodyMessage)) {
    return 'Izin Google Sheets belum lengkap atau sesi sudah berakhir. Klik "Hubungkan Google Sheets" dan centang izin akses spreadsheet.';
  }
  if (status === 403) {
    if (lower.includes('has not been used in project') || lower.includes('api is disabled')) {
      return 'Google Sheets API belum aktif di proyek Google Cloud. Aktifkan Google Sheets API lalu coba kembali.';
    }
    return 'Akun Google ini tidak memiliki izin edit ke Spreadsheet tersebut. Pastikan Anda pemilik atau Editor spreadsheet, atau buat spreadsheet cadangan baru.';
  }
  if (status === 404) {
    return 'Spreadsheet tidak ditemukan atau sudah dihapus. Periksa kembali URL/ID spreadsheet atau buat spreadsheet cadangan baru.';
  }
  if (status === 429) {
    return 'Batas permintaan Google Sheets sementara tercapai. Tunggu 1 menit lalu coba kembali.';
  }
  if (status === 400 && lower.includes('unable to parse range')) {
    return 'Struktur tab cadangan pada Spreadsheet tidak cocok. Klik "Hubungkan & Siapkan Tab" untuk memperbaiki tab.';
  }
  return bodyMessage || fallback;
}

const FORMULA_PREFIX_RE = /^[\s\r\n]*[=+\-@]/;

export function sanitizeSheetCell(value: unknown): string {
  const str = String(value ?? '');
  if (!str) return '';
  return FORMULA_PREFIX_RE.test(str) ? `'${str}` : str;
}

export function absensiToRow(
  record: Absensi,
  source: 'FIRESTORE' | 'SHEETS_FAILOVER' = 'FIRESTORE'
): (string | number)[] {
  return [
    sanitizeSheetCell(record.absenId),
    sanitizeSheetCell(record.tanggal),
    sanitizeSheetCell(record.bulan),
    sanitizeSheetCell(record.waktuLokal),
    sanitizeSheetCell(record.userId),
    sanitizeSheetCell(record.nama),
    sanitizeSheetCell(record.unit),
    sanitizeSheetCell(record.jabatan),
    sanitizeSheetCell(record.jenis),
    sanitizeSheetCell(record.statusKehadiran),
    record.terlambatMenit,
    record.lat,
    record.lng,
    record.akurasiM,
    record.jarakM,
    sanitizeSheetCell(record.statusLokasi),
    record.fotoData ? 'YA' : 'TIDAK',
    record.ttdData ? 'YA' : 'TIDAK',
    sanitizeSheetCell(record.catatan || ''),
    source,
    sanitizeSheetCell(record.waktuIso)
  ];
}

export function pengajuanToRow(
  req: Pengajuan,
  source: 'FIRESTORE' | 'SHEETS_FAILOVER' = 'FIRESTORE'
): string[] {
  return [
    sanitizeSheetCell(req.pengajuanId),
    sanitizeSheetCell(req.userId),
    sanitizeSheetCell(req.nama),
    sanitizeSheetCell(req.unit),
    sanitizeSheetCell(req.jenis),
    sanitizeSheetCell(req.tanggalMulai),
    sanitizeSheetCell(req.tanggalSelesai),
    sanitizeSheetCell(req.alasan),
    sanitizeSheetCell(req.status),
    sanitizeSheetCell(req.catatanAdmin || ''),
    sanitizeSheetCell(req.diprosesOleh || ''),
    sanitizeSheetCell(req.fileName || ''),
    source
  ];
}

export function pegawaiToRow(
  emp: Pegawai,
  source: 'FIRESTORE' | 'SHEETS_FAILOVER' = 'FIRESTORE'
): string[] {
  return [
    sanitizeSheetCell(emp.pegawaiId),
    sanitizeSheetCell(emp.userId || ''),
    sanitizeSheetCell(emp.nama),
    sanitizeSheetCell(emp.nipNik),
    sanitizeSheetCell(emp.jabatan || ''),
    sanitizeSheetCell(emp.unit || ''),
    sanitizeSheetCell(emp.email || ''),
    sanitizeSheetCell(emp.telepon || ''),
    sanitizeSheetCell(emp.status),
    source
  ];
}

export function liburToRow(
  item: HariLibur,
  source: 'FIRESTORE' | 'SHEETS_FAILOVER' = 'FIRESTORE'
): string[] {
  return [
    sanitizeSheetCell(item.liburId),
    sanitizeSheetCell(item.tanggal),
    sanitizeSheetCell(item.keterangan),
    source
  ];
}

export function pengumumanToRow(
  item: Pengumuman,
  source: 'FIRESTORE' | 'SHEETS_FAILOVER' = 'FIRESTORE'
): string[] {
  return [
    sanitizeSheetCell(item.pengumumanId),
    sanitizeSheetCell(item.tanggal),
    sanitizeSheetCell(item.judul),
    sanitizeSheetCell(item.isi),
    sanitizeSheetCell(item.pembuat),
    sanitizeSheetCell(item.createdBy),
    source
  ];
}

export function auditLogToRow(log: AuditLog): string[] {
  const ts =
    typeof log.createdAt === 'string'
      ? log.createdAt
      : (log.createdAt as { seconds?: number } | undefined)?.seconds
        ? new Date(((log.createdAt as { seconds: number }).seconds) * 1000).toISOString()
        : '';
  return [
    sanitizeSheetCell(log.logId),
    sanitizeSheetCell(log.userId),
    sanitizeSheetCell(log.actorNama),
    sanitizeSheetCell(log.aksi),
    sanitizeSheetCell(log.detail),
    sanitizeSheetCell(ts)
  ];
}
