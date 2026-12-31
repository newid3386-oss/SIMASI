import React, { lazy, Suspense } from 'react';
import { AlertCircle, AlertTriangle, Award, Copy, Download, FileSpreadsheet, Flame, Lock, MessageSquare, Printer, RefreshCw, Search, ShieldCheck, Unlock } from 'lucide-react';
import { DisciplinePredicate, RekapPeriodType } from '../../types';
import {
  buildDisciplineCoachingWhatsAppMessage,
  computeDisciplineScore,
  DisciplineSortMode,
  formatWorkDuration,
  getDisciplinePredicate
} from '../../utils/attendance';
import { buildWhatsAppDirectUrl } from '../../utils/opsTools';
import { AdminPanelContext } from './useAdminPanel';

const AnnualTrendChart = lazy(() =>
  import('../AnalyticsCharts').then(m => ({ default: m.AnnualTrendChart }))
);
const DailyAttendanceChart = lazy(() =>
  import('../AnalyticsCharts').then(m => ({ default: m.DailyAttendanceChart }))
);
const UnitComparisonChart = lazy(() =>
  import('../AnalyticsCharts').then(m => ({ default: m.UnitComparisonChart }))
);

function getDisciplineBadgeClass(predikat: DisciplinePredicate, darkMode: boolean): string {
  switch (predikat) {
    case 'Sangat Baik':
      return darkMode
        ? 'bg-emerald-950/70 text-emerald-300 border border-emerald-800'
        : 'bg-emerald-100 text-emerald-800 border border-emerald-200';
    case 'Baik':
      return darkMode
        ? 'bg-sky-950/70 text-sky-300 border border-sky-800'
        : 'bg-sky-100 text-sky-800 border border-sky-200';
    case 'Cukup':
      return darkMode
        ? 'bg-amber-950/70 text-amber-300 border border-amber-800'
        : 'bg-amber-100 text-amber-800 border border-amber-200';
    default:
      return darkMode
        ? 'bg-rose-950/70 text-rose-300 border border-rose-800'
        : 'bg-rose-100 text-rose-800 border border-rose-200';
  }
}

