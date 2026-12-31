import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileText,
  Paperclip,
  Send,
  Trash2,
  XCircle
} from 'lucide-react';
import {
  Absensi,
  AttendanceType,
  DEFAULT_SCHOOL_CONFIG,
  HariLibur,
  KoreksiAbsen,
  Pengajuan,
  RequestStatus,
  RequestType,
  SchoolBranding,
  SchoolConfig,
  UserProfile
} from '../types';
import {
  checkCorrectionScheduleConflicts,
  checkLeaveScheduleConflicts,
  computeLeaveQuotaSummary,
  computeScaledImageDimensions,
  CORRECTION_REASON_PRESETS,
  countWorkingDaysInRange,
  filterPersonalLeaveRequests,
  formatFileSizeKb,
  getDayKeyForDateString,
  getLocalDateAndTime,
  isSafeAttachmentDataUrl,
  LEAVE_REASON_PRESETS,
  normalizeDailySchedule
} from '../utils/attendance';
import {
  extractActionErrorMessage,
  validateCorrectionRequestForm,
  validateLeaveRequestForm
} from '../utils/opsTools';
import {
  cancelPendingCorrectionRequest,
  cancelPendingLeaveRequest,
  createCorrectionRequest,
  createLeaveRequest
} from '../services/firestoreService';

async function compressImageFileToDataUrl(file: File, maxDataUrlLength = 190000): Promise<string> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(file);
  });

  if (rawDataUrl.length <= maxDataUrlLength && file.size <= 145 * 1024) {
    return rawDataUrl;
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Format gambar tidak dapat diproses browser.'));
    el.src = rawDataUrl;
  });

  const attempts: Array<[number, number]> = [
    [1280, 0.8],
    [1024, 0.7],
    [840, 0.6],
    [680, 0.5],
    [520, 0.4]
  ];

  let best = rawDataUrl;
  for (const [maxDim, quality] of attempts) {
    const { width, height } = computeScaledImageDimensions(
      img.naturalWidth || 800,
      img.naturalHeight || 600,
      maxDim
    );
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    const candidate = canvas.toDataURL('image/jpeg', quality);
    best = candidate;
    if (candidate.length <= maxDataUrlLength) {
      return candidate;
    }
  }
  return best;
}

interface LeaveRequestTabProps {
  profile: UserProfile;
  config?: SchoolConfig;
  branding?: SchoolBranding;
  requests: Pengajuan[];
  absensi?: Absensi[];
  koreksiList?: KoreksiAbsen[];
  libur?: HariLibur[];
  unseenDecisions?: Pengajuan[];
  unseenCorrections?: KoreksiAbsen[];
  darkMode: boolean;
  onDismissDecisions?: (ids?: string[]) => void;
  onDismissCorrections?: (ids?: string[]) => void;
  onRefresh: () => Promise<void>;
  onToast: (text: string, type: 'success' | 'error' | 'info') => void;
}

