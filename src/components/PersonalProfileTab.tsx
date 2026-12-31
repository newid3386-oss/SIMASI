import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Award,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Flame,
  History,
  MapPin,
  Save,
  Search,
  User,
  X
} from 'lucide-react';
import {
  Absensi,
  DAY_LABELS,
  HariLibur,
  Pengajuan,
  PersonalCalendarDay,
  PersonalDayStatus,
  SchoolBranding,
  SchoolConfig,
  StaffShiftOverride,
  UserPrivateInfo,
  UserProfile
} from '../types';
import {
  buildPersonalCalendarMonth,
  filterPersonalAbsensiHistory,
  formatRoleLabel,
  formatWorkDuration,
  getLocalDateAndTime,
  paginateList,
  summarizePersonalAbsensiHistory
} from '../utils/attendance';
import { computePersonalAttendanceStreak } from '../utils/attendanceInsights';
import { findActiveStaffShift } from '../utils/staffSchedule';
import { extractActionErrorMessage, validatePersonalProfileForm } from '../utils/opsTools';
import { updateOwnProfileAndPrivateInfo } from '../services/firestoreService';

interface PersonalProfileTabProps {
  profile: UserProfile;
  privateInfo: UserPrivateInfo | null;
  userEmail: string;
  config: SchoolConfig;
  branding?: SchoolBranding;
  staffShifts?: StaffShiftOverride[];
  absensi: Absensi[];
  pengajuan: Pengajuan[];
  libur: HariLibur[];
  darkMode: boolean;
  onProfileUpdated: (nextProfile: UserProfile, nextPrivate: UserPrivateInfo) => void;
  onToast: (text: string, type: 'success' | 'error' | 'info') => void;
}

const WEEKDAY_HEADERS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

function getStatusStyles(status: PersonalDayStatus, darkMode: boolean): string {
  switch (status) {
    case 'TEPAT_WAKTU':
      return darkMode
        ? 'bg-emerald-900/50 border-emerald-700 text-emerald-200'
        : 'bg-emerald-50 border-emerald-300 text-emerald-900';
    case 'TERLAMBAT':
      return darkMode
        ? 'bg-amber-900/50 border-amber-700 text-amber-200'
        : 'bg-amber-50 border-amber-300 text-amber-900';
    case 'IZIN':
      return darkMode
        ? 'bg-sky-900/50 border-sky-700 text-sky-200'
        : 'bg-sky-50 border-sky-300 text-sky-900';
    case 'LIBUR':
      return darkMode
        ? 'bg-purple-900/40 border-purple-700 text-purple-200'
        : 'bg-purple-50 border-purple-200 text-purple-900';
    case 'ALPA':
      return darkMode
        ? 'bg-rose-900/40 border-rose-700 text-rose-200'
        : 'bg-rose-50 border-rose-200 text-rose-800';
    case 'OFF':
      return darkMode
        ? 'bg-slate-800/40 border-slate-800 text-slate-500'
        : 'bg-slate-100 border-slate-200 text-slate-400';
    default:
      return darkMode
        ? 'bg-slate-900 border-slate-800 text-slate-300'
        : 'bg-white border-slate-200 text-slate-700';
  }
}

function getStatusShortLabel(status: PersonalDayStatus): string {
  switch (status) {
    case 'TEPAT_WAKTU':
      return 'Hadir';
    case 'TERLAMBAT':
      return 'Telat';
    case 'IZIN':
      return 'Izin';
    case 'LIBUR':
      return 'Libur';
    case 'ALPA':
      return 'Alpa';
    case 'OFF':
      return 'Off';
    default:
      return '';
  }
}

