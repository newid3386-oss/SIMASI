import React from 'react';
import { AlertCircle, Check, CheckSquare, Clock, Download, Eye, FileSpreadsheet, FileText, Search, ShieldCheck, Square, X, ZoomIn } from 'lucide-react';
import { computeCorrectionAttendanceEval, computeLeaveQuotaSummary, countWorkingDaysInRange, isSafeAttachmentDataUrl } from '../../utils/attendance';
import { AdminPanelContext } from './useAdminPanel';

export default function ApprovalTab({ ctx }: { ctx: AdminPanelContext }) {
  const { profile, config, branding, absensi, pengajuan, koreksiAbsen, libur, darkMode, onToast, effectiveDailySchedule, staffShifts, isDelegatedApprover, activeDelegation, approvalCounts, filteredApprovalRequests, correctionCounts, filteredCorrectionRequests, kepsekRecord, cardClass, inputClass, muted, handleDecision, handleCorrectionDecision, handleBulkLeaveDecision, handleBulkCorrectionDecision, handleExportPengajuanExcel, decisionNotes, setDecisionNotes, leaveBusyId, approvalError, setApprovalError, approvalMode, setApprovalMode, approvalStatusFilter, setApprovalStatusFilter, approvalSearch, setApprovalSearch, selectedLeaveIds, setSelectedLeaveIds, bulkLeaveNote, setBulkLeaveNote, bulkLeaveConfirm, setBulkLeaveConfirm, bulkLeaveBusy, korStatusFilter, setKorStatusFilter, korSearch, setKorSearch, korNotes, setKorNotes, korBusyId, selectedKorIds, setSelectedKorIds, bulkKorNote, setBulkKorNote, bulkKorConfirm, setBulkKorConfirm, bulkKorBusy, setZoomMedia } = ctx;
  const effectiveKepsekName = activeDelegation
    ? activeDelegation.delegateNama || kepsekRecord?.nama || 'Plh. Kepala Sekolah'
    : kepsekRecord?.nama || 'Kepala Sekolah';
  const effectiveKepsekTitle = activeDelegation ? `Plh. Kepala ${config.schoolName}` : undefined;
  return (
        <div className={`rounded-2xl p-4 sm:p-6 border shadow-xs space-y-5 ${cardClass}`}>
          {isDelegatedApprover && (
            <div
              className={`rounded-2xl px-4 py-2.5 border text-xs flex items-center gap-2 ${
                darkMode
                  ? 'bg-indigo-950/40 border-indigo-700 text-indigo-100'
                  : 'bg-indigo-50 border-indigo-200 text-indigo-950'
              }`}
            >
              <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0" />
              <span>
                Anda memproses persetujuan sebagai <strong>{profile.nama} (Plh. Kepsek)</strong>
                {activeDelegation ? ` (${activeDelegation.startDate} s.d. ${activeDelegation.endDate})` : ''}.
              </span>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-1.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60">
            <button
              type="button"
              onClick={() => setApprovalMode('leave')}
              className={`py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition ${
                approvalMode === 'leave'
                  ? 'bg-emerald-700 text-white shadow'
                  : darkMode
                    ? 'text-slate-300 hover:bg-slate-700'
                    : 'text-slate-700 hover:bg-white'
              }`}
            >
              <FileText className="w-4 h-4" />
              <span>Izin, Sakit &amp; Cuti</span>
              {approvalCounts.menunggu > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold tabular-nums ${
                    approvalMode === 'leave' ? 'bg-white text-emerald-800' : 'bg-amber-500 text-white'
                  }`}
                >
                  {approvalCounts.menunggu}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setApprovalMode('correction')}
              className={`py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition ${
                approvalMode === 'correction'
                  ? 'bg-emerald-700 text-white shadow'
                  : darkMode
                    ? 'text-slate-300 hover:bg-slate-700'
                    : 'text-slate-700 hover:bg-white'
              }`}
            >
              <Clock className="w-4 h-4" />
              <span>Koreksi Lupa Absen</span>
              {correctionCounts.menunggu > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold tabular-nums ${
                    approvalMode === 'correction' ? 'bg-white text-emerald-800' : 'bg-amber-500 text-white'
                  }`}
                >
                  {correctionCounts.menunggu}
                </span>
              )}
            </button>
          </div>

          {approvalError && (
            <div
              role="alert"
              className={`rounded-2xl px-4 py-3 border text-xs flex items-start justify-between gap-2 ${
                darkMode
                  ? 'bg-red-950/40 border-red-800 text-red-200'
                  : 'bg-red-50 border-red-300 text-red-800'
              }`}
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                <span className="font-semibold">{approvalError}</span>
              </div>
              <button
                type="button"
                onClick={() => setApprovalError('')}
                className="font-bold underline shrink-0"
              >
                Tutup
              </button>
            </div>
          )}

          {approvalMode === 'leave' && (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-lg font-bold">Persetujuan &amp; Riwayat Pengajuan Cuti / Izin</h3>
                  <p className={`text-xs ${muted}`}>
                    Dilengkapi sisa kuota cuti tahunan pemohon, durasi hari kerja efektif, dan riwayat keputusan pimpinan.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleExportPengajuanExcel}
                  disabled={filteredApprovalRequests.length === 0}
                  className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap self-start sm:self-auto"
                >
                  <FileSpreadsheet className="w-4 h-4" /> Ekspor Excel (.xlsx)
                </button>
              </div>

              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: 'MENUNGGU', label: `Menunggu (${approvalCounts.menunggu})` },
                      { id: 'DISETUJUI', label: `Disetujui (${approvalCounts.disetujui})` },
                      { id: 'DITOLAK', label: `Ditolak (${approvalCounts.ditolak})` },
                      { id: 'ALL', label: `Semua (${approvalCounts.all})` }
                    ] as const
                  ).map(pill => (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => setApprovalStatusFilter(pill.id)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition tabular-nums ${
                        approvalStatusFilter === pill.id
                          ? 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                          : darkMode
                            ? 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                            : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {pill.label}
                    </button>
                  ))}
                </div>
                <div className="relative w-full lg:w-72">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    aria-label="Cari pengajuan izin atau pemroses"
                    value={approvalSearch}
                    onChange={e => setApprovalSearch(e.target.value)}
                    placeholder="Cari pemohon, unit, alasan..."
                    className={`${inputClass} pl-9`}
                  />
                </div>
              </div>

              {filteredApprovalRequests.length === 0 ? (
                <p className={`text-sm ${muted}`}>
                  {pengajuan.length === 0
                    ? 'Belum ada pengajuan izin atau cuti.'
                    : 'Tidak ada pengajuan yang sesuai filter saat ini.'}
                </p>
              ) : (
                <div className="space-y-3">
                  {(() => {
                    const pendingVisible = filteredApprovalRequests.filter(r => r.status === 'MENUNGGU');
                    const allPendingSelected =
                      pendingVisible.length > 0 &&
                      pendingVisible.every(r => selectedLeaveIds.includes(r.pengajuanId));
                    const selectedPendingCount = pendingVisible.filter(r =>
                      selectedLeaveIds.includes(r.pengajuanId)
                    ).length;

                    if (pendingVisible.length === 0) return null;
                    return (
                      <div
                        className={`p-3.5 rounded-2xl border flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${
                          darkMode ? 'bg-slate-800/70 border-slate-700' : 'bg-emerald-50/60 border-emerald-200'
                        }`}
                      >
                        <div className="flex flex-wrap items-center gap-2.5">
                          <button
                            type="button"
                            disabled={bulkLeaveBusy || leaveBusyId !== null}
                            onClick={() => {
                              setApprovalError('');
                              setBulkLeaveConfirm(null);
                              setSelectedLeaveIds(
                                allPendingSelected ? [] : pendingVisible.map(r => r.pengajuanId)
                              );
                            }}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border disabled:opacity-50 ${
                              darkMode
                                ? 'bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800'
                                : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
                            }`}
                          >
                            {allPendingSelected ? (
                              <CheckSquare className="w-4 h-4 text-emerald-600" />
                            ) : (
                              <Square className="w-4 h-4 text-slate-400" />
                            )}
                            {allPendingSelected
                              ? 'Batal Pilih Semua'
                              : `Pilih Semua Menunggu (${pendingVisible.length})`}
                          </button>
                          {selectedPendingCount > 0 && (
                            <span className="text-xs font-extrabold text-emerald-700">
                              {selectedPendingCount} dipilih
                            </span>
                          )}
                        </div>

                        {selectedPendingCount > 0 && (
                          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                            <input
                              type="text"
                              aria-label="Catatan keputusan massal izin"
                              disabled={bulkLeaveBusy}
                              value={bulkLeaveNote}
                              onChange={e => setBulkLeaveNote(e.target.value)}
                              placeholder="Catatan massal (opsional)"
                              className={`px-3 py-1.5 text-xs border rounded-xl disabled:opacity-50 ${
                                darkMode ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-300'
                              }`}
                            />
                            {bulkLeaveConfirm ? (
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={bulkLeaveBusy || leaveBusyId !== null}
                                  onClick={() => handleBulkLeaveDecision(bulkLeaveConfirm)}
                                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold text-white disabled:opacity-50 ${
                                    bulkLeaveConfirm === 'DISETUJUI'
                                      ? 'bg-emerald-700 hover:bg-emerald-800'
                                      : 'bg-red-600 hover:bg-red-700'
                                  }`}
                                >
                                  {bulkLeaveBusy
                                    ? 'Memproses...'
                                    : `Ya, ${bulkLeaveConfirm === 'DISETUJUI' ? 'Setujui' : 'Tolak'} (${selectedPendingCount})`}
                                </button>
                                <button
                                  type="button"
                                  disabled={bulkLeaveBusy}
                                  onClick={() => setBulkLeaveConfirm(null)}
                                  className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-200 text-slate-800 hover:bg-slate-300 disabled:opacity-50"
                                >
                                  Batal
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={bulkLeaveBusy || leaveBusyId !== null}
                                  onClick={() => setBulkLeaveConfirm('DISETUJUI')}
                                  className="px-3.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1 whitespace-nowrap"
                                >
                                  <Check className="w-3.5 h-3.5" /> Setujui Terpilih ({selectedPendingCount})
                                </button>
                                <button
                                  type="button"
                                  disabled={bulkLeaveBusy || leaveBusyId !== null}
                                  onClick={() => setBulkLeaveConfirm('DITOLAK')}
                                  className="px-3.5 py-1.5 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1 whitespace-nowrap"
                                >
                                  <X className="w-3.5 h-3.5" /> Tolak Terpilih ({selectedPendingCount})
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {filteredApprovalRequests.map(req => {
                    const reqYear = req.tanggalMulai.slice(0, 4);
                    const quota = computeLeaveQuotaSummary({
                      pengajuanList: pengajuan,
                      userId: req.userId,
                      year: reqYear,
                      kuotaTahunan: config.kuotaCutiTahunan,
                      liburList: libur,
                      dailySchedule: effectiveDailySchedule
                    });
                    const workingDays = countWorkingDaysInRange(
                      req.tanggalMulai,
                      req.tanggalSelesai,
                      libur,
                      effectiveDailySchedule
                    );
                    const cutiOverQuota =
                      req.jenis === 'CUTI' && req.status === 'MENUNGGU' && workingDays > quota.sisaCutiHari;
                    const isSelected = selectedLeaveIds.includes(req.pengajuanId);
                    const isLeaveRowBusy = leaveBusyId === req.pengajuanId || bulkLeaveBusy;

                    return (
                      <div
                        key={req.pengajuanId}
                        className={`p-4 rounded-2xl border space-y-3 ${
                          req.status === 'MENUNGGU'
                            ? isSelected
                              ? darkMode
                                ? 'bg-emerald-950/30 border-emerald-600'
                                : 'bg-emerald-50 border-emerald-400'
                              : darkMode
                                ? 'bg-slate-800/50 border-slate-700'
                                : 'bg-emerald-50/40 border-emerald-200'
                            : darkMode
                              ? 'bg-slate-800/30 border-slate-800'
                              : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              {req.status === 'MENUNGGU' && (
                                <input
                                  type="checkbox"
                                  aria-label={`Pilih pengajuan ${req.nama}`}
                                  disabled={isLeaveRowBusy}
                                  checked={isSelected}
                                  onChange={e => {
                                    setBulkLeaveConfirm(null);
                                    setSelectedLeaveIds(prev =>
                                      e.target.checked
                                        ? [...prev, req.pengajuanId]
                                        : prev.filter(id => id !== req.pengajuanId)
                                    );
                                  }}
                                  className="w-4 h-4 accent-emerald-700 rounded cursor-pointer disabled:opacity-50"
                                />
                              )}
                              <p className="font-bold">
                                {req.nama} — <span className="text-emerald-600">{req.jenis}</span>
                              </p>
                              <span
                                className={`px-2 py-0.5 rounded-lg text-[11px] font-bold ${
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
                            <p className={`text-xs tabular-nums ${muted}`}>
                              {req.unit} | {req.tanggalMulai} s.d. {req.tanggalSelesai} ({workingDays} hari kerja)
                            </p>
                            <div className="flex flex-wrap items-center gap-2 text-[11px]">
                              <span
                                className={`px-2 py-0.5 rounded-md font-semibold ${
                                  cutiOverQuota
                                    ? 'bg-red-100 text-red-800'
                                    : darkMode
                                      ? 'bg-slate-800 text-teal-300'
                                      : 'bg-teal-50 text-teal-800 border border-teal-200'
                                }`}
                              >
                                Sisa Kuota Cuti {reqYear}: {quota.sisaCutiHari}/{quota.kuotaTahunan} hari kerja
                                {cutiOverQuota ? ' (Melebihi Kuota!)' : ''}
                              </span>
                              {quota.izinSakitLainCount > 0 && (
                                <span className={`px-2 py-0.5 rounded-md ${darkMode ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-700'}`}>
                                  Izin/Sakit tahun ini: {quota.izinSakitLainCount}x
                                </span>
                              )}
                            </div>
                            <p className="text-sm">{req.alasan}</p>
                            {isSafeAttachmentDataUrl(req.fileData) && (
                              <a
                                href={req.fileData}
                                download={req.fileName || 'lampiran'}
                                className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600 underline"
                              >
                                <Eye className="w-3.5 h-3.5" /> Unduh Lampiran ({req.fileName || 'bukti'})
                              </a>
                            )}
                            {req.status !== 'MENUNGGU' && (
                              <p className={`text-xs italic ${muted}`}>
                                Diproses oleh <strong>{req.diprosesOleh || 'Pimpinan'}</strong>
                                {req.catatanAdmin ? `: "${req.catatanAdmin}"` : ''}
                              </p>
                            )}
                          </div>

                          {req.status === 'DISETUJUI' && (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  const { downloadLeaveApprovalPdf } = await import('../../utils/exports');
                                  downloadLeaveApprovalPdf(req, config, {
                                    workingDays,
                                    kepsekName: effectiveKepsekName,
                                    kepsekTitle: effectiveKepsekTitle,
                                    printedBy: profile.nama,
                                    branding
                                  });
                                  onToast(`Surat persetujuan ${req.jenis} (${req.nama}) PDF berhasil diunduh.`, 'success');
                                } catch (error) {
                                  onToast(
                                    error instanceof Error ? error.message : 'Gagal membuat surat persetujuan PDF.',
                                    'error'
                                  );
                                }
                              }}
                              className={`px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border shrink-0 transition ${
                                darkMode
                                  ? 'bg-slate-800 border-emerald-700 text-emerald-300 hover:bg-slate-700'
                                  : 'bg-white border-emerald-300 text-emerald-800 hover:bg-emerald-50'
                              }`}
                            >
                              <Download className="w-3.5 h-3.5" /> Surat Izin PDF
                            </button>
                          )}

                          {req.status === 'MENUNGGU' && (
                            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                              <input
                                type="text"
                                placeholder="Catatan (opsional)"
                                disabled={isLeaveRowBusy}
                                value={decisionNotes[req.pengajuanId] || ''}
                                onChange={e => {
                                  setApprovalError('');
                                  setDecisionNotes(prev => ({ ...prev, [req.pengajuanId]: e.target.value }));
                                }}
                                className={`px-3 py-2 text-xs border rounded-xl disabled:opacity-50 ${
                                  darkMode ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-300'
                                }`}
                              />
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  disabled={isLeaveRowBusy || leaveBusyId !== null}
                                  onClick={() => handleDecision(req, 'DISETUJUI')}
                                  className="px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold rounded-xl inline-flex items-center gap-1"
                                >
                                  <Check className="w-3.5 h-3.5" />{' '}
                                  {leaveBusyId === req.pengajuanId ? 'Memproses...' : 'Setujui'}
                                </button>
                                <button
                                  type="button"
                                  disabled={isLeaveRowBusy || leaveBusyId !== null}
                                  onClick={() => handleDecision(req, 'DITOLAK')}
                                  className="px-3.5 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold rounded-xl inline-flex items-center gap-1"
                                >
                                  <X className="w-3.5 h-3.5" /> Tolak
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {approvalMode === 'correction' && (
            <>
              <div>
                <h3 className="text-lg font-bold">Antrean Persetujuan Koreksi Lupa Absen</h3>
                <p className={`text-xs ${muted}`}>
                  Tinjau bukti foto &amp; alasan pegawai. Ketika disetujui, catatan absensi resmi langsung dibuat dan dimasukkan ke Log Absensi &amp; Rekap Bulanan secara otomatis.
                </p>
              </div>

              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: 'MENUNGGU', label: `Menunggu (${correctionCounts.menunggu})` },
                      { id: 'DISETUJUI', label: `Disetujui (${correctionCounts.disetujui})` },
                      { id: 'DITOLAK', label: `Ditolak (${correctionCounts.ditolak})` },
                      { id: 'ALL', label: `Semua (${correctionCounts.all})` }
                    ] as const
                  ).map(pill => (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => setKorStatusFilter(pill.id)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition tabular-nums ${
                        korStatusFilter === pill.id
                          ? 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                          : darkMode
                            ? 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                            : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {pill.label}
                    </button>
                  ))}
                </div>
                <div className="relative w-full lg:w-72">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    aria-label="Cari klaim koreksi absen"
                    value={korSearch}
                    onChange={e => setKorSearch(e.target.value)}
                    placeholder="Cari pegawai, tanggal, alasan..."
                    className={`${inputClass} pl-9`}
                  />
                </div>
              </div>

              {filteredCorrectionRequests.length === 0 ? (
                <p className={`text-sm ${muted}`}>
                  {koreksiAbsen.length === 0
                    ? 'Belum ada klaim koreksi lupa absen dari pegawai.'
                    : 'Tidak ada klaim koreksi yang sesuai filter saat ini.'}
                </p>
              ) : (
                <div className="space-y-3">
                  {(() => {
                    const pendingVisibleKor = filteredCorrectionRequests.filter(
                      k => k.status === 'MENUNGGU'
                    );
                    const allSelectedKor =
                      pendingVisibleKor.length > 0 &&
                      pendingVisibleKor.every(k => selectedKorIds.includes(k.koreksiId));
                    const selectedKorCount = pendingVisibleKor.filter(k =>
                      selectedKorIds.includes(k.koreksiId)
                    ).length;

                    if (pendingVisibleKor.length === 0) return null;
                    return (
                      <div
                        className={`p-3.5 rounded-2xl border flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${
                          darkMode ? 'bg-slate-800/70 border-slate-700' : 'bg-amber-50/60 border-amber-200'
                        }`}
                      >
                        <div className="flex flex-wrap items-center gap-2.5">
                          <button
                            type="button"
                            disabled={bulkKorBusy || korBusyId !== null}
                            onClick={() => {
                              setApprovalError('');
                              setBulkKorConfirm(null);
                              setSelectedKorIds(
                                allSelectedKor ? [] : pendingVisibleKor.map(k => k.koreksiId)
                              );
                            }}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border disabled:opacity-50 ${
                              darkMode
                                ? 'bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800'
                                : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
                            }`}
                          >
                            {allSelectedKor ? (
                              <CheckSquare className="w-4 h-4 text-emerald-600" />
                            ) : (
                              <Square className="w-4 h-4 text-slate-400" />
                            )}
                            {allSelectedKor
                              ? 'Batal Pilih Semua'
                              : `Pilih Semua Menunggu (${pendingVisibleKor.length})`}
                          </button>
                          {selectedKorCount > 0 && (
                            <span className="text-xs font-extrabold text-amber-700">
                              {selectedKorCount} dipilih
                            </span>
                          )}
                        </div>

                        {selectedKorCount > 0 && (
                          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                            <input
                              type="text"
                              aria-label="Catatan keputusan massal koreksi"
                              disabled={bulkKorBusy}
                              value={bulkKorNote}
                              onChange={e => setBulkKorNote(e.target.value)}
                              placeholder="Catatan massal (opsional)"
                              className={`px-3 py-1.5 text-xs border rounded-xl disabled:opacity-50 ${
                                darkMode ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-300'
                              }`}
                            />
                            {bulkKorConfirm ? (
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={bulkKorBusy || korBusyId !== null}
                                  onClick={() => handleBulkCorrectionDecision(bulkKorConfirm)}
                                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold text-white disabled:opacity-50 ${
                                    bulkKorConfirm === 'DISETUJUI'
                                      ? 'bg-emerald-700 hover:bg-emerald-800'
                                      : 'bg-red-600 hover:bg-red-700'
                                  }`}
                                >
                                  {bulkKorBusy
                                    ? 'Memproses...'
                                    : `Ya, ${bulkKorConfirm === 'DISETUJUI' ? 'Setujui & Catat' : 'Tolak'} (${selectedKorCount})`}
                                </button>
                                <button
                                  type="button"
                                  disabled={bulkKorBusy}
                                  onClick={() => setBulkKorConfirm(null)}
                                  className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-200 text-slate-800 hover:bg-slate-300 disabled:opacity-50"
                                >
                                  Batal
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={bulkKorBusy || korBusyId !== null}
                                  onClick={() => setBulkKorConfirm('DISETUJUI')}
                                  className="px-3.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1 whitespace-nowrap"
                                >
                                  <Check className="w-3.5 h-3.5" /> Setujui Terpilih ({selectedKorCount})
                                </button>
                                <button
                                  type="button"
                                  disabled={bulkKorBusy || korBusyId !== null}
                                  onClick={() => setBulkKorConfirm('DITOLAK')}
                                  className="px-3.5 py-1.5 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1 whitespace-nowrap"
                                >
                                  <X className="w-3.5 h-3.5" /> Tolak Terpilih ({selectedKorCount})
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {filteredCorrectionRequests.map(kor => {
                    const evalPreview = computeCorrectionAttendanceEval({
                      tanggal: kor.tanggal,
                      jenis: kor.jenis,
                      waktuLokal: kor.waktuLokal,
                      config,
                      staffShifts,
                      userId: kor.userId,
                      nama: kor.nama
                    });
                    const duplicateLog =
                      kor.status === 'MENUNGGU'
                        ? absensi.find(
                            a =>
                              a.userId === kor.userId &&
                              a.tanggal === kor.tanggal &&
                              a.jenis === kor.jenis
                          )
                        : undefined;
                    const conflictLeave =
                      kor.status === 'MENUNGGU'
                        ? pengajuan.find(
                            p =>
                              p.userId === kor.userId &&
                              p.status === 'DISETUJUI' &&
                              p.tanggalMulai <= kor.tanggal &&
                              p.tanggalSelesai >= kor.tanggal
                          )
                        : undefined;
                    const isBusy = korBusyId === kor.koreksiId || bulkKorBusy;
                    const isSelectedKor = selectedKorIds.includes(kor.koreksiId);

                    return (
                      <div
                        key={kor.koreksiId}
                        className={`p-4 rounded-2xl border space-y-3 ${
                          kor.status === 'MENUNGGU'
                            ? isSelectedKor
                              ? darkMode
                                ? 'bg-amber-950/30 border-amber-500'
                                : 'bg-amber-50 border-amber-400'
                              : darkMode
                                ? 'bg-slate-800/50 border-slate-700'
                                : 'bg-amber-50/40 border-amber-200'
                            : darkMode
                              ? 'bg-slate-800/30 border-slate-800'
                              : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              {kor.status === 'MENUNGGU' && (
                                <input
                                  type="checkbox"
                                  aria-label={`Pilih koreksi ${kor.nama}`}
                                  disabled={isBusy}
                                  checked={isSelectedKor}
                                  onChange={e => {
                                    setBulkKorConfirm(null);
                                    setSelectedKorIds(prev =>
                                      e.target.checked
                                        ? [...prev, kor.koreksiId]
                                        : prev.filter(id => id !== kor.koreksiId)
                                    );
                                  }}
                                  className="w-4 h-4 accent-amber-600 rounded cursor-pointer disabled:opacity-50"
                                />
                              )}
                              <p className="font-bold">
                                {kor.nama} —{' '}
                                <span className="text-emerald-600">Koreksi {kor.jenis}</span>
                              </p>
                              <span
                                className={`px-2 py-0.5 rounded-lg text-[11px] font-bold ${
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
                            <p className={`text-xs tabular-nums ${muted}`}>
                              {kor.unit} • Tanggal <span className="font-mono font-bold tabular-nums">{kor.tanggal}</span> • Pukul{' '}
                              <span className="font-mono font-bold tabular-nums">{kor.waktuLokal} WIB</span>
                            </p>
                            <div className="flex flex-wrap items-center gap-2 text-[11px]">
                              <span
                                className={`px-2 py-0.5 rounded-md font-semibold ${
                                  evalPreview.statusKehadiran === 'TERLAMBAT' || evalPreview.pulangCepatMenit > 0
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-teal-50 text-teal-800 border border-teal-200'
                                }`}
                              >
                                {kor.jenis === 'MASUK'
                                  ? evalPreview.statusKehadiran === 'TERLAMBAT'
                                    ? `Log Otomatis: Terlambat (${evalPreview.terlambatMenit} mnt)`
                                    : 'Log Otomatis: Tepat Waktu'
                                  : evalPreview.pulangCepatMenit > 0
                                    ? `Log Otomatis: Pulang Cepat (${evalPreview.pulangCepatMenit} mnt)`
                                    : 'Log Otomatis: Pulang Sesuai Jadwal'}
                              </span>
                              {duplicateLog && (
                                <span className="px-2 py-0.5 rounded-md font-bold bg-red-100 text-red-800">
                                  Bentrok Log: Absen {kor.jenis} sudah ada ({duplicateLog.waktuLokal} WIB)
                                </span>
                              )}
                              {conflictLeave && (
                                <span className="px-2 py-0.5 rounded-md font-bold bg-sky-100 text-sky-800">
                                  Bentrok Izin: {conflictLeave.jenis} DISETUJUI
                                </span>
                              )}
                            </div>
                            <p className="text-sm">{kor.alasan}</p>
                            {kor.fileData && (
                              <div className="flex flex-wrap items-center gap-3 pt-1">
                                {kor.fileData.startsWith('data:image/') && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setZoomMedia({
                                        title: `Bukti Koreksi ${kor.nama}`,
                                        subtitle: `${kor.jenis} • ${kor.tanggal} ${kor.waktuLokal} WIB`,
                                        src: kor.fileData
                                      })
                                    }
                                    className="group relative rounded-xl overflow-hidden border border-slate-300"
                                  >
                                    <img
                                      src={kor.fileData}
                                      alt={`Bukti ${kor.nama}`}
                                      className="w-16 h-16 object-cover"
                                    />
                                    <span className="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition">
                                      <ZoomIn className="w-4 h-4" />
                                    </span>
                                  </button>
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
                              <p className="text-xs font-semibold text-emerald-600">
                                Tercatat otomatis ke Log Absensi (ID: {kor.absenId})
                              </p>
                            )}
                            {kor.status !== 'MENUNGGU' && (
                              <p className={`text-xs italic ${muted}`}>
                                Diproses oleh <strong>{kor.diprosesOleh || 'Pimpinan'}</strong>
                                {kor.catatanAdmin ? `: "${kor.catatanAdmin}"` : ''}
                              </p>
                            )}
                          </div>

                          {kor.status === 'MENUNGGU' && (
                            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                              <input
                                type="text"
                                placeholder="Catatan pimpinan (opsional)"
                                disabled={isBusy}
                                value={korNotes[kor.koreksiId] || ''}
                                onChange={e => {
                                  setApprovalError('');
                                  setKorNotes(prev => ({ ...prev, [kor.koreksiId]: e.target.value }));
                                }}
                                className={`px-3 py-2 text-xs border rounded-xl disabled:opacity-50 ${
                                  darkMode ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-300'
                                }`}
                              />
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  disabled={isBusy || korBusyId !== null || Boolean(duplicateLog)}
                                  onClick={() => handleCorrectionDecision(kor, 'DISETUJUI')}
                                  className="px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold rounded-xl inline-flex items-center gap-1 whitespace-nowrap"
                                >
                                  <Check className="w-3.5 h-3.5" />{' '}
                                  {korBusyId === kor.koreksiId ? 'Memproses...' : 'Setujui & Catat'}
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy || korBusyId !== null}
                                  onClick={() => handleCorrectionDecision(kor, 'DITOLAK')}
                                  className="px-3.5 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold rounded-xl inline-flex items-center gap-1"
                                >
                                  <X className="w-3.5 h-3.5" /> Tolak
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
  );
}