export default function RekapAnalyticsTab({ ctx }: { ctx: AdminPanelContext }) {
  const {
    config,
    pegawai,
    darkMode,
    todayInfo,
    unitOptions,
    rekapRows,
    filteredRekapRows,
    disciplineRanking,
    disciplineStats,
    latePatternAlerts,
    insightsReport,
    handleCopyCoachingMessage,
    pegawaiStatusCounts,
    dailyTrends,
    annualTrends,
    unitStats,
    cardClass,
    inputClass,
    muted,
    handleExportExcel,
    handleExportPdf,
    handleExportEmployeePdf,
    handleExportEmployeeCardPdf,
    handleExportBulkCardsPdf,
    handleExportDisciplineExcel,
    handleExportBlankSheetPdf,
    selectedMonth,
    setSelectedMonth,
    rekapPeriodMode,
    setRekapPeriodMode,
    rekapYear,
    setRekapYear,
    periodMeta,
    unloadedPeriodMonths,
    loadingPeriodBatch,
    handleLoadPeriodMonths,
    rekapSearch,
    setRekapSearch,
    rekapUnit,
    setRekapUnit,
    rekapCondition,
    setRekapCondition,
    disciplineUnit,
    setDisciplineUnit,
    disciplineSort,
    setDisciplineSort,
    showBlankSheetForm,
    setShowBlankSheetForm,
    blankSheetError,
    blankSheetForm,
    setBlankSheetForm,
    isSelectedMonthLoaded,
    loadingMonth,
    onLoadMonthAbsensi,
    isSelectedMonthLocked,
    savingPeriodLock,
    confirmUnlockPeriod,
    setConfirmUnlockPeriod,
    handleTogglePeriodLock,
    exportingCardId,
    exportingBulkCards
  } = ctx;

  const criticalAlertCount = latePatternAlerts.filter(a => a.severity === 'KRITIS').length;
  const warningAlertCount = latePatternAlerts.filter(a => a.severity === 'WASPADA').length;
  const phoneByPegawaiId = new Map(pegawai.map(p => [p.pegawaiId, p.telepon || '']));
  const currentYearNum = Number(todayInfo.bulan.slice(0, 4)) || 2026;
  const yearOptions = [
    String(currentYearNum - 2),
    String(currentYearNum - 1),
    String(currentYearNum),
    String(currentYearNum + 1)
  ];
  const displayPeriodLabel = rekapPeriodMode === 'BULANAN' ? selectedMonth : periodMeta.label;

  const renderPeriodControls = (idPrefix: string) => (
    <>
      <select
        aria-label="Jenis periode rekap"
        value={rekapPeriodMode}
        onChange={e => setRekapPeriodMode(e.target.value as RekapPeriodType)}
        className={`px-3 py-2 border rounded-xl text-xs font-bold ${
          darkMode ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300'
        }`}
      >
        <option value="BULANAN">Bulanan</option>
        <option value="SEMESTER_GENAP">Semester Genap (Jan–Jun)</option>
        <option value="SEMESTER_GANJIL">Semester Ganjil (Jul–Des)</option>
        <option value="TAHUNAN">Tahunan (Jan–Des)</option>
      </select>
      {rekapPeriodMode === 'BULANAN' ? (
        <>
          <label htmlFor={`${idPrefix}-month`} className="sr-only">
            Pilih Bulan Rekap
          </label>
          <input
            id={`${idPrefix}-month`}
            type="month"
            aria-label="Pilih bulan rekap"
            value={selectedMonth}
            onChange={e => setSelectedMonth(e.target.value)}
            className={`px-3 py-2 border rounded-xl text-xs font-bold tabular-nums ${
              darkMode ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300'
            }`}
          />
          {onLoadMonthAbsensi && !isSelectedMonthLoaded && (
            <button
              type="button"
              disabled={loadingMonth}
              onClick={() => void onLoadMonthAbsensi(selectedMonth)}
              className="px-3 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5 shadow-xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingMonth ? 'animate-spin' : ''}`} />
              {loadingMonth ? 'Memuat...' : 'Muat Arsip Bulan Ini'}
            </button>
          )}
        </>
      ) : (
        <>
          <select
            aria-label="Pilih tahun periode rekap"
            value={rekapYear}
            onChange={e => setRekapYear(e.target.value)}
            className={`px-3 py-2 border rounded-xl text-xs font-bold tabular-nums ${
              darkMode ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300'
            }`}
          >
            {yearOptions.map(yr => (
              <option key={yr} value={yr}>
                Tahun {yr}
              </option>
            ))}
          </select>
          {onLoadMonthAbsensi && unloadedPeriodMonths.length > 0 && (
            <button
              type="button"
              disabled={loadingPeriodBatch || loadingMonth}
              onClick={() => void handleLoadPeriodMonths()}
              className="px-3 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5 shadow-xs whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingPeriodBatch ? 'animate-spin' : ''}`} />
              {loadingPeriodBatch
                ? 'Memuat Arsip...'
                : `Muat Arsip (${unloadedPeriodMonths.length} bln)`}
            </button>
          )}
        </>
      )}
    </>
  );

  const renderAlertsBanner = () =>
    latePatternAlerts.length > 0 ? (
      <div
        className={`rounded-2xl p-4 border space-y-3 ${
          darkMode
            ? 'bg-amber-950/30 border-amber-800/80 text-amber-100'
            : 'bg-amber-50/90 border-amber-300 text-amber-950'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
            <div>
              <h4 className="font-bold text-sm">
                Peringatan Tren Disiplin ({displayPeriodLabel})
              </h4>
              <p className="text-xs opacity-85">
                {criticalAlertCount} perlu tindak lanjut segera &bull; {warningAlertCount} dalam pengawasan (telat &ge; 3x, &ge; 30 menit, atau ada hari alpa).
              </p>
            </div>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {latePatternAlerts.slice(0, 6).map(alert => {
            const directPhone = phoneByPegawaiId.get(alert.pegawaiId) || '';
            const coachingText = buildDisciplineCoachingWhatsAppMessage(
              config.schoolName,
              displayPeriodLabel,
              alert
            );
            const waUrl = buildWhatsAppDirectUrl(directPhone, coachingText);
            return (
              <div
                key={alert.pegawaiId}
                className={`rounded-xl p-3 border flex items-start justify-between gap-2 ${
                  darkMode ? 'bg-slate-900/70 border-slate-700' : 'bg-white border-amber-200'
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold text-white ${
                        alert.severity === 'KRITIS' ? 'bg-red-600' : 'bg-amber-500'
                      }`}
                    >
                      {alert.severity}
                    </span>
                    <span className="font-bold text-xs truncate">{alert.nama}</span>
                    <span className={`text-[11px] ${muted}`}>({alert.unit})</span>
                  </div>
                  <p className={`text-[11px] ${muted}`}>{alert.reasons.join(' • ')}</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleCopyCoachingMessage(alert)}
                    className={`px-2 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 border whitespace-nowrap ${
                      darkMode
                        ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                        : 'bg-slate-100 border-slate-300 text-slate-800 hover:bg-slate-200'
                    }`}
                    title="Salin pesan pembinaan"
                  >
                    <Copy className="w-3 h-3" /> Salin
                  </button>
                  {waUrl && (
                    <a
                      href={waUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap"
                      title="Kirim pesan pembinaan langsung ke WhatsApp pegawai"
                    >
                      <MessageSquare className="w-3 h-3" /> WA
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        {latePatternAlerts.length > 6 && (
          <p className="text-[11px] opacity-80">
            Menampilkan 6 dari {latePatternAlerts.length} pegawai. Lihat selengkapnya pada tabel di bawah.
          </p>
        )}
      </div>
    ) : null;

  return (
    <>
      {ctx.subTab === 'rekap' && (
        <div className={`rounded-2xl p-4 sm:p-6 border shadow-xs space-y-5 ${cardClass}`}>
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
            <div>
              <h3 className="text-lg font-bold tracking-tight">
                {rekapPeriodMode === 'BULANAN'
                  ? 'Rekapitulasi Kehadiran Bulanan'
                  : `Rekapitulasi Kehadiran — ${periodMeta.label}`}
              </h3>
              <p className={`text-xs ${muted}`}>
                Mencakup hitungan hadir, tepat waktu, terlambat, skor disiplin otomatis (0–100), serta ekspor XLSX &amp; PDF resmi.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {renderPeriodControls('rekap')}
              <button
                type="button"
                onClick={handleExportExcel}
                className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5 shadow-xs"
              >
                <FileSpreadsheet className="w-4 h-4" /> Unduh Excel (.xlsx)
              </button>
              <button
                type="button"
                onClick={handleExportPdf}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5 shadow-xs"
              >
                <Download className="w-4 h-4" /> Unduh PDF Resmi
              </button>
              {rekapPeriodMode === 'BULANAN' && (
                <>
                  <button
                    type="button"
                    disabled={exportingBulkCards || exportingCardId !== null || filteredRekapRows.length === 0}
                    onClick={() => void handleExportBulkCardsPdf()}
                    className="px-4 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5 shadow-xs"
                  >
                    <Download className="w-4 h-4" />{' '}
                    {exportingBulkCards ? 'Menyiapkan Kartu...' : 'Unduh Semua Kartu (PDF)'}
                  </button>
                  <button
                    type="button"
                    disabled={savingPeriodLock}
                    onClick={() => void handleTogglePeriodLock(selectedMonth)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border transition whitespace-nowrap disabled:opacity-60 ${
                      isSelectedMonthLocked
                        ? confirmUnlockPeriod
                          ? 'bg-amber-600 hover:bg-amber-700 text-white border-amber-600'
                          : darkMode
                            ? 'bg-indigo-950/70 border-indigo-700 text-indigo-200 hover:bg-indigo-900/70'
                            : 'bg-indigo-50 border-indigo-300 text-indigo-900 hover:bg-indigo-100'
                        : darkMode
                          ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                          : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    {savingPeriodLock ? (
                      <>
                        <Lock className="w-3.5 h-3.5" /> Menyimpan...
                      </>
                    ) : isSelectedMonthLocked ? (
                      confirmUnlockPeriod ? (
                        <>
                          <Unlock className="w-3.5 h-3.5" /> Konfirmasi Buka Kunci
                        </>
                      ) : (
                        <>
                          <Lock className="w-3.5 h-3.5" /> Terkunci &bull; Buka
                        </>
                      )
                    ) : (
                      <>
                        <Lock className="w-3.5 h-3.5" /> Kunci Periode
                      </>
                    )}
                  </button>
                  {confirmUnlockPeriod && (
                    <button
                      type="button"
                      disabled={savingPeriodLock}
                      onClick={() => setConfirmUnlockPeriod(false)}
                      className="px-2.5 py-2 text-xs font-bold text-slate-500 hover:underline disabled:opacity-50"
                    >
                      Batal
                    </button>
                  )}
                </>
              )}
              <button
                type="button"
                onClick={() => setShowBlankSheetForm(v => !v)}
                className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border transition ${
                  showBlankSheetForm
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : darkMode
                      ? 'bg-slate-800 border-slate-700 text-slate-100 hover:bg-slate-700'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                }`}
              >
                <Printer className="w-4 h-4" /> Cetak Daftar Hadir Fisik
              </button>
            </div>
          </div>

          {rekapPeriodMode === 'BULANAN' && isSelectedMonthLocked && (
            <div
              className={`rounded-2xl px-4 py-3 border flex flex-wrap items-center justify-between gap-2 text-xs ${
                darkMode
                  ? 'bg-indigo-950/40 border-indigo-800 text-indigo-100'
                  : 'bg-indigo-50 border-indigo-200 text-indigo-900'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold">
                <Lock className="w-4 h-4 text-indigo-600 shrink-0" />
                <span>
                  Periode <strong>{selectedMonth}</strong> telah dikunci (tutup buku bulanan). Data tinjauan absensi pada bulan ini terlindungi dari perubahan tidak sengaja.
                </span>
              </div>
            </div>
          )}

          {showBlankSheetForm && (
            <form
              onSubmit={handleExportBlankSheetPdf}
              className={`p-4 rounded-2xl border space-y-3 ${
                darkMode ? 'bg-slate-800/60 border-slate-700' : 'bg-emerald-50/50 border-emerald-200'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="font-bold text-sm">Cetak Daftar Hadir Fisik Kosong (PDF Siap Tanda Tangan)</h4>
                  <p className={`text-xs ${muted}`}>
                    Memuat {pegawaiStatusCounts.aktif} pegawai aktif dengan kolom tanda tangan basah kiri-kanan serta baris kosong tambahan untuk tamu/undangan.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowBlankSheetForm(false)}
                  aria-label="Tutup form daftar hadir fisik"
                  className="text-xs font-bold text-slate-500 hover:underline"
                >
                  Tutup
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <input
                  type="text"
                  value={blankSheetForm.title}
                  onChange={e => setBlankSheetForm({ ...blankSheetForm, title: e.target.value })}
                  required
                  placeholder="Judul kegiatan / rapat"
                  className={inputClass}
                />
                <input
                  type="date"
                  aria-label="Tanggal daftar hadir fisik"
                  value={blankSheetForm.tanggal}
                  onChange={e => setBlankSheetForm({ ...blankSheetForm, tanggal: e.target.value })}
                  required
                  className={inputClass}
                />
                <input
                  type="text"
                  value={blankSheetForm.waktuLokasi}
                  onChange={e => setBlankSheetForm({ ...blankSheetForm, waktuLokasi: e.target.value })}
                  placeholder="Waktu & tempat"
                  className={inputClass}
                />
                <input
                  type="number"
                  min={0}
                  max={30}
                  aria-label="Jumlah baris kosong tamu"
                  value={blankSheetForm.extraBlankRows}
                  onChange={e => setBlankSheetForm({ ...blankSheetForm, extraBlankRows: e.target.value })}
                  placeholder="Baris tamu (mis. 5)"
                  className={inputClass}
                />
              </div>
              {blankSheetError && (
                <div
                  role="alert"
                  className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                    darkMode
                      ? 'bg-red-950/40 border-red-800 text-red-200'
                      : 'bg-red-50 border-red-300 text-red-800'
                  }`}
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <span className="font-semibold">{blankSheetError}</span>
                </div>
              )}
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="px-5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Printer className="w-4 h-4" /> Unduh PDF Daftar Hadir Fisik
                </button>
              </div>
            </form>
          )}

          {renderAlertsBanner()}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={rekapSearch}
                onChange={e => setRekapSearch(e.target.value)}
                placeholder="Cari nama atau NIP pegawai..."
                className={`${inputClass} pl-9`}
              />
            </div>
            <select
              aria-label="Filter unit rekap"
              value={rekapUnit}
              onChange={e => setRekapUnit(e.target.value)}
              className={inputClass}
            >
              <option value="ALL">Semua Unit Kerja</option>
              {unitOptions.map(u => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter kondisi rekap"
              value={rekapCondition}
              onChange={e => setRekapCondition(e.target.value as 'ALL' | 'LATE' | 'ALPA')}
              className={inputClass}
            >
              <option value="ALL">Semua Pegawai ({rekapRows.length})</option>
              <option value="LATE">Pernah Terlambat</option>
              <option value="ALPA">Ada Hari Alpa</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr
                  className={`border-b text-[11px] font-bold uppercase tracking-wider ${
                    darkMode ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-600'
                  }`}
                >
                  <th className="p-3">No</th>
                  <th className="p-3">Nama Pegawai</th>
                  <th className="p-3">Unit</th>
                  <th className="p-3 text-center">Hadir</th>
                  <th className="p-3 text-center">Tepat Waktu</th>
                  <th className="p-3 text-center">Terlambat</th>
                  <th className="p-3 text-center">Menit Telat</th>
                  <th className="p-3 text-center">Jam Kerja</th>
                  <th className="p-3 text-center">Pulang Cepat</th>
                  <th className="p-3 text-center">Izin/Cuti</th>
                  <th className="p-3 text-center">Alpa</th>
                  <th className="p-3 text-center">Hadir %</th>
                  <th className="p-3 text-center">Skor Disiplin</th>
                  <th className="p-3 text-right">Laporan</th>
                </tr>
              </thead>
              <tbody>
                {filteredRekapRows.length === 0 ? (
                  <tr>
                    <td colSpan={14} className={`p-6 text-center text-sm ${muted}`}>
                      {rekapRows.length === 0
                        ? 'Belum ada data pegawai aktif. Tambahkan di tab Pegawai & Peran.'
                        : 'Tidak ada data rekap yang sesuai filter.'}
                    </td>
                  </tr>
                ) : (
                  filteredRekapRows.map((row, idx) => {
                    const skor =
                      row.skorDisiplin ??
                      computeDisciplineScore({
                        persentase: row.persentase,
                        tepatWaktu: row.tepatWaktu,
                        totalHadir: row.totalHadir,
                        terlambat: row.terlambat,
                        totalTerlambatMenit: row.totalTerlambatMenit,
                        totalAlpa: row.totalAlpa,
                        pulangCepatCount: row.pulangCepatCount,
                        totalIzin: row.totalIzin
                      });
                    const predikat = row.predikatDisiplin ?? getDisciplinePredicate(skor);
                    return (
                      <tr
                        key={row.pegawaiId}
                        className={`border-b ${
                          darkMode ? 'border-slate-800 hover:bg-slate-800/40' : 'border-slate-100 hover:bg-slate-50'
                        }`}
                      >
                        <td className="p-3 tabular-nums text-xs">{idx + 1}</td>
                        <td className="p-3">
                          <p className="font-bold">{row.nama}</p>
                          <p className={`text-xs font-mono tabular-nums ${muted}`}>{row.nipNik}</p>
                        </td>
                        <td className="p-3 text-xs">{row.unit}</td>
                        <td className="p-3 text-center font-semibold tabular-nums">
                          {row.totalHadir}/{row.hariKerja}
                        </td>
                        <td className="p-3 text-center font-semibold text-emerald-600 tabular-nums">
                          {row.tepatWaktu}
                        </td>
                        <td className="p-3 text-center font-semibold text-amber-600 tabular-nums">
                          {row.terlambat}
                        </td>
                        <td className="p-3 text-center text-xs font-mono tabular-nums">
                          {row.totalTerlambatMenit > 0 ? `${row.totalTerlambatMenit} mnt` : '0'}
                        </td>
                        <td className="p-3 text-center text-xs tabular-nums">
                          <span className="font-bold text-indigo-600 dark:text-indigo-400">
                            {formatWorkDuration(row.totalKerjaMenit)}
                          </span>
                          {(row.rataRataKerjaMenit || 0) > 0 && (
                            <span className={`block text-[10px] ${muted}`}>
                              ~{formatWorkDuration(row.rataRataKerjaMenit)}/hr
                            </span>
                          )}
                        </td>
                        <td className="p-3 text-center text-xs tabular-nums">
                          {(row.pulangCepatCount || 0) > 0 ? (
                            <span className="font-semibold text-orange-600">
                              {row.pulangCepatCount}x ({row.totalPulangCepatMenit || 0}m)
                            </span>
                          ) : (
                            <span className={muted}>0</span>
                          )}
                        </td>
                        <td className="p-3 text-center tabular-nums">{row.totalIzin}</td>
                        <td className={`p-3 text-center font-semibold tabular-nums ${row.totalAlpa > 0 ? 'text-red-600' : muted}`}>
                          {row.totalAlpa}
                        </td>
                        <td className="p-3 text-center font-extrabold text-emerald-600 tabular-nums">
                          {row.persentase}%
                        </td>
                        <td className="p-3 text-center">
                          <div className="inline-flex flex-col items-center gap-0.5">
                            <span className="text-xs font-black tabular-nums">{skor}</span>
                            <span
                              className={`px-2 py-0.5 rounded-lg text-[10px] font-bold whitespace-nowrap ${getDisciplineBadgeClass(
                                predikat,
                                darkMode
                              )}`}
                            >
                              {predikat}
                            </span>
                          </div>
                        </td>
                        <td className="p-3 text-right">
                          {rekapPeriodMode === 'BULANAN' ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={exportingCardId !== null}
                                onClick={() => void handleExportEmployeeCardPdf(row)}
                                aria-label={`Unduh Kartu Kehadiran PDF ${row.nama}`}
                                title="Unduh Kartu Kehadiran Bulanan (PDF)"
                                className="px-2.5 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white transition"
                              >
                                <Download className="w-3.5 h-3.5" />{' '}
                                {exportingCardId === row.pegawaiId ? '...' : 'Kartu'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleExportEmployeePdf(row)}
                                aria-label={`Unduh PDF ${row.nama}`}
                                title="Unduh Laporan Kehadiran PDF Pegawai Ini"
                                className={`px-2.5 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1 border transition ${
                                  darkMode
                                    ? 'bg-slate-800 border-slate-700 text-slate-100 hover:bg-slate-700'
                                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                                }`}
                              >
                                <Download className="w-3.5 h-3.5" /> PDF
                              </button>
                            </div>
                          ) : (
                            <span className={`text-[11px] font-semibold ${muted}`}>
                              {periodMeta.shortCode}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {ctx.subTab === 'analitik' && (
        <div className="space-y-6">
          <div className={`rounded-2xl p-4 sm:p-6 border shadow-xs space-y-5 ${cardClass}`}>
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
              <div>
                <h3 className="text-lg font-bold tracking-tight flex items-center gap-2">
                  <Award className="w-5 h-5 text-emerald-600" /> Rekap &amp; Peringkat Disiplin Pegawai ({displayPeriodLabel})
                </h3>
                <p className={`text-xs ${muted}`}>
                  Evaluasi kedisiplinan guru &amp; staf berdasarkan persentase hadir, ketepatan waktu, akumulasi menit terlambat, pulang cepat, dan skor disiplin (0–100).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {renderPeriodControls('analitik')}
                <select
                  aria-label="Filter unit rekap disiplin"
                  value={disciplineUnit}
                  onChange={e => setDisciplineUnit(e.target.value)}
                  className={`px-3 py-2 border rounded-xl text-xs font-bold ${
                    darkMode ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300'
                  }`}
                >
                  <option value="ALL">Semua Unit</option>
                  {unitOptions.map(u => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Urutkan rekap disiplin"
                  value={disciplineSort}
                  onChange={e => setDisciplineSort(e.target.value as DisciplineSortMode)}
                  className={`px-3 py-2 border rounded-xl text-xs font-bold ${
                    darkMode ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300'
                  }`}
                >
                  <option value="TOP_DISCIPLINE">Disiplin Tertinggi</option>
                  <option value="MOST_LATE">Terlambat Terbanyak</option>
                  <option value="MOST_ABSENT">Alpa Terbanyak</option>
                </select>
                <button
                  type="button"
                  onClick={handleExportDisciplineExcel}
                  disabled={disciplineRanking.length === 0}
                  className="px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <FileSpreadsheet className="w-4 h-4" /> Ekspor Excel (.xlsx)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div
                className={`p-4 rounded-2xl border ${
                  darkMode ? 'bg-emerald-950/30 border-emerald-900' : 'bg-emerald-50 border-emerald-200'
                }`}
              >
                <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-600">
                  Rata-rata Kehadiran
                </p>
                <p className="text-2xl font-extrabold mt-1 tabular-nums">{disciplineStats.avgAttendance}%</p>
                <p className={`text-[11px] ${muted}`}>{disciplineStats.total} pegawai aktif dinilai</p>
              </div>
              <div
                className={`p-4 rounded-2xl border ${
                  darkMode ? 'bg-teal-950/30 border-teal-900' : 'bg-teal-50 border-teal-200'
                }`}
              >
                <p className="text-[11px] font-bold uppercase tracking-wider text-teal-600 flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5" /> Rata-rata Skor Disiplin
                </p>
                <p className="text-2xl font-extrabold mt-1 tabular-nums">
                  {disciplineStats.avgDisciplineScore}
                  <span className="text-sm font-bold opacity-70"> / 100</span>
                </p>
                <p className={`text-[11px] ${muted}`}>Predikat {getDisciplinePredicate(disciplineStats.avgDisciplineScore)}</p>
              </div>
              <div
                className={`p-4 rounded-2xl border ${
                  darkMode ? 'bg-amber-950/30 border-amber-900' : 'bg-amber-50 border-amber-200'
                }`}
              >
                <p className="text-[11px] font-bold uppercase tracking-wider text-amber-600">
                  Akumulasi Terlambat
                </p>
                <p className="text-2xl font-extrabold mt-1 tabular-nums">
                  {disciplineStats.totalLateMinutes} mnt
                </p>
                <p className={`text-[11px] ${muted}`}>Total menit keterlambatan periode ini</p>
              </div>
              <div
                className={`p-4 rounded-2xl border ${
                  darkMode ? 'bg-sky-950/30 border-sky-900' : 'bg-sky-50 border-sky-200'
                }`}
              >
                <p className="text-[11px] font-bold uppercase tracking-wider text-sky-600">
                  100% Tepat Waktu
                </p>
                <p className="text-2xl font-extrabold mt-1 tabular-nums">
                  {disciplineStats.perfectOnTimeCount} org
                </p>
                <p className={`text-[11px] ${muted}`}>Hadir tanpa terlambat &amp; tanpa alpa</p>
              </div>
            </div>

            {renderAlertsBanner()}

            {/* Streak & Automatic Anomaly Highlights */}
            <div
              className={`rounded-2xl p-4 sm:p-5 border space-y-4 ${
                darkMode ? 'bg-slate-800/40 border-slate-700' : 'bg-slate-50/80 border-slate-200'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Flame className="w-5 h-5 text-orange-500 shrink-0" />
                  <div>
                    <h4 className="font-bold text-sm">Sorotan Streak &amp; Anomali Otomatis ({selectedMonth})</h4>
                    <p className={`text-xs ${muted}`}>
                      Pemantauan konsistensi tepat waktu beruntun dan deteksi pola keterlambatan/GPS tidak biasa.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold tabular-nums">
                  <span
                    className={`px-2.5 py-1 rounded-lg ${
                      darkMode ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-800' : 'bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    {insightsReport.summary.activeStreakCount} Streak Aktif (Tertinggi {insightsReport.summary.highestStreak} hr)
                  </span>
                  {insightsReport.summary.criticalCount > 0 && (
                    <span className="px-2.5 py-1 rounded-lg bg-red-600 text-white">
                      {insightsReport.summary.criticalCount} Kritis
                    </span>
                  )}
                  {insightsReport.summary.warningCount > 0 && (
                    <span className="px-2.5 py-1 rounded-lg bg-amber-500 text-white">
                      {insightsReport.summary.warningCount} Waspada
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className={`rounded-2xl p-3.5 border space-y-2.5 ${darkMode ? 'bg-slate-900/70 border-slate-700' : 'bg-white border-slate-200'}`}>
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-600 flex items-center gap-1.5">
                    <Flame className="w-3.5 h-3.5 text-orange-500" /> Top Streak Tepat Waktu
                  </p>
                  {insightsReport.topOnTimeStreaks.length === 0 ? (
                    <p className={`text-xs ${muted}`}>
                      Belum ada pegawai dengan streak tepat waktu &ge; 2 hari berturut-turut pada periode ini.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {insightsReport.topOnTimeStreaks.map((s, idx) => (
                        <div
                          key={s.pegawaiId}
                          className={`px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                            darkMode ? 'bg-slate-800/70 border-slate-700' : 'bg-emerald-50/50 border-emerald-100'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="font-bold truncate">
                              #{idx + 1} {s.nama}
                            </p>
                            <p className={`text-[11px] truncate ${muted}`}>
                              {s.unit} &bull; Rekor bulan ini: <span className="tabular-nums font-semibold">{s.bestOnTimeStreak} hr</span>
                            </p>
                          </div>
                          <span className="px-2.5 py-1 rounded-lg bg-emerald-700 text-white text-[11px] font-extrabold whitespace-nowrap tabular-nums">
                            {s.currentOnTimeStreak} hr beruntun
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className={`rounded-2xl p-3.5 border space-y-2.5 ${darkMode ? 'bg-slate-900/70 border-slate-700' : 'bg-white border-slate-200'}`}>
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-amber-600 flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" /> Anomali Terdeteksi Otomatis
                  </p>
                  {insightsReport.anomalies.length === 0 ? (
                    <p className={`text-xs ${muted}`}>
                      Tidak ditemukan anomali pola keterlambatan, pulang tak tercatat, atau GPS lemah berulang bulan ini.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                      {insightsReport.anomalies.map(item => {
                        const directPhone = item.pegawaiId ? phoneByPegawaiId.get(item.pegawaiId) || '' : '';
                        const waUrl = directPhone
                          ? buildWhatsAppDirectUrl(
                              directPhone,
                              `Yth. ${item.nama || 'Bapak/Ibu'}, mohon perhatian terkait ${item.title.toLowerCase()}: ${item.detail} Terima kasih.`
                            )
                          : '';
                        return (
                          <div
                            key={item.id}
                            className={`p-3 rounded-xl border flex items-start justify-between gap-2 text-xs ${
                              darkMode ? 'bg-slate-800/70 border-slate-700' : 'bg-slate-50 border-slate-200'
                            }`}
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold text-white ${
                                    item.severity === 'KRITIS'
                                      ? 'bg-red-600'
                                      : item.severity === 'WASPADA'
                                        ? 'bg-amber-500'
                                        : 'bg-sky-600'
                                  }`}
                                >
                                  {item.severity}
                                </span>
                                <span className="font-bold">{item.title}</span>
                                <span
                                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums ${
                                    darkMode ? 'bg-slate-700 text-slate-200' : 'bg-slate-200 text-slate-800'
                                  }`}
                                >
                                  {item.metricLabel}
                                </span>
                              </div>
                              <p className={`text-[11px] ${muted}`}>{item.detail}</p>
                            </div>
                            {waUrl && (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="px-2 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold inline-flex items-center gap-1 shrink-0"
                                title="Hubungi via WhatsApp"
                              >
                                <MessageSquare className="w-3 h-3" /> WA
                              </a>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr
                    className={`border-b text-[11px] font-bold uppercase tracking-wider ${
                      darkMode ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    <th className="p-3 text-center">#</th>
                    <th className="p-3">Pegawai</th>
                    <th className="p-3">Unit</th>
                    <th className="p-3 text-center">Hadir / Kerja</th>
                    <th className="p-3 text-center">Tepat Waktu</th>
                    <th className="p-3 text-center">Terlambat</th>
                    <th className="p-3 text-center">Izin</th>
                    <th className="p-3 text-center">Alpa</th>
                    <th className="p-3">Kehadiran &amp; Ketepatan</th>
                    <th className="p-3 text-center">Skor Disiplin</th>
                  </tr>
                </thead>
                <tbody>
                  {disciplineRanking.length === 0 ? (
                    <tr>
                      <td colSpan={10} className={`p-6 text-center text-sm ${muted}`}>
                        Belum ada data pegawai aktif untuk periode ini.
                      </td>
                    </tr>
                  ) : (
                    disciplineRanking.map(row => (
                      <tr
                        key={row.pegawaiId}
                        className={`border-b ${
                          darkMode ? 'border-slate-800 hover:bg-slate-800/40' : 'border-slate-100 hover:bg-slate-50'
                        }`}
                      >
                        <td className="p-3 text-center font-extrabold text-xs tabular-nums">
                          <span
                            className={`inline-flex items-center justify-center w-6 h-6 rounded-lg ${
                              row.rank === 1
                                ? 'bg-amber-400 text-amber-950'
                                : row.rank === 2
                                  ? 'bg-slate-300 text-slate-900'
                                  : row.rank === 3
                                    ? 'bg-orange-300 text-orange-950'
                                    : darkMode
                                      ? 'bg-slate-800 text-slate-300'
                                      : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {row.rank}
                          </span>
                        </td>
                        <td className="p-3">
                          <p className="font-bold">{row.nama}</p>
                          <p className={`text-xs ${muted}`}>{row.jabatan || row.nipNik}</p>
                        </td>
                        <td className="p-3 text-xs">{row.unit}</td>
                        <td className="p-3 text-center font-mono text-xs tabular-nums">
                          <strong>{row.totalHadir}</strong> / {row.hariKerja}
                        </td>
                        <td className="p-3 text-center text-xs font-bold text-emerald-600 tabular-nums">
                          {row.tepatWaktu}
                        </td>
                        <td className="p-3 text-center text-xs tabular-nums">
                          {row.terlambat > 0 ? (
                            <span className="px-2 py-0.5 rounded-lg bg-amber-100 text-amber-800 font-bold">
                              {row.terlambat}x ({row.totalTerlambatMenit} mnt)
                            </span>
                          ) : (
                            <span className={muted}>0</span>
                          )}
                        </td>
                        <td className="p-3 text-center text-xs font-bold text-sky-600 tabular-nums">
                          {row.totalIzin}
                        </td>
                        <td className="p-3 text-center text-xs tabular-nums">
                          {row.totalAlpa > 0 ? (
                            <span className="px-2 py-0.5 rounded-lg bg-red-100 text-red-800 font-bold">
                              {row.totalAlpa}
                            </span>
                          ) : (
                            <span className={muted}>0</span>
                          )}
                        </td>
                        <td className="p-3 min-w-[150px]">
                          <div className="flex items-center justify-between text-xs font-bold mb-1 tabular-nums">
                            <span>Hadir {row.persentase}%</span>
                            <span className="text-emerald-600">Tepat {row.ketepatanPct}%</span>
                          </div>
                          <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full bg-emerald-600 rounded-full"
                              style={{ width: `${row.persentase}%` }}
                            />
                          </div>
                        </td>
                        <td className="p-3 text-center">
                          <div className="inline-flex flex-col items-center gap-0.5">
                            <span className="text-xs font-black tabular-nums">{row.skorDisiplin}</span>
                            <span
                              className={`px-2 py-0.5 rounded-lg text-[10px] font-bold whitespace-nowrap ${getDisciplineBadgeClass(
                                row.predikat,
                                darkMode
                              )}`}
                            >
                              {row.predikat}
                            </span>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className={`rounded-2xl p-4 sm:p-6 border shadow-xs space-y-4 ${cardClass}`}>
            <div>
              <h3 className="text-lg font-bold tracking-tight">Tren Kehadiran Tahunan (12 Bulan) &amp; Ketepatan Waktu</h3>
              <p className={`text-xs ${muted}`}>
                Grafik interaktif perbandingan total hadir, keterlambatan, izin/cuti, dan persentase ketepatan waktu.
              </p>
            </div>
            <Suspense fallback={<div className="h-80 rounded-2xl bg-slate-100 dark:bg-slate-800/50 animate-pulse" />}>
              <AnnualTrendChart data={annualTrends} darkMode={darkMode} />
            </Suspense>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className={`rounded-2xl p-4 sm:p-6 border shadow-xs space-y-4 ${cardClass}`}>
              <h4 className="font-bold">Kehadiran 7 Hari Terakhir</h4>
              <Suspense fallback={<div className="h-64 rounded-2xl bg-slate-100 dark:bg-slate-800/50 animate-pulse" />}>
                <DailyAttendanceChart data={dailyTrends} darkMode={darkMode} />
              </Suspense>
            </div>
            <div className={`rounded-2xl p-4 sm:p-6 border shadow-xs space-y-4 ${cardClass}`}>
              <h4 className="font-bold">Perbandingan Unit Kerja Hari Ini</h4>
              <Suspense fallback={<div className="h-64 rounded-2xl bg-slate-100 dark:bg-slate-800/50 animate-pulse" />}>
                <UnitComparisonChart data={unitStats} darkMode={darkMode} />
              </Suspense>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