export default function LeaveRequestTab({
  profile,
  config,
  branding,
  requests,
  absensi = [],
  koreksiList = [],
  libur = [],
  unseenDecisions = [],
  unseenCorrections = [],
  darkMode,
  onDismissDecisions,
  onDismissCorrections,
  onRefresh,
  onToast
}: LeaveRequestTabProps) {
  const todayInfo = useMemo(
    () => getLocalDateAndTime(new Date(), config?.timezone || 'Asia/Jakarta'),
    [config?.timezone]
  );
  const currentYear = todayInfo.tanggal.slice(0, 4);
  const effectiveSchedule = useMemo(
    () => normalizeDailySchedule(config?.dailySchedule, config || DEFAULT_SCHOOL_CONFIG),
    [config]
  );

  const [mode, setMode] = useState<'leave' | 'correction'>('leave');

  // Leave request form state
  const [jenis, setJenis] = useState<RequestType>('IZIN');
  const [mulai, setMulai] = useState('');
  const [selesai, setSelesai] = useState('');
  const [alasan, setAlasan] = useState('');
  const [fileName, setFileName] = useState('');
  const [fileData, setFileData] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [leaveFormError, setLeaveFormError] = useState('');
  const [leaveFileError, setLeaveFileError] = useState('');
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [historyStatusFilter, setHistoryStatusFilter] = useState<'ALL' | RequestStatus>('ALL');
  const [historyJenisFilter, setHistoryJenisFilter] = useState<'ALL' | RequestType>('ALL');
  const [compressingFile, setCompressingFile] = useState(false);

  // Missed attendance correction claim state
  const [korTanggal, setKorTanggal] = useState(todayInfo.tanggal);
  const [korJenis, setKorJenis] = useState<AttendanceType>('MASUK');
  const [korWaktu, setKorWaktu] = useState(() => {
    const dk = getDayKeyForDateString(todayInfo.tanggal);
    return effectiveSchedule[dk].jamMasuk || '07:00';
  });
  const [korAlasan, setKorAlasan] = useState('');
  const [korFileName, setKorFileName] = useState('');
  const [korFileData, setKorFileData] = useState('');
  const [korCompressing, setKorCompressing] = useState(false);
  const [korSubmitting, setKorSubmitting] = useState(false);
  const [korFormError, setKorFormError] = useState('');
  const [korFileError, setKorFileError] = useState('');
  const [korFilterStatus, setKorFilterStatus] = useState<'ALL' | RequestStatus>('ALL');
  const [korConfirmCancelId, setKorConfirmCancelId] = useState<string | null>(null);
  const [korCancellingId, setKorCancellingId] = useState<string | null>(null);

  const leaveSubmitLockRef = useRef(false);
  const korSubmitLockRef = useRef(false);
  const cancelLockRef = useRef(false);
  const korCancelLockRef = useRef(false);

  const myRequests = useMemo(
    () => requests.filter(r => r.userId === profile.uid),
    [requests, profile.uid]
  );

  const quota = useMemo(
    () =>
      computeLeaveQuotaSummary({
        pengajuanList: myRequests,
        userId: profile.uid,
        year: currentYear,
        kuotaTahunan: config?.kuotaCutiTahunan ?? 12,
        liburList: libur,
        dailySchedule: effectiveSchedule
      }),
    [myRequests, profile.uid, currentYear, config?.kuotaCutiTahunan, libur, effectiveSchedule]
  );

  const leaveConflicts = useMemo(
    () =>
      checkLeaveScheduleConflicts({
        userId: profile.uid,
        tanggalMulai: mulai,
        tanggalSelesai: selesai,
        pengajuanList: myRequests,
        absensiList: absensi,
        koreksiList,
        liburList: libur,
        dailySchedule: effectiveSchedule
      }),
    [profile.uid, mulai, selesai, myRequests, absensi, koreksiList, libur, effectiveSchedule]
  );

  const selectedWorkingDays = leaveConflicts.workingDays;
  const overlappingRequest = leaveConflicts.overlappingLeave;
  const hasInvalidDateRange = Boolean(mulai && selesai && selesai < mulai);
  const exceedsQuota = jenis === 'CUTI' && selectedWorkingDays > quota.sisaCutiHari;
  const isInactive = profile.status === 'NONAKTIF';
  const reasonPresets = LEAVE_REASON_PRESETS[jenis] || [];

  const filteredRequests = useMemo(
    () =>
      filterPersonalLeaveRequests(myRequests, {
        status: historyStatusFilter,
        jenis: historyJenisFilter
      }),
    [myRequests, historyStatusFilter, historyJenisFilter]
  );
  const statusCounts = useMemo(
    () => ({
      ALL: myRequests.length,
      MENUNGGU: myRequests.filter(r => r.status === 'MENUNGGU').length,
      DISETUJUI: myRequests.filter(r => r.status === 'DISETUJUI').length,
      DITOLAK: myRequests.filter(r => r.status === 'DITOLAK').length
    }),
    [myRequests]
  );

  const myCorrections = useMemo(
    () => koreksiList.filter(k => k.userId === profile.uid),
    [koreksiList, profile.uid]
  );
  const korStatusCounts = useMemo(
    () => ({
      ALL: myCorrections.length,
      MENUNGGU: myCorrections.filter(k => k.status === 'MENUNGGU').length,
      DISETUJUI: myCorrections.filter(k => k.status === 'DISETUJUI').length,
      DITOLAK: myCorrections.filter(k => k.status === 'DITOLAK').length
    }),
    [myCorrections]
  );
  const filteredCorrections = useMemo(
    () =>
      korFilterStatus === 'ALL'
        ? myCorrections
        : myCorrections.filter(k => k.status === korFilterStatus),
    [myCorrections, korFilterStatus]
  );

  const correctionConflicts = useMemo(
    () =>
      checkCorrectionScheduleConflicts({
        userId: profile.uid,
        tanggal: korTanggal,
        jenis: korJenis,
        todayStr: todayInfo.tanggal,
        absensiList: absensi,
        koreksiList: myCorrections,
        pengajuanList: myRequests,
        liburList: libur,
        dailySchedule: effectiveSchedule
      }),
    [
      profile.uid,
      korTanggal,
      korJenis,
      todayInfo.tanggal,
      absensi,
      myCorrections,
      myRequests,
      libur,
      effectiveSchedule
    ]
  );

  const syncDefaultKorTime = (dateStr: string, typeVal: AttendanceType) => {
    if (!dateStr) return;
    const dk = getDayKeyForDateString(dateStr);
    const sched = effectiveSchedule[dk];
    setKorWaktu(typeVal === 'MASUK' ? sched.jamMasuk : sched.jamPulang);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    if (compressingFile || submitting) {
      inputEl.value = '';
      return;
    }
    const file = inputEl.files?.[0];
    if (!file) return;
    setLeaveFileError('');

    if (file.type.startsWith('image/')) {
      setCompressingFile(true);
      try {
        const compressed = await compressImageFileToDataUrl(file, 190000);
        if (compressed.length > 240000) {
          const msg = 'Resolusi foto terlalu besar meskipun telah dikompresi. Gunakan foto yang lebih ringkas.';
          setLeaveFileError(msg);
          onToast(msg, 'error');
          return;
        }
        const approxBytes = Math.round((compressed.length * 3) / 4);
        const compressedName = file.name.replace(/\.\w+$/, '') + '.jpg';
        setFileName(compressedName);
        setFileData(compressed);
        if (file.size > 145 * 1024) {
          onToast(
            `Foto "${file.name}" dikompresi otomatis (${formatFileSizeKb(file.size)} → ${formatFileSizeKb(approxBytes)}) agar siap disimpan.`,
            'success'
          );
        } else {
          onToast(`Lampiran foto "${file.name}" (${formatFileSizeKb(file.size)}) siap dikirim.`, 'info');
        }
      } catch (err) {
        const msg = extractActionErrorMessage(err, 'Gagal memproses foto lampiran.');
        setLeaveFileError(msg);
        onToast(msg, 'error');
      } finally {
        setCompressingFile(false);
        inputEl.value = '';
      }
      return;
    }

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      const msg = 'Format lampiran hanya mendukung gambar atau file PDF.';
      setLeaveFileError(msg);
      onToast(msg, 'error');
      inputEl.value = '';
      return;
    }

    if (file.size > 170 * 1024) {
      const msg = 'Ukuran file PDF maksimal 170 KB. Untuk surat foto dari kamera HP, pilih file gambar agar dikompresi otomatis.';
      setLeaveFileError(msg);
      onToast(msg, 'error');
      inputEl.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => {
      inputEl.value = '';
      const msg = 'Gagal membaca file lampiran PDF.';
      setLeaveFileError(msg);
      onToast(msg, 'error');
    };
    reader.onload = () => {
      setFileName(file.name);
      setFileData(String(reader.result || ''));
      setLeaveFileError('');
      onToast(`Lampiran "${file.name}" siap dikirim.`, 'info');
      inputEl.value = '';
    };
    reader.readAsDataURL(file);
  };

  const handleKorFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    if (korCompressing || korSubmitting) {
      inputEl.value = '';
      return;
    }
    const file = inputEl.files?.[0];
    if (!file) return;
    setKorFileError('');
    setKorFormError('');

    if (file.type.startsWith('image/')) {
      setKorCompressing(true);
      try {
        const compressed = await compressImageFileToDataUrl(file, 190000);
        if (compressed.length > 200000) {
          const msg = 'Ukuran foto bukti terlalu besar meskipun sudah dikompresi. Gunakan foto yang lebih ringkas.';
          setKorFileError(msg);
          onToast(msg, 'error');
          return;
        }
        const approxBytes = Math.round((compressed.length * 3) / 4);
        const compressedName = file.name.replace(/\.\w+$/, '') + '.jpg';
        setKorFileName(compressedName);
        setKorFileData(compressed);
        onToast(
          file.size > 145 * 1024
            ? `Foto bukti dikompresi otomatis (${formatFileSizeKb(file.size)} → ${formatFileSizeKb(approxBytes)}) dan siap dikirim.`
            : `Foto bukti "${file.name}" siap dikirim.`,
          'success'
        );
      } catch (err) {
        const msg = extractActionErrorMessage(err, 'Gagal memproses foto bukti.');
        setKorFileError(msg);
        onToast(msg, 'error');
      } finally {
        setKorCompressing(false);
        inputEl.value = '';
      }
      return;
    }

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      const msg = 'Format bukti hanya mendukung gambar atau file PDF.';
      setKorFileError(msg);
      onToast(msg, 'error');
      inputEl.value = '';
      return;
    }

    if (file.size > 170 * 1024) {
      const msg = 'Ukuran file PDF maksimal 170 KB. Pilih foto gambar agar dikompresi otomatis.';
      setKorFileError(msg);
      onToast(msg, 'error');
      inputEl.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => {
      inputEl.value = '';
      const msg = 'Gagal membaca file bukti PDF.';
      setKorFileError(msg);
      onToast(msg, 'error');
    };
    reader.onload = () => {
      setKorFileName(file.name);
      setKorFileData(String(reader.result || ''));
      setKorFileError('');
      onToast(`Bukti "${file.name}" siap dikirim.`, 'info');
      inputEl.value = '';
    };
    reader.readAsDataURL(file);
  };

  const handleCancelRequest = async (req: Pengajuan) => {
    if (cancelLockRef.current || cancellingId !== null) return;
    cancelLockRef.current = true;
    setCancellingId(req.pengajuanId);
    try {
      await cancelPendingLeaveRequest(profile, req.pengajuanId, `${req.jenis} ${req.tanggalMulai}`);
      onToast('Pengajuan yang menunggu berhasil dibatalkan.', 'info');
      setConfirmCancelId(null);
      await onRefresh();
    } catch (error) {
      onToast(extractActionErrorMessage(error, 'Gagal membatalkan pengajuan.'), 'error');
    } finally {
      cancelLockRef.current = false;
      setCancellingId(null);
    }
  };

  const handleCancelCorrection = async (item: KoreksiAbsen) => {
    if (korCancelLockRef.current || korCancellingId !== null) return;
    korCancelLockRef.current = true;
    setKorCancellingId(item.koreksiId);
    try {
      await cancelPendingCorrectionRequest(
        profile,
        item.koreksiId,
        `${item.jenis} ${item.tanggal} ${item.waktuLokal}`
      );
      onToast('Klaim koreksi absen yang menunggu berhasil dibatalkan.', 'info');
      setKorConfirmCancelId(null);
      await onRefresh();
    } catch (error) {
      onToast(extractActionErrorMessage(error, 'Gagal membatalkan klaim koreksi.'), 'error');
    } finally {
      korCancelLockRef.current = false;
      setKorCancellingId(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (leaveSubmitLockRef.current || submitting || compressingFile) return;

    const validation = validateLeaveRequestForm({
      isInactive,
      mulai,
      selesai,
      alasan,
      overlappingLabel: overlappingRequest
        ? `Tanggal bentrok dengan pengajuan ${overlappingRequest.jenis} (${overlappingRequest.tanggalMulai} s.d. ${overlappingRequest.tanggalSelesai}, ${overlappingRequest.status}).`
        : '',
      quotaExceededReason: exceedsQuota
        ? `Durasi cuti (${selectedWorkingDays} hari kerja) melebihi sisa kuota cuti tahunan Anda (${quota.sisaCutiHari} hari).`
        : ''
    });

    if (!validation.valid) {
      setLeaveFormError(validation.reason);
      onToast(validation.reason, 'error');
      return;
    }

    setLeaveFormError('');
    leaveSubmitLockRef.current = true;
    setSubmitting(true);
    try {
      const outcome = await createLeaveRequest({
        profile,
        config,
        jenis,
        tanggalMulai: mulai,
        tanggalSelesai: selesai,
        alasan: alasan.trim(),
        fileName,
        fileData
      });
      const destMsg =
        outcome === 'SHEETS_FAILOVER'
          ? ' (Limit Firestore: tersimpan aman ke Google Sheets).'
          : outcome === 'LOCAL_QUEUE'
            ? ' (Limit Firestore: masuk antrian failover lokal).'
            : outcome === 'FIRESTORE_AND_SHEETS'
              ? ' (Firestore & Google Sheets).'
              : '.';
      onToast(
        `Pengajuan berhasil dikirim ke pimpinan sekolah${destMsg}`,
        outcome === 'LOCAL_QUEUE' || outcome === 'SHEETS_FAILOVER' ? 'info' : 'success'
      );
      setMulai('');
      setSelesai('');
      setAlasan('');
      setFileName('');
      setFileData('');
      setLeaveFormError('');
      setLeaveFileError('');
      await onRefresh();
    } catch (error) {
      const msg = extractActionErrorMessage(error, 'Gagal mengirim pengajuan.');
      setLeaveFormError(msg);
      onToast(msg, 'error');
    } finally {
      leaveSubmitLockRef.current = false;
      setSubmitting(false);
    }
  };

  const handleSubmitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (korSubmitLockRef.current || korSubmitting || korCompressing) return;

    const validation = validateCorrectionRequestForm({
      isInactive,
      tanggal: korTanggal,
      todayStr: todayInfo.tanggal,
      waktuLokal: korWaktu,
      alasan: korAlasan,
      hasFileData: Boolean(korFileData),
      blockingConflictReason: correctionConflicts.hasBlockingConflict
        ? correctionConflicts.blockingReasons[0]
        : ''
    });

    if (!validation.valid) {
      setKorFormError(validation.reason);
      onToast(validation.reason, 'error');
      return;
    }

    setKorFormError('');
    korSubmitLockRef.current = true;
    setKorSubmitting(true);
    try {
      await createCorrectionRequest({
        profile,
        tanggal: korTanggal,
        jenis: korJenis,
        waktuLokal: korWaktu,
        alasan: korAlasan.trim(),
        fileName: korFileName,
        fileData: korFileData
      });
      onToast(
        `Klaim lupa absen ${korJenis} (${korTanggal} ${korWaktu} WIB) berhasil dikirim ke pimpinan.`,
        'success'
      );
      setKorAlasan('');
      setKorFileName('');
      setKorFileData('');
      setKorFormError('');
      setKorFileError('');
      await onRefresh();
    } catch (error) {
      const msg = extractActionErrorMessage(error, 'Gagal mengirim klaim koreksi absen.');
      setKorFormError(msg);
      onToast(msg, 'error');
    } finally {
      korSubmitLockRef.current = false;
      setKorSubmitting(false);
    }
  };

  const cardClass = darkMode
    ? 'bg-slate-900 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200/90 text-slate-900';
  const inputClass = `w-full px-3.5 py-2.5 border rounded-xl text-sm ${
    darkMode ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
  }`;

  return (
    <div className="space-y-6 max-w-3xl mx-auto">
      {/* Top Sub-View Switcher */}
      <div className={`rounded-2xl p-1.5 border shadow-xs grid grid-cols-2 gap-1.5 ${cardClass}`}>
        <button
          type="button"
          onClick={() => {
            setMode('leave');
            setKorFormError('');
            setKorFileError('');
          }}
          className={`py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition ${
            mode === 'leave'
              ? 'bg-emerald-700 text-white shadow'
              : darkMode
                ? 'text-slate-300 hover:bg-slate-800'
                : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <FileText className="w-4 h-4" />
          <span>Izin, Sakit &amp; Cuti</span>
          {(statusCounts.MENUNGGU > 0 || unseenDecisions.length > 0) && (
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                mode === 'leave' ? 'bg-white text-emerald-800' : 'bg-amber-500 text-white'
              }`}
            >
              {unseenDecisions.length > 0 ? unseenDecisions.length : statusCounts.MENUNGGU}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('correction');
            setLeaveFormError('');
            setLeaveFileError('');
          }}
          className={`py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition ${
            mode === 'correction'
              ? 'bg-emerald-700 text-white shadow-xs'
              : darkMode
                ? 'text-slate-300 hover:bg-slate-800'
                : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <Clock className="w-4 h-4" />
          <span>Klaim Lupa Absen</span>
          {(korStatusCounts.MENUNGGU > 0 || unseenCorrections.length > 0) && (
            <span
              className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold tabular-nums ${
                mode === 'correction' ? 'bg-white text-emerald-800' : 'bg-sky-600 text-white'
              }`}
            >
              {unseenCorrections.length > 0 ? unseenCorrections.length : korStatusCounts.MENUNGGU}
            </span>
          )}
        </button>
      </div>

      {mode === 'leave' && (
        <>
          {unseenDecisions.length > 0 && (
            <div
              className={`rounded-3xl p-5 border shadow-sm space-y-3 ${
                darkMode
                  ? 'bg-slate-900 border-emerald-700 text-slate-100'
                  : 'bg-emerald-50/70 border-emerald-200 text-slate-900'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-bold text-sm">
                  Pemberitahuan Keputusan Pengajuan ({unseenDecisions.length})
                </h3>
                {onDismissDecisions && (
                  <button
                    type="button"
                    onClick={() => onDismissDecisions()}
                    className="text-xs font-bold text-emerald-700 hover:underline"
                  >
                    Tandai Semua Dibaca
                  </button>
                )}
              </div>
              <div className="space-y-2">
                {unseenDecisions.map(req => {
                  const approved = req.status === 'DISETUJUI';
                  return (
                    <div
                      key={req.pengajuanId}
                      className={`p-3.5 rounded-2xl border flex items-start justify-between gap-3 ${
                        approved
                          ? darkMode
                            ? 'bg-emerald-950/50 border-emerald-800 text-emerald-100'
                            : 'bg-white border-emerald-200 text-emerald-950'
                          : darkMode
                            ? 'bg-red-950/50 border-red-800 text-red-100'
                            : 'bg-white border-red-200 text-red-950'
                      }`}
                    >
                      <div className="flex items-start gap-2.5 text-xs">
                        {approved ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        ) : (
                          <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                        )}
                        <div className="space-y-0.5">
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
                      {onDismissDecisions && (
                        <button
                          type="button"
                          onClick={() => onDismissDecisions([req.pengajuanId])}
                          className="text-[11px] font-bold opacity-70 hover:opacity-100 whitespace-nowrap"
                        >
                          Tutup
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className={`rounded-3xl p-6 border shadow-sm space-y-4 ${cardClass}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl font-bold flex items-center gap-2">
                <CalendarDays className="w-5 h-5 text-emerald-600" /> Kuota Cuti Tahunan {currentYear}
              </h2>
              <span className={`text-xs ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                Hanya menghitung hari kerja untuk pengajuan Cuti
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className={`p-3.5 rounded-2xl border ${darkMode ? 'bg-slate-800/50 border-slate-700' : 'bg-emerald-50 border-emerald-100'}`}>
                <p className="text-[11px] font-bold uppercase text-emerald-600">Sisa Cuti</p>
                <p className="text-2xl font-extrabold mt-0.5">{quota.sisaCutiHari} Hari</p>
              </div>
              <div className={`p-3.5 rounded-2xl border ${darkMode ? 'bg-slate-800/50 border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
                <p className="text-[11px] font-bold uppercase opacity-70">Terpakai</p>
                <p className="text-2xl font-extrabold mt-0.5">
                  {quota.cutiTerpakaiHari}/{quota.kuotaTahunan}
                </p>
              </div>
              <div className={`p-3.5 rounded-2xl border ${darkMode ? 'bg-slate-800/50 border-slate-700' : 'bg-amber-50 border-amber-100'}`}>
                <p className="text-[11px] font-bold uppercase text-amber-600">Cuti Menunggu</p>
                <p className="text-2xl font-extrabold mt-0.5">{quota.cutiMenungguHari} Hari</p>
              </div>
              <div className={`p-3.5 rounded-2xl border ${darkMode ? 'bg-slate-800/50 border-slate-700' : 'bg-sky-50 border-sky-100'}`}>
                <p className="text-[11px] font-bold uppercase text-sky-600">Izin/Sakit/Tugas</p>
                <p className="text-2xl font-extrabold mt-0.5">{quota.izinSakitLainCount} Kali</p>
              </div>
            </div>
          </div>

          <div className={`rounded-3xl p-6 border shadow-sm space-y-4 ${cardClass}`}>
            <h2 className="text-xl font-bold flex items-center gap-2">
              <FileText className="w-5 h-5 text-emerald-600" /> Ajukan Izin, Sakit, Cuti, atau Tugas Luar
            </h2>
            {isInactive && (
              <div
                role="alert"
                className={`rounded-2xl p-3.5 border flex items-start gap-2.5 text-xs ${
                  darkMode
                    ? 'bg-red-950/50 border-red-700 text-red-100'
                    : 'bg-red-50 border-red-300 text-red-950'
                }`}
              >
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Akun Berstatus Nonaktif — Pengajuan Baru Dibatasi</p>
                  <p className="opacity-90">
                    Pengajuan izin, sakit, atau cuti baru dinonaktifkan sementara hingga status akun diaktifkan kembali oleh Operator TU.
                  </p>
                </div>
              </div>
            )}
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="req-jenis" className="block text-xs font-bold uppercase mb-1">
                    Jenis
                  </label>
                  <select
                    id="req-jenis"
                    value={jenis}
                    onChange={e => {
                      setJenis(e.target.value as RequestType);
                      if (leaveFormError) setLeaveFormError('');
                    }}
                    className={inputClass}
                  >
                    <option value="IZIN">Izin</option>
                    <option value="SAKIT">Sakit</option>
                    <option value="CUTI">Cuti</option>
                    <option value="TUGAS_LUAR">Tugas Luar</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="req-mulai" className="block text-xs font-bold uppercase mb-1">
                    Tanggal Mulai
                  </label>
                  <input
                    id="req-mulai"
                    type="date"
                    value={mulai}
                    onChange={e => {
                      setMulai(e.target.value);
                      if (leaveFormError) setLeaveFormError('');
                    }}
                    required
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="req-selesai" className="block text-xs font-bold uppercase mb-1">
                    Tanggal Selesai
                  </label>
                  <input
                    id="req-selesai"
                    type="date"
                    value={selesai}
                    onChange={e => {
                      setSelesai(e.target.value);
                      if (leaveFormError) setLeaveFormError('');
                    }}
                    required
                    className={inputClass}
                  />
                </div>
              </div>

              {hasInvalidDateRange && (
                <div
                  role="alert"
                  className={`p-3.5 rounded-2xl border text-xs flex items-start gap-2.5 ${
                    darkMode
                      ? 'bg-red-950/40 border-red-800 text-red-200'
                      : 'bg-red-50 border-red-200 text-red-900'
                  }`}
                >
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <p className="font-semibold">
                    Tanggal selesai ({selesai}) tidak boleh lebih awal dari tanggal mulai ({mulai}).
                  </p>
                </div>
              )}

              {mulai && selesai && selesai >= mulai && (
                <div
                  className={`p-3.5 rounded-2xl border text-xs flex items-start gap-2.5 ${
                    overlappingRequest || exceedsQuota
                      ? darkMode
                        ? 'bg-red-950/40 border-red-800 text-red-200'
                        : 'bg-red-50 border-red-200 text-red-900'
                      : leaveConflicts.warnings.length > 0
                        ? darkMode
                          ? 'bg-amber-950/40 border-amber-700 text-amber-200'
                          : 'bg-amber-50 border-amber-300 text-amber-950'
                        : darkMode
                          ? 'bg-emerald-950/40 border-emerald-800 text-emerald-200'
                          : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  }`}
                >
                  {overlappingRequest || exceedsQuota || leaveConflicts.warnings.length > 0 ? (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-1">
                    <p className="font-bold">
                      Durasi efektif: {selectedWorkingDays} hari kerja (di luar akhir pekan/libur rutin &amp; libur nasional).
                    </p>
                    {overlappingRequest && (
                      <p className="font-semibold">
                        Bentrok pengajuan: Terdapat pengajuan {overlappingRequest.jenis} ({overlappingRequest.tanggalMulai} s.d.{' '}
                        {overlappingRequest.tanggalSelesai}, status {overlappingRequest.status}). Batalkan pengajuan yang menunggu jika ingin mengganti tanggal.
                      </p>
                    )}
                    {exceedsQuota && (
                      <p className="font-semibold">
                        Melebihi sisa kuota cuti tahunan Anda ({quota.sisaCutiHari} hari kerja tersisa).
                      </p>
                    )}
                    {leaveConflicts.warnings.map((w, idx) => (
                      <p key={idx}>{w}</p>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <label htmlFor="req-alasan" className="block text-xs font-bold uppercase">
                  Alasan Pengajuan
                </label>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`text-[11px] font-semibold ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                    Template cepat:
                  </span>
                  {reasonPresets.map(preset => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setAlasan(preset);
                        if (leaveFormError) setLeaveFormError('');
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition ${
                        alasan === preset
                          ? 'bg-emerald-700 text-white border-emerald-700'
                          : darkMode
                            ? 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                            : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-emerald-50 hover:border-emerald-300'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <textarea
                  id="req-alasan"
                  rows={3}
                  value={alasan}
                  onChange={e => {
                    setAlasan(e.target.value);
                    if (leaveFormError) setLeaveFormError('');
                  }}
                  minLength={5}
                  maxLength={600}
                  required
                  placeholder="Jelaskan alasan pengajuan secara jelas..."
                  className={inputClass}
                />
              </div>

              {leaveFileError && (
                <div
                  role="alert"
                  className={`rounded-xl p-3 border text-xs flex items-start gap-2 ${
                    darkMode
                      ? 'bg-red-950/50 border-red-700 text-red-100'
                      : 'bg-red-50 border-red-300 text-red-900'
                  }`}
                >
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <p className="font-semibold">{leaveFileError}</p>
                </div>
              )}

              {leaveFormError && (
                <div
                  role="alert"
                  className={`rounded-xl p-3 border text-xs flex items-start gap-2 ${
                    darkMode
                      ? 'bg-red-950/50 border-red-700 text-red-100'
                      : 'bg-red-50 border-red-300 text-red-900'
                  }`}
                >
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <p className="font-semibold">{leaveFormError}</p>
                </div>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <label
                    aria-disabled={compressingFile || submitting}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-dashed border-emerald-500 text-emerald-600 text-xs font-bold transition ${
                      compressingFile || submitting
                        ? 'opacity-60 cursor-not-allowed pointer-events-none'
                        : 'cursor-pointer hover:bg-emerald-500/10'
                    }`}
                  >
                    <Paperclip className="w-4 h-4" />
                    {compressingFile
                      ? 'Mengompresi foto...'
                      : fileName
                        ? `Terlampir: ${fileName}`
                        : 'Lampirkan Foto / PDF (Foto dikompresi otomatis)'}
                    <input
                      type="file"
                      accept="image/*,.pdf"
                      disabled={compressingFile || submitting}
                      onChange={handleFileChange}
                      className="hidden"
                    />
                  </label>
                  {fileName && (
                    <button
                      type="button"
                      disabled={submitting || compressingFile}
                      onClick={() => {
                        setFileName('');
                        setFileData('');
                        setLeaveFileError('');
                      }}
                      className="text-xs font-bold text-red-600 hover:underline disabled:opacity-50"
                    >
                      Hapus
                    </button>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={
                    submitting ||
                    isInactive ||
                    compressingFile ||
                    hasInvalidDateRange ||
                    Boolean(overlappingRequest) ||
                    exceedsQuota
                  }
                  className="px-6 py-2.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 disabled:cursor-not-allowed text-white rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 transition"
                >
                  <Send className="w-4 h-4" />{' '}
                  {isInactive ? 'Akun Nonaktif' : submitting ? 'Mengirim...' : 'Kirim Pengajuan'}
                </button>
              </div>
            </form>
          </div>

          <div className={`rounded-3xl p-6 border shadow-sm space-y-4 ${cardClass}`}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h3 className="text-lg font-bold">Riwayat Pengajuan ({filteredRequests.length})</h3>
              {myRequests.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  {(['ALL', 'MENUNGGU', 'DISETUJUI', 'DITOLAK'] as const).map(st => {
                    const labels: Record<typeof st, string> = {
                      ALL: 'Semua',
                      MENUNGGU: 'Menunggu',
                      DISETUJUI: 'Disetujui',
                      DITOLAK: 'Ditolak'
                    };
                    const active = historyStatusFilter === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setHistoryStatusFilter(st)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                          active
                            ? 'bg-emerald-700 text-white shadow-sm'
                            : darkMode
                              ? 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {labels[st]} ({statusCounts[st]})
                      </button>
                    );
                  })}
                  <select
                    aria-label="Filter jenis pengajuan"
                    value={historyJenisFilter}
                    onChange={e => setHistoryJenisFilter(e.target.value as 'ALL' | RequestType)}
                    className={`px-3 py-1.5 border rounded-xl text-xs font-bold ${
                      darkMode ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-800'
                    }`}
                  >
                    <option value="ALL">Semua Jenis</option>
                    <option value="IZIN">Izin</option>
                    <option value="SAKIT">Sakit</option>
                    <option value="CUTI">Cuti</option>
                    <option value="TUGAS_LUAR">Tugas Luar</option>
                  </select>
                </div>
              )}
            </div>
            {filteredRequests.length === 0 ? (
              <p className={`text-sm ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                {myRequests.length === 0
                  ? 'Belum ada riwayat pengajuan.'
                  : 'Tidak ada pengajuan yang sesuai filter.'}
              </p>
            ) : (
              <div className="space-y-3">
                {filteredRequests.map(req => (
                  <div
                    key={req.pengajuanId}
                    className={`p-4 rounded-2xl border space-y-1.5 ${
                      darkMode ? 'bg-slate-800/50 border-slate-700' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-emerald-600">{req.jenis}</span>
                        <span className={`text-xs ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                          {req.tanggalMulai} s.d. {req.tanggalSelesai}
                        </span>
                      </div>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                          req.status === 'DISETUJUI'
                            ? 'bg-emerald-100 text-emerald-800'
                            : req.status === 'DITOLAK'
                              ? 'bg-red-100 text-red-800'
                              : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {req.status}
                      </span>
                    </div>
                    <p className="text-sm">{req.alasan}</p>
                    <div className="flex flex-wrap items-center gap-3">
                      {isSafeAttachmentDataUrl(req.fileData) && (
                        <a
                          href={req.fileData}
                          download={req.fileName || 'lampiran'}
                          className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600 underline"
                        >
                          <Eye className="w-3.5 h-3.5" /> Unduh Lampiran ({req.fileName || 'bukti'})
                        </a>
                      )}
                      {req.status === 'DISETUJUI' && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const workingDays = countWorkingDaysInRange(
                                req.tanggalMulai,
                                req.tanggalSelesai,
                                libur,
                                effectiveSchedule
                              );
                              const { downloadLeaveApprovalPdf } = await import('../utils/exports');
                              downloadLeaveApprovalPdf(req, config || DEFAULT_SCHOOL_CONFIG, {
                                workingDays,
                                printedBy: profile.nama,
                                branding
                              });
                              onToast(`Surat persetujuan ${req.jenis} PDF berhasil diunduh.`, 'success');
                            } catch (error) {
                              onToast(
                                extractActionErrorMessage(error, 'Gagal membuat surat persetujuan PDF.'),
                                'error'
                              );
                            }
                          }}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold border transition ${
                            darkMode
                              ? 'bg-slate-800 border-emerald-700 text-emerald-300 hover:bg-slate-700'
                              : 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                          }`}
                        >
                          <Download className="w-3.5 h-3.5" /> Unduh Surat PDF
                        </button>
                      )}
                    </div>
                    {req.diprosesOleh && (
                      <p className={`text-xs italic ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                        Diproses oleh {req.diprosesOleh}
                        {req.catatanAdmin ? `: "${req.catatanAdmin}"` : ''}
                      </p>
                    )}
                    {req.userId === profile.uid && req.status === 'MENUNGGU' && (
                      <div className="pt-1.5 flex flex-wrap items-center gap-2">
                        {confirmCancelId === req.pengajuanId ? (
                          <>
                            <span className="text-xs font-semibold text-red-600">
                              Yakin batalkan pengajuan ini?
                            </span>
                            <button
                              type="button"
                              disabled={cancellingId !== null}
                              onClick={() => handleCancelRequest(req)}
                              className="px-3 py-1 bg-red-600 hover:bg-red-700 disabled:opacity-60 disabled:cursor-not-allowed text-white rounded-lg text-xs font-bold"
                            >
                              {cancellingId === req.pengajuanId ? 'Membatalkan...' : 'Ya, Batalkan'}
                            </button>
                            <button
                              type="button"
                              disabled={cancellingId !== null}
                              onClick={() => setConfirmCancelId(null)}
                              className={`px-3 py-1 rounded-lg text-xs font-bold disabled:opacity-60 disabled:cursor-not-allowed ${
                                darkMode ? 'bg-slate-700 text-slate-200' : 'bg-slate-200 text-slate-800'
                              }`}
                            >
                              Tidak
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={cancellingId !== null}
                            onClick={() => setConfirmCancelId(req.pengajuanId)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-red-300 text-red-600 hover:bg-red-50 disabled:opacity-50 disabled:cursor-not-allowed text-xs font-bold transition"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Batalkan Pengajuan
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {mode === 'correction' && (
        <>
          {unseenCorrections.length > 0 && (
            <div
              className={`rounded-3xl p-5 border shadow-sm space-y-3 ${
                darkMode
                  ? 'bg-slate-900 border-sky-700 text-slate-100'
                  : 'bg-sky-50/80 border-sky-200 text-slate-900'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-bold text-sm">
                  Keputusan Klaim Koreksi Absen ({unseenCorrections.length})
                </h3>
                {onDismissCorrections && (
                  <button
                    type="button"
                    onClick={() => onDismissCorrections()}
                    className="text-xs font-bold text-sky-700 hover:underline"
                  >
                    Tandai Semua Dibaca
                  </button>
                )}
              </div>
              <div className="space-y-2">
                {unseenCorrections.map(kor => {
                  const approved = kor.status === 'DISETUJUI';
                  return (
                    <div
                      key={kor.koreksiId}
                      className={`p-3.5 rounded-2xl border flex items-start justify-between gap-3 ${
                        approved
                          ? darkMode
                            ? 'bg-emerald-950/50 border-emerald-800 text-emerald-100'
                            : 'bg-white border-emerald-200 text-emerald-950'
                          : darkMode
                            ? 'bg-red-950/50 border-red-800 text-red-100'
                            : 'bg-white border-red-200 text-red-950'
                      }`}
                    >
                      <div className="flex items-start gap-2.5 text-xs">
                        {approved ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        ) : (
                          <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                        )}
                        <div className="space-y-0.5">
                          <p className="font-bold">
                            Koreksi {kor.jenis} ({kor.tanggal} • {kor.waktuLokal} WIB) —{' '}
                            {approved ? 'DISETUJUI & MASUK LOG ABSENSI' : 'DITOLAK'}
                          </p>
                          <p className="opacity-85">
                            Oleh {kor.diprosesOleh || 'Pimpinan Sekolah'}
                            {kor.catatanAdmin ? `: "${kor.catatanAdmin}"` : ''}
                          </p>
                        </div>
                      </div>
                      {onDismissCorrections && (
                        <button
                          type="button"
                          onClick={() => onDismissCorrections([kor.koreksiId])}
                          className="text-[11px] font-bold opacity-70 hover:opacity-100 whitespace-nowrap"
                        >
                          Tutup
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className={`rounded-3xl p-6 border shadow-sm space-y-4 ${cardClass}`}>
            <div>
              <h2 className="text-xl font-bold flex items-center gap-2">
                <Clock className="w-5 h-5 text-emerald-600" /> Klaim Lupa Absen Masuk / Pulang
              </h2>
              <p className={`text-xs mt-1 ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                Ajukan koreksi kehadiran beserta bukti foto apabila lupa menekan absen atau mengalami kendala perangkat. Bila disetujui pimpinan, catatan absensi dibuat otomatis ke log harian.
              </p>
            </div>

            {isInactive && (
              <div
                role="alert"
                className={`rounded-2xl p-3.5 border flex items-start gap-2.5 text-xs ${
                  darkMode
                    ? 'bg-red-950/50 border-red-700 text-red-100'
                    : 'bg-red-50 border-red-300 text-red-950'
                }`}
              >
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Akun Berstatus Nonaktif</p>
                  <p className="opacity-90">
                    Klaim koreksi absen dinonaktifkan sementara hingga akun diaktifkan kembali.
                  </p>
                </div>
              </div>
            )}

            <form onSubmit={handleSubmitCorrection} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="kor-tanggal" className="block text-xs font-bold uppercase mb-1">
                    Tanggal Kejadian
                  </label>
                  <input
                    id="kor-tanggal"
                    type="date"
                    max={todayInfo.tanggal}
                    value={korTanggal}
                    onChange={e => {
                      const nextDate = e.target.value;
                      setKorTanggal(nextDate);
                      syncDefaultKorTime(nextDate, korJenis);
                      if (korFormError) setKorFormError('');
                    }}
                    required
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="kor-jenis" className="block text-xs font-bold uppercase mb-1">
                    Jenis Absen
                  </label>
                  <select
                    id="kor-jenis"
                    value={korJenis}
                    onChange={e => {
                      const nextType = e.target.value as AttendanceType;
                      setKorJenis(nextType);
                      syncDefaultKorTime(korTanggal, nextType);
                      if (korFormError) setKorFormError('');
                    }}
                    className={inputClass}
                  >
                    <option value="MASUK">Absen Masuk</option>
                    <option value="PULANG">Absen Pulang</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="kor-waktu" className="block text-xs font-bold uppercase mb-1">
                    Jam Kehadiran (WIB)
                  </label>
                  <input
                    id="kor-waktu"
                    type="time"
                    value={korWaktu}
                    onChange={e => {
                      setKorWaktu(e.target.value);
                      if (korFormError) setKorFormError('');
                    }}
                    required
                    className={inputClass}
                  />
                </div>
              </div>

              {(correctionConflicts.blockingReasons.length > 0 ||
                correctionConflicts.warnings.length > 0) && (
                <div
                  role="alert"
                  className={`p-3.5 rounded-2xl border text-xs flex items-start gap-2.5 ${
                    correctionConflicts.hasBlockingConflict
                      ? darkMode
                        ? 'bg-red-950/40 border-red-800 text-red-200'
                        : 'bg-red-50 border-red-200 text-red-900'
                      : darkMode
                        ? 'bg-amber-950/40 border-amber-700 text-amber-200'
                        : 'bg-amber-50 border-amber-300 text-amber-950'
                  }`}
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-bold">
                      {correctionConflicts.hasBlockingConflict
                        ? 'Klaim Tidak Dapat Dikirim — Bentrok Data:'
                        : 'Peringatan Bentrok Jadwal:'}
                    </p>
                    {correctionConflicts.blockingReasons.map((reason, idx) => (
                      <p key={`b-${idx}`} className="font-semibold">
                        • {reason}
                      </p>
                    ))}
                    {correctionConflicts.warnings.map((warn, idx) => (
                      <p key={`w-${idx}`}>• {warn}</p>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <label htmlFor="kor-alasan" className="block text-xs font-bold uppercase">
                  Alasan &amp; Kronologi Singkat
                </label>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`text-[11px] font-semibold ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                    Template cepat:
                  </span>
                  {CORRECTION_REASON_PRESETS.map(preset => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setKorAlasan(preset);
                        if (korFormError) setKorFormError('');
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition ${
                        korAlasan === preset
                          ? 'bg-emerald-700 text-white border-emerald-700'
                          : darkMode
                            ? 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                            : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-emerald-50 hover:border-emerald-300'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <textarea
                  id="kor-alasan"
                  rows={3}
                  value={korAlasan}
                  onChange={e => {
                    setKorAlasan(e.target.value);
                    if (korFormError) setKorFormError('');
                  }}
                  minLength={5}
                  maxLength={600}
                  required
                  placeholder="Contoh: Sudah tiba di sekolah pukul 06:55 dan mengajar kelas 4B, namun lupa menekan tombol absen masuk."
                  className={inputClass}
                />
              </div>

              {korFileError && (
                <div
                  role="alert"
                  className={`rounded-xl p-3 border text-xs flex items-start gap-2 ${
                    darkMode
                      ? 'bg-red-950/50 border-red-700 text-red-100'
                      : 'bg-red-50 border-red-300 text-red-900'
                  }`}
                >
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <p className="font-semibold">{korFileError}</p>
                </div>
              )}

              {korFormError && (
                <div
                  role="alert"
                  className={`rounded-xl p-3 border text-xs flex items-start gap-2 ${
                    darkMode
                      ? 'bg-red-950/50 border-red-700 text-red-100'
                      : 'bg-red-50 border-red-300 text-red-900'
                  }`}
                >
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <p className="font-semibold">{korFormError}</p>
                </div>
              )}

              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <label
                      aria-disabled={korCompressing || korSubmitting}
                      className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-dashed border-emerald-500 text-emerald-600 text-xs font-bold transition ${
                        korCompressing || korSubmitting
                          ? 'opacity-60 cursor-not-allowed pointer-events-none'
                          : 'cursor-pointer hover:bg-emerald-500/10'
                      }`}
                    >
                      <Paperclip className="w-4 h-4" />
                      {korCompressing
                        ? 'Mengompresi foto bukti...'
                        : korFileName
                          ? `Bukti terlampir: ${korFileName}`
                          : 'Unggah Foto Bukti Kehadiran (Wajib)'}
                      <input
                        type="file"
                        accept="image/*,.pdf"
                        disabled={korCompressing || korSubmitting}
                        onChange={handleKorFileChange}
                        className="hidden"
                      />
                    </label>
                    {korFileName && (
                      <button
                        type="button"
                        disabled={korSubmitting || korCompressing}
                        onClick={() => {
                          setKorFileName('');
                          setKorFileData('');
                          setKorFileError('');
                          setKorFormError('');
                        }}
                        className="text-xs font-bold text-red-600 hover:underline disabled:opacity-50"
                      >
                        Hapus
                      </button>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={
                      korSubmitting ||
                      isInactive ||
                      korCompressing ||
                      correctionConflicts.hasBlockingConflict
                    }
                    className="px-6 py-2.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 disabled:cursor-not-allowed text-white rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 transition"
                  >
                    <Send className="w-4 h-4" />{' '}
                    {isInactive ? 'Akun Nonaktif' : korSubmitting ? 'Mengirim...' : 'Kirim Klaim Koreksi'}
                  </button>
                </div>

                {korFileData && korFileData.startsWith('data:image/') && (
                  <div
                    className={`p-3 rounded-2xl border inline-flex items-center gap-3 ${
                      darkMode ? 'bg-slate-800/60 border-slate-700' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <img
                      src={korFileData}
                      alt="Pratinjau foto bukti koreksi absen"
                      className="w-20 h-20 object-cover rounded-xl border border-slate-300"
                    />
                    <div className="text-xs space-y-0.5">
                      <p className="font-bold">Foto bukti siap dikirim</p>
                      <p className={darkMode ? 'text-slate-400' : 'text-slate-500'}>
                        {korFileName} ({formatFileSizeKb(Math.round((korFileData.length * 3) / 4))})
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </form>
          </div>

          <div className={`rounded-3xl p-6 border shadow-sm space-y-4 ${cardClass}`}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h3 className="text-lg font-bold">
                Riwayat Klaim Koreksi Absen ({filteredCorrections.length})
              </h3>
              {myCorrections.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  {(['ALL', 'MENUNGGU', 'DISETUJUI', 'DITOLAK'] as const).map(st => {
                    const labels: Record<typeof st, string> = {
                      ALL: 'Semua',
                      MENUNGGU: 'Menunggu',
                      DISETUJUI: 'Disetujui',
                      DITOLAK: 'Ditolak'
                    };
                    const active = korFilterStatus === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setKorFilterStatus(st)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                          active
                            ? 'bg-emerald-700 text-white shadow-sm'
                            : darkMode
                              ? 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {labels[st]} ({korStatusCounts[st]})
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {filteredCorrections.length === 0 ? (
              <p className={`text-sm ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                {myCorrections.length === 0
                  ? 'Belum ada klaim koreksi absen yang dikirim.'
                  : 'Tidak ada klaim koreksi yang sesuai filter.'}
              </p>
            ) : (
              <div className="space-y-3">
                {filteredCorrections.map(kor => (
                  <div
                    key={kor.koreksiId}
                    className={`p-4 rounded-2xl border space-y-2 ${
                      darkMode ? 'bg-slate-800/50 border-slate-700' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm text-emerald-600">
                          Koreksi {kor.jenis}
                        </span>
                        <span className={`text-xs font-mono ${darkMode ? 'text-slate-300' : 'text-slate-600'}`}>
                          {kor.tanggal} • {kor.waktuLokal} WIB
                        </span>
                      </div>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                          kor.status === 'DISETUJUI'
                            ? 'bg-emerald-100 text-emerald-800'
                            : kor.status === 'DITOLAK'
                              ? 'bg-red-100 text-red-800'
                              : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {kor.status}
                      </span>
                    </div>
                    <p className="text-sm">{kor.alasan}</p>
                    {kor.fileData && (
                      <div className="flex flex-wrap items-center gap-3">
                        {kor.fileData.startsWith('data:image/') && (
                          <img
                            src={kor.fileData}
                            alt={`Bukti koreksi ${kor.tanggal}`}
                            className="w-16 h-16 object-cover rounded-xl border border-slate-300"
                          />
                        )}
                        {isSafeAttachmentDataUrl(kor.fileData) && (
                          <a
                            href={kor.fileData}
                            download={kor.fileName || 'bukti-koreksi'}
                            className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600 underline"
                          >
                            <Eye className="w-3.5 h-3.5" /> Unduh Bukti ({kor.fileName || 'lampiran'})
                          </a>
                        )}
                      </div>
                    )}
                    {kor.status === 'DISETUJUI' && kor.absenId && (
                      <p className="text-xs font-semibold text-emerald-600 inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Tercatat otomatis di Log Absensi ({kor.absenId})
                      </p>
                    )}
                    {kor.diprosesOleh && (
                      <p className={`text-xs italic ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                        Diproses oleh {kor.diprosesOleh}
                        {kor.catatanAdmin ? `: "${kor.catatanAdmin}"` : ''}
                      </p>
                    )}
                    {kor.userId === profile.uid && kor.status === 'MENUNGGU' && (
                      <div className="pt-1 flex flex-wrap items-center gap-2">
                        {korConfirmCancelId === kor.koreksiId ? (
                          <>
                            <span className="text-xs font-semibold text-red-600">
                              Yakin batalkan klaim koreksi ini?
                            </span>
                            <button
                              type="button"
                              disabled={korCancellingId !== null}
                              onClick={() => handleCancelCorrection(kor)}
                              className="px-3 py-1 bg-red-600 hover:bg-red-700 disabled:opacity-60 disabled:cursor-not-allowed text-white rounded-lg text-xs font-bold"
                            >
                              {korCancellingId === kor.koreksiId ? 'Membatalkan...' : 'Ya, Batalkan'}
                            </button>
                            <button
                              type="button"
                              disabled={korCancellingId !== null}
                              onClick={() => setKorConfirmCancelId(null)}
                              className={`px-3 py-1 rounded-lg text-xs font-bold disabled:opacity-60 disabled:cursor-not-allowed ${
                                darkMode ? 'bg-slate-700 text-slate-200' : 'bg-slate-200 text-slate-800'
                              }`}
                            >
                              Tidak
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={korCancellingId !== null}
                            onClick={() => setKorConfirmCancelId(kor.koreksiId)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-red-300 text-red-600 hover:bg-red-50 disabled:opacity-50 disabled:cursor-not-allowed text-xs font-bold transition"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Batalkan Klaim
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
