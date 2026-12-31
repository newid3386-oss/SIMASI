import React from 'react';
import { AlertCircle, Eye, Pencil, Pin, PinOff, Trash2 } from 'lucide-react';
import { AnnouncementPriority } from '../../types';
import { getAnnouncementReadStats } from '../../utils/attendance';
import { AVAILABLE_HOLIDAY_PRESET_YEARS } from '../../utils/holidays';
import { AdminPanelContext } from './useAdminPanel';

export default function PengumumanLiburTab({ ctx }: { ctx: AdminPanelContext }) {
  const { pegawai, libur, pengumuman, darkMode, canManageAdmin, cardClass, inputClass, muted, handleSaveLibur, savingLibur, deletingLiburId, liburFormError, handleDeleteLibur, missingPresetHolidays, handleImportPresetHolidays, handleSaveAnn, handleUpdateAnn, handleToggleAnnPin, handleDeleteAnn, liburForm, setLiburForm, presetYear, setPresetYear, showPresetConfirm, setShowPresetConfirm, importingPreset, annForm, setAnnForm, savingAnn, annFormError, annEditError, editingAnn, setEditingAnn, confirmDeleteAnnId, setConfirmDeleteAnnId, annBusyId, expandedReadAnnId, setExpandedReadAnnId } = ctx;
  return (
<>
{ctx.subTab === 'pengumuman' && (
        <div className="space-y-6">
          <div className={`rounded-2xl p-4 sm:p-6 border shadow-xs space-y-4 ${cardClass}`}>
            <div>
              <h3 className="text-lg font-bold">Siarkan Pengumuman Sekolah</h3>
              <p className={`text-xs ${muted}`}>
                Tentukan tingkat prioritas, sematkan pengumuman penting di posisi teratas Beranda, dan pantau daftar pegawai yang sudah membacanya.
              </p>
            </div>
            <form onSubmit={handleSaveAnn} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  placeholder="Judul pengumuman"
                  value={annForm.judul}
                  onChange={e => setAnnForm({ ...annForm, judul: e.target.value })}
                  required
                  maxLength={160}
                  className={`${inputClass} sm:col-span-2`}
                />
                <select
                  aria-label="Prioritas pengumuman"
                  value={annForm.prioritas}
                  onChange={e =>
                    setAnnForm({ ...annForm, prioritas: e.target.value as AnnouncementPriority })
                  }
                  className={inputClass}
                >
                  <option value="BIASA">Prioritas: Biasa</option>
                  <option value="PENTING">Prioritas: Penting</option>
                  <option value="MENDESAK">Prioritas: Mendesak</option>
                </select>
              </div>
              <textarea
                rows={3}
                placeholder="Isi pengumuman resmi..."
                value={annForm.isi}
                onChange={e => setAnnForm({ ...annForm, isi: e.target.value })}
                required
                maxLength={1200}
                className={inputClass}
              />
              {annFormError && (
                <div
                  role="alert"
                  className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                    darkMode
                      ? 'bg-red-950/40 border-red-800 text-red-200'
                      : 'bg-red-50 border-red-300 text-red-800'
                  }`}
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <span className="font-semibold">{annFormError}</span>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={annForm.pinned}
                    disabled={savingAnn}
                    onChange={e => setAnnForm({ ...annForm, pinned: e.target.checked })}
                    className="w-4 h-4 accent-emerald-700 rounded"
                  />
                  <span>Sematkan di posisi teratas Beranda</span>
                </label>
                <button
                  type="submit"
                  disabled={savingAnn}
                  className="px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white rounded-xl text-sm font-bold"
                >
                  {savingAnn ? 'Menyiarkan...' : 'Siarkan Pengumuman'}
                </button>
              </div>
            </form>
          </div>

          <div className={`rounded-2xl p-4 sm:p-6 border shadow-xs space-y-3 ${cardClass}`}>
            <h3 className="text-lg font-bold">Riwayat &amp; Pelacakan Pembaca Pengumuman</h3>
            {pengumuman.length === 0 ? (
              <p className={`text-sm ${muted}`}>Belum ada pengumuman yang disiarkan.</p>
            ) : (
              pengumuman.map(item => {
                const isEditing = editingAnn?.pengumumanId === item.pengumumanId;
                const isConfirmDelete = confirmDeleteAnnId === item.pengumumanId;
                const isBusy = annBusyId === item.pengumumanId;
                const prio = item.prioritas || 'BIASA';
                const readStats = getAnnouncementReadStats(item, pegawai);
                const isExpandedReads = expandedReadAnnId === item.pengumumanId;

                return (
                  <div
                    key={item.pengumumanId}
                    className={`p-4 rounded-2xl border space-y-2.5 ${
                      item.pinned || prio === 'MENDESAK'
                        ? darkMode
                          ? 'bg-amber-950/25 border-amber-800'
                          : 'bg-amber-50/50 border-amber-200'
                        : darkMode
                          ? 'bg-slate-800/50 border-slate-700'
                          : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    {isEditing && editingAnn ? (
                      <form onSubmit={handleUpdateAnn} className="space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                          <input
                            type="text"
                            aria-label="Edit judul pengumuman"
                            value={editingAnn.judul}
                            onChange={e => setEditingAnn({ ...editingAnn, judul: e.target.value })}
                            required
                            maxLength={160}
                            className={`${inputClass} sm:col-span-2`}
                          />
                          <select
                            aria-label="Edit prioritas pengumuman"
                            value={editingAnn.prioritas}
                            onChange={e =>
                              setEditingAnn({
                                ...editingAnn,
                                prioritas: e.target.value as AnnouncementPriority
                              })
                            }
                            className={inputClass}
                          >
                            <option value="BIASA">Biasa</option>
                            <option value="PENTING">Penting</option>
                            <option value="MENDESAK">Mendesak</option>
                          </select>
                          <input
                            type="date"
                            aria-label="Edit tanggal pengumuman"
                            value={editingAnn.tanggal}
                            onChange={e => setEditingAnn({ ...editingAnn, tanggal: e.target.value })}
                            required
                            className={inputClass}
                          />
                        </div>
                        <textarea
                          rows={3}
                          aria-label="Edit isi pengumuman"
                          value={editingAnn.isi}
                          onChange={e => setEditingAnn({ ...editingAnn, isi: e.target.value })}
                          required
                          maxLength={1200}
                          className={inputClass}
                        />
                        {annEditError && (
                          <div
                            role="alert"
                            className={`p-2.5 rounded-xl border text-xs flex items-start gap-2 ${
                              darkMode
                                ? 'bg-red-950/40 border-red-800 text-red-200'
                                : 'bg-red-50 border-red-300 text-red-800'
                            }`}
                          >
                            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                            <span className="font-semibold">{annEditError}</span>
                          </div>
                        )}
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
                            <input
                              type="checkbox"
                              disabled={isBusy}
                              checked={editingAnn.pinned}
                              onChange={e =>
                                setEditingAnn({ ...editingAnn, pinned: e.target.checked })
                              }
                              className="w-4 h-4 accent-emerald-700 rounded"
                            />
                            <span>Sematkan di Beranda</span>
                          </label>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setEditingAnn(null)}
                              className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-slate-200 text-slate-800 hover:bg-slate-300 disabled:opacity-50"
                            >
                              Batal
                            </button>
                            <button
                              type="submit"
                              disabled={isBusy}
                              className="px-4 py-1.5 rounded-lg text-xs font-bold bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-50"
                            >
                              {isBusy ? 'Menyimpan...' : 'Simpan Perubahan'}
                            </button>
                          </div>
                        </div>
                      </form>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            {item.pinned && (
                              <span className="px-2 py-0.5 rounded-lg text-[10px] font-extrabold bg-emerald-700 text-white inline-flex items-center gap-1">
                                <Pin className="w-3 h-3" /> Disematkan
                              </span>
                            )}
                            {prio === 'MENDESAK' && (
                              <span className="px-2 py-0.5 rounded-lg text-[10px] font-extrabold bg-red-600 text-white">
                                Mendesak
                              </span>
                            )}
                            {prio === 'PENTING' && (
                              <span className="px-2 py-0.5 rounded-lg text-[10px] font-extrabold bg-amber-500 text-white">
                                Penting
                              </span>
                            )}
                            <h4 className="font-bold text-sm">{item.judul}</h4>
                          </div>
                          <span className="text-xs text-emerald-600 font-medium tabular-nums">{item.tanggal}</span>
                        </div>
                        <p className="text-xs whitespace-pre-line">{item.isi}</p>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <div className="flex flex-wrap items-center gap-2 text-[11px]">
                            <span className={muted}>Oleh: {item.pembuat}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedReadAnnId(isExpandedReads ? null : item.pengumumanId)
                              }
                              className={`px-2.5 py-1 rounded-lg font-bold inline-flex items-center gap-1 border transition ${
                                darkMode
                                  ? 'bg-slate-900 border-slate-700 text-sky-300 hover:bg-slate-800'
                                  : 'bg-sky-50 border-sky-200 text-sky-800 hover:bg-sky-100'
                              }`}
                            >
                              <Eye className="w-3 h-3" />
                              Dibaca {readStats.readNames.length}/
                              {readStats.linkedActiveCount > 0
                                ? `${readStats.linkedActiveCount} (${readStats.readPercent}%)`
                                : `${readStats.readCount} akun`}
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleToggleAnnPin(item)}
                              aria-label={`${item.pinned ? 'Lepas sematan' : 'Sematkan'} pengumuman ${item.judul}`}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition disabled:opacity-50 ${
                                item.pinned
                                  ? 'bg-amber-100 text-amber-800 hover:bg-amber-200'
                                  : darkMode
                                    ? 'bg-slate-700 text-slate-200 hover:bg-slate-600'
                                    : 'bg-slate-200 text-slate-800 hover:bg-slate-300'
                              }`}
                            >
                              {item.pinned ? (
                                <>
                                  <PinOff className="w-3 h-3" /> Lepas Sematan
                                </>
                              ) : (
                                <>
                                  <Pin className="w-3 h-3" /> Sematkan
                                </>
                              )}
                            </button>

                            {canManageAdmin && (
                              <>
                                {isConfirmDelete ? (
                                  <>
                                    <span className="text-[11px] font-bold text-red-600">Hapus?</span>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleDeleteAnn(item)}
                                      className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-red-600 hover:bg-red-700 text-white disabled:opacity-50"
                                    >
                                      {isBusy ? '...' : 'Ya, Hapus'}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => setConfirmDeleteAnnId(null)}
                                      className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-200 text-slate-800 disabled:opacity-50"
                                    >
                                      Batal
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      aria-label={`Edit pengumuman ${item.judul}`}
                                      onClick={() => {
                                        setConfirmDeleteAnnId(null);
                                        setEditingAnn({
                                          pengumumanId: item.pengumumanId,
                                          judul: item.judul,
                                          isi: item.isi,
                                          tanggal: item.tanggal,
                                          prioritas: item.prioritas || 'BIASA',
                                          pinned: Boolean(item.pinned)
                                        });
                                      }}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold text-emerald-700 bg-emerald-100 hover:bg-emerald-200 disabled:opacity-50"
                                    >
                                      <Pencil className="w-3 h-3" /> Edit
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      aria-label={`Hapus pengumuman ${item.judul}`}
                                      onClick={() => {
                                        setEditingAnn(null);
                                        setConfirmDeleteAnnId(item.pengumumanId);
                                      }}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold text-red-700 bg-red-100 hover:bg-red-200 disabled:opacity-50"
                                    >
                                      <Trash2 className="w-3 h-3" /> Hapus
                                    </button>
                                  </>
                                )}
                              </>
                            )}
                          </div>
                        </div>

                        {isExpandedReads && (
                          <div
                            className={`mt-2 p-3 rounded-xl border text-xs grid grid-cols-1 sm:grid-cols-2 gap-3 ${
                              darkMode ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-200'
                            }`}
                          >
                            <div>
                              <p className="font-bold text-emerald-600 mb-1">
                                Sudah Membaca ({readStats.readNames.length})
                              </p>
                              <p className={muted}>
                                {readStats.readNames.length > 0
                                  ? readStats.readNames.join(', ')
                                  : 'Belum ada pegawai tertaut yang menandai dibaca.'}
                              </p>
                            </div>
                            <div>
                              <p className="font-bold text-amber-600 mb-1">
                                Belum Membaca ({readStats.unreadNames.length})
                              </p>
                              <p className={muted}>
                                {readStats.unreadNames.length > 0
                                  ? readStats.unreadNames.join(', ')
                                  : readStats.linkedActiveCount > 0
                                    ? 'Semua pegawai aktif tertaut sudah membaca.'
                                    : 'Belum ada pegawai aktif yang tertaut akun.'}
                              </p>
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
{ctx.subTab === 'libur' && (
        <div className="space-y-6">
          {canManageAdmin && (
            <div className={`rounded-2xl p-4 sm:p-6 border shadow-xs space-y-4 ${cardClass}`}>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h3 className="text-lg font-bold">Tambah Hari Libur Nasional / Cuti Bersama</h3>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Pilih tahun preset libur nasional"
                    disabled={importingPreset}
                    value={presetYear}
                    onChange={e => {
                      setPresetYear(Number(e.target.value));
                      setShowPresetConfirm(false);
                    }}
                    className={`px-3 py-2 border rounded-xl text-xs font-bold disabled:opacity-50 ${
                      darkMode ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300'
                    }`}
                  >
                    {AVAILABLE_HOLIDAY_PRESET_YEARS.map(y => (
                      <option key={y} value={y}>
                        Tahun {y}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={importingPreset}
                    onClick={() => setShowPresetConfirm(v => !v)}
                    className="px-4 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white rounded-xl text-xs font-bold whitespace-nowrap"
                  >
                    Muat Preset Libur Nasional {presetYear}
                  </button>
                </div>
              </div>

              {showPresetConfirm && (
                <div
                  className={`p-4 rounded-2xl border space-y-2.5 text-xs ${
                    darkMode ? 'bg-teal-950/30 border-teal-800' : 'bg-teal-50/70 border-teal-200'
                  }`}
                >
                  <p className="font-bold text-sm">
                    {missingPresetHolidays.length > 0
                      ? `${missingPresetHolidays.length} hari libur nasional baru tahun ${presetYear} siap ditambahkan`
                      : `Seluruh preset hari libur nasional tahun ${presetYear} sudah tersedia`}
                  </p>
                  <p className={muted}>
                    Tanggal yang sudah tercatat akan dilewati otomatis. Periksa kembali tanggal libur keagamaan sesuai SKB 3 Menteri terbaru.
                  </p>
                  {missingPresetHolidays.length > 0 && (
                    <div className="max-h-36 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 p-2 bg-white/70 dark:bg-slate-900/50 space-y-1">
                      {missingPresetHolidays.map(h => (
                        <div key={h.tanggal} className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                            {h.tanggal}
                          </span>
                          <span className="flex-1 truncate">{h.keterangan}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={importingPreset}
                      onClick={() => setShowPresetConfirm(false)}
                      className="px-3.5 py-1.5 rounded-lg font-bold bg-slate-200 text-slate-800 disabled:opacity-50"
                    >
                      Batal
                    </button>
                    {missingPresetHolidays.length > 0 && (
                      <button
                        type="button"
                        disabled={importingPreset}
                        onClick={handleImportPresetHolidays}
                        className="px-4 py-1.5 rounded-lg font-bold bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-50"
                      >
                        {importingPreset
                          ? 'Menambahkan...'
                          : `Tambahkan ${missingPresetHolidays.length} Hari Libur`}
                      </button>
                    )}
                  </div>
                </div>
              )}

              <form onSubmit={handleSaveLibur} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="date"
                    value={liburForm.tanggal}
                    onChange={e => setLiburForm({ ...liburForm, tanggal: e.target.value })}
                    required
                    className={inputClass}
                  />
                  <input
                    type="text"
                    placeholder="Keterangan libur"
                    value={liburForm.keterangan}
                    onChange={e => setLiburForm({ ...liburForm, keterangan: e.target.value })}
                    required
                    maxLength={160}
                    className={inputClass}
                  />
                  <button
                    type="submit"
                    disabled={savingLibur}
                    className="px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white rounded-xl text-sm font-bold"
                  >
                    {savingLibur ? 'Menyimpan...' : 'Tambah Libur'}
                  </button>
                </div>
                {liburFormError && (
                  <div
                    role="alert"
                    className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                      darkMode
                        ? 'bg-red-950/40 border-red-800 text-red-200'
                        : 'bg-red-50 border-red-300 text-red-800'
                    }`}
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                    <span className="font-semibold">{liburFormError}</span>
                  </div>
                )}
              </form>
            </div>
          )}

          <div className={`rounded-2xl p-4 sm:p-6 border shadow-xs overflow-x-auto ${cardClass}`}>
            <h3 className="text-lg font-bold mb-3">Kalender Hari Libur Sekolah</h3>
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className={`border-b text-[11px] font-bold uppercase tracking-wider ${darkMode ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-600'}`}>
                  <th className="p-3">Tanggal</th>
                  <th className="p-3">Keterangan</th>
                  {canManageAdmin && <th className="p-3 w-24">Hapus</th>}
                </tr>
              </thead>
              <tbody>
                {libur.map(l => (
                  <tr key={l.liburId} className={`border-b ${darkMode ? 'border-slate-800' : 'border-slate-100'}`}>
                    <td className="p-3 font-mono font-bold text-emerald-600 tabular-nums">{l.tanggal}</td>
                    <td className="p-3">{l.keterangan}</td>
                    {canManageAdmin && (
                      <td className="p-3">
                        <button
                          type="button"
                          disabled={deletingLiburId === l.liburId || importingPreset}
                          aria-label={`Hapus libur ${l.keterangan}`}
                          onClick={() => handleDeleteLibur(l.liburId)}
                          className="p-1.5 text-red-500 hover:bg-red-500/10 disabled:opacity-40 rounded-lg"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
</>
  );
}
