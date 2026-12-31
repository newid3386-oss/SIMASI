import React, { useState } from 'react';
import { CloudUpload, RefreshCw, Trash2, WifiOff, X } from 'lucide-react';
import { OfflineAttendanceItem } from '../services/offlineAttendanceQueue';
import { estimateDataUrlBytes } from '../utils/mediaArchive';

interface OfflineQueueModalProps {
  open: boolean;
  onClose: () => void;
  items: OfflineAttendanceItem[];
  syncing: boolean;
  isOnline: boolean;
  darkMode: boolean;
  onSyncAll: () => void;
  onRemoveItem: (queueId: string) => void;
}

export default function OfflineQueueModal({
  open,
  onClose,
  items,
  syncing,
  isOnline,
  darkMode,
  onSyncAll,
  onRemoveItem
}: OfflineQueueModalProps) {
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4 backdrop-blur-[1px]"
      onClick={() => {
        if (!syncing) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Manajer Antrian Absensi Offline"
    >
      <div
        onClick={e => e.stopPropagation()}
        className={`w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl border shadow-2xl max-h-[85vh] flex flex-col ${
          darkMode ? 'bg-slate-900 border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        <div
          className={`px-5 py-4 border-b flex items-center justify-between gap-2 ${
            darkMode ? 'border-slate-800' : 'border-slate-200'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-600 text-white flex items-center justify-center">
              {isOnline ? <CloudUpload className="w-4 h-4" /> : <WifiOff className="w-4 h-4" />}
            </div>
            <div>
              <h2 className="font-extrabold text-sm leading-tight">Manajer Antrian Offline</h2>
              <p className={`text-[11px] ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                {isOnline ? 'Koneksi aktif' : 'Sedang offline'} • {items.length} absen menunggu dikirim
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={syncing}
            onClick={onClose}
            aria-label="Tutup manajer antrian offline"
            className={`p-2 rounded-xl transition disabled:opacity-50 ${darkMode ? 'hover:bg-slate-800' : 'hover:bg-slate-100'}`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto flex-1">
          {items.length === 0 ? (
            <p className={`text-xs text-center py-8 ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
              Tidak ada antrian absensi offline. Semua data sudah tersinkronisasi.
            </p>
          ) : (
            items.map(item => {
              const photoKb = Math.round(estimateDataUrlBytes(item.payload.fotoData) / 1024);
              const confirming = confirmRemoveId === item.queueId;
              return (
                <div
                  key={item.queueId}
                  className={`p-3.5 rounded-2xl border space-y-2 ${
                    darkMode ? 'bg-slate-800/60 border-slate-700' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold text-white ${
                            item.preview.jenis === 'MASUK' ? 'bg-emerald-700' : 'bg-sky-700'
                          }`}
                        >
                          {item.preview.jenis}
                        </span>
                        <span className="font-bold text-xs">{item.preview.tanggal}</span>
                        <span className="font-mono text-xs">{item.preview.waktuLokal}</span>
                      </div>
                      <p className={`text-[11px] mt-1 ${darkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                        {item.preview.statusLokasi === 'DALAM_AREA' ? 'Dalam area' : 'Luar area'} ({item.preview.jarakM} m) • Foto ~{photoKb} KB
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {confirming ? (
                        <>
                          <button
                            type="button"
                            disabled={syncing}
                            onClick={() => {
                              onRemoveItem(item.queueId);
                              setConfirmRemoveId(null);
                            }}
                            className="px-2.5 py-1 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white rounded-lg text-[10px] font-bold"
                          >
                            Hapus
                          </button>
                          <button
                            type="button"
                            disabled={syncing}
                            onClick={() => setConfirmRemoveId(null)}
                            className="px-2 py-1 text-[10px] font-bold text-slate-500 disabled:opacity-50"
                          >
                            Batal
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={syncing}
                          onClick={() => setConfirmRemoveId(item.queueId)}
                          aria-label="Hapus item antrian"
                          className="p-1.5 rounded-lg text-red-500 hover:bg-red-500/10 disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div
          className={`p-4 border-t flex items-center justify-end gap-2 ${
            darkMode ? 'border-slate-800' : 'border-slate-200'
          }`}
        >
          <button
            type="button"
            disabled={syncing}
            onClick={onClose}
            className={`px-4 py-2 rounded-xl text-xs font-bold border disabled:opacity-50 ${
              darkMode ? 'border-slate-700 text-slate-200 hover:bg-slate-800' : 'border-slate-300 text-slate-700 hover:bg-slate-100'
            }`}
          >
            Tutup
          </button>
          <button
            type="button"
            disabled={!isOnline || syncing || items.length === 0}
            onClick={onSyncAll}
            className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Menyinkronkan...' : 'Coba Sinkronkan Semua'}
          </button>
        </div>
      </div>
    </div>
  );
}
