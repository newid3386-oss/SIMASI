import React, { useMemo } from 'react';
import {
  Activity,
  BarChart3,
  Calendar,
  Check,
  Database,
  FileSpreadsheet,
  FileText,
  Megaphone,
  MessageSquare,
  Settings,
  ShieldAlert,
  ShieldCheck,
  UserX,
  Users
} from 'lucide-react';
import {
  ADMIN_TAB_GROUPS,
  AdminPanelProps,
  AdminSubTab,
  AdminTabGroupId,
  findGroupForTab
} from './admin/adminTypes';
import { useAdminPanel } from './admin/useAdminPanel';
import MonitoringTab from './admin/MonitoringTab';
import ApprovalTab from './admin/ApprovalTab';
import FlaggedReviewTab from './admin/FlaggedReviewTab';
import RekapAnalyticsTab from './admin/RekapAnalyticsTab';
import AbsensiLogTab from './admin/AbsensiLogTab';
import PegawaiTab from './admin/PegawaiTab';
import PengumumanLiburTab from './admin/PengumumanLiburTab';
import WhatsappTab from './admin/WhatsappTab';
import SystemAdminTab from './admin/SystemAdminTab';
import AdminModals from './admin/AdminModals';
import { buildFlaggedAttendanceQueue, summarizeFlaggedQueue } from '../utils/flaggedAttendance';

export type { AdminSubTab };

