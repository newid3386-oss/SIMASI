import {
  Absensi,
  ApprovalDelegationConfig,
  AuditLog,
  HariLibur,
  KoreksiAbsen,
  Pegawai,
  Pengajuan,
  Pengumuman,
  QrGateConfig,
  SchoolBranding,
  SchoolConfig,
  StaffShiftOverride,
  UserProfile
} from '../../types';
import { DataRefreshScope } from '../../services/firestoreService';

export type AdminSubTab =
  | 'monitoring'
  | 'approval'
  | 'review'
  | 'rekap'
  | 'analitik'
  | 'pengumuman'
  | 'libur'
  | 'pegawai'
  | 'absensi'
  | 'audit'
  | 'whatsapp'
  | 'sheets'
  | 'config';

export type AdminTabGroupId = 'operasional' | 'laporan' | 'kepegawaian' | 'sistem';

export interface AdminTabGroup {
  id: AdminTabGroupId;
  label: string;
  tabs: AdminSubTab[];
}

export const ADMIN_TAB_GROUPS: AdminTabGroup[] = [
  {
    id: 'operasional',
    label: 'Operasional',
    tabs: ['monitoring', 'approval', 'review', 'absensi']
  },
  {
    id: 'laporan',
    label: 'Laporan',
    tabs: ['rekap', 'analitik']
  },
  {
    id: 'kepegawaian',
    label: 'Kepegawaian & Info',
    tabs: ['pegawai', 'pengumuman', 'libur', 'whatsapp']
  },
  {
    id: 'sistem',
    label: 'Sistem',
    tabs: ['audit', 'sheets', 'config']
  }
];

export function findGroupForTab(tab: AdminSubTab): AdminTabGroupId {
  return ADMIN_TAB_GROUPS.find(g => g.tabs.includes(tab))?.id || 'operasional';
}

export interface ZoomMediaState {
  src: string;
  title: string;
  subtitle?: string;
}

export interface AdminPanelProps {
  profile: UserProfile;
  config: SchoolConfig;
  absensi: Absensi[];
  pengajuan: Pengajuan[];
  koreksiAbsen?: KoreksiAbsen[];
  pegawai: Pegawai[];
  users: UserProfile[];
  libur: HariLibur[];
  pengumuman: Pengumuman[];
  auditLogs: AuditLog[];
  darkMode: boolean;
  initialSubTab?: AdminSubTab;
  loadedMonths?: string[];
  loadingMonth?: boolean;
  onLoadMonthAbsensi?: (month: string) => Promise<void>;
  onRefresh: (scopes?: DataRefreshScope[]) => Promise<void>;
  onAbsensiDeleted?: (absenId: string) => void;
  onAbsensiBulkDeleted?: (absenIds: string[]) => void;
  onConfigUpdated: (next: SchoolConfig) => void;
  branding?: SchoolBranding;
  onBrandingUpdated?: (next: SchoolBranding) => void;
  lockedMonths?: string[];
  onLockedMonthsUpdated?: (next: string[]) => void;
  qrGateConfig?: QrGateConfig;
  onQrGateUpdated?: (next: QrGateConfig) => void;
  staffShifts?: StaffShiftOverride[];
  onStaffShiftsUpdated?: (next: StaffShiftOverride[]) => void;
  approvalDelegation?: ApprovalDelegationConfig | null;
  onApprovalDelegationUpdated?: (next: ApprovalDelegationConfig | null) => void;
  isDelegatedApprover?: boolean;
  onQueueChanged?: () => void;
  onTokenConnected?: () => void;
  onToast: (text: string, type: 'success' | 'error' | 'info') => void;
}
