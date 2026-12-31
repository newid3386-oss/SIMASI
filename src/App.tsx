import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BarChart3,
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  Flame,
  Lock,
  LogOut,
  MapPin,
  Megaphone,
  Moon,
  Pin,
  RefreshCw,
  School,
  Shield,
  ShieldCheck,
  Sun,
  User as UserIcon,
  UserCheck,
  UserX,
  XCircle
} from 'lucide-react';
import { auth, getSheetsAccessToken, googleSignIn, logoutFirebase } from './firebase';
import {
  Absensi,
  ApprovalDelegationConfig,
  AuditLog,
  DEFAULT_SCHOOL_BRANDING,
  DEFAULT_SCHOOL_CONFIG,
  HariLibur,
  KoreksiAbsen,
  Pegawai,
  Pengajuan,
  Pengumuman,
  QrGateConfig,
  SchoolBranding,
  SchoolConfig,
  StaffShiftOverride,
  UserPrivateInfo,
  UserProfile
} from './types';
import {
  buildDailyTrends,
  buildTodayMonitoring,
  buildUnitStats,
  checkHolidayOrOffDay,
  computeLeaveQuotaSummary,
  computeTodayWorkDuration,
  evaluateCheckInStatus,
  formatRoleLabel,
  getCorrectionDecisionNotificationKey,
  getDecisionNotificationKey,
  getLocalDateAndTime,
  getUnseenCorrectionDecisions,
  getUnseenLeaveDecisions,
  isManagementRole,
  normalizeDailySchedule,
  shouldShowCheckoutReminder,
  sortAnnouncements
} from './utils/attendance';
import { computePersonalAttendanceStreak } from './utils/attendanceInsights';
import { resolveEffectiveStaffSchedule } from './utils/staffSchedule';
import { formatGoogleAuthError, isFirestoreQuotaError } from './utils/sheets';
import {
  flushFailoverQueue,
  getStoredSpreadsheetId,
  readFailoverQueue
} from './services/failoverQueue';
import { clearVerifiedTabsCache } from './services/sheetsService';
import {
  DataRefreshScope,
  ensureUserProfile,
  fetchAbsensiForMonth,
  fetchAllAppData,
  fetchApprovalDelegation,
  fetchPeriodLocks,
  fetchQrGateConfig,
  fetchSchoolBranding,
  fetchSchoolConfig,
  fetchScopedAppData,
  fetchStaffShifts,
  markPengumumanAsRead,
  recordAttendance,
  saveSeenNotificationKeys,
  seedInitialSchoolData
} from './services/firestoreService';
import { getNinetyDayCutoffDate } from './services/firestoreHelpers';
import {
  buildOfflinePreviewRecord,
  flushOfflineAttendanceQueue,
  OfflineAttendanceItem,
  readOfflineAttendanceQueue,
  removeOfflineAttendanceItem
} from './services/offlineAttendanceQueue';
import { tryAutoLinkPegawaiByEmail } from './services/pegawaiLinkService';
import { buildFlaggedAttendanceQueue, summarizeFlaggedQueue } from './utils/flaggedAttendance';
import {
  computeAttendanceReminderState,
  extractActionErrorMessage,
  getBrowserReminderEnabled,
  hasReminderFiredToday,
  isDelegationActiveOnDate,
  markReminderFiredToday,
  setBrowserReminderEnabled
} from './utils/opsTools';
import type { AdminSubTab } from './components/AdminPanel';
import PWAInstallButton from './components/PWAInstallButton';
import OfflineIndicator from './components/OfflineIndicator';
import OfflineQueueModal from './components/OfflineQueueModal';

const DailyAttendanceChart = lazy(() =>
  import('./components/AnalyticsCharts').then(m => ({ default: m.DailyAttendanceChart }))
);
const UnitComparisonChart = lazy(() =>
  import('./components/AnalyticsCharts').then(m => ({ default: m.UnitComparisonChart }))
);
const AttendanceTab = lazy(() => import('./components/AttendanceTab'));
const LeaveRequestTab = lazy(() => import('./components/LeaveRequestTab'));
const PersonalProfileTab = lazy(() => import('./components/PersonalProfileTab'));
const AdminPanel = lazy(() => import('./components/AdminPanel'));
const NotificationCenter = lazy(() => import('./components/NotificationCenter'));

