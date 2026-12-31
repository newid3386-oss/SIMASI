export type UserRole =
  | 'SUPERADMIN'
  | 'ADMIN'
  | 'KEPALA_SEKOLAH'
  | 'WAKIL_KEPALA_SEKOLAH'
  | 'PEGAWAI';

export type AccountStatus = 'AKTIF' | 'NONAKTIF';
export type AttendanceType = 'MASUK' | 'PULANG';
export type AttendanceStatus = 'TEPAT_WAKTU' | 'TERLAMBAT' | 'PULANG';
export type LocationStatus = 'DALAM_AREA' | 'LUAR_AREA';
export type RequestType = 'IZIN' | 'SAKIT' | 'CUTI' | 'TUGAS_LUAR';
export type RequestStatus = 'MENUNGGU' | 'DISETUJUI' | 'DITOLAK';

export type DayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export interface DaySchedule {
  aktif: boolean;
  jamMasuk: string;
  jamPulang: string;
  toleransiMenit: number;
}

export type DailyScheduleMap = Record<DayKey, DaySchedule>;

export interface ScheduleOverride {
  id: string;
  label: string;
  startDate: string;
  endDate: string;
  jamMasuk: string;
  jamPulang: string;
  toleransiMenit: number;
}

export interface SchoolConfig {
  schoolName: string;
  schoolAddress: string;
  schoolNpsn?: string;
  schoolCity?: string;
  kepsekNip?: string;
  schoolLat: number;
  schoolLng: number;
  schoolRadiusM: number;
  maxGpsAccuracyM: number;
  jamMasuk: string;
  jamPulang: string;
  toleransiMenit: number;
  allowOutsideGeofence: boolean;
  requireLiveCameraOnly?: boolean;
  timezone: string;
  kuotaCutiTahunan: number;
  dailySchedule?: DailyScheduleMap;
  scheduleOverrides?: ScheduleOverride[];
  sheetsSpreadsheetId?: string;
  sheetsAutoBackup?: boolean;
  sheetsLastSyncAt?: string;
  updatedBy: string;
  updatedAt?: unknown;
}

export interface SchoolBranding {
  schoolLogoData: string;
  schoolStampData: string;
  updatedBy: string;
  updatedAt?: unknown;
}

export interface PeriodLocks {
  lockedMonths: string[];
  updatedBy: string;
  updatedAt?: unknown;
}

export interface QrGateConfig {
  enabled: boolean;
  secretCode: string;
  updatedBy: string;
  updatedAt?: unknown;
}

export interface StaffShiftOverride {
  id: string;
  pegawaiId: string;
  userId: string;
  nama: string;
  label: string;
  jamMasuk: string;
  jamPulang: string;
  toleransiMenit: number;
  startDate: string;
  endDate: string;
  days: DayKey[];
  active: boolean;
}

export interface StaffShiftConfig {
  shifts: StaffShiftOverride[];
  updatedBy: string;
  updatedAt?: unknown;
}

export interface ApprovalDelegationConfig {
  enabled: boolean;
  delegateUid: string;
  delegateNama: string;
  delegateRole: UserRole;
  delegatorNama: string;
  startDate: string;
  endDate: string;
  reason: string;
  validFrom?: unknown;
  validUntil?: unknown;
  updatedBy: string;
  updatedAt?: unknown;
}

