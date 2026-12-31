import React from 'react';
import {
  Bell,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  Megaphone,
  ShieldAlert,
  X,
  XCircle
} from 'lucide-react';
import { KoreksiAbsen, Pengajuan, Pengumuman } from '../types';

export interface NotificationCenterProps {
  open: boolean;
  onClose: () => void;
  darkMode: boolean;
  isManagement: boolean;
  userId: string;
  unseenLeaveDecisions: Pengajuan[];
  unseenCorrectionDecisions: KoreksiAbsen[];
  unreadAnnouncements: Pengumuman[];
  checkoutReminder: { show: boolean; jamPulang: string; pastMinutes: number };
  checkInReminder?: { show: boolean; title: string; body: string };
  browserReminderEnabled?: boolean;
  onToggleBrowserReminder?: () => void;
  pendingApprovalCount: number;
  flaggedPendingCount: number;
  onMarkAllDecisionsRead: () => void;
  onMarkAnnouncementRead: (pengumumanId: string) => void;
  onNavigateAbsen: () => void;
  onNavigateRequests: () => void;
  onNavigateAdmin: (subTab: 'approval' | 'review') => void;
}

export default function NotificationCenter({
  open,
  onClose,
  darkMode,
  isManagement,
  unseenLeaveDecisions,
  unseenCorrectionDecisions,
  unreadAnnouncements,
  checkoutReminder,
  checkInReminder,
  browserReminderEnabled = false,
  onToggleBrowserReminder,
  pendingApprovalCount,
  flaggedPendingCount,
  onMarkAllDecisionsRead,
  onMarkAnnouncementRead,
  onNavigateAbsen,
  onNavigateRequests,
  onNavigateAdmin
}: NotificationCenterProps) {
  if (!open) return null;

  const hasDecisions = unseenLeaveDecisions.length > 0 || unseenCorrectionDecisions.length > 0;
  const hasAdminItems = isManagement && (pendingApprovalCount > 0 || flaggedPendingCount > 0);
  const totalCount =
    unseenLeaveDecisions.length +
    unseenCorrectionDecisions.length +
    unreadAnnouncements.length +
    (checkInReminder?.show ? 1 : 0) +
    (checkoutReminder.show ? 1 : 0) +
    (isManagement ? (pendingApprovalCount > 0 ? 1 : 0) + (flaggedPendingCount > 0 ? 1 : 0) : 0);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Pusat Notifikasi"
    >
      <div
        onClick={e => e.stopPropagation()}
        className={`w-full max-w-md h-full shadow-2xl border-l flex flex-col ${
          darkMode
            ? 'bg-slate-900 border-slate-800 text-slate-100'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        <div
          className={`px-5 py-4 border-b flex items-center justify-between ${
            darkMode ? 'border-slate-800' : 'border-slate-200'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center">
              <Bell className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-extrabold text-sm leading-tight">Pusat Notifikasi</h2>
              <p className={`text-[11px] ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                {totalCount > 0 ? `${totalCount} pembaruan aktif` : 'Semua pemberitahuan sudah dibaca'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pusat notifikasi"
            className={`p-2 rounded-xl transition ${
              darkMode ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-slate-100 text-slate-600'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {onToggleBrowserReminder && (
            <div
              className={`p-3 rounded-2xl border flex items-center justify-between gap-3 ${
                darkMode ? 'bg-slate-800/60 border-slate-700' : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div className="min-w-0">
                <p className="text-xs font-extrabold">Pengingat Browser (Masuk &amp; Pulang)</p>
                <p className={`text-[11px] ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                  Notifikasi lembut otomatis saat mendekati jam masuk atau pulang.
                </p>
              </div>
              <button
                type="button"
                onClick={onToggleBrowserReminder}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-bold shrink-0 transition ${
                  browserReminderEnabled
                    ? 'bg-emerald-700 text-white'
                    : darkMode
                      ? 'bg-slate-700 text-slate-200'
                      : 'bg-white border border-slate-300 text-slate-700'
                }`}
              >
                {browserReminderEnabled ? 'Aktif' : 'Aktifkan'}
              </button>
            </div>
          )}

          {totalCount === 0 && (
            <div className="py-12 text-center space-y-2">
              <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
              <p className="font-bold text-sm">Tidak ada notifikasi baru</p>
              <p className={`text-xs ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                Keputusan izin, pengumuman baru, dan pengingat absensi akan tampil di sini.
              </p>
            </div>
          )}

          {/* Check-in Reminder */}
          {checkInReminder?.show && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onNavigateAbsen();
              }}
              className={`w-full text-left p-3.5 rounded-2xl border transition flex items-start gap-3 ${
                darkMode
                  ? 'bg-emerald-950/40 border-emerald-800 hover:bg-emerald-950/60'
                  : 'bg-emerald-50 border-emerald-200 hover:bg-emerald-100/70'
              }`}
            >
              <Clock className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="font-extrabold text-xs">{checkInReminder.title}</p>
                <p className={`text-xs mt-0.5 ${darkMode ? 'text-emerald-200' : 'text-emerald-900'}`}>
                  {checkInReminder.body}
                </p>
              </div>
            </button>
          )}

          {/* Checkout Reminder */}
          {checkoutReminder.show && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onNavigateAbsen();
              }}
              className={`w-full text-left p-3.5 rounded-2xl border transition flex items-start gap-3 ${
                darkMode
                  ? 'bg-amber-950/40 border-amber-800 hover:bg-amber-950/60'
                  : 'bg-amber-50 border-amber-200 hover:bg-amber-100/70'
              }`}
            >
              <Clock className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="font-extrabold text-xs">Pengingat Absen Pulang</p>
                <p className={`text-xs mt-0.5 ${darkMode ? 'text-amber-200' : 'text-amber-900'}`}>
                  Sudah melewati jam pulang ({checkoutReminder.jamPulang} WIB). Ketuk untuk mencatat absen pulang.
                </p>
              </div>
            </button>
          )}

          {/* Management Action Queue */}
          {hasAdminItems && (
            <div className="space-y-2">
              <p className={`text-[10px] font-extrabold uppercase tracking-wider px-1 ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                Tindak Lanjut Pimpinan
              </p>
              {flaggedPendingCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigateAdmin('review');
                  }}
                  className={`w-full text-left p-3.5 rounded-2xl border transition flex items-start gap-3 ${
                    darkMode
                      ? 'bg-rose-950/40 border-rose-800 hover:bg-rose-950/60'
                      : 'bg-rose-50 border-rose-200 hover:bg-rose-100/70'
                  }`}
                >
                  <ShieldAlert className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />
                  <div className="flex-1 min-w-0">
                    <p className="font-extrabold text-xs">
                      {flaggedPendingCount} Absensi Perlu Tinjauan
                    </p>
                    <p className={`text-xs mt-0.5 ${darkMode ? 'text-rose-200' : 'text-rose-800'}`}>
                      Terdapat check-in luar radius, terlambat, pulang cepat, atau antrian offline yang belum ditinjau.
                    </p>
                  </div>
                </button>
              )}
              {pendingApprovalCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigateAdmin('approval');
                  }}
                  className={`w-full text-left p-3.5 rounded-2xl border transition flex items-start gap-3 ${
                    darkMode
                      ? 'bg-sky-950/40 border-sky-800 hover:bg-sky-950/60'
                      : 'bg-sky-50 border-sky-200 hover:bg-sky-100/70'
                  }`}
                >
                  <FileText className="w-5 h-5 text-sky-500 shrink-0 mt-0.5" />
                  <div className="flex-1 min-w-0">
                    <p className="font-extrabold text-xs">
                      {pendingApprovalCount} Pengajuan Menunggu Persetujuan
                    </p>
                    <p className={`text-xs mt-0.5 ${darkMode ? 'text-sky-200' : 'text-sky-800'}`}>
                      Buka antrian persetujuan izin, sakit, cuti, atau koreksi absensi.
                    </p>
                  </div>
                </button>
              )}
            </div>
          )}

          {/* Unseen Decisions */}
          {hasDecisions && (
            <div className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <p className={`text-[10px] font-extrabold uppercase tracking-wider ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                  Keputusan Terbaru
                </p>
                <button
                  type="button"
                  onClick={onMarkAllDecisionsRead}
                  className="text-[11px] font-bold text-emerald-600 hover:underline inline-flex items-center gap-1"
                >
                  <Check className="w-3 h-3" /> Tandai dibaca
                </button>
              </div>
              {unseenLeaveDecisions.map(req => (
                <button
                  key={req.pengajuanId}
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigateRequests();
                  }}
                  className={`w-full text-left p-3 rounded-2xl border flex items-start gap-3 transition ${
                    darkMode
                      ? 'bg-slate-800/70 border-slate-700 hover:bg-slate-800'
                      : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {req.status === 'DISETUJUI' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <p className="font-bold text-xs">
                      Pengajuan {req.jenis} {req.status}
                    </p>
                    <p className={`text-[11px] mt-0.5 ${darkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                      {req.tanggalMulai} s.d. {req.tanggalSelesai}
                      {req.catatanAdmin ? ` • ${req.catatanAdmin}` : ''}
                    </p>
                  </div>
                </button>
              ))}
              {unseenCorrectionDecisions.map(cor => (
                <button
                  key={cor.koreksiId}
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigateRequests();
                  }}
                  className={`w-full text-left p-3 rounded-2xl border flex items-start gap-3 transition ${
                    darkMode
                      ? 'bg-slate-800/70 border-slate-700 hover:bg-slate-800'
                      : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {cor.status === 'DISETUJUI' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <p className="font-bold text-xs">
                      Koreksi {cor.jenis} {cor.status}
                    </p>
                    <p className={`text-[11px] mt-0.5 ${darkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                      {cor.tanggal} {cor.waktuLokal}
                      {cor.catatanAdmin ? ` • ${cor.catatanAdmin}` : ''}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* Unread Announcements */}
          {unreadAnnouncements.length > 0 && (
            <div className="space-y-2">
              <p className={`text-[10px] font-extrabold uppercase tracking-wider px-1 ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                Pengumuman Belum Dibaca ({unreadAnnouncements.length})
              </p>
              {unreadAnnouncements.map(ann => (
                <div
                  key={ann.pengumumanId}
                  className={`p-3 rounded-2xl border space-y-1.5 ${
                    darkMode
                      ? 'bg-slate-800/70 border-slate-700'
                      : 'bg-emerald-50/60 border-emerald-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-bold text-xs flex items-center gap-1.5">
                      <Megaphone className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      {ann.judul}
                    </p>
                    <button
                      type="button"
                      onClick={() => onMarkAnnouncementRead(ann.pengumumanId)}
                      className="text-[10px] font-extrabold text-emerald-600 hover:underline shrink-0"
                    >
                      Sudah Baca
                    </button>
                  </div>
                  <p className={`text-[11px] line-clamp-2 ${darkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                    {ann.isi}
                  </p>
                  <p className={`text-[10px] ${darkMode ? 'text-slate-500' : 'text-slate-400'}`}>
                    {ann.tanggal} • {ann.pembuat}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
