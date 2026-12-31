import * as XLSX from 'xlsx';
import { AccountStatus, BLUEPRINT_LIMITS, Pegawai } from '../types';
import { sanitizeText } from './attendance';

export interface ParsedPegawaiRow {
  rowNumber: number;
  nama: string;
  nipNik: string;
  jabatan: string;
  unit: string;
  email: string;
  telepon: string;
  status: AccountStatus;
  action: 'CREATE' | 'UPDATE' | 'INVALID';
  existingPegawaiId?: string;
  errors: string[];
}

export interface PegawaiImportParseResult {
  rows: ParsedPegawaiRow[];
  validCreateCount: number;
  validUpdateCount: number;
  invalidCount: number;
  headersFound: string[];
}

const HEADER_ALIASES: Record<'nama' | 'nipNik' | 'jabatan' | 'unit' | 'email' | 'telepon' | 'status', string[]> = {
  nama: ['nama', 'nama lengkap', 'nama pegawai', 'name', 'full name', 'pegawai'],
  nipNik: ['nip', 'nik', 'nip/nik', 'nip / nik', 'nipnik', 'nomor induk', 'no induk', 'id pegawai'],
  jabatan: ['jabatan', 'posisi', 'role', 'position', 'tugas'],
  unit: ['unit', 'unit kerja', 'bagian', 'divisi', 'kelompok', 'department'],
  email: ['email', 'e-mail', 'surel', 'mail'],
  telepon: ['telepon', 'no telepon', 'no. telepon', 'hp', 'no hp', 'no. hp', 'wa', 'whatsapp', 'no wa', 'phone'],
  status: ['status', 'status aktif', 'keaktifan', 'aktif']
};

function normalizeHeader(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function normalizeNipNik(value: unknown): string {
  return String(value ?? '')
    .replace(/\.0+$/, '')
    .replace(/[^a-zA-Z0-9._-]/g, '')
    .slice(0, BLUEPRINT_LIMITS.NIP_MAX);
}

export function normalizePegawaiStatus(value: unknown): AccountStatus {
  const s = String(value ?? '').trim().toUpperCase();
  if (
    s === 'NONAKTIF' ||
    s === 'NON AKTIF' ||
    s === 'NON-AKTIF' ||
    s === 'TIDAK AKTIF' ||
    s === 'INACTIVE' ||
    s === 'PENSIUN' ||
    s === 'MUTASI' ||
    s === '0'
  ) {
    return 'NONAKTIF';
  }
  return 'AKTIF';
}

function findColumnIndex(normalizedHeaders: string[], aliases: string[]): number {
  for (const alias of aliases) {
    const exact = normalizedHeaders.indexOf(alias);
    if (exact >= 0) return exact;
  }
  for (const alias of aliases) {
    const partial = normalizedHeaders.findIndex(h => h.includes(alias));
    if (partial >= 0) return partial;
  }
  return -1;
}

export function parsePegawaiSpreadsheet(
  data: ArrayBuffer | Uint8Array | string,
  existingPegawai: Pick<Pegawai, 'pegawaiId' | 'nipNik'>[] = [],
  inputType: 'array' | 'string' = 'array'
): PegawaiImportParseResult {
  const wb = XLSX.read(data, { type: inputType, raw: inputType === 'string' });
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) {
    return { rows: [], validCreateCount: 0, validUpdateCount: 0, invalidCount: 0, headersFound: [] };
  }
  const sheet = wb.Sheets[firstSheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    raw: inputType === 'string'
  });

  // Find the first non-empty row that contains header-like labels
  let headerRowIdx = 0;
  for (let i = 0; i < Math.min(matrix.length, 10); i++) {
    const row = (matrix[i] || []).map(normalizeHeader);
    if (row.some(cell => HEADER_ALIASES.nama.includes(cell) || HEADER_ALIASES.nipNik.includes(cell))) {
      headerRowIdx = i;
      break;
    }
  }

  const rawHeaders = (matrix[headerRowIdx] || []).map(c => String(c ?? '').trim());
  const normalizedHeaders = rawHeaders.map(normalizeHeader);

  const colMap = {
    nama: findColumnIndex(normalizedHeaders, HEADER_ALIASES.nama),
    nipNik: findColumnIndex(normalizedHeaders, HEADER_ALIASES.nipNik),
    jabatan: findColumnIndex(normalizedHeaders, HEADER_ALIASES.jabatan),
    unit: findColumnIndex(normalizedHeaders, HEADER_ALIASES.unit),
    email: findColumnIndex(normalizedHeaders, HEADER_ALIASES.email),
    telepon: findColumnIndex(normalizedHeaders, HEADER_ALIASES.telepon),
    status: findColumnIndex(normalizedHeaders, HEADER_ALIASES.status)
  };

  const existingByNip = new Map<string, string>();
  for (const p of existingPegawai) {
    const key = normalizeNipNik(p.nipNik).toLowerCase();
    if (key) existingByNip.set(key, p.pegawaiId);
  }

  const seenNipsInFile = new Set<string>();
  const rows: ParsedPegawaiRow[] = [];

  for (let i = headerRowIdx + 1; i < matrix.length; i++) {
    const rawRow = matrix[i] || [];
    const hasAnyValue = rawRow.some(cell => String(cell ?? '').trim() !== '');
    if (!hasAnyValue) continue;

    const getCell = (idx: number) => (idx >= 0 ? rawRow[idx] : '');
    const nama = sanitizeText(String(getCell(colMap.nama) ?? ''), BLUEPRINT_LIMITS.NAMA_MAX);
    const nipNik = normalizeNipNik(getCell(colMap.nipNik));
    const jabatan = sanitizeText(String(getCell(colMap.jabatan) ?? ''), BLUEPRINT_LIMITS.JABATAN_MAX);
    const rawUnit = sanitizeText(String(getCell(colMap.unit) ?? ''), BLUEPRINT_LIMITS.UNIT_MAX);
    const unit = rawUnit || 'Dewan Guru';
    const email = sanitizeText(String(getCell(colMap.email) ?? ''), BLUEPRINT_LIMITS.EMAIL_MAX);
    const telepon = sanitizeText(String(getCell(colMap.telepon) ?? ''), BLUEPRINT_LIMITS.TELEPON_MAX);
    const status = normalizePegawaiStatus(getCell(colMap.status));

    const errors: string[] = [];
    if (nama.length < 2) errors.push('Nama wajib diisi (min 2 karakter)');
    if (nipNik.length < 3) errors.push('NIP/NIK wajib diisi (min 3 karakter)');
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.push('Format email tidak valid');
    }

    const nipKey = nipNik.toLowerCase();
    if (nipKey && seenNipsInFile.has(nipKey)) {
      errors.push(`NIP/NIK duplikat di dalam file (${nipNik})`);
    } else if (nipKey) {
      seenNipsInFile.add(nipKey);
    }

    const existingPegawaiId = nipKey ? existingByNip.get(nipKey) : undefined;
    const action: ParsedPegawaiRow['action'] =
      errors.length > 0 ? 'INVALID' : existingPegawaiId ? 'UPDATE' : 'CREATE';

    rows.push({
      rowNumber: i + 1,
      nama,
      nipNik,
      jabatan,
      unit,
      email,
      telepon,
      status,
      action,
      existingPegawaiId,
      errors
    });
  }

  return {
    rows,
    validCreateCount: rows.filter(r => r.action === 'CREATE').length,
    validUpdateCount: rows.filter(r => r.action === 'UPDATE').length,
    invalidCount: rows.filter(r => r.action === 'INVALID').length,
    headersFound: rawHeaders.filter(Boolean)
  };
}