export default function AdminPanel(props: AdminPanelProps) {
  const ctx = useAdminPanel(props);
  const {
    subTab,
    setSubTab,
    darkMode,
    cardClass,
    monitoring,
    pendingRequests,
    pendingCorrections,
    absensi,
    config,
    staffShifts,
    isLimitedDelegate,
    isDelegatedApprover,
    activeDelegation
  } = ctx;

  const flaggedPendingCount = useMemo(() => {
    const queue = buildFlaggedAttendanceQueue(absensi, config, staffShifts);
    return summarizeFlaggedQueue(queue).pending;
  }, [absensi, config, staffShifts]);

  const visibleGroups = useMemo(
    () =>
      isLimitedDelegate
        ? [
            {
              id: 'operasional' as AdminTabGroupId,
              label: 'Operasional (Plh.)',
              tabs: ['monitoring', 'approval', 'review'] as AdminSubTab[]
            }
          ]
        : ADMIN_TAB_GROUPS,
    [isLimitedDelegate]
  );

  const activeGroup: AdminTabGroupId = findGroupForTab(subTab);

  const tabMeta = useMemo<
    Record<AdminSubTab, { label: string; icon: React.ReactNode; badge?: number; badgeColor?: string }>
  >(
    () => ({
      monitoring: {
        label: 'Pantauan Hari Ini',
        icon: <UserX className="w-3.5 h-3.5" />,
        badge: monitoring.summary.belumAbsen,
        badgeColor: 'bg-red-600 text-white'
      },
      approval: {
        label: 'Persetujuan',
        icon: <Check className="w-3.5 h-3.5" />,
        badge: pendingRequests.length + pendingCorrections.length,
        badgeColor: 'bg-amber-500 text-white'
      },
      review: {
        label: 'Tinjauan',
        icon: <ShieldAlert className="w-3.5 h-3.5" />,
        badge: flaggedPendingCount,
        badgeColor: 'bg-rose-600 text-white'
      },
      absensi: { label: 'Riwayat Absen', icon: <FileText className="w-3.5 h-3.5" /> },
      rekap: { label: 'Rekap & Ekspor', icon: <FileSpreadsheet className="w-3.5 h-3.5" /> },
      analitik: { label: 'Grafik & Tren', icon: <BarChart3 className="w-3.5 h-3.5" /> },
      pegawai: { label: 'Pegawai & Peran', icon: <Users className="w-3.5 h-3.5" /> },
      pengumuman: { label: 'Pengumuman', icon: <Megaphone className="w-3.5 h-3.5" /> },
      libur: { label: 'Hari Libur', icon: <Calendar className="w-3.5 h-3.5" /> },
      whatsapp: { label: 'WhatsApp', icon: <MessageSquare className="w-3.5 h-3.5" /> },
      audit: { label: 'Riwayat Sistem', icon: <Activity className="w-3.5 h-3.5" /> },
      sheets: { label: 'Google Sheets', icon: <Database className="w-3.5 h-3.5" /> },
      config: { label: 'Pengaturan', icon: <Settings className="w-3.5 h-3.5" /> }
    }),
    [monitoring.summary.belumAbsen, pendingRequests.length, pendingCorrections.length, flaggedPendingCount]
  );

  const currentGroupDef = visibleGroups.find(g => g.id === activeGroup) || visibleGroups[0];

  const groupBadgeCount = (groupId: AdminTabGroupId): number => {
    if (groupId === 'operasional') {
      return (
        monitoring.summary.belumAbsen +
        pendingRequests.length +
        pendingCorrections.length +
        flaggedPendingCount
      );
    }
    return 0;
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {isDelegatedApprover && activeDelegation && (
        <div
          className={`rounded-2xl px-4 py-3 border flex items-start gap-2.5 text-xs ${
            darkMode
              ? 'bg-indigo-950/40 border-indigo-700 text-indigo-100'
              : 'bg-indigo-50 border-indigo-200 text-indigo-950'
          }`}
        >
          <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-extrabold">
              Mandat Plh. Kepala Sekolah Aktif ({activeDelegation.startDate} s.d. {activeDelegation.endDate})
            </p>
            <p className="opacity-90">
              {isLimitedDelegate
                ? 'Akses panel difokuskan ke menu operasional (Pantauan, Persetujuan, Tinjauan). '
                : ''}
              Dasar penugasan: {activeDelegation.reason}
            </p>
          </div>
        </div>
      )}

      {/* Grouped Admin Navigation (4 Groups + Active Sub-Tabs) */}
      <div className={`sticky top-[57px] z-20 sm:static rounded-2xl border shadow-xs overflow-hidden backdrop-blur-md ${cardClass}`}>
        <div
          className={`flex gap-1 overflow-x-auto snap-x p-1.5 border-b ${
            darkMode ? 'border-slate-800 bg-slate-900/90' : 'border-slate-100 bg-slate-50/90'
          }`}
          aria-label="Kelompok menu admin"
        >
          {visibleGroups.map(group => {
            const isActiveGroup = group.id === activeGroup;
            const gBadge = groupBadgeCount(group.id);
            return (
              <button
                key={group.id}
                type="button"
                onClick={() => {
                  if (!group.tabs.includes(subTab)) {
                    setSubTab(group.tabs[0]);
                  }
                }}
                className={`snap-start px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-extrabold whitespace-nowrap inline-flex items-center gap-1.5 transition ${
                  isActiveGroup
                    ? darkMode
                      ? 'bg-emerald-800 text-white'
                      : 'bg-emerald-100 text-emerald-900 border border-emerald-200'
                    : darkMode
                      ? 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                      : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100'
                }`}
              >
                {group.label}
                {gBadge > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold tabular-nums leading-none ${
                      isActiveGroup
                        ? darkMode
                          ? 'bg-white text-emerald-900'
                          : 'bg-emerald-700 text-white'
                        : 'bg-amber-500 text-white'
                    }`}
                  >
                    {gBadge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="p-1.5 sm:p-2 flex gap-1 sm:gap-1.5 overflow-x-auto snap-x" role="tablist" aria-label="Submenu admin">
          {currentGroupDef.tabs.map(tabId => {
            const meta = tabMeta[tabId];
            const isActive = subTab === tabId;
            return (
              <button
                key={tabId}
                role="tab"
                type="button"
                aria-selected={isActive}
                onClick={() => setSubTab(tabId)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap inline-flex items-center gap-1.5 transition ${
                  isActive
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : darkMode
                      ? 'text-slate-300 hover:bg-slate-800'
                      : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {meta.icon}
                {meta.label}
                {typeof meta.badge === 'number' && meta.badge > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold tabular-nums leading-none ${
                      isActive ? 'bg-white text-emerald-800' : meta.badgeColor || 'bg-amber-500 text-white'
                    }`}
                  >
                    {meta.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Admin Module */}
      {subTab === 'monitoring' && <MonitoringTab ctx={ctx} />}
      {subTab === 'approval' && <ApprovalTab ctx={ctx} />}
      {subTab === 'review' && <FlaggedReviewTab ctx={ctx} />}
      {(subTab === 'rekap' || subTab === 'analitik') && <RekapAnalyticsTab ctx={ctx} />}
      {subTab === 'absensi' && <AbsensiLogTab ctx={ctx} />}
      {subTab === 'pegawai' && <PegawaiTab ctx={ctx} />}
      {(subTab === 'pengumuman' || subTab === 'libur') && <PengumumanLiburTab ctx={ctx} />}
      {subTab === 'whatsapp' && <WhatsappTab ctx={ctx} />}
      {(subTab === 'audit' || subTab === 'sheets' || subTab === 'config') && (
        <SystemAdminTab ctx={ctx} />
      )}

      <AdminModals ctx={ctx} />
    </div>
  );
}
