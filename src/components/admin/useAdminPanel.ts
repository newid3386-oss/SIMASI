import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Award,
  BarChart3,
  Calendar,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Database,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  LogOut,
  MapPin,
  Megaphone,
  MessageSquare,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Printer,
  Search,
  Settings,
  Square,
  Trash2,
  UserCheck,
  UserX,
  Users,
  X,
  ZoomIn
} from 'lucide-react';
import {
  Absensi,
  AnnouncementPriority,
  ApprovalDelegationConfig,
  AuditLog,
  DAY_KEYS,
  DAY_LABELS,
  DailyScheduleMap,
  DEFAULT_DAILY_SCHEDULE,
  DEFAULT_SCHOOL_BRANDING,
  DayKey,
  HariLibur,
  KoreksiAbsen,
  Pegawai,
  Pengajuan,
  Pengumuman,
  QrGateConfig,
  RekapPeriodType,
  ScheduleOverride,
  SchoolBranding,
  SchoolConfig,
  StaffShiftOverride,
  UserProfile,
  UserRole
} from '../../types';
import {
  buildAnnualTrends,
  buildDailyTrends,
  buildDisciplineCoachingWhatsAppMessage,
  buildEmployeeDisciplineRanking,
  buildLatePatternAlerts,
  buildMonthlyRekap,
  buildPeriodRekap,
  buildPersonalCalendarMonth,
  buildPersonalCheckoutReminderWhatsAppMessage,
  buildPersonalReminderWhatsAppMessage,
  buildTodayCheckoutReminderWhatsAppMessage,
  buildTodayMonitoring,
  LatePatternAlert,
  buildTodayReminderWhatsAppMessage,
  buildUnitStats,
  computeCorrectionAttendanceEval,
  computeLeaveQuotaSummary,
  countWorkingDaysInRange,
  DisciplineSortMode,
  filterAbsensiLogs,
  filterMonitoringRows,
  formatAuditTimestamp,
  formatRoleLabel,
  formatWorkDuration,
  getAnnouncementReadStats,
  getEffectiveDaySchedule,
  getLocalDateAndTime,
  getPeriodMonths,
  isAdminRole,
  isManagementRole,
  isSuperAdminRole,
  MonitoringConditionFilter,
  normalizeDailySchedule,
  paginateList,
  summarizeMonitoringExtended
} from '../../utils/attendance';
import { buildMonthlyInsightsReport } from '../../utils/attendanceInsights';
import { resolveEffectiveStaffSchedule } from '../../utils/staffSchedule';
import {
  AVAILABLE_HOLIDAY_PRESET_YEARS,
  getMissingPresetHolidays
} from '../../utils/holidays';
import {
  addHariLibur,
  addPengumuman,
  bulkAddHariLibur,
  bulkProcessCorrectionRequests,
  bulkProcessLeaveRequests,
  createManualAttendanceCorrection,
  deleteAbsensiRecord,
  deleteArchivedAbsensiBatch,
  deletePengumuman,
  processCorrectionRequest,
  processLeaveRequest,
  removeHariLibur,
  saveApprovalDelegation,
  savePegawai,
  savePeriodLocks,
  saveSchoolBranding,
  saveSchoolConfig,
  saveStaffShifts,
  togglePegawaiStatus,
  togglePengumumanPin,
  updatePengumuman,
  updateUserAccountStatus,
  updateUserRole
} from '../../services/firestoreService';
import {
  extractActionErrorMessage,
  isDelegationActiveOnDate,
  isMonthLocked,
  toggleLockedMonth,
  validateAnnouncementForm,
  validateApprovalDelegationForm,
  validateEmployeeForm,
  validateHolidayForm,
  validateQuickCorrectionForm,
  validateStaffShiftForm
} from '../../utils/opsTools';
import {
  formatFirestoreActionError,
  validateSchoolConfigFormInput
} from '../../utils/schoolConfigPayload';
import { compressBrandingImageFile } from '../../utils/branding';
import { buildArchiveExportPayload, computeArchiveSummary } from '../../utils/mediaArchive';
import { AdminPanelProps, AdminSubTab } from './adminTypes';

const DELEGATE_ALLOWED_TABS: readonly AdminSubTab[] = ['monitoring', 'approval', 'review'];