export function buildPegawaiTemplateBytes(): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  const rows = [
    ['Nama Lengkap', 'NIP/NIK', 'Jabatan', 'Unit Kerja', 'Email', 'Telepon', 'Status'],
    [
      'Siti Rahmawati, S.Pd',
      '198504202010012002',
      'Guru Kelas 1A',
      'Dewan Guru',
      'siti@sdntangerang6.sch.id',
      '081234567890',
      'AKTIF'
    ],
    [
      'Ahmad Fauzi',
      '199203122019031005',
      'Staf Administrasi',
      'Tata Usaha',
      'ahmad@sdntangerang6.sch.id',
      '081298765432',
      'AKTIF'
    ]
  ];
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [
    { wch: 28 },
    { wch: 22 },
    { wch: 22 },
    { wch: 16 },
    { wch: 28 },
    { wch: 16 },
    { wch: 12 }
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Template Pegawai');
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

export function downloadPegawaiTemplateExcel(): void {
  const bytes = buildPegawaiTemplateBytes();
  const blob = new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'template_impor_pegawai.xlsx';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export interface SelfieWatermarkMeta {
  schoolName: string;
  userName: string;
  jenis: 'MASUK' | 'PULANG';
  tanggal: string;
  waktuLokal: string;
  timezone: string;
  lat?: number | null;
  lng?: number | null;
  distanceM?: number | null;
  inArea?: boolean | null;
}

export function formatSelfieWatermarkLines(meta: SelfieWatermarkMeta): string[] {
  const header = `${meta.jenis} • ${meta.tanggal} ${meta.waktuLokal} (${meta.timezone})`;
  const identity = `${meta.userName} • ${meta.schoolName}`;
  const location =
    typeof meta.lat === 'number' && typeof meta.lng === 'number'
      ? `GPS ${meta.lat.toFixed(5)}, ${meta.lng.toFixed(5)}${
          typeof meta.distanceM === 'number'
            ? ` • ${meta.distanceM} m (${meta.inArea ? 'Dalam Area' : 'Luar Area'})`
            : ''
        }`
      : 'Lokasi GPS belum diambil';
  return [header, identity, location];
}