export interface UserProfile {
  uid: string;
  nama: string;
  role: UserRole;
  jabatan: string;
  unit: string;
  status: AccountStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserPrivateInfo {
  uid: string;
  email: string;
  nipNik: string;
  telepon: string;
  seenDecisionKeys?: string[];
  seenCorrectionKeys?: string[];
  updatedAt?: unknown;
}

export interface Pegawai {
  pegawaiId: string;
  userId: string;
  nama: string;
  nipNik: string;
  jabatan: string;
  unit: string;
  email: string;
  telepon: string;
  status: AccountStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AttendanceReviewStatus = 'TERVERIFIKASI' | 'DITANDAI';

export interface Absensi {
  absenId: string;
  tanggal: string;
  bulan: string;
  userId: string;
  nama: string;
  unit: string;
  jabatan: string;
  jenis: AttendanceType;
  waktuIso: string;
  waktuLokal: string;
  statusKehadiran: AttendanceStatus;
  terlambatMenit: number;
  lat: number;
  lng: number;
  akurasiM: number;
  jarakM: number;
  statusLokasi: LocationStatus;
  fotoData: string;
  ttdData: string;
  catatan: string;
  device: string;
  reviewStatus?: AttendanceReviewStatus;
  reviewNote?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  createdAt?: unknown;
}

export interface Pengajuan {
  pengajuanId: string;
  userId: string;
  nama: string;
  unit: string;
  jenis: RequestType;
  tanggalMulai: string;
  tanggalSelesai: string;
  bulan: string;
  alasan: string;
  status: RequestStatus;
  catatanAdmin: string;
  diprosesOleh: string;
  fileName: string;
  fileData: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface KoreksiAbsen {
  koreksiId: string;
  userId: string;
  nama: string;
  unit: string;
  jabatan: string;
  tanggal: string;
  bulan: string;
  jenis: AttendanceType;
  waktuLokal: string;
  alasan: string;
  status: RequestStatus;
  catatanAdmin: string;
  diprosesOleh: string;
  fileName: string;
  fileData: string;
  absenId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface HariLibur {
  liburId: string;
  tanggal: string;
  keterangan: string;
  createdAt?: unknown;
}

export type AnnouncementPriority = 'BIASA' | 'PENTING' | 'MENDESAK';

export interface Pengumuman {
  pengumumanId: string;
  judul: string;
  isi: string;
  tanggal: string;
  pembuat: string;
  createdBy: string;
  pinned?: boolean;
  prioritas?: AnnouncementPriority;
  readBy?: string[];
  createdAt?: unknown;
}

export interface AuditLog {
  logId: string;
  userId: string;
  actorNama: string;
  aksi: string;
  detail: string;
  createdAt?: unknown;
}

export type DisciplinePredicate = 'Sangat Baik' | 'Baik' | 'Cukup' | 'Perlu Pembinaan';

export type RekapPeriodType = 'BULANAN' | 'SEMESTER_GENAP' | 'SEMESTER_GANJIL' | 'TAHUNAN';

export interface RekapRow {
  pegawaiId: string;
  nama: string;
  nipNik: string;
  jabatan: string;
  unit: string;
  totalHadir: number;
  tepatWaktu: number;
  terlambat: number;
  totalTerlambatMenit: number;
  totalIzin: number;
  totalAlpa: number;
  hariKerja: number;
  persentase: number;
  totalKerjaMenit?: number;
  rataRataKerjaMenit?: number;
  pulangCepatCount?: number;
  totalPulangCepatMenit?: number;
  skorDisiplin?: number;
  predikatDisiplin?: DisciplinePredicate;
}

export type TodayMonitoringStatus =
  | 'HADIR_TEPAT'
  | 'TERLAMBAT'
  | 'IZIN'
  | 'BELUM_ABSEN';

export interface TodayMonitoringRow {
  pegawaiId: string;
  userId: string;
  nama: string;
  nipNik: string;
  jabatan: string;
  unit: string;
  telepon: string;
  status: TodayMonitoringStatus;
  masukWaktu?: string;
  pulangWaktu?: string;
  terlambatMenit: number;
  jarakM?: number;
  statusLokasiMasuk?: LocationStatus;
  statusLokasiPulang?: LocationStatus;
  sudahPulang?: boolean;
  belumPulang?: boolean;
  luarRadius?: boolean;
  kerjaMenit?: number;
  leaveJenis?: RequestType;
  leaveAlasan?: string;
}

export interface TodayMonitoringSummary {
  total: number;
  hadirTepat: number;
  terlambat: number;
  izin: number;
  belumAbsen: number;
}

export interface TodayMonitoringExtendedSummary extends TodayMonitoringSummary {
  belumPulang: number;
  sudahPulang: number;
  luarRadius: number;
}

export interface LeaveQuotaSummary {
  year: string;
  kuotaTahunan: number;
  cutiTerpakaiHari: number;
  cutiMenungguHari: number;
  sisaCutiHari: number;
  izinSakitLainCount: number;
}

export interface EarlyCheckoutEvaluation {
  isEarly: boolean;
  pulangCepatMenit: number;
  jamPulang: string;
  waktuLokal: string;
}

export interface DailyTrendPoint {
  tanggal: string;
  label: string;
  tepatWaktu: number;
  terlambat: number;
  totalMasuk: number;
  pulang: number;
  izin: number;
}

export interface AnnualTrendPoint {
  periode: string;
  label: string;
  tepatWaktu: number;
  terlambat: number;
  totalHadir: number;
  izin: number;
  tingkatKetepatan: number;
}

export interface UnitStat {
  unit: string;
  total: number;
  hadir: number;
  tepatWaktu: number;
  terlambat: number;
  rate: number;
}

export type PersonalDayStatus =
  | 'TEPAT_WAKTU'
  | 'TERLAMBAT'
  | 'IZIN'
  | 'LIBUR'
  | 'OFF'
  | 'ALPA'
  | 'BELUM';

export interface PersonalCalendarDay {
  tanggal: string;
  dayNumber: number;
  dayKey: DayKey;
  status: PersonalDayStatus;
  holidayLabel?: string;
  masuk?: Absensi | null;
  pulang?: Absensi | null;
  leave?: Pengajuan | null;
  workMinutes?: number;
}

export interface PersonalCalendarMonth {
  month: string;
  days: PersonalCalendarDay[];
  leadingEmptySlots: number;
  summary: {
    workingDays: number;
    hadir: number;
    tepatWaktu: number;
    terlambat: number;
    totalTerlambatMenit: number;
    izin: number;
    libur: number;
    alpa: number;
    persentase: number;
    totalKerjaMenit?: number;
    rataRataKerjaMenit?: number;
  };
}

export const BLUEPRINT_LIMITS = {
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  DATE_PATTERN: /^\d{4}-\d{2}-\d{2}$/,
  MONTH_PATTERN: /^\d{4}-\d{2}$/,
  TIME_PATTERN: /^([01]\d|2[0-3]):[0-5]\d$/,
  SCHOOL_NAME_MAX: 120,
  SCHOOL_ADDRESS_MAX: 240,
  SCHOOL_NPSN_MAX: 32,
  SCHOOL_CITY_MAX: 80,
  NAMA_MAX: 120,
  NIP_MAX: 40,
  JABATAN_MAX: 120,
  UNIT_MAX: 80,
  EMAIL_MAX: 160,
  TELEPON_MAX: 30,
  ALASAN_MIN: 5,
  ALASAN_MAX: 600,
  CATATAN_MAX: 400,
  DEVICE_MAX: 300,
  FOTO_MAX: 200000,
  TTD_MAX: 120000,
  FILE_MAX: 250000,
  BRANDING_IMAGE_MAX: 100000,
  FILE_NAME_MAX: 160,
  JUDUL_MAX: 160,
  ISI_MAX: 1200,
  KETERANGAN_MAX: 160,
  DETAIL_MAX: 500
} as const;

export const DAY_KEYS: readonly DayKey[] = [
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat',
  'sun'
] as const;

export const DAY_LABELS: Record<DayKey, string> = {
  mon: 'Senin',
  tue: 'Selasa',
  wed: 'Rabu',
  thu: 'Kamis',
  fri: 'Jumat',
  sat: 'Sabtu',
  sun: 'Minggu'
};

export const DEFAULT_DAILY_SCHEDULE: DailyScheduleMap = {
  mon: { aktif: true, jamMasuk: '07:00', jamPulang: '14:00', toleransiMenit: 15 },
  tue: { aktif: true, jamMasuk: '07:00', jamPulang: '14:00', toleransiMenit: 15 },
  wed: { aktif: true, jamMasuk: '07:00', jamPulang: '14:00', toleransiMenit: 15 },
  thu: { aktif: true, jamMasuk: '07:00', jamPulang: '14:00', toleransiMenit: 15 },
  fri: { aktif: true, jamMasuk: '07:00', jamPulang: '11:30', toleransiMenit: 15 },
  sat: { aktif: false, jamMasuk: '07:00', jamPulang: '12:00', toleransiMenit: 15 },
  sun: { aktif: false, jamMasuk: '07:00', jamPulang: '12:00', toleransiMenit: 15 }
};

export const DEFAULT_SCHOOL_CONFIG: SchoolConfig = {
  schoolName: 'SD Negeri Tangerang 6',
  schoolAddress: 'Jl. Perintis Kemerdekaan No. 6, Babakan, Kec. Tangerang, Kota Tangerang, Banten',
  schoolNpsn: '',
  schoolCity: 'Tangerang',
  kepsekNip: '',
  schoolLat: -6.1783,
  schoolLng: 106.6318,
  schoolRadiusM: 200,
  maxGpsAccuracyM: 100,
  jamMasuk: '07:00',
  jamPulang: '14:00',
  toleransiMenit: 15,
  allowOutsideGeofence: false,
  timezone: 'Asia/Jakarta',
  kuotaCutiTahunan: 12,
  dailySchedule: DEFAULT_DAILY_SCHEDULE,
  updatedBy: 'system'
};

export const DEFAULT_SCHOOL_BRANDING: SchoolBranding = {
  schoolLogoData: '',
  schoolStampData: '',
  updatedBy: 'system'
};

export const BOOTSTRAPPED_ADMIN_EMAIL = 'newid3386@gmail.com';
export const BOOTSTRAPPED_ADMIN_EMAILS = [
  'newid3386@gmail.com'
] as const;

export function isBootstrappedAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return (BOOTSTRAPPED_ADMIN_EMAILS as readonly string[]).includes(normalized);
}
