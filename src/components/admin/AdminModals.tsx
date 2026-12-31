import React from 'react';
import { AlertCircle, X } from 'lucide-react';
import { AdminPanelContext } from './useAdminPanel';

export default function AdminModals({ ctx }: { ctx: AdminPanelContext }) {
  const { darkMode, todayInfo, cardClass, inputClass, muted, handleQuickCorrectSubmit, quickCorrectTarget, setQuickCorrectTarget, quickCorrectWaktu, setQuickCorrectWaktu, quickCorrectAlasan, setQuickCorrectAlasan, quickCorrectSaving, quickCorrectError, zoomMedia, setZoomMedia } = ctx;
  return (
<>
      {/* Attendance Evidence Zoom Modal */}
      {zoomMedia && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={zoomMedia.title}
          onClick={() => setZoomMedia(null)}
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={e => e.stopPropagation()}
            className={`max-w-2xl w-full rounded-2xl border shadow-2xl overflow-hidden ${cardClass}`}
          >
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-0">
                <h4 className="font-bold text-sm truncate">{zoomMedia.title}</h4>
                {zoomMedia.subtitle && (
                  <p className={`text-xs truncate tabular-nums ${muted}`}>{zoomMedia.subtitle}</p>
                )}
              </div>
              <button
                type="button"
                aria-label="Tutup pratinjau"
                onClick={() => setZoomMedia(null)}
                className="p-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 bg-slate-100 dark:bg-slate-950 flex items-center justify-center max-h-[75vh]">
              <img
                src={zoomMedia.src}
                alt={zoomMedia.title}
                className="max-h-[68vh] w-auto object-contain rounded-xl bg-white"
              />
            </div>
          </div>
        </div>
      )}

      {/* Quick Attendance Correction Modal from Daily Monitoring */}
      {quickCorrectTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Koreksi ${quickCorrectTarget.jenis === 'PULANG' ? 'Pulang' : 'Hadir'} Cepat ${quickCorrectTarget.nama}`}
          onClick={() => !quickCorrectSaving && setQuickCorrectTarget(null)}
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            onClick={e => e.stopPropagation()}
            onSubmit={handleQuickCorrectSubmit}
            className={`max-w-md w-full rounded-2xl border shadow-2xl p-6 space-y-4 ${cardClass}`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="font-bold text-base tabular-nums">
                  Koreksi {quickCorrectTarget.jenis === 'PULANG' ? 'Pulang' : 'Hadir'} Cepat ({todayInfo.tanggal})
                </h4>
                <p className={`text-xs ${muted}`}>
                  {quickCorrectTarget.nama} • {quickCorrectTarget.unit}
                  {quickCorrectTarget.jabatan ? ` (${quickCorrectTarget.jabatan})` : ''}
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup form koreksi cepat"
                disabled={quickCorrectSaving}
                onClick={() => setQuickCorrectTarget(null)}
                className="p-1.5 rounded-xl bg-slate-200 hover:bg-slate-300 disabled:opacity-50 text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label htmlFor="quick-correct-time" className="block text-xs font-bold uppercase mb-1">
                  Jam {quickCorrectTarget.jenis === 'PULANG' ? 'Pulang' : 'Masuk'} Tercatat (WIB)
                </label>
                <input
                  id="quick-correct-time"
                  type="time"
                  required
                  value={quickCorrectWaktu}
                  onChange={e => setQuickCorrectWaktu(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="quick-correct-reason" className="block text-xs font-bold uppercase mb-1">
                  Alasan / Keterangan Koreksi
                </label>
                <input
                  id="quick-correct-reason"
                  type="text"
                  required
                  minLength={5}
                  maxLength={250}
                  value={quickCorrectAlasan}
                  onChange={e => setQuickCorrectAlasan(e.target.value)}
                  placeholder={
                    quickCorrectTarget.jenis === 'PULANG'
                      ? 'Contoh: Lupa absen pulang / kegiatan selesai di luar'
                      : 'Contoh: Kendala sinyal HP / piket pagi di halaman'
                  }
                  className={inputClass}
                />
              </div>
            </div>

            {quickCorrectError && (
              <div
                role="alert"
                className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                  darkMode
                    ? 'bg-red-950/40 border-red-800 text-red-200'
                    : 'bg-red-50 border-red-300 text-red-800'
                }`}
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                <span className="font-semibold">{quickCorrectError}</span>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={quickCorrectSaving}
                onClick={() => setQuickCorrectTarget(null)}
                className={`px-4 py-2 rounded-xl text-xs font-bold border disabled:opacity-50 ${
                  darkMode ? 'border-slate-700 text-slate-200' : 'border-slate-300 text-slate-700'
                }`}
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={quickCorrectSaving}
                className={`px-4 py-2 disabled:opacity-60 text-white rounded-xl text-xs font-bold ${
                  quickCorrectTarget.jenis === 'PULANG'
                    ? 'bg-indigo-600 hover:bg-indigo-700'
                    : 'bg-amber-600 hover:bg-amber-700'
                }`}
              >
                {quickCorrectSaving
                  ? 'Menyimpan...'
                  : `Simpan Koreksi ${quickCorrectTarget.jenis === 'PULANG' ? 'Pulang' : 'Hadir'}`}
              </button>
            </div>
          </form>
        </div>
      )}
</>
  );
}
