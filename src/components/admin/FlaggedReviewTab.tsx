import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Eye,
  Flag,
  Lock,
  MapPin,
  Search,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  WifiOff
} from 'lucide-react';
import { AttendanceReviewStatus } from '../../types';
import {
  AttendanceFlagCode,
  buildFlaggedAttendanceQueue,
  filterFlaggedQueue,
  FLAG_LABEL_MAP,
  summarizeFlaggedQueue
} from '../../utils/flaggedAttendance';
import { bulkReviewAttendanceRecords, reviewAttendanceRecord } from '../../services/firestoreService';
import { extractActionErrorMessage, extractDeviceTag, isMonthLocked } from '../../utils/opsTools';
import type { AdminPanelContext } from './useAdminPanel';

export default function FlaggedReviewTab({ ctx }: { ctx: AdminPanelContext }) {
  const {
    profile,
    config,
    absensi,
    staffShifts,
    isDelegatedApprover,
    activeDelegation,
    darkMode,
    cardClass,
    inputClass,
    muted,
    lockedMonths,
    setZoomMedia,
    onRefresh,
    onToast
  } = ctx;

  const [stateFilter, setStateFilter] = useState<'ALL' | 'MENUNGGU' | AttendanceReviewStatus>('MENUNGGU');
  const [flagFilter, setFlagFilter] = useState<'ALL' | AttendanceFlagCode>('ALL');
  const [search, setSearch] = useState('');
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkNote, setBulkNote] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const reviewLockRef = useRef(false);
  const bulkReviewLockRef = useRef(false);

  const queue = useMemo(
    () => buildFlaggedAttendanceQueue(absensi, config, staffShifts),
    [absensi, config, staffShifts]
  );
  const summary = useMemo(() => summarizeFlaggedQueue(queue), [queue]);
  const filtered = useMemo(
    () => filterFlaggedQueue(queue, { reviewState: stateFilter, flagCode: flagFilter, search }),
    [queue, stateFilter, flagFilter, search]
  );

  const selectableFiltered = useMemo(
    () =>
      filtered.filter(
        item => !item.record.absenId.startsWith('off_') && !isMonthLocked(item.record.bulan, lockedMonths)
      ),
    [filtered, lockedMonths]
  );

  const allVisibleSelected =
    selectableFiltered.length > 0 &&
    selectableFiltered.every(item => selectedIds.includes(item.record.absenId));

  const toggleSelectAllVisible = () => {
    setReviewError('');
    if (allVisibleSelected) {
      const visibleSet = new Set(selectableFiltered.map(i => i.record.absenId));
      setSelectedIds(prev => prev.filter(id => !visibleSet.has(id)));
    } else {
      const merged = new Set([...selectedIds, ...selectableFiltered.map(i => i.record.absenId)]);
      setSelectedIds(Array.from(merged));
    }
  };

  const toggleSelectOne = (absenId: string) => {
    setReviewError('');
    setSelectedIds(prev =>
      prev.includes(absenId) ? prev.filter(id => id !== absenId) : [...prev, absenId]
    );
  };

  const handleBulkReview = async (targetStatus: AttendanceReviewStatus) => {
    if (bulkReviewLockRef.current || reviewLockRef.current) return;
    const targets = selectableFiltered
      .filter(i => selectedIds.includes(i.record.absenId))
      .map(i => i.record);
    if (targets.length === 0) return;
    bulkReviewLockRef.current = true;
    setReviewError('');
    setBulkBusy(true);
    try {
      const res = await bulkReviewAttendanceRecords(
        profile,
        targets,
        targetStatus,
        bulkNote,
        isDelegatedApprover
      );
      onToast(
        `${res.updated} catatan absensi berhasil ${targetStatus === 'TERVERIFIKASI' ? 'diverifikasi' : 'ditandai'} sekaligus.`,
        'success'
      );
      setSelectedIds([]);
      setBulkNote('');
      await onRefresh(['absensi', 'audit']);
    } catch (error) {
      const msg = extractActionErrorMessage(error, 'Gagal meninjau massal.');
      setReviewError(msg);
      onToast(msg, 'error');
    } finally {
      bulkReviewLockRef.current = false;
      setBulkBusy(false);
    }
  };

  const handleReview = async (
    absenId: string,
    targetStatus: AttendanceReviewStatus
  ) => {
    if (reviewLockRef.current || bulkReviewLockRef.current) return;
    const item = queue.find(q => q.record.absenId === absenId);
    if (!item) return;
    if (absenId.startsWith('off_')) {
      const msg = 'Catatan absensi offline masih menunggu sinkronisasi ke database sebelum dapat ditinjau.';
      setReviewError(msg);
      onToast(msg, 'info');
      return;
    }
    if (isMonthLocked(item.record.bulan, lockedMonths)) {
      const msg = `Periode ${item.record.bulan} sedang dikunci. Buka kunci di menu Rekap & Ekspor terlebih dahulu.`;
      setReviewError(msg);
      onToast(msg, 'info');
      return;
    }
    reviewLockRef.current = true;
    setReviewError('');
    setBusyId(absenId);
    try {
      const note = (noteDrafts[absenId] ?? item.record.reviewNote ?? '').trim();
      await reviewAttendanceRecord(profile, item.record, targetStatus, note, isDelegatedApprover);
      onToast(
        targetStatus === 'TERVERIFIKASI'
          ? `Absensi ${item.record.nama} (${item.record.tanggal}) berhasil diverifikasi.`
          : `Absensi ${item.record.nama} (${item.record.tanggal}) ditandai untuk tindak lanjut.`,
        'success'
      );
      await onRefresh(['absensi', 'audit']);
    } catch (error) {
      const msg = extractActionErrorMessage(error, 'Gagal menyimpan hasil tinjauan absensi.');
      setReviewError(msg);
      onToast(msg, 'error');
    } finally {
      reviewLockRef.current = false;
      setBusyId(null);
    }
  };

  const renderFlagChip = (code: AttendanceFlagCode, label: string, severity: 'high' | 'medium') => {
    const Icon =
      code === 'LUAR_AREA'
        ? MapPin
        : code === 'OFFLINE_QUEUE'
          ? WifiOff
          : code === 'TITIP_ABSEN_SUSPECT'
            ? Smartphone
            : code === 'TERLAMBAT' || code === 'PULANG_CEPAT'
              ? Clock
              : AlertTriangle;
    return (
      <span
        key={code}
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-extrabold border ${
          severity === 'high'
            ? darkMode
              ? 'bg-red-950/60 border-red-800 text-red-200'
              : 'bg-red-50 border-red-200 text-red-700'
            : darkMode
              ? 'bg-amber-950/60 border-amber-800 text-amber-200'
              : 'bg-amber-50 border-amber-200 text-amber-800'
        }`}
      >
        <Icon className="w-3 h-3" />
        {label}
      </span>
    );
  };

  return (
    <div className="space-y-4">
      {/* Header & KPI Strip */}
      <div className={`rounded-2xl p-5 sm:p-6 border shadow-xs space-y-4 ${cardClass}`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg sm:text-xl font-bold tracking-tight flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-amber-500" />
              Antrian Tinjauan Absensi Khusus
            </h2>
            <p className={`text-xs mt-0.5 ${muted}`}>
              Periksa absensi luar radius, indikasi titip absen (1 perangkat dipakai &ge; 2 akun), keterlambatan, pulang cepat, atau GPS rendah lalu verifikasi atau tandai.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            {isDelegatedApprover && (
              <span
                className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1 border ${
                  darkMode
                    ? 'bg-indigo-950/60 border-indigo-700 text-indigo-200'
                    : 'bg-indigo-50 border-indigo-200 text-indigo-800'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5 text-indigo-600" />
                Plh. Kepsek{activeDelegation ? ` (${activeDelegation.endDate})` : ''}
              </span>
            )}
            <span
              className={`px-3 py-1.5 rounded-xl text-xs font-extrabold tabular-nums ${
                summary.pending > 0
                  ? 'bg-amber-500 text-white'
                  : darkMode
                    ? 'bg-emerald-900/60 text-emerald-200'
                    : 'bg-emerald-100 text-emerald-800'
              }`}
            >
              {summary.pending > 0 ? `${summary.pending} Menunggu Tinjauan` : 'Semua Tertinjau'}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 text-center tabular-nums">
          <div className={`p-3 rounded-2xl border ${darkMode ? 'bg-slate-800/60 border-slate-700' : 'bg-amber-50 border-amber-100'}`}>
            <p className="text-[10px] font-bold uppercase tracking-wider text-amber-600">Menunggu</p>
            <p className="text-lg font-extrabold">{summary.pending}</p>
          </div>
          <div className={`p-3 rounded-2xl border ${darkMode ? 'bg-slate-800/60 border-slate-700' : 'bg-red-50 border-red-100'}`}>
            <p className="text-[10px] font-bold uppercase tracking-wider text-red-600">Luar Radius</p>
            <p className="text-lg font-extrabold">{summary.outsideArea}</p>
          </div>
          <div className={`p-3 rounded-2xl border ${darkMode ? 'bg-slate-800/60 border-slate-700' : 'bg-rose-50 border-rose-100'}`}>
            <p className="text-[10px] font-bold uppercase tracking-wider text-rose-600">Titip Absen</p>
            <p className="text-lg font-extrabold">{summary.deviceShared}</p>
          </div>
          <div className={`p-3 rounded-2xl border ${darkMode ? 'bg-slate-800/60 border-slate-700' : 'bg-orange-50 border-orange-100'}`}>
            <p className="text-[10px] font-bold uppercase tracking-wider text-orange-600">Terlambat</p>
            <p className="text-lg font-extrabold">{summary.late}</p>
          </div>
          <div className={`p-3 rounded-2xl border ${darkMode ? 'bg-slate-800/60 border-slate-700' : 'bg-rose-50 border-rose-100'}`}>
            <p className="text-[10px] font-bold uppercase tracking-wider text-rose-600">Pulang Cepat</p>
            <p className="text-lg font-extrabold">{summary.earlyCheckout}</p>
          </div>
          <div className={`p-3 rounded-2xl border ${darkMode ? 'bg-slate-800/60 border-slate-700' : 'bg-sky-50 border-sky-100'}`}>
            <p className="text-[10px] font-bold uppercase tracking-wider text-sky-600">Offline</p>
            <p className="text-lg font-extrabold">{summary.offlineQueued}</p>
          </div>
          <div className={`p-3 rounded-2xl border ${darkMode ? 'bg-slate-800/60 border-slate-700' : 'bg-emerald-50 border-emerald-100'}`}>
            <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-600">Terverifikasi</p>
            <p className="text-lg font-extrabold">{summary.verified}</p>
          </div>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={e => {
                setReviewError('');
                setSearch(e.target.value);
              }}
              placeholder="Cari nama, unit, tanggal, catatan..."
              className={`${inputClass} pl-9`}
            />
          </div>
          <select
            aria-label="Filter status tinjauan"
            value={stateFilter}
            onChange={e => {
              setReviewError('');
              setStateFilter(e.target.value as 'ALL' | 'MENUNGGU' | AttendanceReviewStatus);
            }}
            className={inputClass}
          >
            <option value="MENUNGGU">Menunggu Tinjauan ({summary.pending})</option>
            <option value="DITANDAI">Ditandai ({summary.flagged})</option>
            <option value="TERVERIFIKASI">Terverifikasi ({summary.verified})</option>
            <option value="ALL">Semua Catatan ({summary.total})</option>
          </select>
          <select
            aria-label="Filter jenis penanda"
            value={flagFilter}
            onChange={e => {
              setReviewError('');
              setFlagFilter(e.target.value as 'ALL' | AttendanceFlagCode);
            }}
            className={inputClass}
          >
            <option value="ALL">Semua Alasan Penanda</option>
            {(Object.keys(FLAG_LABEL_MAP) as AttendanceFlagCode[]).map(code => (
              <option key={code} value={code}>
                {FLAG_LABEL_MAP[code]}
              </option>
            ))}
          </select>
        </div>
      </div>

      {reviewError && (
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
            <span className="font-semibold">{reviewError}</span>
          </div>
          <button
            type="button"
            onClick={() => setReviewError('')}
            className="font-bold underline shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Bulk Action Bar */}
      {selectableFiltered.length > 0 && (
        <div
          className={`rounded-2xl p-3.5 border flex flex-col md:flex-row md:items-center justify-between gap-2.5 ${
            selectedIds.length > 0
              ? darkMode
                ? 'bg-emerald-950/40 border-emerald-700'
                : 'bg-emerald-50 border-emerald-300'
              : cardClass
          }`}
        >
          <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer select-none">
            <input
              type="checkbox"
              disabled={bulkBusy || busyId !== null}
              checked={allVisibleSelected}
              onChange={toggleSelectAllVisible}
              className="w-4 h-4 rounded accent-emerald-700 disabled:opacity-50"
            />
            <span>
              {selectedIds.length > 0
                ? `${selectedIds.length} catatan terpilih`
                : `Pilih semua yang terlihat (${selectableFiltered.length})`}
            </span>
          </label>
          {selectedIds.length > 0 && (
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-1 md:max-w-2xl">
              <input
                type="text"
                disabled={bulkBusy}
                maxLength={240}
                value={bulkNote}
                onChange={e => {
                  setReviewError('');
                  setBulkNote(e.target.value);
                }}
                placeholder="Catatan tinjauan massal (opsional)"
                className={`${inputClass} text-xs flex-1 disabled:opacity-50`}
              />
              <div className="flex gap-2 shrink-0">
                <button
                  type="button"
                  disabled={bulkBusy || busyId !== null}
                  onClick={() => void handleBulkReview('TERVERIFIKASI')}
                  className="flex-1 sm:flex-none px-3 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />{' '}
                  {bulkBusy ? 'Memproses...' : `Verifikasi (${selectedIds.length})`}
                </button>
                <button
                  type="button"
                  disabled={bulkBusy || busyId !== null}
                  onClick={() => void handleBulkReview('DITANDAI')}
                  className="flex-1 sm:flex-none px-3 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1"
                >
                  <Flag className="w-3.5 h-3.5" />{' '}
                  {bulkBusy ? 'Memproses...' : `Tandai (${selectedIds.length})`}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Queue List */}
      {filtered.length === 0 ? (
        <div className={`rounded-2xl p-8 border shadow-xs text-center ${cardClass}`}>
          <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-2" />
          <p className="font-bold text-sm">Tidak ada absensi yang perlu ditinjau</p>
          <p className={`text-xs mt-1 ${muted}`}>
            Semua catatan pada filter ini sudah bersih atau sudah ditinjau pimpinan.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {filtered.map(item => {
            const r = item.record;
            const draftNote = noteDrafts[r.absenId] ?? r.reviewNote ?? '';
            const isBusy = busyId === r.absenId || bulkBusy;
            const isOfflinePreview = r.absenId.startsWith('off_');
            const isPeriodLocked = isMonthLocked(r.bulan, lockedMonths);
            const isChecked = selectedIds.includes(r.absenId);
            const deviceTag = extractDeviceTag(r.device);
            return (
              <div
                key={r.absenId}
                className={`rounded-2xl p-4 border shadow-xs space-y-3 transition ${cardClass} ${
                  isChecked ? 'ring-2 ring-emerald-500/60' : ''
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    {!isOfflinePreview && !isPeriodLocked && (
                      <input
                        type="checkbox"
                        disabled={isBusy || busyId !== null}
                        aria-label={`Pilih absensi ${r.nama} ${r.tanggal}`}
                        checked={isChecked}
                        onChange={() => toggleSelectOne(r.absenId)}
                        className="mt-1 w-4 h-4 rounded accent-emerald-700 shrink-0 cursor-pointer disabled:opacity-50"
                      />
                    )}
                    {r.fotoData ? (
                      <button
                        type="button"
                        onClick={() =>
                          setZoomMedia({
                            src: r.fotoData,
                            title: `${r.nama} — ${r.jenis}`,
                            subtitle: `${r.tanggal} • ${r.waktuLokal} • Jarak ${r.jarakM}m (±${r.akurasiM}m)`
                          })
                        }
                        className="relative group w-14 h-14 rounded-xl overflow-hidden border border-slate-300 shrink-0"
                        title="Lihat foto selfie"
                      >
                        <img
                          src={r.fotoData}
                          alt={`Selfie ${r.nama}`}
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition">
                          <Eye className="w-4 h-4" />
                        </span>
                      </button>
                    ) : (
                      <div
                        className={`w-14 h-14 rounded-xl border flex items-center justify-center shrink-0 text-[10px] font-bold ${
                          darkMode ? 'bg-slate-800 border-slate-700 text-slate-400' : 'bg-slate-100 border-slate-200 text-slate-500'
                        }`}
                      >
                        No Foto
                      </div>
                    )}

                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-extrabold text-sm">{r.nama}</p>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold ${
                            r.jenis === 'MASUK'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-sky-100 text-sky-800'
                          }`}
                        >
                          {r.jenis}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold ${
                            item.reviewState === 'TERVERIFIKASI'
                              ? 'bg-emerald-600 text-white'
                              : item.reviewState === 'DITANDAI'
                                ? 'bg-red-600 text-white'
                                : 'bg-amber-500 text-white'
                          }`}
                        >
                          {item.reviewState === 'MENUNGGU' ? 'Perlu Tinjauan' : item.reviewState}
                        </span>
                      </div>
                      <p className={`text-xs tabular-nums ${muted}`}>
                        {r.unit} &bull; {r.tanggal} pukul <span className="font-mono font-bold">{r.waktuLokal}</span> &bull; Jarak {r.jarakM} m (GPS &plusmn;{r.akurasiM} m)
                        {deviceTag && (
                          <span className="ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded-md font-mono text-[10px] font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            {deviceTag}
                          </span>
                        )}
                      </p>
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {item.flags.map(f => renderFlagChip(f.code, f.label, f.severity))}
                      </div>
                    </div>
                  </div>

                  {r.ttdData && (
                    <button
                      type="button"
                      onClick={() =>
                        setZoomMedia({
                          src: r.ttdData,
                          title: `Tanda Tangan — ${r.nama}`,
                          subtitle: `${r.tanggal} • ${r.jenis} ${r.waktuLokal}`
                        })
                      }
                      className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border inline-flex items-center gap-1 shrink-0 ${
                        darkMode ? 'bg-slate-800 border-slate-700 text-slate-200' : 'bg-slate-50 border-slate-200 text-slate-700'
                      }`}
                    >
                      <Eye className="w-3.5 h-3.5" /> TTD
                    </button>
                  )}
                </div>

                {r.catatan && (
                  <p
                    className={`text-xs px-3 py-2 rounded-xl border ${
                      darkMode ? 'bg-slate-800/60 border-slate-700 text-slate-200' : 'bg-slate-50 border-slate-200 text-slate-700'
                    }`}
                  >
                    <span className="font-bold">Catatan Pegawai:</span> {r.catatan}
                  </p>
                )}

                {r.reviewedBy && (
                  <p className={`text-[11px] ${muted}`}>
                    Ditinjau oleh <span className="font-bold">{r.reviewedBy}</span>
                    {r.reviewedAt ? ` pada ${r.reviewedAt.slice(0, 16).replace('T', ' ')}` : ''}
                  </p>
                )}

                {isOfflinePreview ? (
                  <p className="text-[11px] font-semibold text-sky-600">
                    Menunggu sinkronisasi antrian offline ke database sebelum dapat ditinjau.
                  </p>
                ) : isPeriodLocked ? (
                  <p className="text-[11px] font-bold text-indigo-600 inline-flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5" />
                    Periode {r.bulan} sudah dikunci (tutup buku). Buka kunci di menu Rekap &amp; Ekspor untuk mengubah.
                  </p>
                ) : (
                  <div className="flex flex-col sm:flex-row gap-2 pt-1">
                    <input
                      type="text"
                      maxLength={240}
                      disabled={isBusy}
                      value={draftNote}
                      onChange={e => {
                        setReviewError('');
                        setNoteDrafts(prev => ({ ...prev, [r.absenId]: e.target.value }));
                      }}
                      placeholder="Catatan tinjauan pimpinan (opsional, mis. Tugas lapangan disetujui)"
                      className={`${inputClass} flex-1 text-xs disabled:opacity-50`}
                    />
                    <div className="flex gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy || busyId !== null}
                        onClick={() => handleReview(r.absenId, 'TERVERIFIKASI')}
                        className="flex-1 sm:flex-none px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />{' '}
                        {busyId === r.absenId ? 'Memproses...' : 'Verifikasi'}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy || busyId !== null}
                        onClick={() => handleReview(r.absenId, 'DITANDAI')}
                        className="flex-1 sm:flex-none px-3.5 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5"
                      >
                        <Flag className="w-3.5 h-3.5" />{' '}
                        {busyId === r.absenId ? 'Memproses...' : 'Tandai'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