export default function PersonalProfileTab({
  profile,
  privateInfo,
  userEmail,
  config,
  branding,
  staffShifts = [],
  absensi,
  pengajuan,
  libur,
  darkMode,
  onProfileUpdated,
  onToast
}: PersonalProfileTabProps) {
  const todayInfo = getLocalDateAndTime(new Date(), config.timezone);
  const [selectedMonth, setSelectedMonth] = useState(todayInfo.bulan);
  const [selectedDay, setSelectedDay] = useState<PersonalCalendarDay | null>(null);

  // Self-service profile form state
  const [nama, setNama] = useState(profile.nama);
  const [jabatan, setJabatan] = useState(profile.jabatan || '');
  const [unit, setUnit] = useState(profile.unit || 'Dewan Guru');
  const [nipNik, setNipNik] = useState(privateInfo?.nipNik || '');
  const [telepon, setTelepon] = useState(privateInfo?.telepon || '');
  const [saving, setSaving] = useState(false);
  const [downloadingCardPdf, setDownloadingCardPdf] = useState(false);
  const [profileError, setProfileError] = useState('');
  const saveLockRef = useRef(false);
  const cardPdfLockRef = useRef(false);

  // Personal attendance history log filters
  const [historySearch, setHistorySearch] = useState('');
  const [historyDateFrom, setHistoryDateFrom] = useState('');
  const [historyDateTo, setHistoryDateTo] = useState('');
  const [historyJenis, setHistoryJenis] = useState<'ALL' | 'MASUK' | 'PULANG'>('ALL');
  const [historyStatus, setHistoryStatus] = useState<'ALL' | 'TEPAT_WAKTU' | 'TERLAMBAT' | 'PULANG'>('ALL');
  const [historyLokasi, setHistoryLokasi] = useState<'ALL' | 'DALAM_AREA' | 'LUAR_AREA'>('ALL');
  const [historyPage, setHistoryPage] = useState(1);
  const [previewPhoto, setPreviewPhoto] = useState<{ title: string; subtitle: string; src: string } | null>(null);

  useEffect(() => {
    setNama(profile.nama);
    setJabatan(profile.jabatan || '');
    setUnit(profile.unit || 'Dewan Guru');
    setProfileError('');
  }, [profile]);

  useEffect(() => {
    setNipNik(privateInfo?.nipNik || '');
    setTelepon(privateInfo?.telepon || '');
  }, [privateInfo]);

  const calendar = useMemo(
    () =>
      buildPersonalCalendarMonth({
        month: selectedMonth,
        userId: profile.uid,
        matchNama: profile.nama,
        absensiList: absensi,
        pengajuanList: pengajuan,
        liburList: libur,
        dailySchedule: config.dailySchedule,
        staffShifts,
        todayStr: todayInfo.tanggal
      }),
    [selectedMonth, profile.uid, profile.nama, absensi, pengajuan, libur, config.dailySchedule, staffShifts, todayInfo.tanggal]
  );

  const personalStreak = useMemo(
    () =>
      computePersonalAttendanceStreak({
        month: selectedMonth,
        todayStr: todayInfo.tanggal,
        userId: profile.uid,
        matchNama: profile.nama,
        absensiList: absensi,
        pengajuanList: pengajuan,
        liburList: libur,
        dailySchedule: config.dailySchedule,
        staffShifts
      }),
    [selectedMonth, todayInfo.tanggal, profile.uid, profile.nama, absensi, pengajuan, libur, config.dailySchedule, staffShifts]
  );

  const todayStaffShift = useMemo(
    () =>
      findActiveStaffShift({
        staffShifts,
        userId: profile.uid,
        nama: profile.nama,
        dateStr: todayInfo.tanggal
      }),
    [staffShifts, profile.uid, profile.nama, todayInfo.tanggal]
  );

  useEffect(() => {
    const todayMatch = calendar.days.find(d => d.tanggal === todayInfo.tanggal);
    setSelectedDay(todayMatch || calendar.days[0] || null);
  }, [calendar, todayInfo.tanggal]);

  useEffect(() => {
    setHistoryPage(1);
  }, [historySearch, historyDateFrom, historyDateTo, historyJenis, historyStatus, historyLokasi]);

  const filteredPersonalLogs = useMemo(
    () =>
      filterPersonalAbsensiHistory(absensi, {
        userId: profile.uid,
        matchNama: profile.nama,
        dateFrom: historyDateFrom,
        dateTo: historyDateTo,
        jenis: historyJenis,
        statusKehadiran: historyStatus,
        statusLokasi: historyLokasi,
        search: historySearch
      }),
    [
      absensi,
      profile.uid,
      profile.nama,
      historyDateFrom,
      historyDateTo,
      historyJenis,
      historyStatus,
      historyLokasi,
      historySearch
    ]
  );

  const historySummary = useMemo(
    () => summarizePersonalAbsensiHistory(filteredPersonalLogs),
    [filteredPersonalLogs]
  );

  const paginatedHistory = useMemo(
    () => paginateList(filteredPersonalLogs, historyPage, 10),
    [filteredPersonalLogs, historyPage]
  );

  const hasActiveHistoryFilter = Boolean(
    historySearch ||
      historyDateFrom ||
      historyDateTo ||
      historyJenis !== 'ALL' ||
      historyStatus !== 'ALL' ||
      historyLokasi !== 'ALL'
  );

  const cardClass = darkMode
    ? 'bg-slate-900 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const inputClass = `w-full px-3.5 py-2.5 border rounded-xl text-sm ${
    darkMode ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
  }`;
  const muted = darkMode ? 'text-slate-400' : 'text-slate-500';

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saveLockRef.current || saving) return;
    const validation = validatePersonalProfileForm({ nama });
    if (!validation.valid) {
      setProfileError(validation.reason);
      onToast(validation.reason, 'error');
      return;
    }
    setProfileError('');
    saveLockRef.current = true;
    setSaving(true);
    try {
      const updated = await updateOwnProfileAndPrivateInfo(profile, privateInfo, {
        nama: nama.trim(),
        jabatan: jabatan.trim(),
        unit: unit.trim(),
        nipNik: nipNik.trim(),
        telepon: telepon.trim(),
        email: userEmail || privateInfo?.email || ''
      });
      onProfileUpdated(updated.profile, updated.privateInfo);
      onToast('Profil mandiri berhasil diperbarui.', 'success');
    } catch (error) {
      const msg = extractActionErrorMessage(error, 'Gagal memperbarui profil pegawai.');
      setProfileError(msg);
      onToast(msg, 'error');
    } finally {
      saveLockRef.current = false;
      setSaving(false);
    }
  };

  const handleDownloadExcel = async () => {
    try {
      const { downloadPersonalExcel } = await import('../utils/exports');
      downloadPersonalExcel(calendar, profile, privateInfo, config.schoolName);
      onToast(`Rekap pribadi Excel (${selectedMonth}) berhasil diunduh.`, 'success');
    } catch (error) {
      onToast(extractActionErrorMessage(error, 'Gagal membuat file Excel pribadi.'), 'error');
    }
  };

  const handleDownloadPdf = async () => {
    try {
      const { downloadPersonalPdf } = await import('../utils/exports');
      downloadPersonalPdf(calendar, profile, privateInfo, config, { branding });
      onToast(`Rekap pribadi PDF (${selectedMonth}) berhasil diunduh.`, 'success');
    } catch (error) {
      onToast(extractActionErrorMessage(error, 'Gagal membuat file PDF pribadi.'), 'error');
    }
  };

  const handleDownloadProofPdf = async (record: Absensi, label: string) => {
    try {
      const { downloadAttendanceProofPdf } = await import('../utils/exports');
      downloadAttendanceProofPdf(record, config, profile.nama, branding);
      onToast(label, 'success');
    } catch (error) {
      onToast(extractActionErrorMessage(error, 'Gagal membuat bukti absen PDF.'), 'error');
    }
  };

  const handleDownloadCardPdf = async () => {
    if (cardPdfLockRef.current || downloadingCardPdf) return;
    cardPdfLockRef.current = true;
    setDownloadingCardPdf(true);
    try {
      const { downloadIndividualAttendanceCardPdf } = await import('../utils/attendanceCardPdf');
      downloadIndividualAttendanceCardPdf(calendar, profile, privateInfo, config, { branding });
      onToast(`Kartu kehadiran bulanan PDF (${selectedMonth}) berhasil diunduh.`, 'success');
    } catch (error) {
      onToast(extractActionErrorMessage(error, 'Gagal membuat Kartu Kehadiran PDF.'), 'error');
    } finally {
      cardPdfLockRef.current = false;
      setDownloadingCardPdf(false);
    }
  };

  const s = calendar.summary;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      {/* Left 2 Columns: Personal Monthly Attendance Calendar */}
      <div className="lg:col-span-2 space-y-6">
        <div className={`rounded-2xl p-5 sm:p-6 border shadow-xs space-y-5 ${cardClass}`}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-xl font-extrabold tracking-tight flex items-center gap-2">
                <Calendar className="w-5 h-5 text-emerald-600" />
                Kalender Kehadiran Pribadi
              </h2>
              <p className={`text-xs mt-0.5 ${muted}`}>
                Pantau riwayat hadir, keterlambatan, izin/cuti, dan hari libur sesuai jadwal kerja harian.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="personal-cal-month" className="sr-only">
                Pilih Bulan
              </label>
              <input
                id="personal-cal-month"
                type="month"
                value={selectedMonth}
                onChange={e => setSelectedMonth(e.target.value)}
                className={`px-3 py-2 border rounded-xl text-xs font-bold font-mono tabular-nums ${
                  darkMode ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300'
                }`}
              />
              <button
                type="button"
                onClick={handleDownloadExcel}
                className="px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition"
              >
                <FileSpreadsheet className="w-4 h-4" /> Excel
              </button>
              <button
                type="button"
                onClick={handleDownloadPdf}
                className="px-3.5 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition"
              >
                <Download className="w-4 h-4" /> PDF
              </button>
              <button
                type="button"
                onClick={handleDownloadCardPdf}
                disabled={downloadingCardPdf}
                title="Unduh Kartu Kehadiran Bulanan Resmi (PDF)"
                className="px-3.5 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 disabled:cursor-not-allowed text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition"
              >
                <FileText className="w-4 h-4" /> {downloadingCardPdf ? 'Membuat PDF...' : 'Kartu PDF'}
              </button>
            </div>
          </div>

          {/* Monthly KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 text-center tabular-nums">
            <div className={`p-3 rounded-xl border ${darkMode ? 'bg-slate-800/50 border-slate-800' : 'bg-slate-50/75 border-slate-200/80'}`}>
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">Hadir</p>
              <p className="text-lg font-extrabold">{s.hadir}/{s.workingDays}</p>
            </div>
            <div className={`p-3 rounded-xl border ${darkMode ? 'bg-slate-800/50 border-slate-800' : 'bg-slate-50/75 border-slate-200/80'}`}>
              <p className="text-[11px] font-bold uppercase tracking-wider text-teal-600 dark:text-teal-400">Tepat</p>
              <p className="text-lg font-extrabold">{s.tepatWaktu}</p>
            </div>
            <div className={`p-3 rounded-xl border ${darkMode ? 'bg-slate-800/50 border-slate-800' : 'bg-slate-50/75 border-slate-200/80'}`}>
              <p className="text-[11px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">Telat</p>
              <p className="text-lg font-extrabold">{s.terlambat}</p>
            </div>
            <div className={`p-3 rounded-xl border ${darkMode ? 'bg-slate-800/50 border-slate-800' : 'bg-slate-50/75 border-slate-200/80'}`}>
              <p className="text-[11px] font-bold uppercase tracking-wider text-sky-600 dark:text-sky-400">Izin/Cuti</p>
              <p className="text-lg font-extrabold">{s.izin}</p>
            </div>
            <div className={`p-3 rounded-xl border ${darkMode ? 'bg-slate-800/50 border-slate-800' : 'bg-slate-50/75 border-slate-200/80'}`}>
              <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">Jam Kerja</p>
              <p className="text-lg font-extrabold">{formatWorkDuration(s.totalKerjaMenit)}</p>
            </div>
            <div className={`p-3 rounded-xl border ${darkMode ? 'bg-slate-800/50 border-slate-800' : 'bg-slate-50/75 border-slate-200/80'}`}>
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">Disiplin</p>
              <p className="text-lg font-extrabold">{s.persentase}%</p>
            </div>
          </div>

          {/* Streak & Custom Shift Summary */}
          <div
            className={`rounded-xl p-3.5 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              darkMode
                ? 'bg-emerald-950/30 border-emerald-800/70 text-emerald-100'
                : 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
            }`}
          >
            <div className="flex items-start gap-2.5">
              <Flame className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
              <div className="text-xs space-y-0.5">
                <p className="font-extrabold flex flex-wrap items-center gap-2">
                  <span>{personalStreak.statusLabel}</span>
                  {todayStaffShift && (
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                        darkMode ? 'bg-amber-900/60 text-amber-200' : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      Shift Khusus Hari Ini: {todayStaffShift.label} ({todayStaffShift.jamMasuk}–{todayStaffShift.jamPulang})
                    </span>
                  )}
                </p>
                <p className={`text-[11px] ${muted}`}>
                  Izin atau cuti yang disetujui menjaga kelangsungan streak bulanan Anda tetap aktif.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3 text-xs shrink-0 tabular-nums">
              <div className="text-center px-2.5 py-1 rounded-xl bg-white/60 dark:bg-slate-900/60 border border-emerald-200/70 dark:border-emerald-800">
                <p className={`text-[10px] font-bold uppercase ${muted}`}>Tepat Beruntun</p>
                <p className="font-extrabold text-emerald-600">{personalStreak.currentOnTimeStreak} hr</p>
              </div>
              <div className="text-center px-2.5 py-1 rounded-xl bg-white/60 dark:bg-slate-900/60 border border-emerald-200/70 dark:border-emerald-800">
                <p className={`text-[10px] font-bold uppercase ${muted}`}>Rekor Terbaik</p>
                <p className="font-extrabold text-amber-600 inline-flex items-center gap-1">
                  <Award className="w-3 h-3" /> {personalStreak.bestOnTimeStreak} hr
                </p>
              </div>
              <div className="text-center px-2.5 py-1 rounded-xl bg-white/60 dark:bg-slate-900/60 border border-emerald-200/70 dark:border-emerald-800">
                <p className={`text-[10px] font-bold uppercase ${muted}`}>Hadir Beruntun</p>
                <p className="font-extrabold text-sky-600">{personalStreak.presentStreak} hr</p>
              </div>
            </div>
          </div>

          {/* 7-column Calendar Grid */}
          <div>
            <div className="grid grid-cols-7 gap-1.5 mb-1.5">
              {WEEKDAY_HEADERS.map(label => (
                <div
                  key={label}
                  className={`text-center text-[11px] font-extrabold uppercase py-1 ${muted}`}
                >
                  {label}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {Array.from({ length: calendar.leadingEmptySlots }).map((_, idx) => (
                <div key={`empty-${idx}`} className="h-14 sm:h-16" aria-hidden="true" />
              ))}
              {calendar.days.map(day => {
                const isSelected = selectedDay?.tanggal === day.tanggal;
                const isToday = day.tanggal === todayInfo.tanggal;
                return (
                  <button
                    key={day.tanggal}
                    type="button"
                    onClick={() => setSelectedDay(day)}
                    className={`h-14 sm:h-16 p-1.5 rounded-xl border text-left flex flex-col justify-between transition ${getStatusStyles(
                      day.status,
                      darkMode
                    )} ${isSelected ? 'ring-2 ring-emerald-600 ring-offset-1' : ''} ${
                      isToday ? 'font-extrabold' : ''
                    }`}
                  >
                    <span className="text-xs leading-none">{day.dayNumber}</span>
                    <span className="text-[9px] sm:text-[10px] font-bold truncate leading-none">
                      {getStatusShortLabel(day.status)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Legend */}
          <div className="flex flex-wrap gap-3 text-[11px] pt-1">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" /> Tepat Waktu
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-500" /> Terlambat
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-sky-500" /> Izin / Cuti
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-purple-500" /> Hari Libur
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" /> Alpa
            </span>
          </div>

          {/* Selected Day Inspector */}
          {selectedDay && (
            <div
              className={`p-4 rounded-2xl border space-y-2 text-xs ${
                darkMode ? 'bg-slate-800/50 border-slate-700' : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-extrabold text-sm">
                  {DAY_LABELS[selectedDay.dayKey]}, {selectedDay.tanggal}
                </p>
                <span className="font-bold text-emerald-600">
                  {selectedDay.holidayLabel
                    ? `Libur: ${selectedDay.holidayLabel}`
                    : selectedDay.status === 'OFF'
                      ? 'Bukan Hari Kerja'
                      : selectedDay.status === 'BELUM'
                        ? 'Jadwal Mendatang / Belum Absen'
                        : selectedDay.status === 'ALPA'
                          ? 'Tidak Ada Catatan Kehadiran'
                          : selectedDay.status === 'IZIN'
                            ? `Pengajuan ${selectedDay.leave?.jenis}`
                            : selectedDay.status === 'TERLAMBAT'
                              ? `Terlambat ${selectedDay.masuk?.terlambatMenit || 0} menit`
                              : 'Hadir Tepat Waktu'}
                  {(selectedDay.workMinutes || 0) > 0
                    ? ` • Durasi ${formatWorkDuration(selectedDay.workMinutes)}`
                    : ''}
                </span>
              </div>

              {(selectedDay.masuk || selectedDay.pulang) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>
                        Masuk: <strong>{selectedDay.masuk?.waktuLokal || '-'}</strong>{' '}
                        {selectedDay.masuk ? `(${selectedDay.masuk.jarakM} m)` : ''}
                      </span>
                    </div>
                    {selectedDay.masuk && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!selectedDay.masuk) return;
                          void handleDownloadProofPdf(
                            selectedDay.masuk,
                            `Bukti absen masuk ${selectedDay.tanggal} berhasil diunduh.`
                          );
                        }}
                        className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <Download className="w-3 h-3" /> Bukti Masuk PDF
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Clock className="w-4 h-4 text-sky-600 shrink-0" />
                      <span>
                        Pulang: <strong>{selectedDay.pulang?.waktuLokal || '-'}</strong>{' '}
                        {selectedDay.pulang ? `(${selectedDay.pulang.jarakM} m)` : ''}
                      </span>
                    </div>
                    {selectedDay.pulang && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!selectedDay.pulang) return;
                          void handleDownloadProofPdf(
                            selectedDay.pulang,
                            `Bukti absen pulang ${selectedDay.tanggal} berhasil diunduh.`
                          );
                        }}
                        className="px-2.5 py-1 rounded-lg bg-slate-700 hover:bg-slate-800 text-white text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <Download className="w-3 h-3" /> Bukti Pulang PDF
                      </button>
                    )}
                  </div>
                </div>
              )}

              {selectedDay.leave && (
                <p className={muted}>
                  Keterangan pengajuan: {selectedDay.leave.alasan} (Disetujui oleh{' '}
                  {selectedDay.leave.diprosesOleh || 'Pimpinan'})
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Right Column: Self-Service Staff Profile */}
      <div className={`rounded-3xl p-6 border shadow-sm space-y-5 h-fit ${cardClass}`}>
        <div className="space-y-1">
          <h3 className="text-lg font-bold flex items-center gap-2">
            <User className="w-5 h-5 text-emerald-600" />
            Profil Mandiri Pegawai
          </h3>
          <p className={`text-xs ${muted}`}>
            Perbarui identitas kepegawaian Anda sendiri. Perubahan email dan peran hanya melalui administrator.
          </p>
        </div>

        <div
          className={`p-3.5 rounded-2xl border text-xs space-y-1 ${
            darkMode ? 'bg-slate-800/50 border-slate-700' : 'bg-emerald-50/70 border-emerald-100'
          }`}
        >
          <p className="font-bold text-emerald-600">{formatRoleLabel(profile.role)}</p>
          <p className="font-mono break-all opacity-85">{userEmail || privateInfo?.email || '-'}</p>
        </div>

        <form onSubmit={handleSaveProfile} className="space-y-3.5">
          <div>
            <label htmlFor="prof-nama" className="block text-xs font-bold uppercase mb-1">
              Nama Lengkap
            </label>
            <input
              id="prof-nama"
              type="text"
              required
              minLength={2}
              maxLength={120}
              value={nama}
              onChange={e => {
                setNama(e.target.value);
                if (profileError) setProfileError('');
              }}
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="prof-nip" className="block text-xs font-bold uppercase mb-1">
              NIP / NIK
            </label>
            <input
              id="prof-nip"
              type="text"
              maxLength={40}
              value={nipNik}
              onChange={e => {
                setNipNik(e.target.value);
                if (profileError) setProfileError('');
              }}
              placeholder="Contoh: 198501012010011001"
              className={`${inputClass} font-mono`}
            />
          </div>
          <div>
            <label htmlFor="prof-jabatan" className="block text-xs font-bold uppercase mb-1">
              Jabatan
            </label>
            <input
              id="prof-jabatan"
              type="text"
              maxLength={120}
              value={jabatan}
              onChange={e => {
                setJabatan(e.target.value);
                if (profileError) setProfileError('');
              }}
              placeholder="Contoh: Guru Kelas 5A"
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="prof-unit" className="block text-xs font-bold uppercase mb-1">
              Unit Kerja
            </label>
            <input
              id="prof-unit"
              type="text"
              maxLength={80}
              value={unit}
              onChange={e => {
                setUnit(e.target.value);
                if (profileError) setProfileError('');
              }}
              placeholder="Contoh: Dewan Guru"
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="prof-telp" className="block text-xs font-bold uppercase mb-1">
              No. Telepon / WhatsApp
            </label>
            <input
              id="prof-telp"
              type="text"
              maxLength={30}
              value={telepon}
              onChange={e => {
                setTelepon(e.target.value);
                if (profileError) setProfileError('');
              }}
              placeholder="Contoh: 081234567890"
              className={`${inputClass} font-mono`}
            />
          </div>

          {profileError && (
            <div
              role="alert"
              className={`rounded-xl p-3 border text-xs flex items-start gap-2 ${
                darkMode
                  ? 'bg-red-950/50 border-red-700 text-red-100'
                  : 'bg-red-50 border-red-300 text-red-900'
              }`}
            >
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <p className="font-semibold">{profileError}</p>
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="w-full py-2.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 disabled:cursor-not-allowed text-white rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 transition"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Menyimpan...' : 'Simpan Profil Saya'}
          </button>
        </form>
      </div>

      {/* Full Width: Personal Attendance History Log with Filters */}
      <div className={`lg:col-span-3 rounded-3xl p-6 border shadow-sm space-y-5 ${cardClass}`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold flex items-center gap-2">
              <History className="w-5 h-5 text-emerald-600" />
              Riwayat Absensi Pribadi Lengkap
            </h3>
            <p className={`text-xs mt-0.5 ${muted}`}>
              Telusuri seluruh catatan absen masuk dan pulang Anda, status area GPS, foto bukti, dan cetak bukti PDF mandiri.
            </p>
          </div>
          {hasActiveHistoryFilter && (
            <button
              type="button"
              onClick={() => {
                setHistorySearch('');
                setHistoryDateFrom('');
                setHistoryDateTo('');
                setHistoryJenis('ALL');
                setHistoryStatus('ALL');
                setHistoryLokasi('ALL');
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border self-start sm:self-auto ${
                darkMode
                  ? 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                  : 'border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              Reset Filter
            </button>
          )}
        </div>

        {/* Summary Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 text-center">
          <div className={`p-2.5 rounded-2xl border ${darkMode ? 'bg-slate-800/60 border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
            <p className="text-[11px] font-bold uppercase opacity-75">Total Log</p>
            <p className="text-base font-extrabold">{historySummary.total}</p>
          </div>
          <div className={`p-2.5 rounded-2xl border ${darkMode ? 'bg-slate-800/60 border-slate-700' : 'bg-emerald-50 border-emerald-100'}`}>
            <p className="text-[11px] font-bold uppercase text-emerald-600">Masuk</p>
            <p className="text-base font-extrabold">{historySummary.masuk}</p>
          </div>
          <div className={`p-2.5 rounded-2xl border ${darkMode ? 'bg-slate-800/60 border-slate-700' : 'bg-sky-50 border-sky-100'}`}>
            <p className="text-[11px] font-bold uppercase text-sky-600">Pulang</p>
            <p className="text-base font-extrabold">{historySummary.pulang}</p>
          </div>
          <div className={`p-2.5 rounded-2xl border ${darkMode ? 'bg-slate-800/60 border-slate-700' : 'bg-teal-50 border-teal-100'}`}>
            <p className="text-[11px] font-bold uppercase text-teal-600">Tepat Waktu</p>
            <p className="text-base font-extrabold">{historySummary.tepatWaktu}</p>
          </div>
          <div className={`p-2.5 rounded-2xl border ${darkMode ? 'bg-slate-800/60 border-slate-700' : 'bg-amber-50 border-amber-100'}`}>
            <p className="text-[11px] font-bold uppercase text-amber-600">Terlambat</p>
            <p className="text-base font-extrabold">{historySummary.terlambat}</p>
          </div>
          <div className={`p-2.5 rounded-2xl border ${darkMode ? 'bg-slate-800/60 border-slate-700' : 'bg-rose-50 border-rose-100'}`}>
            <p className="text-[11px] font-bold uppercase text-rose-600">Luar Radius</p>
            <p className="text-base font-extrabold">{historySummary.luarArea}</p>
          </div>
        </div>

        {/* Filter Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <div className="relative lg:col-span-2">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              aria-label="Cari riwayat absensi pribadi"
              value={historySearch}
              onChange={e => setHistorySearch(e.target.value)}
              placeholder="Cari tanggal, jam, atau catatan..."
              className={`${inputClass} pl-9`}
            />
          </div>
          <input
            type="date"
            aria-label="Tanggal mulai riwayat pribadi"
            value={historyDateFrom}
            onChange={e => setHistoryDateFrom(e.target.value)}
            className={inputClass}
          />
          <input
            type="date"
            aria-label="Tanggal selesai riwayat pribadi"
            value={historyDateTo}
            onChange={e => setHistoryDateTo(e.target.value)}
            className={inputClass}
          />
          <select
            aria-label="Filter jenis absensi pribadi"
            value={historyJenis}
            onChange={e => setHistoryJenis(e.target.value as 'ALL' | 'MASUK' | 'PULANG')}
            className={inputClass}
          >
            <option value="ALL">Semua Jenis</option>
            <option value="MASUK">Masuk Saja</option>
            <option value="PULANG">Pulang Saja</option>
          </select>
          <select
            aria-label="Filter status & lokasi pribadi"
            value={`${historyStatus}|${historyLokasi}`}
            onChange={e => {
              const [st, loc] = e.target.value.split('|');
              setHistoryStatus((st || 'ALL') as 'ALL' | 'TEPAT_WAKTU' | 'TERLAMBAT' | 'PULANG');
              setHistoryLokasi((loc || 'ALL') as 'ALL' | 'DALAM_AREA' | 'LUAR_AREA');
            }}
            className={inputClass}
          >
            <option value="ALL|ALL">Semua Status &amp; Area</option>
            <option value="TEPAT_WAKTU|ALL">Tepat Waktu</option>
            <option value="TERLAMBAT|ALL">Terlambat</option>
            <option value="PULANG|ALL">Absen Pulang</option>
            <option value="ALL|DALAM_AREA">Dalam Radius</option>
            <option value="ALL|LUAR_AREA">Luar Radius</option>
          </select>
        </div>

        {/* History Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr
                className={`border-b text-xs uppercase ${
                  darkMode ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-600'
                }`}
              >
                <th className="p-3">Tanggal &amp; Jam</th>
                <th className="p-3">Jenis</th>
                <th className="p-3">Status</th>
                <th className="p-3">Lokasi GPS</th>
                <th className="p-3">Catatan</th>
                <th className="p-3 text-right">Bukti</th>
              </tr>
            </thead>
            <tbody>
              {paginatedHistory.items.length === 0 ? (
                <tr>
                  <td colSpan={6} className={`p-6 text-center text-sm ${muted}`}>
                    Belum ada riwayat absensi pribadi yang sesuai filter.
                  </td>
                </tr>
              ) : (
                paginatedHistory.items.map(item => (
                  <tr
                    key={item.absenId}
                    className={`border-b ${
                      darkMode ? 'border-slate-800 hover:bg-slate-800/40' : 'border-slate-100 hover:bg-slate-50'
                    }`}
                  >
                    <td className="p-3 whitespace-nowrap">
                      <p className="font-mono font-bold text-xs">{item.tanggal}</p>
                      <p className={`font-mono text-xs ${muted}`}>{item.waktuLokal} WIB</p>
                    </td>
                    <td className="p-3">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                          item.jenis === 'MASUK'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-sky-100 text-sky-800'
                        }`}
                      >
                        {item.jenis}
                      </span>
                    </td>
                    <td className="p-3 text-xs">
                      {item.statusKehadiran === 'TEPAT_WAKTU' ? (
                        <span className="font-bold text-emerald-600">Tepat Waktu</span>
                      ) : item.statusKehadiran === 'TERLAMBAT' ? (
                        <span className="font-bold text-amber-600">
                          Terlambat ({item.terlambatMenit} mnt)
                        </span>
                      ) : (
                        <span className="font-bold text-sky-600">Pulang</span>
                      )}
                    </td>
                    <td className="p-3 text-xs">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-semibold ${
                          item.statusLokasi === 'LUAR_AREA'
                            ? 'bg-rose-100 text-rose-800'
                            : darkMode
                              ? 'bg-slate-800 text-emerald-300'
                              : 'bg-emerald-50 text-emerald-800'
                        }`}
                      >
                        <MapPin className="w-3 h-3" />
                        {item.statusLokasi === 'LUAR_AREA' ? 'Luar Area' : 'Dalam Area'} ({item.jarakM} m)
                      </span>
                    </td>
                    <td className={`p-3 text-xs max-w-xs ${muted}`}>
                      {item.catatan || item.device || '-'}
                    </td>
                    <td className="p-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {item.fotoData && item.fotoData.startsWith('data:image/') && (
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewPhoto({
                                title: `Foto Absen ${item.jenis} • ${item.nama}`,
                                subtitle: `${item.tanggal} pukul ${item.waktuLokal} WIB (${item.jarakM} m)`,
                                src: item.fotoData
                              })
                            }
                            aria-label={`Lihat foto absen ${item.tanggal} ${item.jenis}`}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 ${
                              darkMode
                                ? 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700'
                                : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                            }`}
                          >
                            <Eye className="w-3 h-3" /> Foto
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            void handleDownloadProofPdf(
                              item,
                              `Bukti absen ${item.jenis} (${item.tanggal}) PDF diunduh.`
                            );
                          }}
                          className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold inline-flex items-center gap-1"
                        >
                          <Download className="w-3 h-3" /> PDF
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {paginatedHistory.totalItems > 10 && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-2">
            <span className={muted}>
              Menampilkan {paginatedHistory.startIndex}–{paginatedHistory.endIndex} dari{' '}
              {paginatedHistory.totalItems} catatan
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={paginatedHistory.page <= 1}
                onClick={() => setHistoryPage(p => Math.max(1, p - 1))}
                aria-label="Halaman riwayat sebelumnya"
                className={`p-1.5 rounded-lg border disabled:opacity-40 ${
                  darkMode ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-300 hover:bg-slate-100'
                }`}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="font-bold px-2">
                {paginatedHistory.page} / {paginatedHistory.totalPages}
              </span>
              <button
                type="button"
                disabled={paginatedHistory.page >= paginatedHistory.totalPages}
                onClick={() => setHistoryPage(p => Math.min(paginatedHistory.totalPages, p + 1))}
                aria-label="Halaman riwayat berikutnya"
                className={`p-1.5 rounded-lg border disabled:opacity-40 ${
                  darkMode ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-300 hover:bg-slate-100'
                }`}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Photo Preview Modal */}
      {previewPhoto && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={previewPhoto.title}
          onClick={() => setPreviewPhoto(null)}
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={e => e.stopPropagation()}
            className={`max-w-lg w-full rounded-3xl border shadow-2xl overflow-hidden ${cardClass}`}
          >
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-0">
                <h4 className="font-bold text-sm truncate">{previewPhoto.title}</h4>
                <p className={`text-xs truncate ${muted}`}>{previewPhoto.subtitle}</p>
              </div>
              <button
                type="button"
                aria-label="Tutup foto bukti"
                onClick={() => setPreviewPhoto(null)}
                className="p-1.5 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 bg-slate-100 dark:bg-slate-950 flex items-center justify-center max-h-[70vh]">
              <img
                src={previewPhoto.src}
                alt={previewPhoto.title}
                className="max-h-[62vh] w-auto object-contain rounded-xl bg-white"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