type ActiveTab = 'home' | 'absen' | 'request' | 'profile' | 'admin';

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(
    () => localStorage.getItem('absensi_dark') === 'true'
  );
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [privateInfo, setPrivateInfo] = useState<UserPrivateInfo | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('home');
  const [adminInitialTab, setAdminInitialTab] = useState<AdminSubTab | undefined>(undefined);
  const [notifOpen, setNotifOpen] = useState(false);
  const [seenDecisionKeys, setSeenDecisionKeys] = useState<string[]>([]);
  const [seenCorrectionKeys, setSeenCorrectionKeys] = useState<string[]>([]);
  const [quotaLimitHit, setQuotaLimitHit] = useState(false);
  const [failoverCount, setFailoverCount] = useState<number>(() => readFailoverQueue().length);
  const [offlineQueue, setOfflineQueue] = useState<OfflineAttendanceItem[]>([]);
  const [syncingOfflineQueue, setSyncingOfflineQueue] = useState(false);
  const [loadedMonths, setLoadedMonths] = useState<string[]>([]);
  const [loadingMonth, setLoadingMonth] = useState(false);
  const [autoSyncingQueue, setAutoSyncingQueue] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [loadingData, setLoadingData] = useState(false);
  const [toast, setToast] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(
    null
  );
  const [now, setNow] = useState(() => new Date());

  const [config, setConfig] = useState<SchoolConfig>(DEFAULT_SCHOOL_CONFIG);
  const [branding, setBranding] = useState<SchoolBranding>(DEFAULT_SCHOOL_BRANDING);
  const [lockedMonths, setLockedMonths] = useState<string[]>([]);
  const [qrGateConfig, setQrGateConfig] = useState<QrGateConfig>({
    enabled: false,
    secretCode: '',
    updatedBy: 'system'
  });
  const [staffShifts, setStaffShifts] = useState<StaffShiftOverride[]>([]);
  const [approvalDelegation, setApprovalDelegation] = useState<ApprovalDelegationConfig | null>(null);
  const [offlineModalOpen, setOfflineModalOpen] = useState(false);
  const [browserReminderEnabled, setBrowserReminderEnabledState] = useState(false);
  const [absensi, setAbsensi] = useState<Absensi[]>([]);
  const [pengajuan, setPengajuan] = useState<Pengajuan[]>([]);
  const [koreksiAbsen, setKoreksiAbsen] = useState<KoreksiAbsen[]>([]);
  const [pegawai, setPegawai] = useState<Pegawai[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [libur, setLibur] = useState<HariLibur[]>([]);
  const [pengumuman, setPengumuman] = useState<Pengumuman[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [showAllAnnouncements, setShowAllAnnouncements] = useState(false);
  const [markingAnnReadId, setMarkingAnnReadId] = useState<string | null>(null);

  const loginLockRef = useRef(false);
  const logoutLockRef = useRef(false);
  const refreshLockRef = useRef(false);
  const offlineSyncLockRef = useRef(false);
  const markingAnnLockRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback(
    (text: string, type: 'success' | 'error' | 'info' = 'success') => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      setToast({ text, type });
      toastTimerRef.current = window.setTimeout(() => {
        toastTimerRef.current = null;
        setToast(null);
      }, 4500);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    localStorage.setItem('absensi_dark', String(darkMode));
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  useEffect(() => {
    const id = window.setInterval(() => {
      const next = new Date();
      setNow(prev =>
        Math.floor(next.getTime() / 60000) !== Math.floor(prev.getTime() / 60000) ? next : prev
      );
    }, 15000);
    return () => window.clearInterval(id);
  }, []);

  const profileUidRef = useRef<string | undefined>(profile?.uid);
  useEffect(() => {
    profileUidRef.current = profile?.uid;
    if (profile?.uid) {
      setBrowserReminderEnabledState(getBrowserReminderEnabled(profile.uid));
    }
  }, [profile?.uid]);

  const refreshOfflineQueueState = useCallback((uid?: string) => {
    const targetUid = uid ?? profileUidRef.current;
    setOfflineQueue(targetUid ? readOfflineAttendanceQueue(targetUid) : []);
  }, []);

  useEffect(() => {
    if (!profile?.uid) {
      setSeenDecisionKeys([]);
      setSeenCorrectionKeys([]);
      setOfflineQueue([]);
      return;
    }
    refreshOfflineQueueState(profile.uid);

    let localDecisions: string[] = [];
    let localCorrections: string[] = [];
    try {
      const raw = localStorage.getItem(`absensi_seen_decisions_${profile.uid}`);
      const parsed = raw ? JSON.parse(raw) : [];
      localDecisions = Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
    } catch {
      localDecisions = [];
    }
    try {
      const rawKor = localStorage.getItem(`absensi_seen_corrections_${profile.uid}`);
      const parsedKor = rawKor ? JSON.parse(rawKor) : [];
      localCorrections = Array.isArray(parsedKor) ? parsedKor.filter((v): v is string => typeof v === 'string') : [];
    } catch {
      localCorrections = [];
    }

    const remoteDecisions = Array.isArray(privateInfo?.seenDecisionKeys)
      ? privateInfo.seenDecisionKeys
      : [];
    const remoteCorrections = Array.isArray(privateInfo?.seenCorrectionKeys)
      ? privateInfo.seenCorrectionKeys
      : [];

    const mergedDecisions = Array.from(new Set([...remoteDecisions, ...localDecisions])).slice(-100);
    const mergedCorrections = Array.from(new Set([...remoteCorrections, ...localCorrections])).slice(-100);
    setSeenDecisionKeys(mergedDecisions);
    setSeenCorrectionKeys(mergedCorrections);

    // One-time migration if localStorage had unseen keys not yet saved in Firestore
    const hasNewDecisions = mergedDecisions.some(k => !remoteDecisions.includes(k));
    const hasNewCorrections = mergedCorrections.some(k => !remoteCorrections.includes(k));
    if (privateInfo && (hasNewDecisions || hasNewCorrections)) {
      void saveSeenNotificationKeys(profile.uid, privateInfo, {
        ...(hasNewDecisions ? { seenDecisionKeys: mergedDecisions } : {}),
        ...(hasNewCorrections ? { seenCorrectionKeys: mergedCorrections } : {})
      })
        .then(updated => setPrivateInfo(updated))
        .catch(() => {
          // Silently retry next session if offline/quota
        });
    }
  }, [profile?.uid, privateInfo?.uid, refreshOfflineQueueState]);

  const refreshFailoverCount = useCallback(() => {
    setFailoverCount(readFailoverQueue().length);
  }, []);

  const tryAutoFlushFailoverQueue = useCallback(
    async (activeCfg?: SchoolConfig) => {
      const pending = readFailoverQueue();
      const token = getSheetsAccessToken();
      const spreadsheetId = activeCfg?.sheetsSpreadsheetId || getStoredSpreadsheetId();
      if (pending.length === 0 || !token || !spreadsheetId) return;

      setAutoSyncingQueue(true);
      try {
        const result = await flushFailoverQueue(token, spreadsheetId);
        setFailoverCount(result.remaining.length);
        if (result.sent > 0) {
          showToast(
            `${result.sent} data antrian failover berhasil disinkronkan otomatis ke Google Sheets.`,
            'success'
          );
        } else if (result.authError && result.lastError) {
          showToast(result.lastError, 'info');
        }
      } catch (err) {
        console.warn('Auto-flush failover queue failed:', err);
      } finally {
        setAutoSyncingQueue(false);
      }
    },
    [showToast]
  );

  const todayInfo = useMemo(
    () => getLocalDateAndTime(now, config.timezone),
    [now, config.timezone]
  );
  const isManagement = isManagementRole(profile?.role);
  const isDelegatedApprover = useMemo(
    () => Boolean(profile && isDelegationActiveOnDate(approvalDelegation, todayInfo.tanggal, profile.uid)),
    [profile, approvalDelegation, todayInfo.tanggal]
  );
  const canOpenAdminPanel = isManagement || isDelegatedApprover;

  const tryFlushOfflineAttendance = useCallback(
    async (
      activeProfile: UserProfile | null,
      activeCfg: SchoolConfig,
      currentAbsensi: Absensi[],
      notifyIfEmpty = false,
      shiftsOverride?: StaffShiftOverride[]
    ) => {
      if (!activeProfile?.uid || !navigator.onLine) return;
      if (offlineSyncLockRef.current) return;
      const queued = readOfflineAttendanceQueue(activeProfile.uid);
      if (queued.length === 0) {
        if (notifyIfEmpty) {
          showToast('Tidak ada antrian absensi offline yang menunggu.', 'info');
        }
        return;
      }

      offlineSyncLockRef.current = true;
      setSyncingOfflineQueue(true);
      try {
        const res = await flushOfflineAttendanceQueue({
          profile: activeProfile,
          config: activeCfg,
          existingToday: currentAbsensi,
          staffShifts: shiftsOverride ?? staffShifts,
          submitFn: recordAttendance
        });
        refreshOfflineQueueState(activeProfile.uid);
        if (res.syncedRecords.length > 0) {
          setAbsensi(prev => {
            const ids = new Set(prev.map(a => a.absenId));
            const merged = [...res.syncedRecords.filter(r => !ids.has(r.absenId)), ...prev];
            return merged.sort((a, b) => (b.waktuIso || '').localeCompare(a.waktuIso || ''));
          });
          showToast(
            `${res.sent} absensi offline berhasil disinkronkan ke database.`,
            'success'
          );
        } else if (res.remaining > 0) {
          showToast(
            `${res.remaining} absensi offline masih menunggu koneksi stabil atau kuota pulih.`,
            'info'
          );
        } else if (res.skippedDuplicate > 0) {
          showToast(
            `${res.skippedDuplicate} antrian offline dilewati karena absensi serupa sudah tercatat.`,
            'info'
          );
        }
      } catch (err) {
        console.warn('Offline attendance sync failed:', err);
      } finally {
        offlineSyncLockRef.current = false;
        setSyncingOfflineQueue(false);
        refreshFailoverCount();
      }
    },
    [refreshFailoverCount, refreshOfflineQueueState, showToast, staffShifts]
  );

  const computeRecentLoadedMonths = useCallback((timezone: string) => {
    const out = new Set<string>();
    const d = new Date();
    for (let i = 0; i < 3; i++) {
      // Use day 15 so timezone offsets never push the date into the previous month
      const tmp = new Date(d.getFullYear(), d.getMonth() - i, 15);
      out.add(getLocalDateAndTime(tmp, timezone).bulan);
    }
    return Array.from(out);
  }, []);

  const loadWorkspaceData = useCallback(
    async (activeProfile: UserProfile) => {
      if (refreshLockRef.current) return;
      refreshLockRef.current = true;
      setLoadingData(true);
      try {
        await seedInitialSchoolData(activeProfile);
        const [cfg, brand, locks, qrCfg, shifts, delegation] = await Promise.all([
          fetchSchoolConfig(),
          fetchSchoolBranding(),
          fetchPeriodLocks(),
          fetchQrGateConfig(),
          fetchStaffShifts(),
          fetchApprovalDelegation()
        ]);
        const currentDateStr = getLocalDateAndTime(new Date(), cfg.timezone).tanggal;
        const delegatedNow = isDelegationActiveOnDate(delegation, currentDateStr, activeProfile.uid);
        const data = await fetchAllAppData(activeProfile, delegatedNow);
        setConfig(cfg);
        setBranding(brand);
        setLockedMonths(locks.lockedMonths);
        setQrGateConfig(qrCfg);
        setStaffShifts(shifts);
        setApprovalDelegation(delegation);
        setAbsensi(data.absensi);
        setPengajuan(data.pengajuan);
        setKoreksiAbsen(data.koreksiAbsen);
        setPegawai(data.pegawai);
        setUsers(data.users);
        setLibur(data.libur);
        setPengumuman(data.pengumuman);
        setAuditLogs(data.auditLogs);
        setLoadedMonths(computeRecentLoadedMonths(cfg.timezone));
        setQuotaLimitHit(false);
        await tryFlushOfflineAttendance(activeProfile, cfg, data.absensi, false, shifts);
        await tryAutoFlushFailoverQueue(cfg);
      } catch (error) {
        if (isFirestoreQuotaError(error)) {
          setQuotaLimitHit(true);
          showToast(
            'Batas kuota Firestore tercapai. Data baru akan otomatis dialihkan ke Google Sheets atau antrian lokal.',
            'info'
          );
        } else {
          showToast(
            extractActionErrorMessage(error, 'Gagal memuat data dari database.'),
            'error'
          );
        }
      } finally {
        refreshFailoverCount();
        refreshOfflineQueueState(activeProfile.uid);
        refreshLockRef.current = false;
        setLoadingData(false);
      }
    },
    [
      computeRecentLoadedMonths,
      refreshFailoverCount,
      refreshOfflineQueueState,
      showToast,
      tryAutoFlushFailoverQueue,
      tryFlushOfflineAttendance
    ]
  );

  const refreshWorkspaceScopes = useCallback(
    async (scopes?: DataRefreshScope[]) => {
      if (!profile) return;
      if (!scopes || scopes.length === 0 || scopes.includes('all')) {
        await loadWorkspaceData(profile);
        return;
      }
      setLoadingData(true);
      try {
        const partial = await fetchScopedAppData(profile, scopes, isDelegatedApprover);
        if (partial.absensi !== undefined) {
          const cutoff90 = getNinetyDayCutoffDate();
          setAbsensi(prev => {
            // Preserve previously lazy-loaded records strictly older than the 90-day refresh window
            const incomingIds = new Set(partial.absensi!.map(a => a.absenId));
            const olderKept = prev.filter(a => a.tanggal < cutoff90 && !incomingIds.has(a.absenId));
            return [...partial.absensi!, ...olderKept].sort((a, b) =>
              (b.waktuIso || '').localeCompare(a.waktuIso || '')
            );
          });
        }
        if (partial.pengajuan !== undefined) setPengajuan(partial.pengajuan);
        if (partial.koreksiAbsen !== undefined) setKoreksiAbsen(partial.koreksiAbsen);
        if (partial.pegawai !== undefined) setPegawai(partial.pegawai);
        if (partial.users !== undefined) setUsers(partial.users);
        if (partial.libur !== undefined) setLibur(partial.libur);
        if (partial.pengumuman !== undefined) setPengumuman(partial.pengumuman);
        if (partial.auditLogs !== undefined) setAuditLogs(partial.auditLogs);
      } catch (error) {
        if (isFirestoreQuotaError(error)) {
          setQuotaLimitHit(true);
        } else {
          showToast(
            error instanceof Error ? error.message : 'Gagal memperbarui sebagian data.',
            'error'
          );
        }
      } finally {
        setLoadingData(false);
      }
    },
    [isDelegatedApprover, loadWorkspaceData, profile, showToast]
  );

  const handleLoadMonthAbsensi = useCallback(
    async (month: string) => {
      if (!profile || !/^\d{4}-\d{2}$/.test(month)) return;
      setLoadingMonth(true);
      try {
        const rows = await fetchAbsensiForMonth(profile, month, isDelegatedApprover);
        setAbsensi(prev => {
          const withoutMonth = prev.filter(a => a.bulan !== month);
          return [...rows, ...withoutMonth].sort((a, b) =>
            (b.waktuIso || '').localeCompare(a.waktuIso || '')
          );
        });
        setLoadedMonths(prev => (prev.includes(month) ? prev : [...prev, month]));
        showToast(`Arsip bulan ${month} berhasil dimuat (${rows.length} catatan).`, 'success');
      } catch (error) {
        showToast(
          error instanceof Error ? error.message : `Gagal memuat arsip bulan ${month}.`,
          'error'
        );
      } finally {
        setLoadingMonth(false);
      }
    },
    [isDelegatedApprover, profile, showToast]
  );

  useEffect(() => {
    const handleOnline = () => {
      void tryFlushOfflineAttendance(profile, config, absensi);
      void tryAutoFlushFailoverQueue(config);
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [absensi, config, profile, tryAutoFlushFailoverQueue, tryFlushOfflineAttendance]);

  const loadWorkspaceDataRef = useRef(loadWorkspaceData);
  const showToastRef = useRef(showToast);
  useEffect(() => {
    loadWorkspaceDataRef.current = loadWorkspaceData;
    showToastRef.current = showToast;
  }, [loadWorkspaceData, showToast]);

  useEffect(() => {
    let cancelled = false;
    const unsub = onAuthStateChanged(auth, async user => {
      if (cancelled) return;
      setFirebaseUser(user);
      if (user) {
        try {
          const { profile: userProfile, privateInfo: userPrivate } = await ensureUserProfile(user);
          if (cancelled) return;
          const linkResult = await tryAutoLinkPegawaiByEmail(user, userProfile, userPrivate);
          if (cancelled) return;
          setProfile(userProfile);
          setPrivateInfo(userPrivate);
          if (linkResult.linked && linkResult.pegawaiNama) {
            showToastRef.current(
              `Akun Anda otomatis tertaut ke data pegawai "${linkResult.pegawaiNama}".`,
              'success'
            );
          }
          await loadWorkspaceDataRef.current(userProfile);
        } catch (error) {
          if (!cancelled) {
            showToastRef.current(
              error instanceof Error ? error.message : 'Gagal menyiapkan profil akun.',
              'error'
            );
          }
        }
      } else {
        clearVerifiedTabsCache();
        setProfile(null);
        setPrivateInfo(null);
        setAbsensi([]);
        setPengajuan([]);
        setKoreksiAbsen([]);
        setPegawai([]);
        setUsers([]);
        setLibur([]);
        setPengumuman([]);
        setAuditLogs([]);
        setStaffShifts([]);
        setApprovalDelegation(null);
      }
      if (!cancelled) {
        setAuthReady(true);
      }
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, []);

  const handleGoogleLogin = async () => {
    if (loginLockRef.current || signingIn) return;
    loginLockRef.current = true;
    setSigningIn(true);
    try {
      await googleSignIn();
      showToast('Berhasil masuk ke Smart Absensi.', 'success');
    } catch (error) {
      showToast(formatGoogleAuthError(error, 'Gagal masuk dengan Google.'), 'error');
    } finally {
      loginLockRef.current = false;
      setSigningIn(false);
    }
  };

  const handleLogout = async () => {
    if (logoutLockRef.current || loggingOut) return;
    logoutLockRef.current = true;
    setLoggingOut(true);
    try {
      clearVerifiedTabsCache();
      await logoutFirebase();
      setActiveTab('home');
      setAdminInitialTab(undefined);
      showToast('Anda telah keluar dari aplikasi.', 'info');
    } catch (error) {
      showToast(extractActionErrorMessage(error, 'Gagal keluar dari sesi akun.'), 'error');
    } finally {
      logoutLockRef.current = false;
      setLoggingOut(false);
    }
  };

  const todaySchedule = useMemo(
    () =>
      resolveEffectiveStaffSchedule({
        config,
        staffShifts,
        userId: profile?.uid,
        nama: profile?.nama,
        date: now
      }),
    [config, staffShifts, profile?.uid, profile?.nama, now]
  );
  const liveEval = useMemo(
    () =>
      evaluateCheckInStatus(
        now,
        todaySchedule.jamMasuk,
        todaySchedule.toleransiMenit,
        config.timezone
      ),
    [now, todaySchedule.jamMasuk, todaySchedule.toleransiMenit, config.timezone]
  );

  const myAbsensi = useMemo(
    () => (profile ? absensi.filter(a => a.userId === profile.uid) : []),
    [absensi, profile]
  );
  const myQueuedToday = useMemo(
    () =>
      profile
        ? offlineQueue
            .filter(item => item.preview.tanggal === todayInfo.tanggal)
            .map(item => buildOfflinePreviewRecord(item, profile))
        : [],
    [offlineQueue, profile, todayInfo.tanggal]
  );
  const myToday = useMemo(() => {
    const base = myAbsensi.filter(a => a.tanggal === todayInfo.tanggal);
    const seenTypes = new Set(base.map(a => a.jenis));
    return [...base, ...myQueuedToday.filter(q => !seenTypes.has(q.jenis))];
  }, [myAbsensi, myQueuedToday, todayInfo.tanggal]);
  const myMasuk = myToday.find(a => a.jenis === 'MASUK') || null;
  const myPulang = myToday.find(a => a.jenis === 'PULANG') || null;
  const checkoutReminder = useMemo(
    () =>
      shouldShowCheckoutReminder({
        hasMasuk: Boolean(myMasuk),
        hasPulang: Boolean(myPulang),
        daySchedule: todaySchedule,
        currentMinutesSinceMidnight: todayInfo.minutesSinceMidnight,
        isAccountInactive: profile?.status === 'NONAKTIF'
      }),
    [myMasuk, myPulang, todaySchedule, todayInfo.minutesSinceMidnight, profile?.status]
  );
  const isTodayHoliday = useMemo(
    () => libur.some(l => l.tanggal === todayInfo.tanggal),
    [libur, todayInfo.tanggal]
  );
  const attendanceReminder = useMemo(
    () =>
      profile?.status === 'NONAKTIF'
        ? { kind: null as 'MASUK' | 'PULANG' | null, title: '', body: '', targetTime: '' }
        : computeAttendanceReminderState({
            now,
            timezone: config.timezone,
            isWorkDay: todaySchedule.aktif,
            isHoliday: isTodayHoliday,
            jamMasuk: todaySchedule.jamMasuk,
            jamPulang: todaySchedule.jamPulang,
            hasMasuk: Boolean(myMasuk),
            hasPulang: Boolean(myPulang)
          }),
    [profile?.status, now, config.timezone, todaySchedule, isTodayHoliday, myMasuk, myPulang]
  );

  useEffect(() => {
    if (!profile?.uid || !browserReminderEnabled || !attendanceReminder.kind) return;
    if (hasReminderFiredToday(profile.uid, todayInfo.tanggal, attendanceReminder.kind)) return;
    markReminderFiredToday(profile.uid, todayInfo.tanggal, attendanceReminder.kind);
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        new Notification(attendanceReminder.title, { body: attendanceReminder.body });
      } catch {
        showToast(`${attendanceReminder.title}: ${attendanceReminder.body}`, 'info');
      }
    } else {
      showToast(`${attendanceReminder.title}: ${attendanceReminder.body}`, 'info');
    }
  }, [profile?.uid, browserReminderEnabled, attendanceReminder, todayInfo.tanggal, showToast]);

  const handleToggleBrowserReminder = useCallback(async () => {
    if (!profile?.uid) return;
    if (browserReminderEnabled) {
      setBrowserReminderEnabled(profile.uid, false);
      setBrowserReminderEnabledState(false);
      showToast('Pengingat browser otomatis dinonaktifkan.', 'info');
      return;
    }
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      try {
        await Notification.requestPermission();
      } catch {
        // fallback gracefully to in-app toast reminders
      }
    }
    setBrowserReminderEnabled(profile.uid, true);
    setBrowserReminderEnabledState(true);
    showToast(
      typeof Notification !== 'undefined' && Notification.permission === 'granted'
        ? 'Pengingat browser otomatis aktif untuk jam masuk dan pulang.'
        : 'Pengingat otomatis aktif di dalam aplikasi saat halaman dibuka.',
      'success'
    );
  }, [profile?.uid, browserReminderEnabled, showToast]);
  const todayWorkDuration = useMemo(
    () =>
      computeTodayWorkDuration({
        masukWaktu: myMasuk?.waktuLokal,
        pulangWaktu: myPulang?.waktuLokal,
        currentTimeLokal: todayInfo.jamMenit
      }),
    [myMasuk?.waktuLokal, myPulang?.waktuLokal, todayInfo.jamMenit]
  );

  const leaveQuota = useMemo(
    () =>
      profile
        ? computeLeaveQuotaSummary({
            pengajuanList: pengajuan,
            userId: profile.uid,
            year: todayInfo.tanggal.slice(0, 4),
            kuotaTahunan: config.kuotaCutiTahunan,
            liburList: libur,
            dailySchedule: normalizeDailySchedule(config.dailySchedule, config)
          })
        : {
            year: todayInfo.tanggal.slice(0, 4),
            kuotaTahunan: config.kuotaCutiTahunan,
            cutiTerpakaiHari: 0,
            cutiMenungguHari: 0,
            sisaCutiHari: config.kuotaCutiTahunan,
            izinSakitLainCount: 0
          },
    [pengajuan, profile, todayInfo.tanggal, config, libur]
  );
  const myTotalMasuk = useMemo(
    () => myAbsensi.filter(a => a.jenis === 'MASUK').length,
    [myAbsensi]
  );
  const myLateCount = useMemo(
    () => myAbsensi.filter(a => a.jenis === 'MASUK' && a.statusKehadiran === 'TERLAMBAT').length,
    [myAbsensi]
  );

  const dailyTrends = useMemo(
    () => buildDailyTrends(absensi, pengajuan, 7, new Date(), config.timezone),
    [absensi, pengajuan, config.timezone]
  );
  const unitStats = useMemo(
    () => buildUnitStats(pegawai, absensi, todayInfo.tanggal),
    [pegawai, absensi, todayInfo.tanggal]
  );

  const isAccountInactive = profile?.status === 'NONAKTIF';

  const personalStreak = useMemo(
    () =>
      profile
        ? computePersonalAttendanceStreak({
            month: todayInfo.bulan,
            todayStr: todayInfo.tanggal,
            userId: profile.uid,
            matchNama: profile.nama,
            absensiList: absensi,
            pengajuanList: pengajuan,
            liburList: libur,
            dailySchedule: normalizeDailySchedule(config.dailySchedule, config),
            staffShifts
          })
        : null,
    [profile, todayInfo.bulan, todayInfo.tanggal, absensi, pengajuan, libur, config, staffShifts]
  );

  const pendingLeaveCount = useMemo(
    () => pengajuan.filter(p => p.status === 'MENUNGGU').length,
    [pengajuan]
  );

  const pendingCorrectionCount = useMemo(
    () => koreksiAbsen.filter(k => k.status === 'MENUNGGU').length,
    [koreksiAbsen]
  );

  const pendingApprovalCount = pendingLeaveCount + pendingCorrectionCount;

  const flaggedPendingCount = useMemo(() => {
    if (!canOpenAdminPanel) return 0;
    const queue = buildFlaggedAttendanceQueue(absensi, config, staffShifts);
    return summarizeFlaggedQueue(queue).pending;
  }, [canOpenAdminPanel, absensi, config, staffShifts]);

  const unseenDecisions = useMemo(
    () => (profile ? getUnseenLeaveDecisions(pengajuan, profile.uid, seenDecisionKeys) : []),
    [pengajuan, profile, seenDecisionKeys]
  );

  const unseenCorrectionDecisions = useMemo(
    () => (profile ? getUnseenCorrectionDecisions(koreksiAbsen, profile.uid, seenCorrectionKeys) : []),
    [koreksiAbsen, profile, seenCorrectionKeys]
  );

  const totalUnseenDecisionCount = unseenDecisions.length + unseenCorrectionDecisions.length;

  const todayMonitoring = useMemo(
    () =>
      canOpenAdminPanel
        ? buildTodayMonitoring(pegawai, absensi, pengajuan, todayInfo.tanggal)
        : null,
    [canOpenAdminPanel, pegawai, absensi, pengajuan, todayInfo.tanggal]
  );

  const handleDismissDecisions = useCallback(
    (ids?: string[]) => {
      if (!profile?.uid) return;
      const targets = ids
        ? unseenDecisions.filter(r => ids.includes(r.pengajuanId))
        : unseenDecisions;
      if (targets.length === 0) return;
      const next = Array.from(
        new Set([...seenDecisionKeys, ...targets.map(getDecisionNotificationKey)])
      ).slice(-100);
      setSeenDecisionKeys(next);
      try {
        localStorage.setItem(`absensi_seen_decisions_${profile.uid}`, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      void saveSeenNotificationKeys(profile.uid, privateInfo, { seenDecisionKeys: next })
        .then(updated => setPrivateInfo(updated))
        .catch(() => {
          // Keeps local cache if offline
        });
    },
    [privateInfo, profile?.uid, seenDecisionKeys, unseenDecisions]
  );

  const handleDismissCorrections = useCallback(
    (ids?: string[]) => {
      if (!profile?.uid) return;
      const targets = ids
        ? unseenCorrectionDecisions.filter(k => ids.includes(k.koreksiId))
        : unseenCorrectionDecisions;
      if (targets.length === 0) return;
      const next = Array.from(
        new Set([...seenCorrectionKeys, ...targets.map(getCorrectionDecisionNotificationKey)])
      ).slice(-100);
      setSeenCorrectionKeys(next);
      try {
        localStorage.setItem(`absensi_seen_corrections_${profile.uid}`, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      void saveSeenNotificationKeys(profile.uid, privateInfo, { seenCorrectionKeys: next })
        .then(updated => setPrivateInfo(updated))
        .catch(() => {
          // Keeps local cache if offline
        });
    },
    [privateInfo, profile?.uid, seenCorrectionKeys, unseenCorrectionDecisions]
  );

  const sortedAnnouncements = useMemo(() => sortAnnouncements(pengumuman), [pengumuman]);
  const unreadAnnouncements = useMemo(
    () =>
      profile
        ? sortedAnnouncements.filter(a => !(a.readBy || []).includes(profile.uid))
        : [],
    [sortedAnnouncements, profile]
  );
  const unreadAnnouncementCount = unreadAnnouncements.length;
  const headerNotifCount =
    totalUnseenDecisionCount +
    unreadAnnouncementCount +
    (checkoutReminder.show ? 1 : 0) +
    (canOpenAdminPanel ? (pendingApprovalCount > 0 ? 1 : 0) + (flaggedPendingCount > 0 ? 1 : 0) : 0);

  const handleMarkAnnouncementRead = useCallback(
    async (item: Pengumuman) => {
      if (!profile?.uid || markingAnnLockRef.current) return;
      if ((item.readBy || []).includes(profile.uid)) return;
      markingAnnLockRef.current = true;
      setMarkingAnnReadId(item.pengumumanId);
      try {
        await markPengumumanAsRead(profile, item.pengumumanId);
        setPengumuman(prev =>
          prev.map(p =>
            p.pengumumanId === item.pengumumanId
              ? {
                  ...p,
                  readBy: Array.from(new Set([...(p.readBy || []), profile.uid]))
                }
              : p
          )
        );
        showToast('Pengumuman ditandai sudah dibaca.', 'success');
      } catch (error) {
        showToast(
          extractActionErrorMessage(error, 'Gagal menyimpan status baca pengumuman.'),
          'error'
        );
      } finally {
        markingAnnLockRef.current = false;
        setMarkingAnnReadId(null);
      }
    },
    [profile, showToast]
  );

  const cardClass = darkMode
    ? 'bg-slate-900 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200/90 text-slate-900';
  const muted = darkMode ? 'text-slate-400' : 'text-slate-500';

  if (!authReady) {
    return (
      <div
        className={`min-h-screen flex items-center justify-center ${
          darkMode ? 'bg-slate-950 text-slate-200' : 'bg-[#f4f7f5] text-slate-700'
        }`}
      >
        <div className="flex flex-col items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-emerald-700 text-white flex items-center justify-center shadow-sm">
            <School className="w-6 h-6" />
          </div>
          <div className="flex items-center gap-2 text-sm font-semibold">
            <span className="w-4 h-4 border-2 border-emerald-600 border-t-transparent rounded-full animate-spin" />
            <span>Menyiapkan Smart Absensi...</span>
          </div>
        </div>
      </div>
    );
  }

  if (!firebaseUser || !profile) {
    return (
      <div
        className={`min-h-screen flex flex-col justify-between transition-colors bg-grid-architectural ${
          darkMode ? 'bg-slate-950 text-slate-100' : 'bg-[#f4f7f5] text-slate-900'
        }`}
      >
        {/* Subtle top atmospheric wash */}
        <div
          aria-hidden="true"
          className={`pointer-events-none fixed inset-x-0 top-0 h-80 ${
            darkMode
              ? 'bg-gradient-to-b from-emerald-950/35 to-transparent'
              : 'bg-gradient-to-b from-emerald-100/55 to-transparent'
          }`}
        />

        {/* Top Bar */}
        <header className="relative z-10 w-full max-w-6xl mx-auto px-4 sm:px-6 pt-4 sm:pt-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 bg-emerald-700 rounded-xl flex items-center justify-center text-white shadow-sm shrink-0">
              <School className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-extrabold tracking-tight truncate">Smart Absensi</p>
              <p className={`text-xs font-medium truncate ${darkMode ? 'text-emerald-400' : 'text-emerald-800'}`}>
                SD Negeri Tangerang 6
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setDarkMode(d => !d)}
            aria-label={darkMode ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
            className={`min-h-[44px] min-w-[44px] px-3 rounded-xl border inline-flex items-center justify-center gap-2 text-xs font-semibold transition ${
              darkMode
                ? 'bg-slate-900 border-slate-800 text-amber-400 hover:bg-slate-800'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 shadow-xs'
            }`}
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            <span className="hidden sm:inline">{darkMode ? 'Mode Terang' : 'Mode Gelap'}</span>
          </button>
        </header>

        {/* Main Asymmetric Portal */}
        <main className="relative z-10 w-full max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-10 flex-1 flex items-center">
          <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
            {/* Auth Card — prioritized on mobile first or ordered cleanly */}
            <div className="lg:col-span-5 lg:order-2">
              <div
                className={`rounded-2xl p-6 sm:p-8 border shadow-sm space-y-6 ${
                  darkMode
                    ? 'bg-slate-900/95 border-slate-800 text-slate-100'
                    : 'bg-white border-slate-200/90 text-slate-900'
                }`}
              >
                <div className="space-y-2">
                  <p
                    className={`text-[11px] font-bold uppercase tracking-widest ${
                      darkMode ? 'text-emerald-400' : 'text-emerald-700'
                    }`}
                  >
                    Autentikasi Pegawai
                  </p>
                  <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight">
                    Masuk ke Workspace
                  </h2>
                  <p className={`text-xs sm:text-sm leading-relaxed ${muted}`}>
                    Gunakan akun Google resmi sekolah untuk mencatat kehadiran, mengajukan izin, dan mengakses rekap bulanan.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleGoogleLogin}
                  disabled={signingIn}
                  className={`w-full min-h-[48px] py-3 px-5 rounded-xl border font-bold text-sm shadow-xs transition-all active:scale-[0.99] flex items-center justify-center gap-3 disabled:opacity-60 ${
                    darkMode
                      ? 'bg-white hover:bg-slate-100 text-slate-900 border-white'
                      : 'bg-emerald-700 hover:bg-emerald-800 text-white border-emerald-700'
                  }`}
                >
                  {signingIn ? (
                    <span className="w-5 h-5 border-2 border-current border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <span className="w-6 h-6 rounded-md bg-white flex items-center justify-center shrink-0 shadow-2xs">
                      <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          fill="#4285F4"
                          d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                        />
                        <path
                          fill="#34A853"
                          d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                        />
                        <path
                          fill="#EA4335"
                          d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                        />
                      </svg>
                    </span>
                  )}
                  <span>{signingIn ? 'Menghubungkan...' : 'Masuk dengan Google'}</span>
                </button>

                <PWAInstallButton variant="card" />

                <div
                  className={`pt-4 border-t flex items-start gap-2.5 text-xs ${
                    darkMode ? 'border-slate-800 text-slate-400' : 'border-slate-100 text-slate-500'
                  }`}
                >
                  <Lock className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    Akses berbasis peran pegawai dengan sinkronisasi Cloud Firestore dan cadangan Google Sheets.
                  </p>
                </div>
              </div>
            </div>

            {/* Institutional Editorial Showcase */}
            <div className="lg:col-span-7 lg:order-1 space-y-6">
              <div className="space-y-3">
                <p
                  className={`text-xs font-bold uppercase tracking-widest ${
                    darkMode ? 'text-emerald-400' : 'text-emerald-700'
                  }`}
                >
                  Portal Kehadiran Digital · SD Negeri Tangerang 6
                </p>
                <h1 className="text-3xl sm:text-4xl lg:text-[2.65rem] font-extrabold tracking-tight leading-[1.12]">
                  Kehadiran Pegawai Sekolah yang Presisi, Cepat, dan Terverifikasi.
                </h1>
                <p className={`text-sm sm:text-base leading-relaxed max-w-2xl ${muted}`}>
                  Dirancang untuk guru dan tenaga kependidikan dengan validasi geofencing GPS, verifikasi selfie bertanda waktu, tanda tangan digital, serta persetujuan izin terpusat.
                </p>
              </div>

              <div
                className={`divide-y border-y ${
                  darkMode ? 'divide-slate-800 border-slate-800' : 'divide-slate-200/80 border-slate-200/80'
                }`}
              >
                <div className="py-3.5 flex items-start gap-3.5">
                  <div
                    className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                      darkMode ? 'bg-emerald-950 text-emerald-400' : 'bg-emerald-100/80 text-emerald-800'
                    }`}
                  >
                    <MapPin className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold">Geofencing GPS &amp; QR Gerbang Sekolah</h3>
                    <p className={`text-xs mt-0.5 leading-relaxed ${muted}`}>
                      Verifikasi radius lokasi sekolah secara otomatis dengan opsi mode indoor terkontrol dan antrian offline saat sinyal lemah.
                    </p>
                  </div>
                </div>

                <div className="py-3.5 flex items-start gap-3.5">
                  <div
                    className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                      darkMode ? 'bg-emerald-950 text-emerald-400' : 'bg-emerald-100/80 text-emerald-800'
                    }`}
                  >
                    <Clock className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold">Evaluasi Jam Kerja &amp; Shift Otomatis</h3>
                    <p className={`text-xs mt-0.5 leading-relaxed ${muted}`}>
                      Penentuan status tepat waktu, menit keterlambatan, durasi kerja harian, hingga jadwal piket atau shift khusus per pegawai.
                    </p>
                  </div>
                </div>

                <div className="py-3.5 flex items-start gap-3.5">
                  <div
                    className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                      darkMode ? 'bg-emerald-950 text-emerald-400' : 'bg-emerald-100/80 text-emerald-800'
                    }`}
                  >
                    <ShieldCheck className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold">Rekap Resmi Excel (.xlsx) &amp; Kartu PDF</h3>
                    <p className={`text-xs mt-0.5 leading-relaxed ${muted}`}>
                      Laporan kehadiran bulanan lengkap dengan kop sekolah, tanda tangan pimpinan, serta cadangan failover ke Google Sheets.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </main>

        {/* Quiet Institutional Footer */}
        <footer className={`relative z-10 w-full max-w-6xl mx-auto px-4 sm:px-6 pb-5 text-xs ${muted}`}>
          <p>SD Negeri Tangerang 6 · Sistem Informasi Kehadiran &amp; Manajemen Pegawai</p>
        </footer>
      </div>
    );
  }

  return (
    <div
      className={`min-h-screen flex flex-col transition-colors ${
        darkMode ? 'bg-slate-950 text-slate-100' : 'bg-[#f4f7f5] text-slate-900'
      }`}
    >
      {/* Header */}
      <header
        className={`sticky top-0 z-40 border-b backdrop-blur-md ${
          darkMode
            ? 'bg-slate-900/95 border-slate-800 text-slate-100'
            : 'bg-emerald-950/95 border-emerald-900 text-white'
        }`}
      >
        <div className="max-w-6xl mx-auto px-3 sm:px-4 h-14 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-9 h-9 bg-emerald-600 rounded-xl flex items-center justify-center text-white shrink-0 shadow-xs">
              <School className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="font-extrabold text-sm sm:text-base leading-tight tracking-tight truncate">
                Smart Absensi
              </h1>
              <p className={`text-[11px] font-medium truncate ${darkMode ? 'text-emerald-400' : 'text-emerald-200'}`}>
                {config.schoolName}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <div className="hidden sm:flex">
              <PWAInstallButton variant="header" />
            </div>
            <button
              type="button"
              onClick={() => setNotifOpen(true)}
              aria-label="Buka pusat notifikasi"
              className={`relative min-h-[40px] min-w-[40px] p-2 rounded-xl transition flex items-center justify-center ${
                darkMode ? 'bg-slate-800 hover:bg-slate-700 text-slate-200' : 'bg-emerald-900/90 hover:bg-emerald-800 text-emerald-100'
              }`}
            >
              <Bell className="w-4 h-4" />
              {headerNotifCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-extrabold tabular-nums flex items-center justify-center shadow-xs">
                  {headerNotifCount > 9 ? '9+' : headerNotifCount}
                </span>
              )}
            </button>
            <button
              type="button"
              disabled={loadingData || loggingOut}
              onClick={() => loadWorkspaceData(profile)}
              aria-label="Muat ulang data"
              className={`min-h-[40px] min-w-[40px] p-2 rounded-xl transition flex items-center justify-center disabled:opacity-60 disabled:cursor-not-allowed ${
                darkMode ? 'bg-slate-800 hover:bg-slate-700 text-slate-200' : 'bg-emerald-900/90 hover:bg-emerald-800 text-emerald-100'
              }`}
            >
              <RefreshCw className={`w-4 h-4 ${loadingData ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => setDarkMode(d => !d)}
              aria-label={darkMode ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
              className={`min-h-[40px] min-w-[40px] p-2 rounded-xl transition flex items-center justify-center ${
                darkMode ? 'bg-slate-800 hover:bg-slate-700 text-amber-400' : 'bg-emerald-900/90 hover:bg-emerald-800 text-amber-300'
              }`}
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <div className="hidden md:block text-right pl-1.5 pr-1">
              <p className="font-bold text-xs leading-tight">{profile.nama}</p>
              <span
                className={`text-[11px] font-semibold ${
                  isAccountInactive
                    ? 'text-red-300'
                    : darkMode
                      ? 'text-emerald-400'
                      : 'text-emerald-200'
                }`}
              >
                {formatRoleLabel(profile.role)}
                {isAccountInactive ? ' · NONAKTIF' : ''}
              </span>
            </div>
            <button
              type="button"
              disabled={loggingOut}
              onClick={handleLogout}
              className={`min-h-[40px] px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition disabled:opacity-60 disabled:cursor-not-allowed ${
                darkMode ? 'bg-slate-800 text-red-400 hover:bg-slate-700' : 'bg-emerald-900/90 text-emerald-100 hover:bg-emerald-800'
              }`}
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">{loggingOut ? 'Keluar...' : 'Keluar'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Primary Navigation (Desktop / Tablet) */}
      <nav
        aria-label="Navigasi utama"
        className={`hidden sm:block sticky top-[57px] z-30 border-b backdrop-blur-md ${
          darkMode ? 'bg-slate-900/95 border-slate-800' : 'bg-white/95 border-slate-200/90'
        }`}
      >
        <div className="max-w-6xl mx-auto px-4 py-1.5 flex gap-1.5 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('home')}
            className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-2 whitespace-nowrap transition ${
              activeTab === 'home'
                ? 'bg-emerald-700 text-white shadow-xs'
                : darkMode
                  ? 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <Calendar className="w-4 h-4" /> Beranda
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('absen')}
            className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-2 whitespace-nowrap transition ${
              activeTab === 'absen'
                ? 'bg-emerald-700 text-white shadow-xs'
                : darkMode
                  ? 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <UserCheck className="w-4 h-4" /> Catat Absen
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('request')}
            className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-2 whitespace-nowrap transition ${
              activeTab === 'request'
                ? 'bg-emerald-700 text-white shadow-xs'
                : darkMode
                  ? 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <FileText className="w-4 h-4" /> Izin &amp; Koreksi
            {totalUnseenDecisionCount > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold tabular-nums leading-none ${
                  activeTab === 'request'
                    ? 'bg-white text-emerald-800'
                    : 'bg-sky-600 text-white'
                }`}
              >
                {totalUnseenDecisionCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-2 whitespace-nowrap transition ${
              activeTab === 'profile'
                ? 'bg-emerald-700 text-white shadow-xs'
                : darkMode
                  ? 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <UserIcon className="w-4 h-4" /> Kalender & Profil
          </button>
          {canOpenAdminPanel && (
            <button
              type="button"
              onClick={() => {
                setAdminInitialTab(undefined);
                setActiveTab('admin');
              }}
              className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-2 whitespace-nowrap transition ${
                activeTab === 'admin'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : darkMode
                    ? 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Shield className="w-4 h-4" />{' '}
              {isDelegatedApprover && !isManagement ? 'Panel Plh. Kepsek' : 'Panel Pimpinan & Ekspor'}
              {pendingApprovalCount > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold tabular-nums leading-none ${
                    activeTab === 'admin'
                      ? 'bg-white text-emerald-800'
                      : 'bg-amber-500 text-white'
                  }`}
                >
                  {pendingApprovalCount}
                </span>
              )}
            </button>
          )}
        </div>
      </nav>

      {/* Main Content */}
      <main className="max-w-6xl mx-auto px-3 sm:px-4 py-4 sm:py-6 pb-20 sm:pb-8 flex-1 w-full space-y-4 sm:space-y-5">
        <div className="sm:hidden">
          <PWAInstallButton variant="card" />
        </div>
        {offlineQueue.length > 0 && (
          <div
            role="status"
            className={`rounded-2xl p-3.5 sm:p-4 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              darkMode
                ? 'bg-amber-950/40 border-amber-700 text-amber-200'
                : 'bg-amber-50 border-amber-300 text-amber-950'
            }`}
          >
            <div className="flex items-start gap-2.5 text-xs">
              <RefreshCw
                className={`w-4 h-4 text-amber-600 shrink-0 mt-0.5 ${syncingOfflineQueue ? 'animate-spin' : ''}`}
              />
              <div>
                <p className="font-extrabold">
                  {syncingOfflineQueue
                    ? 'Menyinkronkan Antrian Absensi Offline...'
                    : `${offlineQueue.length} Absensi Tersimpan di Antrian Offline`}
                </p>
                <p className="opacity-90">
                  Absensi akan dikirim otomatis ke database saat koneksi internet kembali stabil.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={syncingOfflineQueue || (typeof navigator !== 'undefined' && !navigator.onLine)}
              onClick={() => void tryFlushOfflineAttendance(profile, config, absensi, true)}
              className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white rounded-xl text-xs font-bold whitespace-nowrap shrink-0"
            >
              {syncingOfflineQueue ? 'Menyinkronkan...' : 'Sinkronkan Sekarang'}
            </button>
          </div>
        )}
        {isAccountInactive && (
          <div
            role="alert"
            className={`rounded-2xl p-4 border flex items-start gap-3 ${
              darkMode
                ? 'bg-red-950/50 border-red-700 text-red-100'
                : 'bg-red-50 border-red-300 text-red-950'
            }`}
          >
            <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
            <div className="text-xs space-y-1">
              <p className="font-extrabold text-sm">Akun Anda Saat Ini Berstatus Nonaktif</p>
              <p className="opacity-90">
                Pencatatan kehadiran baru dan pengajuan izin/cuti sedang dinonaktifkan sementara. Anda masih dapat melihat riwayat serta kalender pribadi. Hubungi Operator TU atau Kepala Sekolah apabila status perlu diaktifkan kembali.
              </p>
            </div>
          </div>
        )}
        {(quotaLimitHit || failoverCount > 0) && (
          <div
            className={`rounded-2xl p-4 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              darkMode
                ? 'bg-amber-950/40 border-amber-700 text-amber-200'
                : 'bg-amber-50 border-amber-300 text-amber-950'
            }`}
          >
            <div className="flex items-start gap-3">
              <FileSpreadsheet className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="text-xs space-y-0.5">
                <p className="font-extrabold">
                  {autoSyncingQueue
                    ? 'Menyinkronkan Antrian Failover secara Otomatis...'
                    : quotaLimitHit
                      ? 'Mode Failover Google Sheets Aktif (Batas Kuota Firestore Tercapai)'
                      : `${failoverCount} Data Tersimpan di Antrian Failover Lokal`}
                </p>
                <p className="opacity-90">
                  {autoSyncingQueue
                    ? 'Sedang mengirim data antrian lokal ke Google Sheets Anda.'
                    : quotaLimitHit
                      ? 'Data absensi dan pengajuan baru tetap aman dialihkan ke Google Sheets (atau antrian lokal).'
                      : 'Antrian akan disinkronkan otomatis saat izin Google Sheets aktif atau kuota pulih.'}
                </p>
              </div>
            </div>
            {isManagement && (
              <button
                type="button"
                onClick={() => {
                  setAdminInitialTab('sheets');
                  setActiveTab('admin');
                }}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold whitespace-nowrap shrink-0"
              >
                Kelola Google Sheets
              </button>
            )}
          </div>
        )}

        {activeTab === 'home' && (
          <div className="space-y-5">
            {(unseenDecisions.length > 0 || unseenCorrectionDecisions.length > 0) && (
              <div
                className={`rounded-2xl p-4 sm:p-5 border shadow-xs space-y-3 ${
                  darkMode
                    ? 'bg-slate-900 border-sky-800/80 text-slate-100'
                    : 'bg-sky-50/80 border-sky-200 text-sky-950'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Bell className="w-4 h-4 text-sky-600" />
                    <h2 className="font-extrabold text-sm tabular-nums">
                      Pembaruan Keputusan Pengajuan &amp; Koreksi ({totalUnseenDecisionCount})
                    </h2>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setActiveTab('request')}
                      className="text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:underline"
                    >
                      Lihat Riwayat
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        handleDismissDecisions();
                        handleDismissCorrections();
                      }}
                      className="text-xs font-bold opacity-75 hover:opacity-100"
                    >
                      Tandai Dibaca
                    </button>
                  </div>
                </div>
                <div className="space-y-2">
                  {unseenDecisions.slice(0, 3).map(req => {
                    const approved = req.status === 'DISETUJUI';
                    return (
                      <div
                        key={req.pengajuanId}
                        className={`p-3 rounded-xl border flex items-start gap-2.5 text-xs ${
                          approved
                            ? darkMode
                              ? 'bg-emerald-950/40 border-emerald-800 text-emerald-100'
                              : 'bg-white border-emerald-200 text-emerald-950'
                            : darkMode
                              ? 'bg-red-950/40 border-red-800 text-red-100'
                              : 'bg-white border-red-200 text-red-950'
                        }`}
                      >
                        {approved ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        ) : (
                          <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                        )}
                        <div>
                          <p className="font-bold">
                            {req.jenis} ({req.tanggalMulai} s.d. {req.tanggalSelesai}) —{' '}
                            {approved ? 'DISETUJUI' : 'DITOLAK'}
                          </p>
                          <p className="opacity-85">
                            Oleh {req.diprosesOleh || 'Pimpinan Sekolah'}
                            {req.catatanAdmin ? `: "${req.catatanAdmin}"` : ''}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                  {unseenCorrectionDecisions.slice(0, 3).map(kor => {
                    const approved = kor.status === 'DISETUJUI';
                    return (
                      <div
                        key={kor.koreksiId}
                        className={`p-3 rounded-xl border flex items-start gap-2.5 text-xs ${
                          approved
                            ? darkMode
                              ? 'bg-emerald-950/40 border-emerald-800 text-emerald-100'
                              : 'bg-white border-emerald-200 text-emerald-950'
                            : darkMode
                              ? 'bg-red-950/40 border-red-800 text-red-100'
                              : 'bg-white border-red-200 text-red-950'
                        }`}
                      >
                        {approved ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        ) : (
                          <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                        )}
                        <div>
                          <p className="font-bold">
                            Koreksi Absen {kor.jenis} ({kor.tanggal} {kor.waktuLokal} WIB) —{' '}
                            {approved ? 'DISETUJUI & DICATAT KE LOG' : 'DITOLAK'}
                          </p>
                          <p className="opacity-85">
                            Oleh {kor.diprosesOleh || 'Pimpinan Sekolah'}
                            {kor.catatanAdmin ? `: "${kor.catatanAdmin}"` : ''}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {!myMasuk &&
              todaySchedule.aktif &&
              !checkHolidayOrOffDay(todayInfo.tanggal, libur, todaySchedule).isHolidayOrOff &&
              !isAccountInactive && (
              <div
                className={`rounded-2xl p-4 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs ${
                  darkMode
                    ? 'bg-amber-950/35 border-amber-800/80 text-amber-100'
                    : 'bg-amber-50 border-amber-200 text-amber-950'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      darkMode ? 'bg-amber-900/60 text-amber-300' : 'bg-amber-100 text-amber-700'
                    }`}
                  >
                    <Bell className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="font-extrabold text-sm">
                      Pengingat Absensi Masuk ({todaySchedule.dayLabel})
                    </h2>
                    <p className={`text-xs mt-0.5 tabular-nums ${darkMode ? 'text-amber-200/80' : 'text-amber-800'}`}>
                      Jadwal {todaySchedule.jamMasuk}–{todaySchedule.jamPulang} WIB (batas tepat waktu{' '}
                      {liveEval.batasWaktu}). Anda belum absen masuk hari ini.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('absen')}
                  className="min-h-[40px] px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs rounded-xl shadow-xs whitespace-nowrap inline-flex items-center justify-center gap-1.5 transition shrink-0"
                >
                  <span>Absen Sekarang</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {checkoutReminder.show && (
              <div
                className={`rounded-2xl p-4 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs ${
                  darkMode
                    ? 'bg-sky-950/35 border-sky-800/80 text-sky-100'
                    : 'bg-sky-50 border-sky-200 text-sky-950'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      darkMode ? 'bg-sky-900/60 text-sky-300' : 'bg-sky-100 text-sky-700'
                    }`}
                  >
                    <LogOut className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="font-extrabold text-sm">
                      Pengingat Absen Pulang ({todaySchedule.dayLabel})
                    </h2>
                    <p className={`text-xs mt-0.5 tabular-nums ${darkMode ? 'text-sky-200/80' : 'text-sky-800'}`}>
                      Waktu pulang pukul {checkoutReminder.jamPulang} WIB sudah tiba
                      {checkoutReminder.pastMinutes > 0
                        ? ` (${checkoutReminder.pastMinutes} menit lewat jadwal)`
                        : ''}
                      . Jangan lupa mencatat absen pulang sebelum meninggalkan sekolah.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('absen')}
                  className="min-h-[40px] px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs rounded-xl shadow-xs whitespace-nowrap inline-flex items-center justify-center gap-1.5 transition shrink-0"
                >
                  <span>Absen Pulang</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Hero Summary */}
            <div className="relative overflow-hidden bg-gradient-to-br from-emerald-950 via-emerald-900 to-teal-950 rounded-2xl p-5 sm:p-7 text-white border border-emerald-800/70 shadow-sm space-y-5">
              <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-hero-mesh opacity-60" />
              <div className="relative z-10 flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold tracking-wide text-emerald-200/95 flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
                    <span className="uppercase">
                      {todaySchedule.dayLabel}, {todayInfo.tanggal}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {todaySchedule.aktif
                        ? `Jam ${todaySchedule.jamMasuk}–${todaySchedule.jamPulang} (Toleransi ${todaySchedule.toleransiMenit} mnt)`
                        : 'Hari Non-Aktif / Libur Rutin'}
                    </span>
                    {todaySchedule.overrideLabel && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-bold text-amber-200">
                          {todaySchedule.isStaffShift ? 'Shift Khusus' : 'Jadwal Khusus'}: {todaySchedule.overrideLabel}
                        </span>
                      </>
                    )}
                  </div>
                  <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                    Selamat datang, {profile.nama}
                  </h2>
                </div>
                <div className="px-3.5 py-2 rounded-xl bg-white/10 border border-white/15 text-xs font-semibold inline-flex items-center gap-2 font-mono tabular-nums">
                  <Clock className="w-3.5 h-3.5 text-emerald-300" />
                  <span>Batas Tepat Waktu {liveEval.batasWaktu}</span>
                </div>
              </div>

              <div className="relative z-10 grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
                <div className="bg-white/10 backdrop-blur-sm rounded-xl p-4 sm:p-5 border border-white/15 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] uppercase tracking-wider font-bold text-emerald-200">
                      Absen Masuk
                    </p>
                    {myMasuk ? (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const { downloadAttendanceProofPdf } = await import('./utils/exports');
                            downloadAttendanceProofPdf(myMasuk, config, profile.nama, branding);
                            showToast('Kartu bukti absen masuk PDF berhasil diunduh.', 'success');
                          } catch (error) {
                            showToast(
                              extractActionErrorMessage(error, 'Gagal membuat bukti absen PDF.'),
                              'error'
                            );
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold inline-flex items-center gap-1 transition"
                      >
                        <Download className="w-3 h-3" /> Bukti PDF
                      </button>
                    ) : (
                      !isAccountInactive && (
                        <button
                          type="button"
                          onClick={() => setActiveTab('absen')}
                          className="text-[11px] font-bold text-emerald-200 hover:text-white inline-flex items-center gap-1 transition"
                        >
                          Catat <ArrowRight className="w-3 h-3" />
                        </button>
                      )
                    )}
                  </div>
                  {myMasuk ? (
                    <>
                      <p className="text-2xl font-extrabold font-mono tabular-nums tracking-tight flex items-center gap-2">
                        <CheckCircle2 className="w-5 h-5 text-emerald-300 shrink-0" />
                        <span>{myMasuk.waktuLokal} WIB</span>
                      </p>
                      <p className="text-xs font-medium text-emerald-100/90 tabular-nums">
                        {myMasuk.statusKehadiran === 'TERLAMBAT'
                          ? `Terlambat ${myMasuk.terlambatMenit} menit`
                          : 'Tepat Waktu'}{' '}
                        · Jarak {myMasuk.jarakM} m
                      </p>
                    </>
                  ) : (
                    <p className="text-lg font-bold text-emerald-100/80">Belum Tercatat</p>
                  )}
                </div>

                <div className="bg-white/10 backdrop-blur-sm rounded-xl p-4 sm:p-5 border border-white/15 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] uppercase tracking-wider font-bold text-emerald-200">
                      Absen Pulang
                    </p>
                    {myPulang ? (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const { downloadAttendanceProofPdf } = await import('./utils/exports');
                            downloadAttendanceProofPdf(myPulang, config, profile.nama, branding);
                            showToast('Kartu bukti absen pulang PDF berhasil diunduh.', 'success');
                          } catch (error) {
                            showToast(
                              extractActionErrorMessage(error, 'Gagal membuat bukti absen PDF.'),
                              'error'
                            );
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold inline-flex items-center gap-1 transition"
                      >
                        <Download className="w-3 h-3" /> Bukti PDF
                      </button>
                    ) : (
                      myMasuk &&
                      !isAccountInactive && (
                        <button
                          type="button"
                          onClick={() => setActiveTab('absen')}
                          className="text-[11px] font-bold text-emerald-200 hover:text-white inline-flex items-center gap-1 transition"
                        >
                          Catat <ArrowRight className="w-3 h-3" />
                        </button>
                      )
                    )}
                  </div>
                  {myPulang ? (
                    <>
                      <p className="text-2xl font-extrabold font-mono tabular-nums tracking-tight flex items-center gap-2">
                        <CheckCircle2 className="w-5 h-5 text-emerald-300 shrink-0" />
                        <span>{myPulang.waktuLokal} WIB</span>
                      </p>
                      <p className="text-xs font-medium text-emerald-100/90 tabular-nums">
                        Jarak {myPulang.jarakM} m ({myPulang.statusLokasi})
                        {todayWorkDuration.minutes > 0 && ` · Durasi Kerja ${todayWorkDuration.formatted}`}
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="text-lg font-bold text-emerald-100/80">Belum Tercatat</p>
                      {myMasuk && (
                        <p className="text-xs font-medium text-emerald-100/85 tabular-nums">
                          Durasi berjalan: {todayWorkDuration.formatted} (sejak {myMasuk.waktuLokal} WIB)
                        </p>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Personal KPIs */}
            <div className={`rounded-2xl p-4 sm:p-6 border shadow-xs space-y-4 ${cardClass}`}>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base sm:text-lg font-bold tracking-tight flex items-center gap-2">
                  <Award className="w-5 h-5 text-emerald-600" /> Ringkasan Kehadiran Pribadi
                </h3>
                <span className={`text-xs font-mono tabular-nums ${muted}`}>
                  {todayInfo.bulan}
                </span>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 tabular-nums">
                <div
                  className={`p-4 rounded-xl border ${
                    darkMode ? 'bg-slate-800/50 border-slate-800' : 'bg-slate-50/75 border-slate-200/80'
                  }`}
                >
                  <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                    Total Hadir
                  </p>
                  <p className="text-2xl font-extrabold tracking-tight mt-1">{myTotalMasuk} Hari</p>
                </div>
                <div
                  className={`p-4 rounded-xl border ${
                    darkMode ? 'bg-slate-800/50 border-slate-800' : 'bg-slate-50/75 border-slate-200/80'
                  }`}
                >
                  <p className="text-[11px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                    Terlambat
                  </p>
                  <p className="text-2xl font-extrabold tracking-tight mt-1">{myLateCount} Kali</p>
                </div>
                <div
                  className={`p-4 rounded-xl border ${
                    darkMode ? 'bg-slate-800/50 border-slate-800' : 'bg-slate-50/75 border-slate-200/80'
                  }`}
                >
                  <p className="text-[11px] font-bold uppercase tracking-wider text-teal-600 dark:text-teal-400">
                    Sisa Cuti
                  </p>
                  <p className="text-2xl font-extrabold tracking-tight mt-1">
                    {leaveQuota.sisaCutiHari} Hari
                  </p>
                  <p className={`text-[11px] mt-0.5 ${muted}`}>
                    Terpakai {leaveQuota.cutiTerpakaiHari}/{leaveQuota.kuotaTahunan} hari kerja
                  </p>
                </div>
                <div
                  className={`p-4 rounded-xl border ${
                    darkMode ? 'bg-slate-800/50 border-slate-800' : 'bg-slate-50/75 border-slate-200/80'
                  }`}
                >
                  <p className="text-[11px] font-bold uppercase tracking-wider text-sky-600 dark:text-sky-400">
                    Izin/Sakit/Tugas
                  </p>
                  <p className="text-2xl font-extrabold tracking-tight mt-1">
                    {leaveQuota.izinSakitLainCount} Kali
                  </p>
                </div>
              </div>
              {personalStreak && (
                <div
                  className={`pt-3.5 border-t flex flex-wrap items-center justify-between gap-3 text-xs ${
                    darkMode ? 'border-slate-800' : 'border-slate-100'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                        darkMode ? 'bg-orange-950/60 text-orange-400' : 'bg-orange-100 text-orange-600'
                      }`}
                    >
                      <Flame className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="font-bold">Streak Kehadiran Tepat Waktu</p>
                      <p className={`text-[11px] ${muted}`}>{personalStreak.statusLabel}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 tabular-nums font-bold text-xs">
                    <span className="text-orange-600 dark:text-orange-400">
                      {personalStreak.currentOnTimeStreak} hr beruntun
                    </span>
                    <span aria-hidden="true" className={muted}>·</span>
                    <span className={muted}>
                      Rekor Terbaik: <strong className={darkMode ? 'text-slate-100' : 'text-slate-900'}>{personalStreak.bestOnTimeStreak} hr</strong>
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Management Daily Monitoring Summary */}
            {canOpenAdminPanel && todayMonitoring && (
              <div className={`rounded-2xl p-4 sm:p-6 border shadow-xs space-y-4 ${cardClass}`}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base sm:text-lg font-bold tracking-tight flex items-center gap-2">
                      <UserX className="w-5 h-5 text-red-600" /> Monitoring Kehadiran Hari Ini
                    </h3>
                    <p className={`text-xs mt-0.5 ${muted}`}>
                      Pantau guru dan staf yang belum absen masuk, terlambat, atau sedang izin/cuti hari ini.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {pendingApprovalCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setAdminInitialTab('approval');
                          setActiveTab('admin');
                        }}
                        className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold tabular-nums transition"
                      >
                        {pendingApprovalCount} Pengajuan Menunggu
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setAdminInitialTab('monitoring');
                        setActiveTab('admin');
                      }}
                      className="px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold transition"
                    >
                      Buka Monitoring Lengkap
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
                  <div
                    className={`p-3.5 rounded-xl border ${
                      darkMode ? 'bg-slate-800/50 border-slate-800' : 'bg-slate-50/75 border-slate-200/80'
                    }`}
                  >
                    <p className="text-[11px] font-bold uppercase tracking-wider text-red-600 dark:text-red-400">
                      Belum Absen
                    </p>
                    <p className="text-2xl font-extrabold tracking-tight mt-0.5">
                      {todayMonitoring.summary.belumAbsen}
                    </p>
                  </div>
                  <div
                    className={`p-3.5 rounded-xl border ${
                      darkMode ? 'bg-slate-800/50 border-slate-800' : 'bg-slate-50/75 border-slate-200/80'
                    }`}
                  >
                    <p className="text-[11px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                      Terlambat
                    </p>
                    <p className="text-2xl font-extrabold tracking-tight mt-0.5">
                      {todayMonitoring.summary.terlambat}
                    </p>
                  </div>
                  <div
                    className={`p-3.5 rounded-xl border ${
                      darkMode ? 'bg-slate-800/50 border-slate-800' : 'bg-slate-50/75 border-slate-200/80'
                    }`}
                  >
                    <p className="text-[11px] font-bold uppercase tracking-wider text-sky-600 dark:text-sky-400">
                      Izin / Cuti
                    </p>
                    <p className="text-2xl font-extrabold tracking-tight mt-0.5">
                      {todayMonitoring.summary.izin}
                    </p>
                  </div>
                  <div
                    className={`p-3.5 rounded-xl border ${
                      darkMode ? 'bg-slate-800/50 border-slate-800' : 'bg-slate-50/75 border-slate-200/80'
                    }`}
                  >
                    <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                      Hadir Tepat
                    </p>
                    <p className="text-2xl font-extrabold tracking-tight mt-0.5">
                      {todayMonitoring.summary.hadirTepat}
                    </p>
                  </div>
                </div>

                {todayMonitoring.summary.belumAbsen > 0 && (
                  <div
                    className={`pt-3 border-t text-xs ${
                      darkMode ? 'border-slate-800' : 'border-slate-100'
                    }`}
                  >
                    <p className="font-bold mb-1">Belum tercatat masuk hari ini:</p>
                    <p className={muted}>
                      {todayMonitoring.rows
                        .filter(r => r.status === 'BELUM_ABSEN')
                        .slice(0, 6)
                        .map(r => r.nama)
                        .join(', ')}
                      {todayMonitoring.summary.belumAbsen > 6
                        ? ` (+${todayMonitoring.summary.belumAbsen - 6} lainnya)`
                        : ''}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Interactive Charts for Management */}
            {isManagement && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className={`rounded-2xl p-5 sm:p-6 border shadow-xs space-y-4 ${cardClass}`}>
                  <h3 className="font-bold text-base tracking-tight flex items-center gap-2">
                    <BarChart3 className="w-5 h-5 text-emerald-600" /> Tren 7 Hari Terakhir
                  </h3>
                  <Suspense fallback={<div className="h-64 rounded-xl bg-slate-100 dark:bg-slate-800/50 animate-pulse" />}>
                    <DailyAttendanceChart data={dailyTrends} darkMode={darkMode} />
                  </Suspense>
                </div>
                <div className={`rounded-2xl p-5 sm:p-6 border shadow-xs space-y-4 ${cardClass}`}>
                  <h3 className="font-bold text-base tracking-tight flex items-center gap-2">
                    <BarChart3 className="w-5 h-5 text-emerald-600" /> Kehadiran Antar Unit Kerja
                  </h3>
                  <Suspense fallback={<div className="h-64 rounded-xl bg-slate-100 dark:bg-slate-800/50 animate-pulse" />}>
                    <UnitComparisonChart data={unitStats} darkMode={darkMode} />
                  </Suspense>
                </div>
              </div>
            )}

            {/* Announcements */}
            {sortedAnnouncements.length > 0 && (
              <div className={`rounded-2xl p-4 sm:p-6 border shadow-xs space-y-4 ${cardClass}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h3 className="text-base sm:text-lg font-bold tracking-tight flex items-center gap-2">
                      <Megaphone className="w-5 h-5 text-emerald-600" /> Pengumuman Resmi Sekolah
                    </h3>
                    {unreadAnnouncementCount > 0 && (
                      <span className="text-xs font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                        · {unreadAnnouncementCount} Belum Dibaca
                      </span>
                    )}
                  </div>
                  {sortedAnnouncements.length > 3 && (
                    <button
                      type="button"
                      onClick={() => setShowAllAnnouncements(prev => !prev)}
                      className="text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:underline"
                    >
                      {showAllAnnouncements
                        ? 'Tampilkan Lebih Sedikit'
                        : `Lihat Semua (${sortedAnnouncements.length})`}
                    </button>
                  )}
                </div>
                <div className="space-y-3">
                  {(showAllAnnouncements ? sortedAnnouncements : sortedAnnouncements.slice(0, 4)).map(p => {
                    const isRead = Boolean(profile && (p.readBy || []).includes(profile.uid));
                    const isMarking = markingAnnReadId === p.pengumumanId;
                    const prio = p.prioritas || 'BIASA';
                    const readCount = Array.isArray(p.readBy) ? p.readBy.length : 0;

                    return (
                      <div
                        key={p.pengumumanId}
                        className={`p-4 rounded-xl border space-y-2 transition ${
                          p.pinned || prio === 'MENDESAK'
                            ? darkMode
                              ? 'bg-amber-950/25 border-amber-800/70'
                              : 'bg-amber-50/60 border-amber-200'
                            : darkMode
                              ? 'bg-slate-800/40 border-slate-800'
                              : 'bg-slate-50/70 border-slate-200/80'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="space-y-0.5">
                            {(p.pinned || prio !== 'BIASA') && (
                              <p className="text-[10px] font-extrabold uppercase tracking-wider flex items-center gap-1.5 text-amber-700 dark:text-amber-400">
                                {p.pinned && (
                                  <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                                    <Pin className="w-3 h-3" /> Disematkan
                                  </span>
                                )}
                                {p.pinned && prio !== 'BIASA' && <span aria-hidden="true">·</span>}
                                {prio === 'MENDESAK' && <span className="text-red-600 dark:text-red-400">Mendesak</span>}
                                {prio === 'PENTING' && <span>Penting</span>}
                              </p>
                            )}
                            <h4 className="font-bold text-sm">{p.judul}</h4>
                          </div>
                          <span className="text-xs font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                            {p.tanggal}
                          </span>
                        </div>
                        <p className="text-xs leading-relaxed whitespace-pre-line">{p.isi}</p>
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <p className={`text-[11px] tabular-nums ${muted}`}>
                            Dari {p.pembuat} · Dibaca {readCount} pegawai
                          </p>
                          {isRead ? (
                            <span className="text-[11px] font-semibold inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                              <Check className="w-3.5 h-3.5" /> Sudah Dibaca
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={isMarking}
                              onClick={() => handleMarkAnnouncementRead(p)}
                              className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white inline-flex items-center gap-1 transition"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              {isMarking ? 'Menyimpan...' : 'Tandai Sudah Dibaca'}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        <Suspense
          fallback={
            <div className={`rounded-2xl p-10 border text-center text-sm font-semibold ${cardClass}`}>
              <RefreshCw className="w-6 h-6 animate-spin text-emerald-600 mx-auto mb-2" />
              Memuat modul...
            </div>
          }
        >
          {activeTab === 'absen' && (
            <AttendanceTab
              profile={profile}
              config={config}
              qrGateConfig={qrGateConfig}
              staffShifts={staffShifts}
              existingToday={myToday}
              libur={libur}
              darkMode={darkMode}
              onSuccess={async () => {
                await refreshWorkspaceScopes(['absensi', 'audit']);
                setActiveTab('home');
              }}
              onOfflineQueued={() => {
                refreshOfflineQueueState(profile.uid);
                setActiveTab('home');
              }}
              onToast={showToast}
            />
          )}

          {activeTab === 'request' && (
            <LeaveRequestTab
              profile={profile}
              config={config}
              branding={branding}
              requests={pengajuan}
              absensi={myAbsensi}
              koreksiList={koreksiAbsen}
              libur={libur}
              unseenDecisions={unseenDecisions}
              unseenCorrections={unseenCorrectionDecisions}
              darkMode={darkMode}
              onDismissDecisions={handleDismissDecisions}
              onDismissCorrections={handleDismissCorrections}
              onRefresh={() => refreshWorkspaceScopes(['pengajuan', 'koreksi', 'audit'])}
              onToast={showToast}
            />
          )}

          {activeTab === 'profile' && (
            <PersonalProfileTab
              profile={profile}
              privateInfo={privateInfo}
              userEmail={firebaseUser.email || ''}
              config={config}
              branding={branding}
              staffShifts={staffShifts}
              absensi={absensi}
              pengajuan={pengajuan}
              libur={libur}
              darkMode={darkMode}
              onProfileUpdated={(nextProfile, nextPrivate) => {
                setProfile(nextProfile);
                setPrivateInfo(nextPrivate);
              }}
              onToast={showToast}
            />
          )}

          {activeTab === 'admin' && canOpenAdminPanel && (
            <AdminPanel
              profile={profile}
              config={config}
              branding={branding}
              absensi={absensi}
              pengajuan={pengajuan}
              koreksiAbsen={koreksiAbsen}
              pegawai={pegawai}
              users={users}
              libur={libur}
              pengumuman={pengumuman}
              auditLogs={auditLogs}
              darkMode={darkMode}
              initialSubTab={adminInitialTab}
              loadedMonths={loadedMonths}
              loadingMonth={loadingMonth}
              onLoadMonthAbsensi={handleLoadMonthAbsensi}
              onRefresh={refreshWorkspaceScopes}
              onAbsensiDeleted={deletedId => {
                setAbsensi(prev => prev.filter(a => a.absenId !== deletedId));
              }}
              onAbsensiBulkDeleted={deletedIds => {
                const deletedSet = new Set(deletedIds);
                setAbsensi(prev => prev.filter(a => !deletedSet.has(a.absenId)));
              }}
              onConfigUpdated={setConfig}
              onBrandingUpdated={setBranding}
              lockedMonths={lockedMonths}
              onLockedMonthsUpdated={setLockedMonths}
              qrGateConfig={qrGateConfig}
              onQrGateUpdated={setQrGateConfig}
              staffShifts={staffShifts}
              onStaffShiftsUpdated={setStaffShifts}
              approvalDelegation={approvalDelegation}
              onApprovalDelegationUpdated={setApprovalDelegation}
              isDelegatedApprover={isDelegatedApprover}
              onQueueChanged={refreshFailoverCount}
              onTokenConnected={() => {
                void tryAutoFlushFailoverQueue(config);
              }}
              onToast={showToast}
            />
          )}
        </Suspense>
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Navigasi bawah seluler"
        className={`sm:hidden fixed bottom-0 inset-x-0 z-40 border-t ${
          darkMode ? 'bg-slate-900/95 border-slate-800' : 'bg-white/95 border-slate-200'
        } backdrop-blur-md`}
      >
        <div
          className={`grid ${canOpenAdminPanel ? 'grid-cols-5' : 'grid-cols-4'} h-14 px-1`}
        >
          <button
            type="button"
            onClick={() => setActiveTab('home')}
            className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] text-[10px] font-bold transition ${
              activeTab === 'home'
                ? darkMode
                  ? 'text-emerald-400'
                  : 'text-emerald-700'
                : darkMode
                  ? 'text-slate-400'
                  : 'text-slate-500'
            }`}
          >
            {activeTab === 'home' && <span className="absolute top-0 inset-x-4 h-0.5 rounded-full bg-emerald-600" />}
            <Calendar className="w-5 h-5" />
            <span>Beranda</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('absen')}
            className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] text-[10px] font-bold transition ${
              activeTab === 'absen'
                ? darkMode
                  ? 'text-emerald-400'
                  : 'text-emerald-700'
                : darkMode
                  ? 'text-slate-400'
                  : 'text-slate-500'
            }`}
          >
            {activeTab === 'absen' && <span className="absolute top-0 inset-x-4 h-0.5 rounded-full bg-emerald-600" />}
            <UserCheck className="w-5 h-5" />
            <span>Absen</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('request')}
            className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] text-[10px] font-bold transition ${
              activeTab === 'request'
                ? darkMode
                  ? 'text-emerald-400'
                  : 'text-emerald-700'
                : darkMode
                  ? 'text-slate-400'
                  : 'text-slate-500'
            }`}
          >
            {activeTab === 'request' && <span className="absolute top-0 inset-x-4 h-0.5 rounded-full bg-emerald-600" />}
            <FileText className="w-5 h-5" />
            <span>Izin</span>
            {totalUnseenDecisionCount > 0 && (
              <span className="absolute top-1.5 right-3 w-4 h-4 rounded-full bg-sky-600 text-white text-[9px] font-extrabold tabular-nums flex items-center justify-center">
                {totalUnseenDecisionCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] text-[10px] font-bold transition ${
              activeTab === 'profile'
                ? darkMode
                  ? 'text-emerald-400'
                  : 'text-emerald-700'
                : darkMode
                  ? 'text-slate-400'
                  : 'text-slate-500'
            }`}
          >
            {activeTab === 'profile' && <span className="absolute top-0 inset-x-4 h-0.5 rounded-full bg-emerald-600" />}
            <UserIcon className="w-5 h-5" />
            <span>Kalender</span>
          </button>
          {canOpenAdminPanel && (
            <button
              type="button"
              onClick={() => {
                setAdminInitialTab(undefined);
                setActiveTab('admin');
              }}
              className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] text-[10px] font-bold transition ${
                activeTab === 'admin'
                  ? darkMode
                    ? 'text-emerald-400'
                    : 'text-emerald-700'
                  : darkMode
                    ? 'text-slate-400'
                    : 'text-slate-500'
              }`}
            >
              {activeTab === 'admin' && <span className="absolute top-0 inset-x-4 h-0.5 rounded-full bg-emerald-600" />}
              <Shield className="w-5 h-5" />
              <span>{isDelegatedApprover && !isManagement ? 'Plh.' : 'Admin'}</span>
              {pendingApprovalCount > 0 && (
                <span className="absolute top-1.5 right-2.5 w-4 h-4 rounded-full bg-amber-500 text-white text-[9px] font-extrabold tabular-nums flex items-center justify-center">
                  {pendingApprovalCount}
                </span>
              )}
            </button>
          )}
        </div>
      </nav>

      <OfflineIndicator
        pendingCount={offlineQueue.length}
        syncing={syncingOfflineQueue}
        onOpenManager={() => setOfflineModalOpen(true)}
      />

      <OfflineQueueModal
        open={offlineModalOpen}
        onClose={() => setOfflineModalOpen(false)}
        items={offlineQueue}
        syncing={syncingOfflineQueue}
        isOnline={typeof navigator === 'undefined' ? true : navigator.onLine}
        darkMode={darkMode}
        onSyncAll={() => {
          void tryFlushOfflineAttendance(profile, config, absensi, true);
        }}
        onRemoveItem={queueId => {
          removeOfflineAttendanceItem(queueId);
          refreshOfflineQueueState(profile.uid);
          showToast('Item antrian offline dihapus.', 'info');
        }}
      />

      {notifOpen && (
        <Suspense fallback={null}>
          <NotificationCenter
            open={notifOpen}
            onClose={() => setNotifOpen(false)}
            darkMode={darkMode}
            isManagement={canOpenAdminPanel}
            userId={profile.uid}
            unseenLeaveDecisions={unseenDecisions}
            unseenCorrectionDecisions={unseenCorrectionDecisions}
            unreadAnnouncements={unreadAnnouncements}
            checkoutReminder={checkoutReminder}
            checkInReminder={{
              show: attendanceReminder.kind === 'MASUK',
              title: attendanceReminder.title,
              body: attendanceReminder.body
            }}
            browserReminderEnabled={browserReminderEnabled}
            onToggleBrowserReminder={() => void handleToggleBrowserReminder()}
            pendingApprovalCount={pendingApprovalCount}
            flaggedPendingCount={flaggedPendingCount}
            onMarkAllDecisionsRead={() => {
              handleDismissDecisions();
              handleDismissCorrections();
            }}
            onMarkAnnouncementRead={pengumumanId => {
              const target = sortedAnnouncements.find(a => a.pengumumanId === pengumumanId);
              if (target) void handleMarkAnnouncementRead(target);
            }}
            onNavigateAbsen={() => setActiveTab('absen')}
            onNavigateRequests={() => setActiveTab('request')}
            onNavigateAdmin={sub => {
              setAdminInitialTab(sub);
              setActiveTab('admin');
            }}
          />
        </Suspense>
      )}

      {/* Toast */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-20 sm:bottom-6 right-4 sm:right-6 z-50 px-4 py-3 rounded-2xl text-white shadow-2xl max-w-sm flex items-center gap-2.5 text-sm font-medium ${
            toast.type === 'error'
              ? 'bg-red-600'
              : toast.type === 'info'
                ? 'bg-slate-800'
                : 'bg-emerald-800'
          }`}
        >
          {toast.type === 'error' ? (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}
    </div>
  );
}