export function useAdminPanel(props: AdminPanelProps) {
  const {
    profile,
    config,
    absensi,
    pengajuan,
    koreksiAbsen = [],
    pegawai,
    users,
    libur,
    pengumuman,
    auditLogs,
    darkMode,
    initialSubTab,
    loadedMonths = [],
    loadingMonth = false,
    onLoadMonthAbsensi,
    onRefresh,
    onAbsensiDeleted,
    onAbsensiBulkDeleted,
    onConfigUpdated,
    branding = DEFAULT_SCHOOL_BRANDING,
    onBrandingUpdated,
    lockedMonths = [],
    onLockedMonthsUpdated,
    qrGateConfig = { enabled: false, secretCode: '', updatedBy: 'system' },
    onQrGateUpdated,
    staffShifts = [],
    onStaffShiftsUpdated,
    approvalDelegation = null,
    onApprovalDelegationUpdated,
    isDelegatedApprover = false,
    onQueueChanged,
    onTokenConnected,
    onToast
  } = props;

  const isLimitedDelegate = !isManagementRole(profile.role) && isDelegatedApprover;
  const [subTab, setSubTab] = useState<AdminSubTab>(() => {
    if (initialSubTab && (!isLimitedDelegate || DELEGATE_ALLOWED_TABS.includes(initialSubTab))) {
      return initialSubTab;
    }
    return isLimitedDelegate ? 'approval' : 'monitoring';
  });

  useEffect(() => {
    if (initialSubTab) {
      if (!isLimitedDelegate || DELEGATE_ALLOWED_TABS.includes(initialSubTab)) {
        setSubTab(initialSubTab);
      } else {
        setSubTab('approval');
      }
    }
  }, [initialSubTab, isLimitedDelegate]);

  useEffect(() => {
    if (isLimitedDelegate && !DELEGATE_ALLOWED_TABS.includes(subTab)) {
      setSubTab('approval');
    }
  }, [isLimitedDelegate, subTab]);

  const todayInfo = getLocalDateAndTime(new Date(), config.timezone);
  const todaySchedule = useMemo(
    () =>
      resolveEffectiveStaffSchedule({
        config,
        staffShifts,
        userId: profile.uid,
        nama: profile.nama,
        date: new Date()
      }),
    [config, staffShifts, profile.uid, profile.nama]
  );
  const [selectedMonth, setSelectedMonth] = useState(todayInfo.bulan);
  const [rekapPeriodMode, setRekapPeriodMode] = useState<RekapPeriodType>('BULANAN');
  const [rekapYear, setRekapYear] = useState(() => todayInfo.bulan.slice(0, 4));
  const [loadingPeriodBatch, setLoadingPeriodBatch] = useState(false);
  const [selectedAbsen, setSelectedAbsen] = useState<Absensi | null>(null);
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});

  // Monitoring & report filters
  const [monSearch, setMonSearch] = useState('');
  const [monUnit, setMonUnit] = useState('ALL');
  const [monStatus, setMonStatus] = useState('ALL');
  const [monCondition, setMonCondition] = useState<MonitoringConditionFilter>('ALL');

  const [rekapSearch, setRekapSearch] = useState('');
  const [rekapUnit, setRekapUnit] = useState('ALL');
  const [rekapCondition, setRekapCondition] = useState<'ALL' | 'LATE' | 'ALPA'>('ALL');

  const [logSearch, setLogSearch] = useState('');
  const [logDateFrom, setLogDateFrom] = useState('');
  const [logDateTo, setLogDateTo] = useState('');
  const [logJenis, setLogJenis] = useState('ALL');
  const [logStatus, setLogStatus] = useState('ALL');
  const [logLokasi, setLogLokasi] = useState('ALL');
  const [logPage, setLogPage] = useState(1);
  const [pendingDeleteAbsen, setPendingDeleteAbsen] = useState<Absensi | null>(null);
  const [deletingAbsen, setDeletingAbsen] = useState(false);

  const [approvalMode, setApprovalMode] = useState<'leave' | 'correction'>('leave');
  const [approvalStatusFilter, setApprovalStatusFilter] = useState<
    'MENUNGGU' | 'DISETUJUI' | 'DITOLAK' | 'ALL'
  >('MENUNGGU');
  const [approvalSearch, setApprovalSearch] = useState('');
  const [leaveBusyId, setLeaveBusyId] = useState<string | null>(null);
  const [approvalError, setApprovalError] = useState('');
  const [selectedLeaveIds, setSelectedLeaveIds] = useState<string[]>([]);
  const [bulkLeaveNote, setBulkLeaveNote] = useState('');
  const [bulkLeaveConfirm, setBulkLeaveConfirm] = useState<'DISETUJUI' | 'DITOLAK' | null>(null);
  const [bulkLeaveBusy, setBulkLeaveBusy] = useState(false);

  const [korStatusFilter, setKorStatusFilter] = useState<
    'MENUNGGU' | 'DISETUJUI' | 'DITOLAK' | 'ALL'
  >('MENUNGGU');
  const [korSearch, setKorSearch] = useState('');
  const [korNotes, setKorNotes] = useState<Record<string, string>>({});
  const [korBusyId, setKorBusyId] = useState<string | null>(null);
  const [selectedKorIds, setSelectedKorIds] = useState<string[]>([]);
  const [bulkKorNote, setBulkKorNote] = useState('');
  const [bulkKorConfirm, setBulkKorConfirm] = useState<'DISETUJUI' | 'DITOLAK' | null>(null);
  const [bulkKorBusy, setBulkKorBusy] = useState(false);
  const [capturingSchoolGps, setCapturingSchoolGps] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [configFormError, setConfigFormError] = useState('');
  const [savingLibur, setSavingLibur] = useState(false);
  const [deletingLiburId, setDeletingLiburId] = useState<string | null>(null);
  const [liburFormError, setLiburFormError] = useState('');
  const [logoDraft, setLogoDraft] = useState(branding.schoolLogoData || '');
  const [stampDraft, setStampDraft] = useState(branding.schoolStampData || '');
  const [savingBranding, setSavingBranding] = useState(false);
  const [archiveRetentionDays, setArchiveRetentionDays] = useState(180);
  const [archiveExportedCutoff, setArchiveExportedCutoff] = useState('');
  const [confirmArchiveDelete, setConfirmArchiveDelete] = useState(false);
  const [deletingArchive, setDeletingArchive] = useState(false);
  const [savingPeriodLock, setSavingPeriodLock] = useState(false);
  const [confirmUnlockPeriod, setConfirmUnlockPeriod] = useState(false);
  const [exportingCardId, setExportingCardId] = useState<string | null>(null);
  const [exportingBulkCards, setExportingBulkCards] = useState(false);

  const [shiftForm, setShiftForm] = useState({
    id: '',
    pegawaiId: '',
    label: '',
    startDate: todayInfo.tanggal,
    endDate: todayInfo.tanggal,
    jamMasuk: '06:30',
    jamPulang: '13:30',
    toleransiMenit: '15',
    days: ['mon', 'tue', 'wed', 'thu', 'fri'] as DayKey[],
    active: true
  });
  const [savingShifts, setSavingShifts] = useState(false);
  const [shiftFormError, setShiftFormError] = useState('');

  const [delegationForm, setDelegationForm] = useState({
    delegateUid: approvalDelegation?.delegateUid || '',
    startDate: approvalDelegation?.startDate || todayInfo.tanggal,
    endDate: approvalDelegation?.endDate || todayInfo.tanggal,
    reason: approvalDelegation?.reason || ''
  });
  const [savingDelegation, setSavingDelegation] = useState(false);
  const [delegationFormError, setDelegationFormError] = useState('');

  useEffect(() => {
    setDelegationForm({
      delegateUid: approvalDelegation?.delegateUid || '',
      startDate: approvalDelegation?.startDate || todayInfo.tanggal,
      endDate: approvalDelegation?.endDate || todayInfo.tanggal,
      reason: approvalDelegation?.reason || ''
    });
  }, [approvalDelegation, todayInfo.tanggal]);

  useEffect(() => {
    setLogoDraft(branding.schoolLogoData || '');
    setStampDraft(branding.schoolStampData || '');
  }, [branding.schoolLogoData, branding.schoolStampData]);

  const [auditSearch, setAuditSearch] = useState('');
  const [auditActionFilter, setAuditActionFilter] = useState('ALL');
  const [copiedReminderId, setCopiedReminderId] = useState<string | null>(null);
  const [quickCorrectTarget, setQuickCorrectTarget] = useState<{
    pegawaiId: string;
    nama: string;
    unit: string;
    jabatan: string;
    jenis: 'MASUK' | 'PULANG';
  } | null>(null);
  const [quickCorrectWaktu, setQuickCorrectWaktu] = useState(todaySchedule.jamMasuk || '07:00');
  const [quickCorrectAlasan, setQuickCorrectAlasan] = useState(
    'Koreksi hadir langsung dari Monitoring Hari Ini'
  );
  const [quickCorrectSaving, setQuickCorrectSaving] = useState(false);
  const [quickCorrectError, setQuickCorrectError] = useState('');
  const [disciplineUnit, setDisciplineUnit] = useState('ALL');
  const [disciplineSort, setDisciplineSort] = useState<DisciplineSortMode>('TOP_DISCIPLINE');
  const [zoomMedia, setZoomMedia] = useState<{
    title: string;
    src: string;
    subtitle?: string;
  } | null>(null);

  useEffect(() => {
    setLogPage(1);
  }, [logSearch, logDateFrom, logDateTo, logJenis, logStatus, logLokasi]);

  useEffect(() => {
    if (!zoomMedia) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setZoomMedia(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [zoomMedia]);

  const [showManualForm, setShowManualForm] = useState(false);
  const [manualSaving, setManualSaving] = useState(false);
  const [manualFormError, setManualFormError] = useState('');
  const [manualForm, setManualForm] = useState({
    pegawaiId: '',
    tanggal: todayInfo.tanggal,
    waktuLokal: todaySchedule.jamMasuk || '07:00',
    jenis: 'MASUK' as 'MASUK' | 'PULANG',
    alasan: ''
  });

  // Forms
  const [empForm, setEmpForm] = useState({
    pegawaiId: '',
    userId: '',
    nama: '',
    nipNik: '',
    jabatan: '',
    unit: 'Dewan Guru',
    email: '',
    telepon: '',
    status: 'AKTIF' as 'AKTIF' | 'NONAKTIF'
  });
  const [empSearch, setEmpSearch] = useState('');
  const [empUnitFilter, setEmpUnitFilter] = useState('ALL');
  const [empStatusFilter, setEmpStatusFilter] = useState<'ALL' | 'AKTIF' | 'NONAKTIF'>('ALL');
  const [showImportPanel, setShowImportPanel] = useState(false);
  const [togglingPegawaiId, setTogglingPegawaiId] = useState<string | null>(null);
  const [savingEmp, setSavingEmp] = useState(false);
  const [empFormError, setEmpFormError] = useState('');

  const [liburForm, setLiburForm] = useState({ tanggal: '', keterangan: '' });
  const [presetYear, setPresetYear] = useState<number>(AVAILABLE_HOLIDAY_PRESET_YEARS[0] || 2026);
  const [showPresetConfirm, setShowPresetConfirm] = useState(false);
  const [importingPreset, setImportingPreset] = useState(false);

  const [annForm, setAnnForm] = useState<{
    judul: string;
    isi: string;
    prioritas: AnnouncementPriority;
    pinned: boolean;
  }>({ judul: '', isi: '', prioritas: 'BIASA', pinned: false });
  const [savingAnn, setSavingAnn] = useState(false);
  const [annFormError, setAnnFormError] = useState('');
  const [annEditError, setAnnEditError] = useState('');
  const [editingAnn, setEditingAnn] = useState<{
    pengumumanId: string;
    judul: string;
    isi: string;
    tanggal: string;
    prioritas: AnnouncementPriority;
    pinned: boolean;
  } | null>(null);
  const [confirmDeleteAnnId, setConfirmDeleteAnnId] = useState<string | null>(null);
  const [annBusyId, setAnnBusyId] = useState<string | null>(null);
  const [expandedReadAnnId, setExpandedReadAnnId] = useState<string | null>(null);

  const [pendingUserAction, setPendingUserAction] = useState<
    | { kind: 'ROLE'; uid: string; nama: string; from: UserRole; to: UserRole }
    | { kind: 'STATUS'; uid: string; nama: string; from: 'AKTIF' | 'NONAKTIF'; to: 'AKTIF' | 'NONAKTIF' }
    | null
  >(null);
  const [applyingUserAction, setApplyingUserAction] = useState(false);

  const [showBlankSheetForm, setShowBlankSheetForm] = useState(false);
  const [blankSheetError, setBlankSheetError] = useState('');
  const [blankSheetForm, setBlankSheetForm] = useState({
    title: 'Daftar Hadir Rapat Dewan Guru & Staf',
    tanggal: todayInfo.tanggal,
    waktuLokasi: `Pukul 09.00 WIB • Ruang Guru ${config.schoolName}`,
    extraBlankRows: '5'
  });

  // Synchronous ref locks prevent duplicate submissions on rapid double-clicks before React re-renders
  const leaveDecisionLockRef = useRef(false);
  const korDecisionLockRef = useRef(false);
  const bulkLeaveLockRef = useRef(false);
  const bulkKorLockRef = useRef(false);
  const quickCorrectLockRef = useRef(false);
  const deleteAbsenLockRef = useRef(false);
  const gpsSchoolLockRef = useRef(false);
  const empSaveLockRef = useRef(false);
  const empToggleLockRef = useRef(false);
  const liburSaveLockRef = useRef(false);
  const liburDeleteLockRef = useRef(false);
  const presetImportLockRef = useRef(false);
  const annSaveLockRef = useRef(false);
  const annActionLockRef = useRef(false);
  const userActionLockRef = useRef(false);
  const configLockRef = useRef(false);
  const brandingLockRef = useRef(false);
  const archiveDeleteLockRef = useRef(false);
  const periodLockBusyRef = useRef(false);
  const cardPdfLockRef = useRef(false);
  const bulkCardPdfLockRef = useRef(false);
  const shiftLockRef = useRef(false);
  const delegationLockRef = useRef(false);
  const [waMessage, setWaMessage] = useState(
    `Yth. Bapak/Ibu Guru & Staf ${config.schoolName}, mohon memastikan absensi masuk sebelum pukul ${config.jamMasuk} WIB (batas toleransi ${config.toleransiMenit} menit).`
  );
  const [dailySchedule, setDailySchedule] = useState<DailyScheduleMap>(() =>
    normalizeDailySchedule(config.dailySchedule, config)
  );
  const [scheduleOverrides, setScheduleOverrides] = useState<ScheduleOverride[]>(
    () => config.scheduleOverrides || []
  );
  const [configForm, setConfigForm] = useState({
    schoolName: config.schoolName,
    schoolAddress: config.schoolAddress,
    schoolNpsn: config.schoolNpsn || '',
    schoolCity: config.schoolCity || 'Tangerang',
    kepsekNip: config.kepsekNip || '',
    schoolLat: String(config.schoolLat),
    schoolLng: String(config.schoolLng),
    schoolRadiusM: String(config.schoolRadiusM),
    maxGpsAccuracyM: String(config.maxGpsAccuracyM),
    jamMasuk: config.jamMasuk,
    jamPulang: config.jamPulang,
    toleransiMenit: String(config.toleransiMenit),
    allowOutsideGeofence: config.allowOutsideGeofence,
    requireLiveCameraOnly: Boolean(config.requireLiveCameraOnly),
    timezone: config.timezone,
    kuotaCutiTahunan: String(config.kuotaCutiTahunan)
  });

  // Always hydrate configForm from Firestore config
  useEffect(() => {
    setDailySchedule(normalizeDailySchedule(config.dailySchedule, config));
    setScheduleOverrides(config.scheduleOverrides || []);
    setConfigForm({
      schoolName: config.schoolName,
      schoolAddress: config.schoolAddress,
      schoolNpsn: config.schoolNpsn || '',
      schoolCity: config.schoolCity || 'Tangerang',
      kepsekNip: config.kepsekNip || '',
      schoolLat: String(config.schoolLat),
      schoolLng: String(config.schoolLng),
      schoolRadiusM: String(config.schoolRadiusM),
      maxGpsAccuracyM: String(config.maxGpsAccuracyM),
      jamMasuk: config.jamMasuk,
      jamPulang: config.jamPulang,
      toleransiMenit: String(config.toleransiMenit),
      allowOutsideGeofence: config.allowOutsideGeofence,
      requireLiveCameraOnly: Boolean(config.requireLiveCameraOnly),
      timezone: config.timezone,
      kuotaCutiTahunan: String(config.kuotaCutiTahunan)
    });
  }, [config]);

  // Clear inline validation & action errors cleanly on field edits, tab switches, or modal dismissal
  useEffect(() => {
    setApprovalError('');
  }, [subTab, approvalMode, approvalStatusFilter, korStatusFilter]);

  useEffect(() => {
    setEmpFormError('');
  }, [empForm, subTab]);

  useEffect(() => {
    setAnnFormError('');
  }, [annForm, subTab]);

  useEffect(() => {
    setAnnEditError('');
  }, [editingAnn]);

  useEffect(() => {
    setLiburFormError('');
  }, [liburForm, subTab]);

  useEffect(() => {
    setManualFormError('');
  }, [manualForm, showManualForm]);

  useEffect(() => {
    setQuickCorrectError('');
  }, [quickCorrectWaktu, quickCorrectAlasan, quickCorrectTarget]);

  useEffect(() => {
    setBlankSheetError('');
  }, [blankSheetForm, showBlankSheetForm]);

  useEffect(() => {
    setConfigFormError('');
  }, [configForm, dailySchedule, scheduleOverrides]);

  useEffect(() => {
    setShiftFormError('');
  }, [shiftForm, subTab]);

  useEffect(() => {
    setDelegationFormError('');
  }, [delegationForm, subTab]);

  const canManageAdmin = isAdminRole(profile.role);
  const canManageDelegation = canManageAdmin || profile.role === 'KEPALA_SEKOLAH';
  const isSuper = isSuperAdminRole(profile.role);

  const monitoring = useMemo(
    () => buildTodayMonitoring(pegawai, absensi, pengajuan, todayInfo.tanggal),
    [pegawai, absensi, pengajuan, todayInfo.tanggal]
  );

  const unitOptions = useMemo(() => {
    const set = new Set(pegawai.map(p => p.unit || 'Umum').filter(Boolean));
    return Array.from(set).sort();
  }, [pegawai]);

  const monitoringByUnit = useMemo(
    () => (monUnit === 'ALL' ? monitoring.rows : monitoring.rows.filter(r => r.unit === monUnit)),
    [monitoring.rows, monUnit]
  );

  const monitoringSummary = useMemo(
    () => summarizeMonitoringExtended(monitoringByUnit),
    [monitoringByUnit]
  );

  const filteredMonitoringRows = useMemo(
    () =>
      filterMonitoringRows(monitoringByUnit, {
        search: monSearch,
        status: monStatus,
        condition: monCondition
      }),
    [monitoringByUnit, monSearch, monStatus, monCondition]
  );

  const missingEmployees = useMemo(
    () => monitoringByUnit.filter(r => r.status === 'BELUM_ABSEN'),
    [monitoringByUnit]
  );

  const missingNames = useMemo(
    () => missingEmployees.map(r => r.nama),
    [missingEmployees]
  );

  const pendingCheckoutEmployees = useMemo(
    () => monitoringByUnit.filter(r => r.belumPulang),
    [monitoringByUnit]
  );

  const pendingCheckoutNames = useMemo(
    () => pendingCheckoutEmployees.map(r => r.nama),
    [pendingCheckoutEmployees]
  );

  const reminderWaUrl = useMemo(() => {
    const text = buildTodayReminderWhatsAppMessage(
      config.schoolName,
      todayInfo.tanggal,
      missingNames,
      todaySchedule.jamMasuk,
      todaySchedule.toleransiMenit
    );
    return `https://wa.me/?text=${encodeURIComponent(text)}`;
  }, [config.schoolName, todayInfo.tanggal, missingNames, todaySchedule.jamMasuk, todaySchedule.toleransiMenit]);

  const checkoutReminderWaUrl = useMemo(() => {
    const text = buildTodayCheckoutReminderWhatsAppMessage(
      config.schoolName,
      todayInfo.tanggal,
      pendingCheckoutNames,
      todaySchedule.jamPulang
    );
    return `https://wa.me/?text=${encodeURIComponent(text)}`;
  }, [config.schoolName, todayInfo.tanggal, pendingCheckoutNames, todaySchedule.jamPulang]);

  const effectiveDailySchedule = useMemo(
    () => normalizeDailySchedule(config.dailySchedule, config),
    [config]
  );

  const periodMeta = useMemo(
    () =>
      getPeriodMonths(
        rekapPeriodMode === 'BULANAN' ? selectedMonth.slice(0, 4) : rekapYear,
        rekapPeriodMode,
        selectedMonth
      ),
    [rekapPeriodMode, rekapYear, selectedMonth]
  );

  const unloadedPeriodMonths = useMemo(() => {
    if (!loadedMonths.length) return [];
    return periodMeta.months.filter(m => m <= todayInfo.bulan && !loadedMonths.includes(m));
  }, [periodMeta.months, todayInfo.bulan, loadedMonths]);

  const rekapRows = useMemo(() => {
    if (rekapPeriodMode === 'BULANAN') {
      return buildMonthlyRekap(
        pegawai,
        absensi,
        pengajuan,
        selectedMonth,
        libur,
        effectiveDailySchedule,
        todayInfo.tanggal,
        config.jamPulang,
        config.scheduleOverrides,
        staffShifts
      );
    }
    return buildPeriodRekap({
      pegawaiList: pegawai,
      absensiList: absensi,
      pengajuanList: pengajuan,
      months: periodMeta.months,
      liburList: libur,
      dailySchedule: effectiveDailySchedule,
      todayStr: todayInfo.tanggal,
      defaultJamPulang: config.jamPulang,
      scheduleOverrides: config.scheduleOverrides,
      staffShifts
    });
  }, [
    rekapPeriodMode,
    periodMeta.months,
    pegawai,
    absensi,
    pengajuan,
    selectedMonth,
    libur,
    effectiveDailySchedule,
    todayInfo.tanggal,
    config.jamPulang,
    config.scheduleOverrides,
    staffShifts
  ]);

  const insightsReport = useMemo(
    () =>
      buildMonthlyInsightsReport({
        month: selectedMonth,
        todayStr: todayInfo.tanggal,
        pegawaiList: pegawai,
        absensiList: absensi,
        pengajuanList: pengajuan,
        liburList: libur,
        rekapRows,
        dailySchedule: effectiveDailySchedule,
        staffShifts
      }),
    [selectedMonth, todayInfo.tanggal, pegawai, absensi, pengajuan, libur, rekapRows, effectiveDailySchedule, staffShifts]
  );

  const filteredRekapRows = useMemo(() => {
    const q = rekapSearch.trim().toLowerCase();
    return rekapRows.filter(r => {
      if (rekapUnit !== 'ALL' && r.unit !== rekapUnit) return false;
      if (rekapCondition === 'LATE' && r.terlambat <= 0) return false;
      if (rekapCondition === 'ALPA' && r.totalAlpa <= 0) return false;
      if (q && !`${r.nama} ${r.nipNik} ${r.jabatan}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [rekapRows, rekapSearch, rekapUnit, rekapCondition]);

  const disciplineRanking = useMemo(() => {
    const scoped =
      disciplineUnit === 'ALL'
        ? rekapRows
        : rekapRows.filter(r => r.unit === disciplineUnit);
    return buildEmployeeDisciplineRanking(scoped, disciplineSort);
  }, [rekapRows, disciplineUnit, disciplineSort]);

  const disciplineStats = useMemo(() => {
    const total = disciplineRanking.length;
    const avgAttendance =
      total > 0
        ? Math.round(disciplineRanking.reduce((sum, r) => sum + r.persentase, 0) / total)
        : 0;
    const avgDisciplineScore =
      total > 0
        ? Math.round(disciplineRanking.reduce((sum, r) => sum + r.skorDisiplin, 0) / total)
        : 0;
    const totalLateMinutes = disciplineRanking.reduce(
      (sum, r) => sum + r.totalTerlambatMenit,
      0
    );
    const perfectOnTimeCount = disciplineRanking.filter(
      r => r.totalHadir > 0 && r.terlambat === 0 && r.totalAlpa === 0
    ).length;
    return { total, avgAttendance, avgDisciplineScore, totalLateMinutes, perfectOnTimeCount };
  }, [disciplineRanking]);

  const filteredAbsensiLogs = useMemo(
    () =>
      filterAbsensiLogs(absensi, {
        search: logSearch,
        dateFrom: logDateFrom,
        dateTo: logDateTo,
        jenis: logJenis,
        statusKehadiran: logStatus,
        statusLokasi: logLokasi
      }),
    [absensi, logSearch, logDateFrom, logDateTo, logJenis, logStatus, logLokasi]
  );

  const absensiFilterSummary = useMemo(
    () => ({
      total: filteredAbsensiLogs.length,
      dalamArea: filteredAbsensiLogs.filter(a => a.statusLokasi === 'DALAM_AREA').length,
      luarArea: filteredAbsensiLogs.filter(a => a.statusLokasi === 'LUAR_AREA').length,
      terlambat: filteredAbsensiLogs.filter(a => a.statusKehadiran === 'TERLAMBAT').length
    }),
    [filteredAbsensiLogs]
  );

  const paginatedAbsensi = useMemo(
    () => paginateList(filteredAbsensiLogs, logPage, 20),
    [filteredAbsensiLogs, logPage]
  );

  const filteredPegawai = useMemo(() => {
    const q = empSearch.trim().toLowerCase();
    return pegawai.filter(p => {
      if (empUnitFilter !== 'ALL' && (p.unit || 'Umum') !== empUnitFilter) return false;
      if (empStatusFilter !== 'ALL' && p.status !== empStatusFilter) return false;
      if (q && !`${p.nama} ${p.nipNik} ${p.jabatan} ${p.unit}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [pegawai, empSearch, empUnitFilter, empStatusFilter]);

  const pegawaiStatusCounts = useMemo(
    () => ({
      total: pegawai.length,
      aktif: pegawai.filter(p => p.status === 'AKTIF').length,
      nonaktif: pegawai.filter(p => p.status === 'NONAKTIF').length
    }),
    [pegawai]
  );

  const auditActionOptions = useMemo(() => {
    const set = new Set(auditLogs.map(l => l.aksi).filter(Boolean));
    return Array.from(set).sort();
  }, [auditLogs]);

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter(log => {
      if (auditActionFilter !== 'ALL' && log.aksi !== auditActionFilter) return false;
      if (q && !`${log.actorNama} ${log.aksi} ${log.detail} ${log.userId}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [auditLogs, auditSearch, auditActionFilter]);

  const dailyTrends = useMemo(
    () => buildDailyTrends(absensi, pengajuan, 7, new Date(), config.timezone),
    [absensi, pengajuan, config.timezone]
  );

  const annualTrends = useMemo(
    () => buildAnnualTrends(absensi, pengajuan, 12, new Date(), config.timezone),
    [absensi, pengajuan, config.timezone]
  );

  const unitStats = useMemo(
    () => buildUnitStats(pegawai, absensi, todayInfo.tanggal),
    [pegawai, absensi, todayInfo.tanggal]
  );

  const pendingRequests = pengajuan.filter(p => p.status === 'MENUNGGU');
  const pendingCorrections = useMemo(
    () => koreksiAbsen.filter(k => k.status === 'MENUNGGU'),
    [koreksiAbsen]
  );
  const approvalCounts = useMemo(
    () => ({
      menunggu: pengajuan.filter(p => p.status === 'MENUNGGU').length,
      disetujui: pengajuan.filter(p => p.status === 'DISETUJUI').length,
      ditolak: pengajuan.filter(p => p.status === 'DITOLAK').length,
      all: pengajuan.length
    }),
    [pengajuan]
  );
  const filteredApprovalRequests = useMemo(() => {
    const q = approvalSearch.trim().toLowerCase();
    return pengajuan.filter(req => {
      if (approvalStatusFilter !== 'ALL' && req.status !== approvalStatusFilter) return false;
      if (
        q &&
        !`${req.nama} ${req.unit} ${req.jenis} ${req.alasan} ${req.diprosesOleh || ''} ${req.catatanAdmin || ''}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [pengajuan, approvalStatusFilter, approvalSearch]);
  const correctionCounts = useMemo(
    () => ({
      menunggu: koreksiAbsen.filter(k => k.status === 'MENUNGGU').length,
      disetujui: koreksiAbsen.filter(k => k.status === 'DISETUJUI').length,
      ditolak: koreksiAbsen.filter(k => k.status === 'DITOLAK').length,
      all: koreksiAbsen.length
    }),
    [koreksiAbsen]
  );
  const filteredCorrectionRequests = useMemo(() => {
    const q = korSearch.trim().toLowerCase();
    return koreksiAbsen.filter(kor => {
      if (korStatusFilter !== 'ALL' && kor.status !== korStatusFilter) return false;
      if (
        q &&
        !`${kor.nama} ${kor.unit} ${kor.jenis} ${kor.tanggal} ${kor.alasan} ${kor.diprosesOleh || ''} ${kor.catatanAdmin || ''}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [koreksiAbsen, korStatusFilter, korSearch]);
  const kepsekRecord = users.find(u => u.role === 'KEPALA_SEKOLAH');

  const cardClass = darkMode
    ? 'bg-slate-900 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const inputClass = `w-full px-3.5 py-2.5 border rounded-xl text-sm ${
    darkMode ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
  }`;
  const muted = darkMode ? 'text-slate-400' : 'text-slate-500';

  const activeDelegation = isDelegationActiveOnDate(approvalDelegation, todayInfo.tanggal)
    ? approvalDelegation
    : null;
  const pdfSignerName = activeDelegation
    ? activeDelegation.delegateNama || kepsekRecord?.nama || 'Plh. Kepala Sekolah'
    : kepsekRecord?.nama || 'Kepala Sekolah';
  const pdfSignerTitle = activeDelegation ? `Plh. Kepala ${config.schoolName}` : undefined;

  const handleDecision = async (req: Pengajuan, status: 'DISETUJUI' | 'DITOLAK') => {
    if (leaveDecisionLockRef.current || bulkLeaveLockRef.current) return;
    leaveDecisionLockRef.current = true;
    setLeaveBusyId(req.pengajuanId);
    setApprovalError('');
    try {
      await processLeaveRequest(
        profile,
        req.pengajuanId,
        status,
        decisionNotes[req.pengajuanId] || '',
        isDelegatedApprover
      );
      onToast(`Pengajuan ${req.nama} berhasil ${status.toLowerCase()}.`, 'success');
      await onRefresh(['pengajuan', 'audit']);
    } catch (error) {
      const msg = extractActionErrorMessage(error, 'Gagal memproses pengajuan.');
      setApprovalError(msg);
      onToast(msg, 'error');
    } finally {
      leaveDecisionLockRef.current = false;
      setLeaveBusyId(null);
    }
  };

  const handleCorrectionDecision = async (
    item: KoreksiAbsen,
    status: 'DISETUJUI' | 'DITOLAK'
  ) => {
    if (korDecisionLockRef.current || bulkKorLockRef.current) return;
    korDecisionLockRef.current = true;
    setKorBusyId(item.koreksiId);
    setApprovalError('');
    try {
      const res = await processCorrectionRequest({
        actor: profile,
        item,
        status,
        catatanAdmin: korNotes[item.koreksiId] || '',
        config,
        existingAbsensi: absensi,
        staffShifts,
        isDelegateActive: isDelegatedApprover
      });
      if (status === 'DISETUJUI' && res.absenRecord) {
        onToast(
          `Koreksi ${item.nama} (${item.jenis} ${item.tanggal} ${item.waktuLokal}) disetujui & tercatat ke Log Absensi.`,
          'success'
        );
      } else {
        onToast(`Klaim koreksi ${item.nama} (${item.tanggal}) ditolak.`, 'info');
      }
      await onRefresh(['koreksi', 'absensi', 'audit']);
    } catch (error) {
      const msg = extractActionErrorMessage(error, 'Gagal memproses klaim koreksi absen.');
      setApprovalError(msg);
      onToast(msg, 'error');
    } finally {
      korDecisionLockRef.current = false;
      setKorBusyId(null);
    }
  };

  const handleBulkLeaveDecision = async (status: 'DISETUJUI' | 'DITOLAK') => {
    if (bulkLeaveLockRef.current || leaveDecisionLockRef.current) return;
    const targets = filteredApprovalRequests.filter(
      r => r.status === 'MENUNGGU' && selectedLeaveIds.includes(r.pengajuanId)
    );
    if (targets.length === 0) return;
    bulkLeaveLockRef.current = true;
    setBulkLeaveBusy(true);
    setApprovalError('');
    try {
      const res = await bulkProcessLeaveRequests(
        profile,
        targets,
        status,
        bulkLeaveNote,
        isDelegatedApprover
      );
      onToast(
        `${res.succeeded} pengajuan berhasil ${status === 'DISETUJUI' ? 'disetujui' : 'ditolak'}${res.failed > 0 ? ` (${res.failed} gagal)` : ''}.`,
        res.failed > 0 ? 'info' : 'success'
      );
      setSelectedLeaveIds([]);
      setBulkLeaveNote('');
      setBulkLeaveConfirm(null);
      await onRefresh(['pengajuan', 'audit']);
    } catch (error) {
      const msg = extractActionErrorMessage(error, 'Gagal memproses pengajuan massal.');
      setApprovalError(msg);
      onToast(msg, 'error');
    } finally {
      bulkLeaveLockRef.current = false;
      setBulkLeaveBusy(false);
    }
  };

  const handleBulkCorrectionDecision = async (status: 'DISETUJUI' | 'DITOLAK') => {
    if (bulkKorLockRef.current || korDecisionLockRef.current) return;
    const targets = filteredCorrectionRequests.filter(
      k => k.status === 'MENUNGGU' && selectedKorIds.includes(k.koreksiId)
    );
    if (targets.length === 0) return;
    bulkKorLockRef.current = true;
    setBulkKorBusy(true);
    setApprovalError('');
    try {
      const res = await bulkProcessCorrectionRequests({
        actor: profile,
        items: targets,
        status,
        catatanAdmin: bulkKorNote,
        config,
        existingAbsensi: absensi,
        staffShifts,
        isDelegateActive: isDelegatedApprover
      });
      const extraParts: string[] = [];
      if (res.skippedConflict > 0) extraParts.push(`${res.skippedConflict} bentrok log dilewati`);
      if (res.failed > 0) extraParts.push(`${res.failed} gagal`);
      onToast(
        `${res.succeeded} klaim koreksi berhasil ${status === 'DISETUJUI' ? 'disetujui & dicatat' : 'ditolak'}${extraParts.length > 0 ? ` (${extraParts.join(', ')})` : ''}.`,
        res.skippedConflict > 0 || res.failed > 0 ? 'info' : 'success'
      );
      setSelectedKorIds([]);
      setBulkKorNote('');
      setBulkKorConfirm(null);
      await onRefresh(['koreksi', 'absensi', 'audit']);
    } catch (error) {
      const msg = extractActionErrorMessage(error, 'Gagal memproses koreksi massal.');
      setApprovalError(msg);
      onToast(msg, 'error');
    } finally {
      bulkKorLockRef.current = false;
      setBulkKorBusy(false);
    }
  };

  const handleExportExcel = async () => {
    try {
      const { downloadMonthlyExcel } = await import('../../utils/exports');
      downloadMonthlyExcel(filteredRekapRows, absensi, selectedMonth, config.schoolName, {
        months: periodMeta.months,
        periodLabel: periodMeta.label,
        fileCode: periodMeta.shortCode
      });
      onToast(
        `File Excel (.xlsx) periode ${periodMeta.label} (${filteredRekapRows.length} pegawai) berhasil diunduh.`,
        'success'
      );
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'Gagal membuat file Excel.', 'error');
    }
  };

  const handleExportPdf = async () => {
    try {
      const { downloadMonthlyPdf } = await import('../../utils/exports');
      downloadMonthlyPdf(
        filteredRekapRows,
        selectedMonth,
        config,
        profile.nama,
        kepsekRecord?.nama || 'Kepala Sekolah',
        branding,
        {
          periodLabel: periodMeta.label,
          fileCode: periodMeta.shortCode
        }
      );
      onToast(
        `Laporan PDF resmi periode ${periodMeta.label} (${filteredRekapRows.length} pegawai) berhasil diunduh.`,
        'success'
      );
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'Gagal membuat file PDF.', 'error');
    }
  };

  const handleExportEmployeePdf = async (row: (typeof rekapRows)[number]) => {
    try {
      const emp = pegawai.find(p => p.pegawaiId === row.pegawaiId);
      const calendar = buildPersonalCalendarMonth({
        month: selectedMonth,
        userId: emp?.userId || '',
        pegawaiId: row.pegawaiId,
        matchNama: row.nama,
        absensiList: absensi,
        pengajuanList: pengajuan,
        liburList: libur,
        dailySchedule: effectiveDailySchedule,
        staffShifts,
        todayStr: todayInfo.tanggal
      });
      const { downloadPersonalPdf } = await import('../../utils/exports');
      downloadPersonalPdf(
        calendar,
        { nama: row.nama, jabatan: row.jabatan, unit: row.unit },
        { nipNik: row.nipNik },
        config,
        { printedBy: profile.nama, kepsekName: pdfSignerName, branding }
      );
      onToast(`Laporan kehadiran PDF ${row.nama} (${selectedMonth}) berhasil diunduh.`, 'success');
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'Gagal membuat laporan PDF pegawai.', 'error');
    }
  };

  const handleExportEmployeeCardPdf = async (row: (typeof rekapRows)[number]) => {
    if (cardPdfLockRef.current || bulkCardPdfLockRef.current) return;
    cardPdfLockRef.current = true;
    setExportingCardId(row.pegawaiId);
    try {
      const emp = pegawai.find(p => p.pegawaiId === row.pegawaiId);
      const calendar = buildPersonalCalendarMonth({
        month: selectedMonth,
        userId: emp?.userId || '',
        pegawaiId: row.pegawaiId,
        matchNama: row.nama,
        absensiList: absensi,
        pengajuanList: pengajuan,
        liburList: libur,
        dailySchedule: effectiveDailySchedule,
        staffShifts,
        todayStr: todayInfo.tanggal
      });
      const { downloadIndividualAttendanceCardPdf } = await import('../../utils/attendanceCardPdf');
      downloadIndividualAttendanceCardPdf(
        calendar,
        { nama: row.nama, jabatan: row.jabatan, unit: row.unit },
        { nipNik: row.nipNik },
        config,
        { printedBy: profile.nama, kepsekName: pdfSignerName, kepsekTitle: pdfSignerTitle, branding }
      );
      onToast(`Kartu kehadiran PDF ${row.nama} (${selectedMonth}) berhasil diunduh.`, 'success');
    } catch (error) {
      onToast(
        extractActionErrorMessage(error, 'Gagal membuat kartu kehadiran PDF pegawai.'),
        'error'
      );
    } finally {
      cardPdfLockRef.current = false;
      setExportingCardId(null);
    }
  };

  const handleExportBulkCardsPdf = async () => {
    if (bulkCardPdfLockRef.current || cardPdfLockRef.current || exportingBulkCards) return;
    if (filteredRekapRows.length === 0) {
      onToast('Tidak ada pegawai tersaring untuk dicetak menjadi kartu kehadiran.', 'info');
      return;
    }
    bulkCardPdfLockRef.current = true;
    setExportingBulkCards(true);
    try {
      const entries = filteredRekapRows.map(row => {
        const emp = pegawai.find(p => p.pegawaiId === row.pegawaiId);
        const calendar = buildPersonalCalendarMonth({
          month: selectedMonth,
          userId: emp?.userId || '',
          pegawaiId: row.pegawaiId,
          matchNama: row.nama,
          absensiList: absensi,
          pengajuanList: pengajuan,
          liburList: libur,
          dailySchedule: effectiveDailySchedule,
          staffShifts,
          todayStr: todayInfo.tanggal
        });
        return {
          calendar,
          profile: { nama: row.nama, jabatan: row.jabatan, unit: row.unit },
          privateInfo: { nipNik: row.nipNik }
        };
      });
      const { downloadBulkAttendanceCardsPdf } = await import('../../utils/attendanceCardPdf');
      const pages = downloadBulkAttendanceCardsPdf(entries, selectedMonth, config, {
        printedBy: profile.nama,
        kepsekName: pdfSignerName,
        kepsekTitle: pdfSignerTitle,
        branding
      });
      onToast(
        `Kartu kehadiran kolektif PDF (${filteredRekapRows.length} pegawai, ${pages} halaman) berhasil diunduh.`,
        'success'
      );
    } catch (error) {
      onToast(
        extractActionErrorMessage(error, 'Gagal membuat PDF kartu kehadiran kolektif.'),
        'error'
      );
    } finally {
      bulkCardPdfLockRef.current = false;
      setExportingBulkCards(false);
    }
  };

  const handleExportMonitoringExcel = async () => {
    try {
      const { downloadMonitoringExcel } = await import('../../utils/exports');
      downloadMonitoringExcel(
        filteredMonitoringRows,
        monitoringSummary,
        todayInfo.tanggal,
        config.schoolName
      );
      onToast(
        `Monitoring harian Excel (${filteredMonitoringRows.length} pegawai) berhasil diunduh.`,
        'success'
      );
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'Gagal membuat file Excel monitoring.', 'error');
    }
  };

  const handleExportMonitoringPdf = async () => {
    try {
      const { downloadMonitoringPdf } = await import('../../utils/exports');
      downloadMonitoringPdf(
        filteredMonitoringRows,
        monitoringSummary,
        todayInfo.tanggal,
        todaySchedule.dayLabel,
        config,
        profile.nama,
        kepsekRecord?.nama || 'Kepala Sekolah',
        branding
      );
      onToast(
        `Monitoring harian PDF (${filteredMonitoringRows.length} pegawai) berhasil diunduh.`,
        'success'
      );
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'Gagal membuat file PDF monitoring.', 'error');
    }
  };

  const handleExportDisciplineExcel = async () => {
    try {
      const { downloadDisciplineExcel } = await import('../../utils/exports');
      downloadDisciplineExcel(
        disciplineRanking,
        periodMeta.label,
        config.schoolName,
        periodMeta.shortCode
      );
      onToast(
        `Rekap disiplin pegawai Excel (${disciplineRanking.length} pegawai, ${periodMeta.label}) berhasil diunduh.`,
        'success'
      );
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'Gagal mengekspor peringkat disiplin pegawai.', 'error');
    }
  };

  const copyTextToClipboard = async (text: string, label: string, markerId: string) => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      setCopiedReminderId(markerId);
      window.setTimeout(() => {
        setCopiedReminderId(prev => (prev === markerId ? null : prev));
      }, 2500);
      onToast(`Pesan ${label} berhasil disalin ke clipboard.`, 'success');
    } catch {
      onToast('Gagal menyalin pesan ke clipboard. Salin teks secara manual.', 'error');
    }
  };

  const handleCopyPersonalReminder = (row: {
    pegawaiId: string;
    nama: string;
    unit: string;
  }) => {
    const msg = buildPersonalReminderWhatsAppMessage({
      schoolName: config.schoolName,
      tanggal: todayInfo.tanggal,
      nama: row.nama,
      unit: row.unit,
      jamMasuk: todaySchedule.jamMasuk,
      toleransiMenit: todaySchedule.toleransiMenit
    });
    void copyTextToClipboard(msg, `pengingat masuk untuk ${row.nama}`, row.pegawaiId);
  };

  const handleCopyPersonalCheckoutReminder = (row: {
    pegawaiId: string;
    nama: string;
    unit: string;
    masukWaktu?: string;
  }) => {
    const msg = buildPersonalCheckoutReminderWhatsAppMessage({
      schoolName: config.schoolName,
      tanggal: todayInfo.tanggal,
      nama: row.nama,
      unit: row.unit,
      masukWaktu: row.masukWaktu,
      jamPulang: todaySchedule.jamPulang
    });
    void copyTextToClipboard(msg, `pengingat pulang untuk ${row.nama}`, `pulang_${row.pegawaiId}`);
  };

  const handleCopyGroupCheckoutReminder = () => {
    const msg = buildTodayCheckoutReminderWhatsAppMessage(
      config.schoolName,
      todayInfo.tanggal,
      pendingCheckoutNames,
      todaySchedule.jamPulang
    );
    void copyTextToClipboard(msg, 'pengingat pulang grup', 'group_pulang');
  };

  const handleQuickCorrectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (quickCorrectLockRef.current || !quickCorrectTarget) return;
    const validation = validateQuickCorrectionForm({
      waktuLokal: quickCorrectWaktu,
      alasan: quickCorrectAlasan
    });
    if (!validation.valid) {
      setQuickCorrectError(validation.reason);
      onToast(validation.reason, 'error');
      return;
    }
    const target = pegawai.find(p => p.pegawaiId === quickCorrectTarget.pegawaiId);
    if (!target) {
      const msg = 'Data pegawai tidak ditemukan.';
      setQuickCorrectError(msg);
      onToast(msg, 'error');
      return;
    }
    quickCorrectLockRef.current = true;
    setQuickCorrectError('');
    setQuickCorrectSaving(true);
    try {
      const outcome = await createManualAttendanceCorrection({
        actor: profile,
        target,
        tanggal: todayInfo.tanggal,
        waktuLokal: quickCorrectWaktu.trim(),
        jenis: quickCorrectTarget.jenis,
        alasan: quickCorrectAlasan.trim(),
        config,
        staffShifts
      });
      const suffix =
        outcome === 'SHEETS_FAILOVER'
          ? ' (Limit Firestore: tersimpan ke Google Sheets)'
          : outcome === 'LOCAL_QUEUE'
            ? ' (Limit Firestore: masuk antrian failover lokal)'
            : '';
      const label = quickCorrectTarget.jenis === 'PULANG' ? 'pulang' : 'hadir';
      onToast(
        `Koreksi ${label} cepat untuk ${target.nama} (${quickCorrectWaktu} WIB) berhasil disimpan${suffix}.`,
        outcome === 'LOCAL_QUEUE' || outcome === 'SHEETS_FAILOVER' ? 'info' : 'success'
      );
      setQuickCorrectTarget(null);
      if (outcome === 'LOCAL_QUEUE' || outcome === 'SHEETS_FAILOVER') {
        onQueueChanged?.();
      }
      await onRefresh(['absensi', 'audit']);
    } catch (error) {
      const msg = extractActionErrorMessage(error, 'Gagal menyimpan koreksi cepat.');
      setQuickCorrectError(msg);
      onToast(msg, 'error');
    } finally {
      quickCorrectLockRef.current = false;
      setQuickCorrectSaving(false);
    }
  };

  const handleExportPegawaiExcel = async () => {
    try {
      const { downloadPegawaiExcel } = await import('../../utils/exports');
      downloadPegawaiExcel(filteredPegawai, config.schoolName);
      onToast(
        `Data pegawai Excel (.xlsx) berisi ${filteredPegawai.length} baris berhasil diunduh.`,
        'success'
      );
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'Gagal mengekspor data pegawai ke Excel.', 'error');
    }
  };

  const handleExportAuditExcel = async () => {
    try {
      const { downloadAuditLogsExcel } = await import('../../utils/exports');
      downloadAuditLogsExcel(filteredAuditLogs, config.schoolName, config.timezone);
      onToast(
        `Log audit Excel (.xlsx) berisi ${filteredAuditLogs.length} baris berhasil diunduh.`,
        'success'
      );
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'Gagal mengekspor log audit ke Excel.', 'error');
    }
  };

  const handlePrintProofPdf = async (record: Absensi) => {
    try {
      const { downloadAttendanceProofPdf } = await import('../../utils/exports');
      downloadAttendanceProofPdf(record, config, profile.nama, branding);
      onToast(`Kartu bukti kehadiran PDF untuk ${record.nama} berhasil diunduh.`, 'success');
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'Gagal membuat kartu bukti absensi PDF.', 'error');
    }
  };

  const handleExportAbsensiExcel = async () => {
    try {
      const { downloadAbsensiLogsExcel } = await import('../../utils/exports');
      downloadAbsensiLogsExcel(filteredAbsensiLogs, config.schoolName);
      onToast(
        `Log absensi Excel (.xlsx) berisi ${filteredAbsensiLogs.length} catatan berhasil diunduh.`,
        'success'
      );
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'Gagal mengekspor log absensi ke Excel.', 'error');
    }
  };

  const handleExportPengajuanExcel = async () => {
    try {
      const { downloadPengajuanExcel } = await import('../../utils/exports');
      downloadPengajuanExcel(filteredApprovalRequests, config.schoolName);
      onToast(
        `Riwayat pengajuan Excel (.xlsx) berisi ${filteredApprovalRequests.length} baris berhasil diunduh.`,
        'success'
      );
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'Gagal mengekspor riwayat pengajuan ke Excel.', 'error');
    }
  };

  const handleDeleteAbsenConfirm = async () => {
    if (deleteAbsenLockRef.current || !pendingDeleteAbsen) return;
    deleteAbsenLockRef.current = true;
    setDeletingAbsen(true);
    try {
      const deletedId = pendingDeleteAbsen.absenId;
      await deleteAbsensiRecord(profile, pendingDeleteAbsen);
      if (selectedAbsen?.absenId === deletedId) {
        setSelectedAbsen(null);
      }
      onAbsensiDeleted?.(deletedId);
      onToast(
        `Catatan absensi ${pendingDeleteAbsen.nama} (${pendingDeleteAbsen.tanggal} ${pendingDeleteAbsen.waktuLokal}) berhasil dihapus.`,
        'info'
      );
      setPendingDeleteAbsen(null);
      await onRefresh(['absensi', 'audit']);
    } catch (error) {
      onToast(extractActionErrorMessage(error, 'Gagal menghapus catatan absensi.'), 'error');
    } finally {
      deleteAbsenLockRef.current = false;
      setDeletingAbsen(false);
    }
  };

  const handleUseMyGpsForSchool = () => {
    if (gpsSchoolLockRef.current) return;
    if (!navigator.geolocation) {
      const msg = 'Browser tidak mendukung GPS.';
      setConfigFormError(msg);
      onToast(msg, 'error');
      return;
    }
    gpsSchoolLockRef.current = true;
    setConfigFormError('');
    setCapturingSchoolGps(true);
    navigator.geolocation.getCurrentPosition(
      pos => {
        setConfigForm(prev => ({
          ...prev,
          schoolLat: pos.coords.latitude.toFixed(6),
          schoolLng: pos.coords.longitude.toFixed(6)
        }));
        gpsSchoolLockRef.current = false;
        setCapturingSchoolGps(false);
        onToast('Koordinat GPS Anda diterapkan ke form lokasi sekolah. Klik Simpan Konfigurasi untuk menyimpan.', 'info');
      },
      err => {
        gpsSchoolLockRef.current = false;
        setCapturingSchoolGps(false);
        const msg = `Gagal membaca GPS: ${err.message}`;
        setConfigFormError(msg);
        onToast(msg, 'error');
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  };

  const handleBackup = async () => {
    try {
      const { downloadJsonBackup } = await import('../../utils/exports');
      downloadJsonBackup({
        exportedAt: new Date().toISOString(),
        config,
        pegawai,
        absensi: absensi.map(({ fotoData, ttdData, ...rest }) => ({
          ...rest,
          hasFoto: Boolean(fotoData),
          hasTtd: Boolean(ttdData)
        })),
        pengajuan: pengajuan.map(({ fileData, ...rest }) => ({
          ...rest,
          hasLampiran: Boolean(fileData)
        })),
        libur,
        pengumuman,
        auditLogs
      });
      onToast('Cadangan data sistem (JSON) berhasil diunduh.', 'success');
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'Gagal membuat cadangan JSON.', 'error');
    }
  };

  const handleSaveEmp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (empSaveLockRef.current) return;
    const validation = validateEmployeeForm({
      nama: empForm.nama,
      nipNik: empForm.nipNik,
      email: empForm.email
    });
    if (!validation.valid) {
      setEmpFormError(validation.reason);
      onToast(validation.reason, 'error');
      return;
    }
    empSaveLockRef.current = true;
    setEmpFormError('');
    setSavingEmp(true);
    try {
      const cleanedEmp = {
        ...empForm,
        nama: empForm.nama.trim(),
        nipNik: empForm.nipNik.trim(),
        jabatan: empForm.jabatan.trim(),
        unit: empForm.unit.trim() || 'Dewan Guru',
        email: empForm.email.trim(),
        telepon: empForm.telepon.trim()
      };
      const outcome = await savePegawai(profile, cleanedEmp, config);
      const suffix =
        outcome === 'SHEETS_FAILOVER'
          ? ' (Limit Firestore: disimpan ke Google Sheets)'
          : outcome === 'LOCAL_QUEUE'
            ? ' (Limit Firestore: masuk antrian failover lokal)'
            : '';
      onToast(
        `${empForm.pegawaiId ? 'Data pegawai diperbarui' : 'Pegawai baru ditambahkan'}${suffix}.`,
        outcome === 'LOCAL_QUEUE' || outcome === 'SHEETS_FAILOVER' ? 'info' : 'success'
      );
      setEmpForm({
        pegawaiId: '',
        userId: '',
        nama: '',
        nipNik: '',
        jabatan: '',
        unit: 'Dewan Guru',
        email: '',
        telepon: '',
        status: 'AKTIF'
      });
      await onRefresh(['pegawai', 'audit']);
    } catch (error) {
      const msg = extractActionErrorMessage(error, 'Gagal menyimpan pegawai.');
      setEmpFormError(msg);
      onToast(msg, 'error');
    } finally {
      empSaveLockRef.current = false;
      setSavingEmp(false);
    }
  };

  const handleTogglePegawaiStatus = async (emp: Pegawai) => {
    if (empToggleLockRef.current) return;
    empToggleLockRef.current = true;
    const nextStatus = emp.status === 'AKTIF' ? 'NONAKTIF' : 'AKTIF';
    setTogglingPegawaiId(emp.pegawaiId);
    try {
      const outcome = await togglePegawaiStatus(profile, emp, nextStatus, config);
      const suffix =
        outcome === 'SHEETS_FAILOVER'
          ? ' (Limit Firestore: disimpan ke Google Sheets)'
          : outcome === 'LOCAL_QUEUE'
            ? ' (Limit Firestore: masuk antrian failover lokal)'
            : '';
      onToast(
        `Status ${emp.nama} diubah menjadi ${nextStatus}${suffix}.`,
        outcome === 'LOCAL_QUEUE' || outcome === 'SHEETS_FAILOVER' ? 'info' : 'success'
      );
      await onRefresh(['pegawai', 'audit']);
    } catch (error) {
      onToast(extractActionErrorMessage(error, 'Gagal mengubah status pegawai.'), 'error');
    } finally {
      empToggleLockRef.current = false;
      setTogglingPegawaiId(null);
    }
  };

  const handleSaveLibur = async (e: React.FormEvent) => {
    e.preventDefault();
    if (liburSaveLockRef.current || savingLibur) return;
    const validation = validateHolidayForm({
      tanggal: liburForm.tanggal,
      keterangan: liburForm.keterangan
    });
    if (!validation.valid) {
      setLiburFormError(validation.reason);
      onToast(validation.reason, 'error');
      return;
    }
    liburSaveLockRef.current = true;
    setLiburFormError('');
    setSavingLibur(true);
    try {
      const outcome = await addHariLibur(
        profile,
        liburForm.tanggal.trim(),
        liburForm.keterangan.trim(),
        config
      );
      const suffix =
        outcome === 'SHEETS_FAILOVER'
          ? ' (Limit Firestore: disimpan ke Google Sheets)'
          : outcome === 'LOCAL_QUEUE'
            ? ' (Limit Firestore: masuk antrian failover lokal)'
            : '';
      onToast(
        `Hari libur berhasil ditambahkan${suffix}.`,
        outcome === 'LOCAL_QUEUE' || outcome === 'SHEETS_FAILOVER' ? 'info' : 'success'
      );
      setLiburForm({ tanggal: '', keterangan: '' });
      try {
        await onRefresh(['libur', 'audit']);
      } catch (refreshError) {
        console.warn('Refresh after saving holiday skipped:', refreshError);
      }
    } catch (error) {
      const msg = formatFirestoreActionError(error, 'Gagal menambah hari libur.');
      setLiburFormError(msg);
      onToast(msg, 'error');
    } finally {
      liburSaveLockRef.current = false;
      setSavingLibur(false);
    }
  };

  const handleDeleteLibur = async (liburId: string) => {
    if (liburDeleteLockRef.current) return;
    liburDeleteLockRef.current = true;
    setDeletingLiburId(liburId);
    try {
      await removeHariLibur(profile, liburId);
      onToast('Hari libur dihapus.', 'info');
      await onRefresh(['libur', 'audit']);
    } catch (error) {
      onToast(extractActionErrorMessage(error, 'Gagal menghapus hari libur.'), 'error');
    } finally {
      liburDeleteLockRef.current = false;
      setDeletingLiburId(null);
    }
  };

  const missingPresetHolidays = useMemo(
    () => getMissingPresetHolidays(presetYear, libur),
    [presetYear, libur]
  );

  const handleImportPresetHolidays = async () => {
    if (presetImportLockRef.current) return;
    if (missingPresetHolidays.length === 0) {
      onToast(`Seluruh preset hari libur ${presetYear} sudah tercatat.`, 'info');
      setShowPresetConfirm(false);
      return;
    }
    presetImportLockRef.current = true;
    setImportingPreset(true);
    try {
      const summary = await bulkAddHariLibur(profile, missingPresetHolidays, presetYear, config, libur);
      const parts = [
        summary.added > 0 ? `${summary.added} ditambah` : '',
        summary.failover > 0 ? `${summary.failover} ke backup/antrian` : '',
        summary.failed > 0 ? `${summary.failed} gagal` : ''
      ].filter(Boolean);
      onToast(
        `Preset hari libur ${presetYear}: ${parts.join(', ')}.`,
        summary.failed > 0 || summary.failover > 0 ? 'info' : 'success'
      );
      setShowPresetConfirm(false);
      await onRefresh(['libur', 'audit']);
    } catch (error) {
      onToast(extractActionErrorMessage(error, 'Gagal memuat preset hari libur.'), 'error');
    } finally {
      presetImportLockRef.current = false;
      setImportingPreset(false);
    }
  };

  const handleSaveAnn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (annSaveLockRef.current) return;
    const validation = validateAnnouncementForm({ judul: annForm.judul, isi: annForm.isi });
    if (!validation.valid) {
      setAnnFormError(validation.reason);
      onToast(validation.reason, 'error');
      return;
    }
    annSaveLockRef.current = true;
    setAnnFormError('');
    setSavingAnn(true);
    try {
      const outcome = await addPengumuman(
        profile,
        annForm.judul.trim(),
        annForm.isi.trim(),
        config,
        {
          pinned: annForm.pinned,
          prioritas: annForm.prioritas
        }
      );
      const suffix =
        outcome === 'SHEETS_FAILOVER'
          ? ' (Limit Firestore: disimpan ke Google Sheets)'
          : outcome === 'LOCAL_QUEUE'
            ? ' (Limit Firestore: masuk antrian failover lokal)'
            : '';
      onToast(
        `Pengumuman berhasil disiarkan ke seluruh dashboard pegawai${suffix}.`,
        outcome === 'LOCAL_QUEUE' || outcome === 'SHEETS_FAILOVER' ? 'info' : 'success'
      );
      setAnnForm({ judul: '', isi: '', prioritas: 'BIASA', pinned: false });
      await onRefresh(['pengumuman', 'audit']);
    } catch (error) {
      const msg = extractActionErrorMessage(error, 'Gagal menyimpan pengumuman.');
      setAnnFormError(msg);
      onToast(msg, 'error');
    } finally {
      annSaveLockRef.current = false;
      setSavingAnn(false);
    }
  };

  const handleUpdateAnn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (annActionLockRef.current || !editingAnn) return;
    const validation = validateAnnouncementForm({ judul: editingAnn.judul, isi: editingAnn.isi });
    if (!validation.valid) {
      setAnnEditError(validation.reason);
      onToast(validation.reason, 'error');
      return;
    }
    if (!editingAnn.tanggal) {
      const msg = 'Tanggal pengumuman wajib diisi.';
      setAnnEditError(msg);
      onToast(msg, 'error');
      return;
    }
    annActionLockRef.current = true;
    setAnnEditError('');
    setAnnBusyId(editingAnn.pengumumanId);
    try {
      await updatePengumuman(
        profile,
        editingAnn.pengumumanId,
        editingAnn.judul.trim(),
        editingAnn.isi.trim(),
        editingAnn.tanggal,
        { pinned: editingAnn.pinned, prioritas: editingAnn.prioritas }
      );
      onToast('Pengumuman berhasil diperbarui.', 'success');
      setEditingAnn(null);
      await onRefresh(['pengumuman', 'audit']);
    } catch (error) {
      const msg = extractActionErrorMessage(error, 'Gagal memperbarui pengumuman.');
      setAnnEditError(msg);
      onToast(msg, 'error');
    } finally {
      annActionLockRef.current = false;
      setAnnBusyId(null);
    }
  };

  const handleToggleAnnPin = async (item: Pengumuman) => {
    if (annActionLockRef.current) return;
    annActionLockRef.current = true;
    setAnnBusyId(item.pengumumanId);
    try {
      const nextPinned = !item.pinned;
      await togglePengumumanPin(profile, item, nextPinned);
      onToast(
        nextPinned
          ? `"${item.judul}" disematkan di atas Beranda.`
          : `Sematan "${item.judul}" dilepas.`,
        'success'
      );
      await onRefresh(['pengumuman', 'audit']);
    } catch (error) {
      onToast(extractActionErrorMessage(error, 'Gagal mengubah sematan pengumuman.'), 'error');
    } finally {
      annActionLockRef.current = false;
      setAnnBusyId(null);
    }
  };

  const handleDeleteAnn = async (item: Pengumuman) => {
    if (annActionLockRef.current) return;
    annActionLockRef.current = true;
    setAnnBusyId(item.pengumumanId);
    try {
      await deletePengumuman(profile, item.pengumumanId, item.judul);
      onToast('Pengumuman berhasil dihapus.', 'info');
      setConfirmDeleteAnnId(null);
      await onRefresh(['pengumuman', 'audit']);
    } catch (error) {
      onToast(extractActionErrorMessage(error, 'Gagal menghapus pengumuman.'), 'error');
    } finally {
      annActionLockRef.current = false;
      setAnnBusyId(null);
    }
  };

  const handleConfirmUserAction = async () => {
    if (userActionLockRef.current || !pendingUserAction) return;
    userActionLockRef.current = true;
    setApplyingUserAction(true);
    try {
      if (pendingUserAction.kind === 'ROLE') {
        await updateUserRole(profile, pendingUserAction.uid, pendingUserAction.to);
        onToast(
          `Peran ${pendingUserAction.nama} diubah menjadi ${formatRoleLabel(pendingUserAction.to)}.`,
          'success'
        );
      } else {
        await updateUserAccountStatus(
          profile,
          pendingUserAction.uid,
          pendingUserAction.nama,
          pendingUserAction.to
        );
        onToast(
          `Status akun ${pendingUserAction.nama} diubah menjadi ${pendingUserAction.to}.`,
          'success'
        );
      }
      setPendingUserAction(null);
      await onRefresh(['users', 'audit']);
    } catch (error) {
      onToast(extractActionErrorMessage(error, 'Gagal memperbarui akun pengguna.'), 'error');
    } finally {
      userActionLockRef.current = false;
      setApplyingUserAction(false);
    }
  };

  const handleExportBlankSheetPdf = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = blankSheetForm.title.trim();
    const rowsNum = Number(blankSheetForm.extraBlankRows);
    if (cleanTitle.length < 3) {
      const msg = 'Judul daftar hadir minimal 3 karakter.';
      setBlankSheetError(msg);
      onToast(msg, 'error');
      return;
    }
    if (!blankSheetForm.tanggal) {
      const msg = 'Tanggal kegiatan daftar hadir wajib dipilih.';
      setBlankSheetError(msg);
      onToast(msg, 'error');
      return;
    }
    if (!Number.isFinite(rowsNum) || rowsNum < 0 || rowsNum > 30) {
      const msg = 'Jumlah baris tamu tambahan harus antara 0 hingga 30.';
      setBlankSheetError(msg);
      onToast(msg, 'error');
      return;
    }
    setBlankSheetError('');
    try {
      const activeList = pegawai
        .filter(p => p.status === 'AKTIF')
        .map(p => ({
          nama: p.nama,
          nipNik: p.nipNik,
          jabatan: p.jabatan,
          unit: p.unit
        }));
      const { downloadBlankAttendanceSheetPdf } = await import('../../utils/exports');
      downloadBlankAttendanceSheetPdf(activeList, config, {
        title: cleanTitle,
        tanggal: blankSheetForm.tanggal,
        waktuLokasi: blankSheetForm.waktuLokasi.trim(),
        extraBlankRows: Math.round(rowsNum),
        kepsekName: kepsekRecord?.nama || 'Kepala Sekolah',
        printedBy: profile.nama,
        branding
      });
      onToast(
        `Daftar hadir fisik (${activeList.length} pegawai aktif + ${Math.round(rowsNum)} baris tamu) berhasil diunduh.`,
        'success'
      );
      setShowBlankSheetForm(false);
    } catch (error) {
      const msg = extractActionErrorMessage(error, 'Gagal membuat daftar hadir fisik PDF.');
      setBlankSheetError(msg);
      onToast(msg, 'error');
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (configLockRef.current || savingConfig) return;
    const validationError = validateSchoolConfigFormInput(configForm);
    if (validationError) {
      setConfigFormError(validationError);
      onToast(validationError, 'error');
      return;
    }
    configLockRef.current = true;
    setConfigFormError('');
    setSavingConfig(true);
    try {
      const next: Omit<SchoolConfig, 'updatedBy' | 'updatedAt'> = {
        schoolName: configForm.schoolName.trim(),
        schoolAddress: configForm.schoolAddress,
        schoolNpsn: configForm.schoolNpsn,
        schoolCity: configForm.schoolCity,
        kepsekNip: configForm.kepsekNip,
        schoolLat: Number(configForm.schoolLat),
        schoolLng: Number(configForm.schoolLng),
        schoolRadiusM: Number(configForm.schoolRadiusM),
        maxGpsAccuracyM: Number(configForm.maxGpsAccuracyM),
        jamMasuk: configForm.jamMasuk,
        jamPulang: configForm.jamPulang,
        toleransiMenit: Number(configForm.toleransiMenit),
        allowOutsideGeofence: configForm.allowOutsideGeofence,
        requireLiveCameraOnly: configForm.requireLiveCameraOnly,
        timezone: configForm.timezone,
        kuotaCutiTahunan: Number(configForm.kuotaCutiTahunan),
        dailySchedule,
        scheduleOverrides,
        sheetsSpreadsheetId: config.sheetsSpreadsheetId || '',
        sheetsAutoBackup: Boolean(config.sheetsAutoBackup),
        sheetsLastSyncAt: config.sheetsLastSyncAt || ''
      };
      await saveSchoolConfig(profile, next);
      onConfigUpdated({ ...next, updatedBy: profile.uid });
      onToast('Konfigurasi sekolah & aturan keterlambatan berhasil disimpan.', 'success');
      try {
        await onRefresh(['audit']);
      } catch (refreshError) {
        console.warn('Refresh audit after config save skipped:', refreshError);
      }
    } catch (error) {
      const msg = formatFirestoreActionError(error, 'Gagal menyimpan konfigurasi.');
      setConfigFormError(msg);
      onToast(msg, 'error');
    } finally {
      configLockRef.current = false;
      setSavingConfig(false);
    }
  };


  const latePatternAlerts = useMemo(() => buildLatePatternAlerts(rekapRows), [rekapRows]);

  const archiveSummary = useMemo(
    () => computeArchiveSummary(absensi, archiveRetentionDays),
    [absensi, archiveRetentionDays]
  );

  const handleCopyCoachingMessage = async (alert: LatePatternAlert) => {
    const periodLabel = rekapPeriodMode === 'BULANAN' ? selectedMonth : periodMeta.label;
    const text = buildDisciplineCoachingWhatsAppMessage(config.schoolName, periodLabel, alert);
    await copyTextToClipboard(text, `pembinaan untuk ${alert.nama}`, `coaching_${alert.pegawaiId}`);
  };

  const handleBrandingFileSelect = async (kind: 'logo' | 'stamp', file: File | null) => {
    if (!file) return;
    try {
      const dataUrl = await compressBrandingImageFile(file, kind);
      if (kind === 'logo') {
        setLogoDraft(dataUrl);
      } else {
        setStampDraft(dataUrl);
      }
      onToast(
        `${kind === 'logo' ? 'Logo sekolah' : 'Stempel resmi'} siap disimpan. Klik "Simpan Logo & Stempel" untuk menerapkan.`,
        'info'
      );
    } catch (error) {
      onToast(
        error instanceof Error ? error.message : 'Gagal memproses gambar logo/stempel.',
        'error'
      );
    }
  };

  const handleSaveBranding = async () => {
    if (brandingLockRef.current || savingBranding || !canManageAdmin) return;
    brandingLockRef.current = true;
    setSavingBranding(true);
    try {
      const saved = await saveSchoolBranding(profile, {
        schoolLogoData: logoDraft,
        schoolStampData: stampDraft
      });
      onBrandingUpdated?.(saved);
      onToast('Logo sekolah dan stempel resmi berhasil disimpan untuk semua PDF.', 'success');
      try {
        await onRefresh(['audit']);
      } catch (refreshError) {
        console.warn('Audit refresh skipped after saving branding:', refreshError);
      }
    } catch (error) {
      onToast(formatFirestoreActionError(error, 'Gagal menyimpan logo & stempel.'), 'error');
    } finally {
      brandingLockRef.current = false;
      setSavingBranding(false);
    }
  };

  const handleExportArchiveJson = async () => {
    try {
      if (archiveSummary.oldRecordCount === 0) {
        onToast('Tidak ada data absensi lama untuk diarsipkan pada rentang ini.', 'info');
        return;
      }
      const payload = buildArchiveExportPayload(
        absensi,
        config.schoolName,
        archiveSummary.cutoffDate,
        archiveSummary.retentionDays
      );
      const { downloadJsonBackup } = await import('../../utils/exports');
      downloadJsonBackup(payload);
      setArchiveExportedCutoff(archiveSummary.cutoffDate);
      setConfirmArchiveDelete(false);
      onToast(
        `Arsip JSON (${archiveSummary.oldRecordCount} data sebelum ${archiveSummary.cutoffDate}) berhasil diunduh.`,
        'success'
      );
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'Gagal mengunduh file arsip JSON.', 'error');
    }
  };

  const handleDeleteArchivedConfirm = async () => {
    if (archiveDeleteLockRef.current || deletingArchive || !canManageAdmin) return;
    if (archiveExportedCutoff !== archiveSummary.cutoffDate) {
      onToast('Unduh file arsip JSON terlebih dahulu sebelum menghapus data lama.', 'info');
      return;
    }
    archiveDeleteLockRef.current = true;
    setDeletingArchive(true);
    try {
      const { deleted } = await deleteArchivedAbsensiBatch(
        profile,
        archiveSummary.oldRecordIds,
        archiveSummary.cutoffDate
      );
      onAbsensiBulkDeleted?.(archiveSummary.oldRecordIds);
      setConfirmArchiveDelete(false);
      setArchiveExportedCutoff('');
      onToast(`${deleted} catatan absensi lama berhasil dibersihkan dari database.`, 'success');
      try {
        await onRefresh(['audit']);
      } catch (refreshError) {
        console.warn('Audit refresh skipped after archive cleanup:', refreshError);
      }
    } catch (error) {
      onToast(formatFirestoreActionError(error, 'Gagal menghapus data absensi lama.'), 'error');
    } finally {
      archiveDeleteLockRef.current = false;
      setDeletingArchive(false);
    }
  };

  const isSelectedMonthLocked = useMemo(
    () => isMonthLocked(selectedMonth, lockedMonths),
    [selectedMonth, lockedMonths]
  );

  useEffect(() => {
    setConfirmUnlockPeriod(false);
  }, [selectedMonth]);

  const handleTogglePeriodLock = async (targetMonth: string = selectedMonth) => {
    if (periodLockBusyRef.current || savingPeriodLock) return;
    const currentlyLocked = isMonthLocked(targetMonth, lockedMonths);
    if (currentlyLocked && !confirmUnlockPeriod) {
      setConfirmUnlockPeriod(true);
      return;
    }
    periodLockBusyRef.current = true;
    setSavingPeriodLock(true);
    try {
      const next = toggleLockedMonth(targetMonth, lockedMonths);
      const saved = await savePeriodLocks(
        profile,
        next,
        currentlyLocked
          ? `Membuka kunci periode absensi ${targetMonth}`
          : `Mengunci tutup buku periode absensi ${targetMonth}`
      );
      onLockedMonthsUpdated?.(saved.lockedMonths);
      setConfirmUnlockPeriod(false);
      onToast(
        currentlyLocked
          ? `Periode ${targetMonth} dibuka kembali untuk penyesuaian.`
          : `Periode ${targetMonth} resmi dikunci (tutup buku bulanan).`,
        'success'
      );
      try {
        await onRefresh(['audit']);
      } catch {
        // non-blocking audit refresh
      }
    } catch (error) {
      onToast(formatFirestoreActionError(error, 'Gagal memperbarui status kunci periode.'), 'error');
    } finally {
      periodLockBusyRef.current = false;
      setSavingPeriodLock(false);
    }
  };

  const isSelectedMonthLoaded =
    !loadedMonths.length || loadedMonths.includes(selectedMonth);

  const handleLoadPeriodMonths = async () => {
    if (!onLoadMonthAbsensi || loadingPeriodBatch || unloadedPeriodMonths.length === 0) return;
    setLoadingPeriodBatch(true);
    try {
      for (const month of unloadedPeriodMonths) {
        await onLoadMonthAbsensi(month);
      }
    } finally {
      setLoadingPeriodBatch(false);
    }
  };

  const resetShiftForm = () => {
    setShiftForm({
      id: '',
      pegawaiId: '',
      label: '',
      startDate: todayInfo.tanggal,
      endDate: todayInfo.tanggal,
      jamMasuk: '06:30',
      jamPulang: '13:30',
      toleransiMenit: '15',
      days: ['mon', 'tue', 'wed', 'thu', 'fri'],
      active: true
    });
    setShiftFormError('');
  };

  const handleEditStaffShift = (item: StaffShiftOverride) => {
    setShiftFormError('');
    setShiftForm({
      id: item.id,
      pegawaiId: item.pegawaiId,
      label: item.label,
      startDate: item.startDate,
      endDate: item.endDate,
      jamMasuk: item.jamMasuk,
      jamPulang: item.jamPulang,
      toleransiMenit: String(item.toleransiMenit),
      days: item.days.length > 0 ? [...item.days] : ['mon', 'tue', 'wed', 'thu', 'fri'],
      active: item.active
    });
  };

  const handleSaveStaffShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (shiftLockRef.current || savingShifts || !canManageAdmin) return;
    const validation = validateStaffShiftForm(shiftForm);
    if (!validation.valid) {
      setShiftFormError(validation.reason);
      onToast(validation.reason, 'error');
      return;
    }
    const targetEmp = pegawai.find(p => p.pegawaiId === shiftForm.pegawaiId);
    if (!targetEmp) {
      const msg = 'Data pegawai yang dipilih tidak ditemukan.';
      setShiftFormError(msg);
      onToast(msg, 'error');
      return;
    }
    shiftLockRef.current = true;
    setShiftFormError('');
    setSavingShifts(true);
    try {
      const shiftId =
        shiftForm.id ||
        `shf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const entry: StaffShiftOverride = {
        id: shiftId,
        pegawaiId: targetEmp.pegawaiId,
        userId: targetEmp.userId || '',
        nama: targetEmp.nama,
        label: shiftForm.label.trim(),
        jamMasuk: shiftForm.jamMasuk.trim(),
        jamPulang: shiftForm.jamPulang.trim(),
        toleransiMenit: Math.max(0, Math.min(120, Math.round(Number(shiftForm.toleransiMenit)))),
        startDate: shiftForm.startDate,
        endDate: shiftForm.endDate,
        days: shiftForm.days,
        active: shiftForm.active
      };
      const nextList = shiftForm.id
        ? staffShifts.map(s => (s.id === shiftForm.id ? entry : s))
        : [entry, ...staffShifts];
      const saved = await saveStaffShifts(
        profile,
        nextList,
        `${shiftForm.id ? 'Ubah' : 'Tambah'} shift khusus ${targetEmp.nama} (${entry.label})`
      );
      onStaffShiftsUpdated?.(saved);
      resetShiftForm();
      onToast(
        `Jadwal shift khusus ${targetEmp.nama} (${entry.label}) berhasil disimpan.`,
        'success'
      );
      try {
        await onRefresh(['audit']);
      } catch {
        // non-blocking
      }
    } catch (error) {
      const msg = formatFirestoreActionError(error, 'Gagal menyimpan jadwal shift pegawai.');
      setShiftFormError(msg);
      onToast(msg, 'error');
    } finally {
      shiftLockRef.current = false;
      setSavingShifts(false);
    }
  };

  const handleToggleStaffShiftActive = async (item: StaffShiftOverride) => {
    if (shiftLockRef.current || savingShifts || !canManageAdmin) return;
    shiftLockRef.current = true;
    setSavingShifts(true);
    try {
      const nextList = staffShifts.map(s =>
        s.id === item.id ? { ...s, active: !s.active } : s
      );
      const saved = await saveStaffShifts(
        profile,
        nextList,
        `${item.active ? 'Nonaktifkan' : 'Aktifkan'} shift ${item.nama} (${item.label})`
      );
      onStaffShiftsUpdated?.(saved);
      onToast(
        `Shift ${item.label} untuk ${item.nama} ${item.active ? 'dinonaktifkan' : 'diaktifkan'}.`,
        'success'
      );
    } catch (error) {
      onToast(formatFirestoreActionError(error, 'Gagal mengubah status shift pegawai.'), 'error');
    } finally {
      shiftLockRef.current = false;
      setSavingShifts(false);
    }
  };

  const handleDeleteStaffShift = async (item: StaffShiftOverride) => {
    if (shiftLockRef.current || savingShifts || !canManageAdmin) return;
    shiftLockRef.current = true;
    setSavingShifts(true);
    try {
      const nextList = staffShifts.filter(s => s.id !== item.id);
      const saved = await saveStaffShifts(
        profile,
        nextList,
        `Hapus shift khusus ${item.nama} (${item.label})`
      );
      onStaffShiftsUpdated?.(saved);
      if (shiftForm.id === item.id) {
        resetShiftForm();
      }
      onToast(`Jadwal shift ${item.label} untuk ${item.nama} dihapus.`, 'info');
    } catch (error) {
      onToast(formatFirestoreActionError(error, 'Gagal menghapus shift pegawai.'), 'error');
    } finally {
      shiftLockRef.current = false;
      setSavingShifts(false);
    }
  };

  const handleSaveDelegation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (delegationLockRef.current || savingDelegation || !canManageDelegation) return;
    const validation = validateApprovalDelegationForm(delegationForm);
    if (!validation.valid) {
      setDelegationFormError(validation.reason);
      onToast(validation.reason, 'error');
      return;
    }
    const targetUser = users.find(u => u.uid === delegationForm.delegateUid);
    if (!targetUser) {
      const msg = 'Akun pegawai penerima delegasi Plh. tidak ditemukan.';
      setDelegationFormError(msg);
      onToast(msg, 'error');
      return;
    }
    if (targetUser.status === 'NONAKTIF') {
      const msg = 'Akun pegawai yang dipilih berstatus Nonaktif dan tidak dapat menerima delegasi.';
      setDelegationFormError(msg);
      onToast(msg, 'error');
      return;
    }
    delegationLockRef.current = true;
    setDelegationFormError('');
    setSavingDelegation(true);
    try {
      const saved = await saveApprovalDelegation(profile, {
        enabled: true,
        delegateUid: targetUser.uid,
        delegateNama: targetUser.nama,
        delegateRole: targetUser.role,
        startDate: delegationForm.startDate,
        endDate: delegationForm.endDate,
        reason: delegationForm.reason.trim()
      });
      onApprovalDelegationUpdated?.(saved);
      onToast(
        `Delegasi Plh. Kepala Sekolah untuk ${targetUser.nama} (${saved.startDate} s.d. ${saved.endDate}) diaktifkan.`,
        'success'
      );
      try {
        await onRefresh(['audit']);
      } catch {
        // non-blocking
      }
    } catch (error) {
      const msg = formatFirestoreActionError(error, 'Gagal menyimpan delegasi persetujuan.');
      setDelegationFormError(msg);
      onToast(msg, 'error');
    } finally {
      delegationLockRef.current = false;
      setSavingDelegation(false);
    }
  };

  const handleRevokeDelegation = async () => {
    if (delegationLockRef.current || savingDelegation || !canManageDelegation) return;
    delegationLockRef.current = true;
    setDelegationFormError('');
    setSavingDelegation(true);
    try {
      const saved = await saveApprovalDelegation(profile, {
        enabled: false,
        delegateUid: approvalDelegation?.delegateUid || delegationForm.delegateUid || '',
        delegateNama: approvalDelegation?.delegateNama || '',
        delegateRole: approvalDelegation?.delegateRole || 'PEGAWAI',
        startDate: approvalDelegation?.startDate || todayInfo.tanggal,
        endDate: approvalDelegation?.endDate || todayInfo.tanggal,
        reason: approvalDelegation?.reason || 'Delegasi Plh. diakhiri oleh pimpinan'
      });
      onApprovalDelegationUpdated?.(saved);
      onToast('Delegasi Plh. Kepala Sekolah dinonaktifkan.', 'info');
      try {
        await onRefresh(['audit']);
      } catch {
        // non-blocking
      }
    } catch (error) {
      const msg = formatFirestoreActionError(error, 'Gagal menonaktifkan delegasi persetujuan.');
      setDelegationFormError(msg);
      onToast(msg, 'error');
    } finally {
      delegationLockRef.current = false;
      setSavingDelegation(false);
    }
  };

  return {
    profile,
    config,
    branding,
    absensi,
    pengajuan,
    koreksiAbsen,
    pegawai,
    users,
    libur,
    pengumuman,
    auditLogs,
    darkMode,
    loadedMonths,
    loadingMonth,
    onLoadMonthAbsensi,
    onRefresh,
    onConfigUpdated,
    onQueueChanged,
    onTokenConnected,
    onToast,
    todayInfo,
    todaySchedule,
    canManageAdmin,
    canManageDelegation,
    isLimitedDelegate,
    isDelegatedApprover,
    activeDelegation,
    approvalDelegation,
    staffShifts,
    insightsReport,
    isSuper,
    monitoring,
    unitOptions,
    monitoringByUnit,
    monitoringSummary,
    filteredMonitoringRows,
    missingEmployees,
    missingNames,
    pendingCheckoutEmployees,
    pendingCheckoutNames,
    reminderWaUrl,
    checkoutReminderWaUrl,
    effectiveDailySchedule,
    rekapRows,
    filteredRekapRows,
    disciplineRanking,
    disciplineStats,
    filteredAbsensiLogs,
    absensiFilterSummary,
    paginatedAbsensi,
    filteredPegawai,
    pegawaiStatusCounts,
    auditActionOptions,
    filteredAuditLogs,
    dailyTrends,
    annualTrends,
    unitStats,
    pendingRequests,
    pendingCorrections,
    approvalCounts,
    filteredApprovalRequests,
    correctionCounts,
    filteredCorrectionRequests,
    kepsekRecord,
    cardClass,
    inputClass,
    muted,
    handleDecision,
    handleCorrectionDecision,
    handleBulkLeaveDecision,
    handleBulkCorrectionDecision,
    handleExportExcel,
    handleExportPdf,
    handleExportEmployeePdf,
    handleExportEmployeeCardPdf,
    handleExportBulkCardsPdf,
    handleExportMonitoringExcel,
    handleExportMonitoringPdf,
    handleExportDisciplineExcel,
    copyTextToClipboard,
    handleCopyPersonalReminder,
    handleCopyPersonalCheckoutReminder,
    handleCopyGroupCheckoutReminder,
    handleQuickCorrectSubmit,
    handleExportPegawaiExcel,
    handleExportAuditExcel,
    handlePrintProofPdf,
    handleExportAbsensiExcel,
    handleExportPengajuanExcel,
    handleDeleteAbsenConfirm,
    handleUseMyGpsForSchool,
    handleBackup,
    handleSaveEmp,
    handleTogglePegawaiStatus,
    handleSaveLibur,
    handleDeleteLibur,
    missingPresetHolidays,
    handleImportPresetHolidays,
    handleSaveAnn,
    handleUpdateAnn,
    handleToggleAnnPin,
    handleDeleteAnn,
    handleConfirmUserAction,
    handleExportBlankSheetPdf,
    handleSaveConfig,
    savingConfig,
    configFormError,
    setConfigFormError,
    savingLibur,
    deletingLiburId,
    liburFormError,
    setLiburFormError,
    latePatternAlerts,
    handleCopyCoachingMessage,
    logoDraft,
    setLogoDraft,
    stampDraft,
    setStampDraft,
    savingBranding,
    handleBrandingFileSelect,
    handleSaveBranding,
    archiveRetentionDays,
    setArchiveRetentionDays,
    archiveSummary,
    archiveExportedCutoff,
    setArchiveExportedCutoff,
    confirmArchiveDelete,
    setConfirmArchiveDelete,
    deletingArchive,
    handleExportArchiveJson,
    handleDeleteArchivedConfirm,
    lockedMonths,
    isSelectedMonthLocked,
    savingPeriodLock,
    confirmUnlockPeriod,
    setConfirmUnlockPeriod,
    handleTogglePeriodLock,
    exportingCardId,
    exportingBulkCards,
    shiftForm,
    setShiftForm,
    savingShifts,
    shiftFormError,
    setShiftFormError,
    resetShiftForm,
    handleEditStaffShift,
    handleSaveStaffShift,
    handleToggleStaffShiftActive,
    handleDeleteStaffShift,
    delegationForm,
    setDelegationForm,
    savingDelegation,
    delegationFormError,
    setDelegationFormError,
    handleSaveDelegation,
    handleRevokeDelegation,
    qrGateConfig,
    onQrGateUpdated,
    subTab,
    setSubTab,
    selectedMonth,
    setSelectedMonth,
    selectedAbsen,
    setSelectedAbsen,
    decisionNotes,
    setDecisionNotes,
    leaveBusyId,
    approvalError,
    setApprovalError,
    monSearch,
    setMonSearch,
    monUnit,
    setMonUnit,
    monStatus,
    setMonStatus,
    monCondition,
    setMonCondition,
    rekapSearch,
    setRekapSearch,
    rekapUnit,
    setRekapUnit,
    rekapCondition,
    setRekapCondition,
    logSearch,
    setLogSearch,
    logDateFrom,
    setLogDateFrom,
    logDateTo,
    setLogDateTo,
    logJenis,
    setLogJenis,
    logStatus,
    setLogStatus,
    logLokasi,
    setLogLokasi,
    logPage,
    setLogPage,
    pendingDeleteAbsen,
    setPendingDeleteAbsen,
    deletingAbsen,
    setDeletingAbsen,
    approvalMode,
    setApprovalMode,
    approvalStatusFilter,
    setApprovalStatusFilter,
    approvalSearch,
    setApprovalSearch,
    selectedLeaveIds,
    setSelectedLeaveIds,
    bulkLeaveNote,
    setBulkLeaveNote,
    bulkLeaveConfirm,
    setBulkLeaveConfirm,
    bulkLeaveBusy,
    setBulkLeaveBusy,
    korStatusFilter,
    setKorStatusFilter,
    korSearch,
    setKorSearch,
    korNotes,
    setKorNotes,
    korBusyId,
    setKorBusyId,
    selectedKorIds,
    setSelectedKorIds,
    bulkKorNote,
    setBulkKorNote,
    bulkKorConfirm,
    setBulkKorConfirm,
    bulkKorBusy,
    setBulkKorBusy,
    capturingSchoolGps,
    setCapturingSchoolGps,
    auditSearch,
    setAuditSearch,
    auditActionFilter,
    setAuditActionFilter,
    copiedReminderId,
    setCopiedReminderId,
    quickCorrectTarget,
    setQuickCorrectTarget,
    quickCorrectWaktu,
    setQuickCorrectWaktu,
    quickCorrectAlasan,
    setQuickCorrectAlasan,
    quickCorrectSaving,
    setQuickCorrectSaving,
    quickCorrectError,
    setQuickCorrectError,
    disciplineUnit,
    setDisciplineUnit,
    disciplineSort,
    setDisciplineSort,
    zoomMedia,
    setZoomMedia,
    showManualForm,
    setShowManualForm,
    manualSaving,
    setManualSaving,
    manualFormError,
    setManualFormError,
    manualForm,
    setManualForm,
    empForm,
    setEmpForm,
    savingEmp,
    empFormError,
    setEmpFormError,
    empSearch,
    setEmpSearch,
    empUnitFilter,
    setEmpUnitFilter,
    empStatusFilter,
    setEmpStatusFilter,
    showImportPanel,
    setShowImportPanel,
    togglingPegawaiId,
    setTogglingPegawaiId,
    liburForm,
    setLiburForm,
    presetYear,
    setPresetYear,
    showPresetConfirm,
    setShowPresetConfirm,
    importingPreset,
    setImportingPreset,
    annForm,
    setAnnForm,
    savingAnn,
    annFormError,
    setAnnFormError,
    annEditError,
    setAnnEditError,
    editingAnn,
    setEditingAnn,
    confirmDeleteAnnId,
    setConfirmDeleteAnnId,
    annBusyId,
    setAnnBusyId,
    expandedReadAnnId,
    setExpandedReadAnnId,
    pendingUserAction,
    setPendingUserAction,
    applyingUserAction,
    setApplyingUserAction,
    showBlankSheetForm,
    setShowBlankSheetForm,
    blankSheetError,
    setBlankSheetError,
    blankSheetForm,
    setBlankSheetForm,
    waMessage,
    setWaMessage,
    dailySchedule,
    setDailySchedule,
    scheduleOverrides,
    setScheduleOverrides,
    configForm,
    setConfigForm,
    isSelectedMonthLoaded,
    rekapPeriodMode,
    setRekapPeriodMode,
    rekapYear,
    setRekapYear,
    periodMeta,
    unloadedPeriodMonths,
    loadingPeriodBatch,
    handleLoadPeriodMonths
  };
}

export type AdminPanelContext = ReturnType<typeof useAdminPanel>;
