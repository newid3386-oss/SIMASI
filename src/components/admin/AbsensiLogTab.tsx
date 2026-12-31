import React, { lazy, Suspense, useRef } from 'react';
import { AlertCircle, ChevronLeft, ChevronRight, FileSpreadsheet, Plus, Printer, Search, Trash2, ZoomIn } from 'lucide-react';
import { createManualAttendanceCorrection } from '../../services/firestoreService';
import { getLocalDateAndTime } from '../../utils/attendance';
import { extractActionErrorMessage, extractDeviceTag, validateQuickCorrectionForm } from '../../utils/opsTools';
import { AdminPanelContext } from './useAdminPanel';

const GeofenceMap = lazy(() => import('../GeofenceMap'));

export default function AbsensiLogTab({ ctx }: { ctx: AdminPanelContext }) {
  const { profile, config, staffShifts, absensi, pegawai, darkMode, onRefresh, onToast, todayInfo, todaySchedule, canManageAdmin, filteredAbsensiLogs, absensiFilterSummary, paginatedAbsensi, cardClass, inputClass, muted, handlePrintProofPdf, handleExportAbsensiExcel, handleDeleteAbsenConfirm, selectedAbsen, setSelectedAbsen, logSearch, setLogSearch, logDateFrom, setLogDateFrom, logDateTo, setLogDateTo, logJenis, setLogJenis, logStatus, setLogStatus, logLokasi, setLogLokasi, setLogPage, pendingDeleteAbsen, setPendingDeleteAbsen, deletingAbsen, setZoomMedia, showManualForm, setShowManualForm, manualSaving, setManualSaving, manualFormError, setManualFormError, manualForm, setManualForm } = ctx;
  const manualLockRef = useRef(false);
  return (
        <div className={`rounded-2xl p-4 sm:p-6 border shadow-xs space-y-5 ${cardClass}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-lg font-bold">Log Kehadiran & Riwayat Koordinat GPS</h3>
              <p className={`text-xs tabular-nums ${muted}`}>
                Klik Detail untuk membuka peta GPS, zoom foto/tanda tangan, atau cetak bukti PDF. Menampilkan {paginatedAbsensi.totalItems} catatan tersaring.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportAbsensiExcel}
                disabled={filteredAbsensiLogs.length === 0}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shadow-xs"
              >
                <FileSpreadsheet className="w-4 h-4" /> Ekspor Excel (.xlsx)
              </button>
              {canManageAdmin && (
                <button
                  type="button"
                  onClick={() => setShowManualForm(v => !v)}
                  className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shadow-xs"
                >
                  <Plus className="w-4 h-4" />
                  {showManualForm ? 'Tutup Form Koreksi' : 'Input Koreksi Manual'}
                </button>
              )}
            </div>
          </div>

          {canManageAdmin && showManualForm && (
            <form
              onSubmit={async e => {
                e.preventDefault();
                if (manualLockRef.current || manualSaving) return;
                const target = pegawai.find(p => p.pegawaiId === manualForm.pegawaiId);
                if (!target) {
                  const msg = 'Pilih pegawai terlebih dahulu.';
                  setManualFormError(msg);
                  onToast(msg, 'error');
                  return;
                }
                if (!manualForm.tanggal) {
                  const msg = 'Tanggal koreksi wajib dipilih.';
                  setManualFormError(msg);
                  onToast(msg, 'error');
                  return;
                }
                const validation = validateQuickCorrectionForm({
                  waktuLokal: manualForm.waktuLokal,
                  alasan: manualForm.alasan
                });
                if (!validation.valid) {
                  setManualFormError(validation.reason);
                  onToast(validation.reason, 'error');
                  return;
                }
                manualLockRef.current = true;
                setManualFormError('');
                setManualSaving(true);
                try {
                  const outcome = await createManualAttendanceCorrection({
                    actor: profile,
                    target,
                    tanggal: manualForm.tanggal,
                    waktuLokal: manualForm.waktuLokal.trim(),
                    jenis: manualForm.jenis,
                    alasan: manualForm.alasan.trim(),
                    config,
                    staffShifts
                  });
                  const suffix =
                    outcome === 'SHEETS_FAILOVER'
                      ? ' (Limit Firestore: tersimpan ke Google Sheets)'
                      : outcome === 'LOCAL_QUEUE'
                        ? ' (Limit Firestore: masuk antrian failover lokal)'
                        : '';
                  onToast(
                    `Koreksi absensi manual untuk ${target.nama} berhasil dicatat${suffix}.`,
                    outcome === 'LOCAL_QUEUE' || outcome === 'SHEETS_FAILOVER' ? 'info' : 'success'
                  );
                  setManualForm({
                    pegawaiId: '',
                    tanggal: todayInfo.tanggal,
                    waktuLokal: todaySchedule.jamMasuk || '07:00',
                    jenis: 'MASUK',
                    alasan: ''
                  });
                  setShowManualForm(false);
                  await onRefresh(['absensi', 'audit']);
                } catch (err) {
                  const msg = extractActionErrorMessage(err, 'Gagal menyimpan koreksi manual.');
                  setManualFormError(msg);
                  onToast(msg, 'error');
                } finally {
                  manualLockRef.current = false;
                  setManualSaving(false);
                }
              }}
              className={`p-4 rounded-2xl border space-y-3 ${
                darkMode ? 'bg-amber-950/20 border-amber-800' : 'bg-amber-50/70 border-amber-200'
              }`}
            >
              <div>
                <h4 className="font-bold text-sm">Input Koreksi Absensi Manual (Khusus Admin)</h4>
                <p className={`text-xs ${muted}`}>
                  Gunakan saat ponsel pegawai bermasalah atau kendala GPS. Tercatat permanen pada Log Audit.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <select
                  aria-label="Pilih pegawai untuk koreksi manual"
                  value={manualForm.pegawaiId}
                  onChange={e => setManualForm({ ...manualForm, pegawaiId: e.target.value })}
                  required
                  className={inputClass}
                >
                  <option value="">— Pilih Pegawai —</option>
                  {pegawai
                    .filter(p => p.status === 'AKTIF')
                    .map(p => (
                      <option key={p.pegawaiId} value={p.pegawaiId}>
                        {p.nama} ({p.unit})
                      </option>
                    ))}
                </select>
                <input
                  type="date"
                  aria-label="Tanggal koreksi"
                  value={manualForm.tanggal}
                  onChange={e => setManualForm({ ...manualForm, tanggal: e.target.value })}
                  required
                  className={inputClass}
                />
                <input
                  type="time"
                  aria-label="Waktu koreksi"
                  value={manualForm.waktuLokal}
                  onChange={e => setManualForm({ ...manualForm, waktuLokal: e.target.value })}
                  required
                  className={inputClass}
                />
                <select
                  aria-label="Jenis koreksi"
                  value={manualForm.jenis}
                  onChange={e => setManualForm({ ...manualForm, jenis: e.target.value as 'MASUK' | 'PULANG' })}
                  className={inputClass}
                >
                  <option value="MASUK">Absen Masuk</option>
                  <option value="PULANG">Absen Pulang</option>
                </select>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={manualForm.alasan}
                  onChange={e => setManualForm({ ...manualForm, alasan: e.target.value })}
                  minLength={5}
                  maxLength={320}
                  required
                  placeholder="Alasan koreksi (mis. Ponsel lowbat saat apel pagi, hadir terverifikasi Kepsek)"
                  className={`${inputClass} flex-1`}
                />
                <button
                  type="submit"
                  disabled={manualSaving}
                  className="px-5 py-2.5 bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white rounded-xl text-xs font-bold whitespace-nowrap"
                >
                  {manualSaving ? 'Menyimpan...' : 'Simpan Koreksi'}
                </button>
              </div>
              {manualFormError && (
                <div
                  role="alert"
                  className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                    darkMode
                      ? 'bg-red-950/40 border-red-800 text-red-200'
                      : 'bg-red-50 border-red-300 text-red-800'
                  }`}
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <span className="font-semibold">{manualFormError}</span>
                </div>
              )}
            </form>
          )}

          {selectedAbsen && (
            <div
              className={`p-4 rounded-2xl border space-y-3 ${
                darkMode ? 'bg-slate-800/60 border-slate-700' : 'bg-emerald-50/50 border-emerald-200'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="font-bold text-sm tabular-nums">
                    {selectedAbsen.nama} — {selectedAbsen.jenis} ({selectedAbsen.tanggal} {selectedAbsen.waktuLokal})
                  </h4>
                  {selectedAbsen.catatan?.includes('[QR Dinamis 30d]') && (
                    <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-teal-100 text-teal-800">
                      QR Dinamis 30d
                    </span>
                  )}
                  {extractDeviceTag(selectedAbsen.device) && (
                    <span className="px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold bg-slate-200 text-slate-700">
                      DEV:{extractDeviceTag(selectedAbsen.device)}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handlePrintProofPdf(selectedAbsen)}
                    className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <Printer className="w-3.5 h-3.5" /> Cetak Bukti PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedAbsen(null)}
                    className="px-2.5 py-1.5 rounded-xl text-xs font-bold text-red-500 hover:underline"
                  >
                    Tutup Detail
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-2">
                  <Suspense fallback={<div className="w-full h-64 rounded-2xl bg-slate-100 dark:bg-slate-800/50 animate-pulse" />}>
                    <GeofenceMap
                      schoolLat={config.schoolLat}
                      schoolLng={config.schoolLng}
                      schoolRadius={config.schoolRadiusM}
                      userLat={selectedAbsen.lat}
                      userLng={selectedAbsen.lng}
                    />
                  </Suspense>
                </div>
                <div className="space-y-3">
                  {selectedAbsen.fotoData && (
                    <button
                      type="button"
                      aria-label={`Perbesar foto selfie ${selectedAbsen.nama}`}
                      onClick={() =>
                        setZoomMedia({
                          title: `Foto Selfie — ${selectedAbsen.nama}`,
                          subtitle: `${selectedAbsen.jenis} • ${selectedAbsen.tanggal} ${selectedAbsen.waktuLokal} WIB (${selectedAbsen.jarakM} m)`,
                          src: selectedAbsen.fotoData
                        })
                      }
                      className="group relative w-full block rounded-xl overflow-hidden border border-slate-300 text-left focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    >
                      <img
                        src={selectedAbsen.fotoData}
                        alt={`Foto ${selectedAbsen.nama}`}
                        className="w-full h-32 object-cover transition group-hover:scale-[1.02]"
                      />
                      <span className="absolute bottom-2 right-2 px-2 py-1 rounded-lg bg-slate-950/75 text-white text-[10px] font-bold inline-flex items-center gap-1">
                        <ZoomIn className="w-3 h-3" /> Perbesar
                      </span>
                    </button>
                  )}
                  {selectedAbsen.ttdData && (
                    <button
                      type="button"
                      aria-label={`Perbesar tanda tangan ${selectedAbsen.nama}`}
                      onClick={() =>
                        setZoomMedia({
                          title: `Tanda Tangan Digital — ${selectedAbsen.nama}`,
                          subtitle: `${selectedAbsen.jenis} • ${selectedAbsen.tanggal} ${selectedAbsen.waktuLokal} WIB`,
                          src: selectedAbsen.ttdData
                        })
                      }
                      className="group relative w-full bg-white rounded-xl border border-slate-300 p-2 text-left hover:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    >
                      <div className="flex items-center justify-between mb-1">
                        <p className="text-[10px] font-bold text-slate-500 uppercase">Tanda Tangan</p>
                        <span className="text-[10px] font-bold text-emerald-700 inline-flex items-center gap-1">
                          <ZoomIn className="w-3 h-3" /> Perbesar
                        </span>
                      </div>
                      <img src={selectedAbsen.ttdData} alt="Tanda tangan" className="h-16 mx-auto object-contain" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setLogDateFrom(todayInfo.tanggal);
                    setLogDateTo(todayInfo.tanggal);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                    logDateFrom === todayInfo.tanggal && logDateTo === todayInfo.tanggal
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : darkMode
                        ? 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  Hari Ini
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const endDt = new Date();
                    const startDt = new Date(endDt.getTime() - 6 * 86400000);
                    setLogDateFrom(getLocalDateAndTime(startDt, config.timezone).tanggal);
                    setLogDateTo(todayInfo.tanggal);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                    darkMode
                      ? 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  7 Hari Terakhir
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLogDateFrom(`${todayInfo.bulan}-01`);
                    setLogDateTo(todayInfo.tanggal);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                    logDateFrom === `${todayInfo.bulan}-01` && logDateTo === todayInfo.tanggal
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : darkMode
                        ? 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  Bulan Ini
                </button>
                <button
                  type="button"
                  onClick={() => setLogLokasi(prev => (prev === 'LUAR_AREA' ? 'ALL' : 'LUAR_AREA'))}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                    logLokasi === 'LUAR_AREA'
                      ? 'bg-amber-600 text-white border-amber-600'
                      : darkMode
                        ? 'bg-slate-800 border-slate-700 text-amber-300 hover:bg-slate-700'
                        : 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100'
                  }`}
                >
                  Luar Radius Saja
                </button>
                {(logSearch ||
                  logDateFrom ||
                  logDateTo ||
                  logJenis !== 'ALL' ||
                  logStatus !== 'ALL' ||
                  logLokasi !== 'ALL') && (
                  <button
                    type="button"
                    onClick={() => {
                      setLogSearch('');
                      setLogDateFrom('');
                      setLogDateTo('');
                      setLogJenis('ALL');
                      setLogStatus('ALL');
                      setLogLokasi('ALL');
                    }}
                    className="px-3 py-1.5 rounded-xl text-xs font-bold text-red-600 hover:underline"
                  >
                    Reset Filter
                  </button>
                )}
              </div>
              <div className={`text-xs flex flex-wrap gap-3 tabular-nums ${muted}`}>
                <span>
                  Tersaring: <strong className="text-emerald-600">{absensiFilterSummary.total}</strong>
                </span>
                <span>
                  Dalam Area: <strong>{absensiFilterSummary.dalamArea}</strong>
                </span>
                <span>
                  Luar Radius: <strong className="text-amber-600">{absensiFilterSummary.luarArea}</strong>
                </span>
                <span>
                  Terlambat: <strong className="text-rose-600">{absensiFilterSummary.terlambat}</strong>
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={logSearch}
                  onChange={e => setLogSearch(e.target.value)}
                  placeholder="Cari pegawai / catatan..."
                  className={`${inputClass} pl-9`}
                />
              </div>
              <input
                type="date"
                aria-label="Dari tanggal log absensi"
                title="Dari Tanggal"
                value={logDateFrom}
                onChange={e => setLogDateFrom(e.target.value)}
                className={inputClass}
              />
              <input
                type="date"
                aria-label="Sampai tanggal log absensi"
                title="Sampai Tanggal"
                value={logDateTo}
                onChange={e => setLogDateTo(e.target.value)}
                className={inputClass}
              />
              <select
                aria-label="Filter jenis log absensi"
                value={logJenis}
                onChange={e => setLogJenis(e.target.value)}
                className={inputClass}
              >
                <option value="ALL">Semua Jenis</option>
                <option value="MASUK">Masuk</option>
                <option value="PULANG">Pulang</option>
              </select>
              <select
                aria-label="Filter status log absensi"
                value={logStatus}
                onChange={e => setLogStatus(e.target.value)}
                className={inputClass}
              >
                <option value="ALL">Semua Status</option>
                <option value="TEPAT_WAKTU">Tepat Waktu</option>
                <option value="TERLAMBAT">Terlambat</option>
                <option value="PULANG">Pulang</option>
              </select>
              <select
                aria-label="Filter lokasi log absensi"
                value={logLokasi}
                onChange={e => setLogLokasi(e.target.value)}
                className={inputClass}
              >
                <option value="ALL">Semua Lokasi</option>
                <option value="DALAM_AREA">Dalam Area</option>
                <option value="LUAR_AREA">Luar Area</option>
              </select>
            </div>
          </div>

          {pendingDeleteAbsen && (
            <div
              role="alertdialog"
              aria-label="Konfirmasi hapus catatan absensi"
              className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                darkMode ? 'bg-red-950/35 border-red-800 text-red-100' : 'bg-red-50 border-red-300 text-red-950'
              }`}
            >
              <div className="text-xs space-y-0.5">
                <p className="font-bold text-sm">Konfirmasi Hapus Log Absensi</p>
                <p>
                  Hapus permanen catatan <strong>{pendingDeleteAbsen.jenis}</strong> milik{' '}
                  <strong>{pendingDeleteAbsen.nama}</strong> tanggal{' '}
                  <span className="font-mono">{pendingDeleteAbsen.tanggal} {pendingDeleteAbsen.waktuLokal}</span>? Tindakan ini tercatat pada Log Audit.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={deletingAbsen}
                  onClick={() => setPendingDeleteAbsen(null)}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-200 text-slate-800 hover:bg-slate-300"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={deletingAbsen}
                  onClick={handleDeleteAbsenConfirm}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-red-600 hover:bg-red-700 text-white disabled:opacity-50"
                >
                  {deletingAbsen ? 'Menghapus...' : 'Ya, Hapus Log'}
                </button>
              </div>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className={`border-b text-[11px] font-bold uppercase tracking-wider ${darkMode ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-600'}`}>
                  <th className="p-3">Tanggal & Jam</th>
                  <th className="p-3">Pegawai</th>
                  <th className="p-3">Jenis</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Jarak GPS</th>
                  <th className="p-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {paginatedAbsensi.items.length === 0 ? (
                  <tr>
                    <td colSpan={6} className={`p-6 text-center text-sm ${muted}`}>
                      {absensi.length === 0
                        ? 'Belum ada catatan absensi.'
                        : 'Tidak ada catatan absensi yang sesuai filter.'}
                    </td>
                  </tr>
                ) : (
                  paginatedAbsensi.items.map(a => {
                    const devTag = extractDeviceTag(a.device);
                    const isDynamicQr = Boolean(a.catatan?.includes('[QR Dinamis 30d]'));
                    return (
                    <tr
                      key={a.absenId}
                      className={`border-b ${darkMode ? 'border-slate-800 hover:bg-slate-800/40' : 'border-slate-100 hover:bg-slate-50'}`}
                    >
                      <td className="p-3 text-xs font-mono tabular-nums">
                        {a.tanggal} {a.waktuLokal}
                      </td>
                      <td className="p-3">
                        <div className="font-semibold">{a.nama}</div>
                        {(isDynamicQr || devTag) && (
                          <div className="flex flex-wrap items-center gap-1 mt-0.5">
                            {isDynamicQr && (
                              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-teal-100 text-teal-800">
                                QR 30d
                              </span>
                            )}
                            {devTag && (
                              <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono ${darkMode ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600'}`}>
                                DEV:{devTag}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="p-3 text-xs font-bold">{a.jenis}</td>
                      <td className="p-3">
                        <span
                          className={`px-2 py-0.5 rounded-lg text-xs font-bold tabular-nums ${
                            a.statusKehadiran === 'TERLAMBAT'
                              ? 'bg-amber-100 text-amber-800'
                              : a.statusKehadiran === 'TEPAT_WAKTU'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-sky-100 text-sky-800'
                          }`}
                        >
                          {a.statusKehadiran === 'TERLAMBAT'
                            ? `Terlambat (${a.terlambatMenit} mnt)`
                            : a.statusKehadiran === 'TEPAT_WAKTU'
                              ? 'Tepat Waktu'
                              : 'Pulang'}
                        </span>
                      </td>
                      <td className="p-3 text-xs font-mono tabular-nums">{a.jarakM} m</td>
                      <td className="p-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedAbsen(a)}
                            className="px-3 py-1 bg-emerald-700 text-white rounded-lg text-xs font-bold hover:bg-emerald-800"
                          >
                            Detail
                          </button>
                          {canManageAdmin && (
                            <button
                              type="button"
                              aria-label={`Hapus catatan absensi ${a.nama} ${a.tanggal}`}
                              onClick={() => setPendingDeleteAbsen(a)}
                              className="p-1.5 text-red-600 hover:bg-red-500/10 rounded-lg transition"
                              title="Hapus log absensi salah"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {paginatedAbsensi.totalItems > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 text-xs tabular-nums">
              <p className={muted}>
                Menampilkan <strong>{paginatedAbsensi.startIndex}</strong>–<strong>{paginatedAbsensi.endIndex}</strong> dari{' '}
                <strong>{paginatedAbsensi.totalItems}</strong> catatan
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={paginatedAbsensi.page <= 1}
                  onClick={() => setLogPage(p => Math.max(1, p - 1))}
                  className={`px-3 py-1.5 rounded-xl border font-bold inline-flex items-center gap-1 disabled:opacity-40 ${
                    darkMode ? 'bg-slate-800 border-slate-700 text-slate-200' : 'bg-white border-slate-300 text-slate-700'
                  }`}
                >
                  <ChevronLeft className="w-3.5 h-3.5" /> Sebelumnya
                </button>
                <span className="font-semibold px-1">
                  Hal {paginatedAbsensi.page} / {paginatedAbsensi.totalPages}
                </span>
                <button
                  type="button"
                  disabled={paginatedAbsensi.page >= paginatedAbsensi.totalPages}
                  onClick={() => setLogPage(p => Math.min(paginatedAbsensi.totalPages, p + 1))}
                  className={`px-3 py-1.5 rounded-xl border font-bold inline-flex items-center gap-1 disabled:opacity-40 ${
                    darkMode ? 'bg-slate-800 border-slate-700 text-slate-200' : 'bg-white border-slate-300 text-slate-700'
                  }`}
                >
                  Berikutnya <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
  );
}
