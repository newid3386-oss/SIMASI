import React from 'react';
import { CloudUpload, RefreshCw, WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/usePWAInstall';

interface OfflineIndicatorProps {
  pendingCount?: number;
  syncing?: boolean;
  onOpenManager?: () => void;
}

export default function OfflineIndicator({
  pendingCount = 0,
  syncing = false,
  onOpenManager
}: OfflineIndicatorProps) {
  const isOnline = useOnlineStatus();

  if (isOnline && pendingCount === 0 && !syncing) return null;

  return (
    <button
      type="button"
      onClick={onOpenManager}
      disabled={!onOpenManager}
      className={`fixed bottom-16 sm:bottom-6 left-3 sm:left-4 z-50 flex items-center gap-2 rounded-2xl px-3.5 py-2 text-xs font-bold text-white shadow-xl transition ${
        !isOnline ? 'bg-amber-600 hover:bg-amber-700' : syncing ? 'bg-emerald-700' : 'bg-amber-700 hover:bg-amber-800'
      }`}
    >
      {!isOnline ? (
        <>
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>
            Mode Offline{pendingCount > 0 ? ` — ${pendingCount} antrian (Kelola)` : ' — Absen disimpan lokal'}
          </span>
        </>
      ) : syncing ? (
        <>
          <RefreshCw className="w-4 h-4 shrink-0 animate-spin" />
          <span>Menyinkronkan antrian absensi...</span>
        </>
      ) : (
        <>
          <CloudUpload className="w-4 h-4 shrink-0" />
          <span>{pendingCount} absen offline • Kelola / Coba Ulang</span>
        </>
      )}
    </button>
  );
}
