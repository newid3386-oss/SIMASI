import React, { lazy, Suspense } from 'react';
import { AlertCircle, Archive, Database, Download, FileSpreadsheet, Image as ImageIcon, MapPin, Search, Trash2, Upload } from 'lucide-react';
import { DAY_KEYS, DAY_LABELS, DayKey, DEFAULT_DAILY_SCHEDULE } from '../../types';
import { formatAuditTimestamp, formatFileSizeKb } from '../../utils/attendance';
import SheetsBackupPanel from '../SheetsBackupPanel';
import ScheduleOverridesEditor from './ScheduleOverridesEditor';
import QrGateAdminCard from './QrGateAdminCard';
import { AdminPanelContext } from './useAdminPanel';

const GeofenceMap = lazy(() => import('../GeofenceMap'));

export default function SystemAdminTab({ ctx }: { ctx: AdminPanelContext }) {
  const { profile, config, branding, absensi, pengajuan, pegawai, libur, pengumuman, auditLogs, darkMode, onConfigUpdated, onQueueChanged, onTokenConnected, onToast, onRefresh, canManageAdmin, auditActionOptions, filteredAuditLogs, cardClass, inputClass, muted, handleExportAuditExcel, handleUseMyGpsForSchool, handleBackup, handleSaveConfig, savingConfig, configFormError, capturingSchoolGps, auditSearch, setAuditSearch, auditActionFilter, setAuditActionFilter, dailySchedule, setDailySchedule, scheduleOverrides, setScheduleOverrides, configForm, setConfigForm, logoDraft, setLogoDraft, stampDraft, setStampDraft, savingBranding, handleBrandingFileSelect, handleSaveBranding, archiveRetentionDays, setArchiveRetentionDays, archiveSummary, archiveExportedCutoff, setArchiveExportedCutoff, confirmArchiveDelete, setConfirmArchiveDelete, deletingArchive, handleExportArchiveJson, handleDeleteArchivedConfirm, qrGateConfig, onQrGateUpdated } = ctx;
  return (
<>
{ctx.subTab === 'audit' && (
        <div className={`rounded-2xl p-4 sm:p-6 border shadow-xs overflow-x-auto space-y-4 ${cardClass}`}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-lg font-bold">Riwayat Perubahan Sistem</h3>
              <p className={`text-xs tabular-nums ${muted}`}>
                Tercatat otomatis dan tidak dapat diubah atau dihapus. Menampilkan {filteredAuditLogs.length} dari {auditLogs.length} catatan.
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportAuditExcel}
              disabled={filteredAuditLogs.length === 0}
              className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap self-start sm:self-auto"
            >
              <FileSpreadsheet className="w-4 h-4" /> Ekspor Excel (.xlsx)
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="relative sm:col-span-2">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                aria-label="Cari catatan audit"
                value={auditSearch}
                onChange={e => setAuditSearch(e.target.value)}
                placeholder="Cari pelaku, jenis aksi, atau detail perubahan..."
                className={`${inputClass} pl-9`}
              />
            </div>
            <select
              aria-label="Filter jenis aksi audit"
              value={auditActionFilter}
              onChange={e => setAuditActionFilter(e.target.value)}
              className={inputClass}
            >
              <option value="ALL">Semua Jenis Aksi ({auditLogs.length})</option>
              {auditActionOptions.map(aksi => (
                <option key={aksi} value={aksi}>
                  {aksi}
                </option>
              ))}
            </select>
          </div>

          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className={`border-b text-[11px] font-bold uppercase tracking-wider ${darkMode ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-600'}`}>
                <th className="p-3">Waktu</th>
                <th className="p-3">Pelaku</th>
                <th className="p-3">Aksi</th>
                <th className="p-3">Detail</th>
              </tr>
            </thead>
            <tbody>
              {filteredAuditLogs.length === 0 ? (
                <tr>
                  <td colSpan={4} className={`p-5 text-center ${muted}`}>
                    {auditLogs.length === 0
                      ? 'Belum ada aktivitas tercatat.'
                      : 'Tidak ada catatan audit yang sesuai filter.'}
                  </td>
                </tr>
              ) : (
                filteredAuditLogs.map(log => (
                  <tr key={log.logId} className={`border-b font-mono tabular-nums ${darkMode ? 'border-slate-800' : 'border-slate-100'}`}>
                    <td className="p-3 whitespace-nowrap text-slate-500">
                      {formatAuditTimestamp(log.createdAt, config.timezone)}
                    </td>
                    <td className="p-3 text-emerald-600 font-bold">{log.actorNama}</td>
                    <td className="p-3 font-bold">{log.aksi}</td>
                    <td className="p-3">{log.detail}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
{ctx.subTab === 'sheets' && (
        <SheetsBackupPanel
          profile={profile}
          config={config}
          absensi={absensi}
          pengajuan={pengajuan}
          pegawai={pegawai}
          libur={libur}
          pengumuman={pengumuman}
          auditLogs={auditLogs}
          darkMode={darkMode}
          canManageAdmin={canManageAdmin}
          onConfigUpdated={onConfigUpdated}
          onQueueChanged={() => {
            onQueueChanged?.();
          }}
          onTokenConnected={onTokenConnected}
          onToast={onToast}
        />
      )}
{ctx.subTab === 'config' && (
        <div className="space-y-6 max-w-2xl">
          <div className={`rounded-2xl p-4 sm:p-6 border shadow-xs space-y-4 ${cardClass}`}>
            <h3 className="text-lg font-bold">Konfigurasi Sekolah, Jadwal & Toleransi Keterlambatan</h3>
            <form onSubmit={handleSaveConfig} className="space-y-4">
              <div>
                <label htmlFor="cfg-name" className="block text-xs font-bold uppercase mb-1">
                  Nama Sekolah
                </label>
                <input
                  id="cfg-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={configForm.schoolName}
                  onChange={e => setConfigForm({ ...configForm, schoolName: e.target.value })}
                  disabled={!canManageAdmin}
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="cfg-addr" className="block text-xs font-bold uppercase mb-1">
                  Alamat Sekolah
                </label>
                <input
                  id="cfg-addr"
                  type="text"
                  value={configForm.schoolAddress}
                  onChange={e => setConfigForm({ ...configForm, schoolAddress: e.target.value })}
                  disabled={!canManageAdmin}
                  className={inputClass}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="cfg-npsn" className="block text-xs font-bold uppercase mb-1">
                    NPSN Sekolah (Kop PDF)
                  </label>
                  <input
                    id="cfg-npsn"
                    type="text"
                    maxLength={32}
                    placeholder="Contoh: 20606811"
                    value={configForm.schoolNpsn}
                    onChange={e => setConfigForm({ ...configForm, schoolNpsn: e.target.value })}
                    disabled={!canManageAdmin}
                    className={`${inputClass} font-mono`}
                  />
                </div>
                <div>
                  <label htmlFor="cfg-city" className="block text-xs font-bold uppercase mb-1">
                    Kota / Kab. (Tgl PDF)
                  </label>
                  <input
                    id="cfg-city"
                    type="text"
                    maxLength={80}
                    placeholder="Contoh: Tangerang"
                    value={configForm.schoolCity}
                    onChange={e => setConfigForm({ ...configForm, schoolCity: e.target.value })}
                    disabled={!canManageAdmin}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="cfg-kepsek-nip" className="block text-xs font-bold uppercase mb-1">
                    NIP Kepala Sekolah (PDF)
                  </label>
                  <input
                    id="cfg-kepsek-nip"
                    type="text"
                    maxLength={40}
                    placeholder="Contoh: 196801011993031005"
                    value={configForm.kepsekNip}
                    onChange={e => setConfigForm({ ...configForm, kepsekNip: e.target.value })}
                    disabled={!canManageAdmin}
                    className={`${inputClass} font-mono`}
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="cfg-masuk" className="block text-xs font-bold uppercase mb-1">
                    Jam Masuk
                  </label>
                  <input
                    id="cfg-masuk"
                    type="time"
                    required
                    value={configForm.jamMasuk}
                    onChange={e => setConfigForm({ ...configForm, jamMasuk: e.target.value })}
                    disabled={!canManageAdmin}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="cfg-pulang" className="block text-xs font-bold uppercase mb-1">
                    Jam Pulang
                  </label>
                  <input
                    id="cfg-pulang"
                    type="time"
                    required
                    value={configForm.jamPulang}
                    onChange={e => setConfigForm({ ...configForm, jamPulang: e.target.value })}
                    disabled={!canManageAdmin}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="cfg-tol" className="block text-xs font-bold uppercase mb-1">
                    Toleransi (Menit)
                  </label>
                  <input
                    id="cfg-tol"
                    type="number"
                    required
                    min={0}
                    max={120}
                    value={configForm.toleransiMenit}
                    onChange={e => setConfigForm({ ...configForm, toleransiMenit: e.target.value })}
                    disabled={!canManageAdmin}
                    className={inputClass}
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="cfg-lat" className="block text-xs font-bold uppercase mb-1">
                    Latitude Sekolah
                  </label>
                  <input
                    id="cfg-lat"
                    type="number"
                    required
                    step="any"
                    min={-90}
                    max={90}
                    value={configForm.schoolLat}
                    onChange={e => setConfigForm({ ...configForm, schoolLat: e.target.value })}
                    disabled={!canManageAdmin}
                    className={`${inputClass} font-mono`}
                  />
                </div>
                <div>
                  <label htmlFor="cfg-lng" className="block text-xs font-bold uppercase mb-1">
                    Longitude Sekolah
                  </label>
                  <input
                    id="cfg-lng"
                    type="number"
                    required
                    step="any"
                    min={-180}
                    max={180}
                    value={configForm.schoolLng}
                    onChange={e => setConfigForm({ ...configForm, schoolLng: e.target.value })}
                    disabled={!canManageAdmin}
                    className={`${inputClass} font-mono`}
                  />
                </div>
              </div>

              <div
                className={`rounded-2xl p-4 border space-y-3 ${
                  darkMode ? 'bg-slate-800/40 border-slate-700' : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold uppercase flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-emerald-600" /> Peta Lokasi & Pratinjau Radius Geofence
                    </h4>
                    <p className={`text-[11px] ${muted}`}>
                      Klik di peta atau geser pin sekolah untuk mengisi Latitude & Longitude secara presisi.
                    </p>
                  </div>
                  {canManageAdmin && (
                    <button
                      type="button"
                      disabled={capturingSchoolGps}
                      onClick={handleUseMyGpsForSchool}
                      className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white rounded-xl text-[11px] font-bold inline-flex items-center gap-1"
                    >
                      <MapPin className="w-3 h-3" />
                      {capturingSchoolGps ? 'Membaca GPS...' : 'Gunakan GPS Saya'}
                    </button>
                  )}
                </div>
                <Suspense fallback={<div className="w-full h-64 rounded-2xl bg-slate-100 dark:bg-slate-800/50 animate-pulse" />}>
                  <GeofenceMap
                    schoolLat={Number(configForm.schoolLat) || config.schoolLat}
                    schoolLng={Number(configForm.schoolLng) || config.schoolLng}
                    schoolRadius={Number(configForm.schoolRadiusM) || config.schoolRadiusM}
                    schoolLabel={configForm.schoolName || config.schoolName}
                    interactivePicker={canManageAdmin}
                    onPickSchoolLocation={(lat, lng) => {
                      setConfigForm(prev => ({
                        ...prev,
                        schoolLat: String(lat),
                        schoolLng: String(lng)
                      }));
                    }}
                  />
                </Suspense>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="cfg-radius" className="block text-xs font-bold uppercase mb-1">
                    Radius Geofence (m)
                  </label>
                  <input
                    id="cfg-radius"
                    type="number"
                    required
                    min={10}
                    max={10000}
                    value={configForm.schoolRadiusM}
                    onChange={e => setConfigForm({ ...configForm, schoolRadiusM: e.target.value })}
                    disabled={!canManageAdmin}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="cfg-acc" className="block text-xs font-bold uppercase mb-1">
                    Maks. Akurasi GPS (m)
                  </label>
                  <input
                    id="cfg-acc"
                    type="number"
                    required
                    min={10}
                    max={2000}
                    value={configForm.maxGpsAccuracyM}
                    onChange={e => setConfigForm({ ...configForm, maxGpsAccuracyM: e.target.value })}
                    disabled={!canManageAdmin}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="cfg-cuti" className="block text-xs font-bold uppercase mb-1">
                    Kuota Cuti Tahunan
                  </label>
                  <input
                    id="cfg-cuti"
                    type="number"
                    required
                    min={0}
                    max={60}
                    value={configForm.kuotaCutiTahunan}
                    onChange={e => setConfigForm({ ...configForm, kuotaCutiTahunan: e.target.value })}
                    disabled={!canManageAdmin}
                    className={inputClass}
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={configForm.allowOutsideGeofence}
                  disabled={!canManageAdmin}
                  onChange={e =>
                    setConfigForm({ ...configForm, allowOutsideGeofence: e.target.checked })
                  }
                />
                Izinkan absen di luar radius geofence (untuk kondisi tugas luar)
              </label>
              <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={configForm.requireLiveCameraOnly}
                  disabled={!canManageAdmin}
                  onChange={e =>
                    setConfigForm({ ...configForm, requireLiveCameraOnly: e.target.checked })
                  }
                />
                Wajib selfie kamera langsung (anti-fraud — sembunyikan unggah foto galeri)
              </label>

              {/* Per-day Work Schedule Table */}
              <div
                className={`rounded-2xl p-4 border space-y-3 ${
                  darkMode ? 'bg-slate-800/40 border-slate-700' : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold">Jadwal Kerja Harian (Senin – Minggu)</h4>
                    <p className={`text-[11px] ${muted}`}>
                      Atur jam masuk, pulang, dan toleransi berbeda per hari (misalnya Jumat lebih pendek).
                    </p>
                  </div>
                  {canManageAdmin && (
                    <button
                      type="button"
                      onClick={() => setDailySchedule({ ...DEFAULT_DAILY_SCHEDULE })}
                      className="px-3 py-1.5 bg-emerald-700/10 hover:bg-emerald-700/20 text-emerald-700 dark:text-emerald-300 rounded-xl text-[11px] font-bold"
                    >
                      Terapkan Jumat Pendek (07:00–11:30)
                    </button>
                  )}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className={`border-b text-left text-[11px] font-bold uppercase tracking-wider ${darkMode ? 'border-slate-700 text-slate-400' : 'border-slate-200 text-slate-500'}`}>
                        <th className="py-2 pr-2">Hari</th>
                        <th className="py-2 px-2">Aktif</th>
                        <th className="py-2 px-2">Masuk</th>
                        <th className="py-2 px-2">Pulang</th>
                        <th className="py-2 pl-2">Toleransi (mnt)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {DAY_KEYS.map((dayKey: DayKey) => {
                        const row = dailySchedule[dayKey];
                        const updateDay = (patch: Partial<typeof row>) =>
                          setDailySchedule(prev => ({
                            ...prev,
                            [dayKey]: { ...prev[dayKey], ...patch }
                          }));
                        return (
                          <tr
                            key={dayKey}
                            className={`border-b ${darkMode ? 'border-slate-700/60' : 'border-slate-200/70'}`}
                          >
                            <td className="py-2 pr-2 font-bold whitespace-nowrap">
                              {DAY_LABELS[dayKey]}
                            </td>
                            <td className="py-2 px-2">
                              <input
                                type="checkbox"
                                aria-label={`Aktifkan hari ${DAY_LABELS[dayKey]}`}
                                checked={row.aktif}
                                disabled={!canManageAdmin}
                                onChange={e => updateDay({ aktif: e.target.checked })}
                              />
                            </td>
                            <td className="py-2 px-2">
                              <input
                                type="time"
                                aria-label={`Jam masuk ${DAY_LABELS[dayKey]}`}
                                value={row.jamMasuk}
                                disabled={!canManageAdmin || !row.aktif}
                                onChange={e => updateDay({ jamMasuk: e.target.value })}
                                className={`px-2 py-1 border rounded-lg text-xs ${
                                  darkMode
                                    ? 'bg-slate-900 border-slate-700 text-white disabled:opacity-40'
                                    : 'bg-white border-slate-300 disabled:opacity-40'
                                }`}
                              />
                            </td>
                            <td className="py-2 px-2">
                              <input
                                type="time"
                                aria-label={`Jam pulang ${DAY_LABELS[dayKey]}`}
                                value={row.jamPulang}
                                disabled={!canManageAdmin || !row.aktif}
                                onChange={e => updateDay({ jamPulang: e.target.value })}
                                className={`px-2 py-1 border rounded-lg text-xs ${
                                  darkMode
                                    ? 'bg-slate-900 border-slate-700 text-white disabled:opacity-40'
                                    : 'bg-white border-slate-300 disabled:opacity-40'
                                }`}
                              />
                            </td>
                            <td className="py-2 pl-2">
                              <input
                                type="number"
                                min={0}
                                max={120}
                                aria-label={`Toleransi ${DAY_LABELS[dayKey]}`}
                                value={row.toleransiMenit}
                                disabled={!canManageAdmin || !row.aktif}
                                onChange={e =>
                                  updateDay({ toleransiMenit: Number(e.target.value) || 0 })
                                }
                                className={`w-16 px-2 py-1 border rounded-lg text-xs ${
                                  darkMode
                                    ? 'bg-slate-900 border-slate-700 text-white disabled:opacity-40'
                                    : 'bg-white border-slate-300 disabled:opacity-40'
                                }`}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <ScheduleOverridesEditor
                overrides={scheduleOverrides}
                canManage={canManageAdmin}
                darkMode={darkMode}
                inputClass={inputClass}
                muted={muted}
                onChange={setScheduleOverrides}
                onToast={onToast}
              />

              {configFormError && (
                <div
                  role="alert"
                  className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                    darkMode
                      ? 'bg-red-950/40 border-red-800 text-red-200'
                      : 'bg-red-50 border-red-300 text-red-800'
                  }`}
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <span className="font-semibold">{configFormError}</span>
                </div>
              )}

              {canManageAdmin && (
                <button
                  type="submit"
                  disabled={savingConfig}
                  className="px-6 py-2.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white rounded-xl text-sm font-bold"
                >
                  {savingConfig ? 'Menyimpan...' : 'Simpan Konfigurasi'}
                </button>
              )}
            </form>
          </div>

          <div className={`rounded-2xl p-4 sm:p-6 border shadow-xs space-y-4 ${cardClass}`}>
            <div>
              <h3 className="text-lg font-bold flex items-center gap-2">
                <ImageIcon className="w-5 h-5 text-emerald-600" /> Logo Sekolah &amp; Stempel Resmi (PDF)
              </h3>
              <p className={`text-xs ${muted}`}>
                Otomatis ditampilkan pada kop surat dan area tanda tangan Kepala Sekolah di seluruh laporan PDF. Gambar dikompresi otomatis agar tetap ringan.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div
                className={`rounded-2xl p-4 border space-y-3 ${
                  darkMode ? 'bg-slate-800/40 border-slate-700' : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase">Logo Sekolah</span>
                  {canManageAdmin && logoDraft && (
                    <button
                      type="button"
                      disabled={savingBranding}
                      onClick={() => setLogoDraft('')}
                      className="text-xs font-bold text-red-500 hover:underline disabled:opacity-50"
                    >
                      Hapus
                    </button>
                  )}
                </div>
                <div className="h-24 rounded-xl border border-dashed border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 flex items-center justify-center overflow-hidden p-2">
                  {logoDraft ? (
                    <img src={logoDraft} alt="Pratinjau logo sekolah" className="max-h-20 object-contain" />
                  ) : (
                    <span className={`text-xs ${muted}`}>Belum ada logo</span>
                  )}
                </div>
                {canManageAdmin && (
                  <label className={`w-full py-2 px-3 rounded-xl border border-emerald-600/40 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition ${savingBranding ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer hover:bg-emerald-100 dark:hover:bg-emerald-900/40'}`}>
                    <Upload className="w-3.5 h-3.5" /> Pilih Logo (PNG/JPG)
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      disabled={savingBranding}
                      className="hidden"
                      onChange={e => {
                        const file = e.currentTarget.files?.[0] || null;
                        e.currentTarget.value = '';
                        void handleBrandingFileSelect('logo', file);
                      }}
                    />
                  </label>
                )}
              </div>

              <div
                className={`rounded-2xl p-4 border space-y-3 ${
                  darkMode ? 'bg-slate-800/40 border-slate-700' : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase">Stempel Resmi</span>
                  {canManageAdmin && stampDraft && (
                    <button
                      type="button"
                      disabled={savingBranding}
                      onClick={() => setStampDraft('')}
                      className="text-xs font-bold text-red-500 hover:underline disabled:opacity-50"
                    >
                      Hapus
                    </button>
                  )}
                </div>
                <div className="h-24 rounded-xl border border-dashed border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 flex items-center justify-center overflow-hidden p-2">
                  {stampDraft ? (
                    <img src={stampDraft} alt="Pratinjau stempel resmi" className="max-h-20 object-contain" />
                  ) : (
                    <span className={`text-xs ${muted}`}>Belum ada stempel</span>
                  )}
                </div>
                {canManageAdmin && (
                  <label className={`w-full py-2 px-3 rounded-xl border border-emerald-600/40 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition ${savingBranding ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer hover:bg-emerald-100 dark:hover:bg-emerald-900/40'}`}>
                    <Upload className="w-3.5 h-3.5" /> Pilih Stempel (PNG transparan)
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      disabled={savingBranding}
                      className="hidden"
                      onChange={e => {
                        const file = e.currentTarget.files?.[0] || null;
                        e.currentTarget.value = '';
                        void handleBrandingFileSelect('stamp', file);
                      }}
                    />
                  </label>
                )}
              </div>
            </div>
            {canManageAdmin && (
              <button
                type="button"
                disabled={savingBranding}
                onClick={() => void handleSaveBranding()}
                className="px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white rounded-xl text-sm font-bold"
              >
                {savingBranding ? 'Menyimpan...' : 'Simpan Logo & Stempel'}
              </button>
            )}
          </div>

          <div className={`rounded-2xl p-4 sm:p-6 border shadow-xs space-y-4 ${cardClass}`}>
            <div>
              <h3 className="text-lg font-bold flex items-center gap-2">
                <Archive className="w-5 h-5 text-emerald-600" /> Optimasi Foto &amp; Arsip Data Lama
              </h3>
              <p className={`text-xs ${muted}`}>
                Foto absensi baru otomatis dikompresi (target maksimal 55 KB) agar hemat ruang simpan. Unduh arsip JSON terlebih dahulu sebelum membersihkan data lama dari database.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className={`p-3 rounded-2xl border ${darkMode ? 'bg-slate-800/40 border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
                <p className={`text-[11px] uppercase tracking-wider font-bold ${muted}`}>Estimasi Media</p>
                <p className="text-lg font-extrabold mt-0.5 tabular-nums">{formatFileSizeKb(archiveSummary.estimatedTotalMediaBytes)}</p>
                <p className={`tabular-nums ${muted}`}>{archiveSummary.totalLoaded} catatan termuat</p>
              </div>
              <div className={`p-3 rounded-2xl border ${darkMode ? 'bg-slate-800/40 border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
                <p className={`text-[11px] uppercase tracking-wider font-bold ${muted}`}>Rata-rata Selfie</p>
                <p className="text-lg font-extrabold mt-0.5 tabular-nums">
                  {archiveSummary.avgSelfieBytes > 0 ? formatFileSizeKb(archiveSummary.avgSelfieBytes) : '-'}
                </p>
                <p className={muted}>Target baru &le; 55 KB</p>
              </div>
              <div className={`p-3 rounded-2xl border ${darkMode ? 'bg-amber-950/30 border-amber-800' : 'bg-amber-50 border-amber-200'}`}>
                <p className="text-[11px] uppercase tracking-wider font-bold text-amber-700 dark:text-amber-300">Siap Diarsipkan</p>
                <p className="text-lg font-extrabold mt-0.5 tabular-nums">{archiveSummary.oldRecordCount} data</p>
                <p className={`tabular-nums ${muted}`}>Sebelum {archiveSummary.cutoffDate}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                aria-label="Batas usia data arsip"
                disabled={deletingArchive}
                value={archiveRetentionDays}
                onChange={e => {
                  setArchiveRetentionDays(Number(e.target.value));
                  setConfirmArchiveDelete(false);
                  setArchiveExportedCutoff('');
                }}
                className={`px-3 py-2 border rounded-xl text-xs font-bold disabled:opacity-50 ${
                  darkMode ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300'
                }`}
              >
                <option value={90}>Lebih lama dari 90 hari</option>
                <option value={180}>Lebih lama dari 180 hari</option>
                <option value={365}>Lebih lama dari 1 tahun</option>
              </select>
              <button
                type="button"
                onClick={handleExportArchiveJson}
                disabled={deletingArchive || archiveSummary.oldRecordCount === 0}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> Unduh Arsip JSON
              </button>
              {canManageAdmin && archiveSummary.oldRecordCount > 0 && archiveExportedCutoff === archiveSummary.cutoffDate && !confirmArchiveDelete && (
                <button
                  type="button"
                  disabled={deletingArchive}
                  onClick={() => setConfirmArchiveDelete(true)}
                  className="px-4 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Bersihkan Data Terarsip
                </button>
              )}
            </div>
            {confirmArchiveDelete && (
              <div className="p-3.5 rounded-2xl border border-red-300 bg-red-50 dark:bg-red-950/40 dark:border-red-800 text-xs flex flex-wrap items-center justify-between gap-3">
                <p className="font-semibold text-red-900 dark:text-red-100">
                  Hapus permanen {archiveSummary.oldRecordCount} data absensi sebelum {archiveSummary.cutoffDate}? Pastikan file arsip JSON sudah tersimpan aman.
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={deletingArchive}
                    onClick={() => void handleDeleteArchivedConfirm()}
                    className="px-3.5 py-1.5 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white rounded-lg font-bold"
                  >
                    {deletingArchive ? 'Menghapus...' : 'Ya, Hapus Permanen'}
                  </button>
                  <button
                    type="button"
                    disabled={deletingArchive}
                    onClick={() => setConfirmArchiveDelete(false)}
                    className="px-3.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg font-bold"
                  >
                    Batal
                  </button>
                </div>
              </div>
            )}
          </div>

          <QrGateAdminCard
            profile={profile}
            config={config}
            qrGateConfig={qrGateConfig}
            onQrGateUpdated={onQrGateUpdated}
            canManageAdmin={canManageAdmin}
            darkMode={darkMode}
            cardClass={cardClass}
            inputClass={inputClass}
            muted={muted}
            schoolLogoData={branding.schoolLogoData}
            onToast={onToast}
            onRefresh={onRefresh}
          />

          <div className={`rounded-2xl p-4 sm:p-6 border shadow-xs space-y-3 ${cardClass}`}>
            <h3 className="text-lg font-bold flex items-center gap-2">
              <Database className="w-5 h-5 text-emerald-600" /> Cadangan Data Lengkap (JSON)
            </h3>
            <p className={`text-xs ${muted}`}>
              Unduh seluruh salinan data sekolah (pengaturan, pegawai, kehadiran, pengajuan, libur, pengumuman, dan riwayat sistem).
            </p>
            <button
              type="button"
              onClick={handleBackup}
              className="px-5 py-2.5 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-sm font-bold inline-flex items-center gap-2"
            >
              <Download className="w-4 h-4" /> Unduh Cadangan JSON
            </button>
          </div>
        </div>
)}
</>
  );
}
