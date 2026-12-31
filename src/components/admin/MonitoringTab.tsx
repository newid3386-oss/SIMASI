import React from 'react';
import { Check, Copy, Download, FileSpreadsheet, LogOut, MessageSquare, Search, UserCheck, UserX } from 'lucide-react';
import { buildPersonalCheckoutReminderWhatsAppMessage, buildPersonalReminderWhatsAppMessage, formatWorkDuration, MonitoringConditionFilter } from '../../utils/attendance';
import { AdminPanelContext } from './useAdminPanel';

export default function MonitoringTab({ ctx }: { ctx: AdminPanelContext }) {
  const { config, pegawai, libur, darkMode, todayInfo, todaySchedule, canManageAdmin, monitoring, unitOptions, monitoringSummary, filteredMonitoringRows, missingNames, pendingCheckoutNames, reminderWaUrl, checkoutReminderWaUrl, cardClass, inputClass, muted, handleExportMonitoringExcel, handleExportMonitoringPdf, handleCopyPersonalReminder, handleCopyPersonalCheckoutReminder, handleCopyGroupCheckoutReminder, monSearch, setMonSearch, monUnit, setMonUnit, monStatus, setMonStatus, monCondition, setMonCondition, copiedReminderId, setQuickCorrectTarget, setQuickCorrectWaktu, setQuickCorrectAlasan } = ctx;
  return (
        <div className={`rounded-2xl p-4 sm:p-6 border shadow-xs space-y-5 ${cardClass}`}>
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h3 className="text-lg font-bold tabular-nums">
                Monitoring Kehadiran Hari Ini ({todaySchedule.dayLabel}, {todayInfo.tanggal})
                {monUnit !== 'ALL' && (
                  <span className="ml-2 text-xs font-extrabold px-2.5 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 align-middle">
                    Unit: {monUnit}
                  </span>
                )}
              </h3>
              <p className={`text-xs ${muted}`}>
                {todaySchedule.aktif
                  ? `Jadwal ${todaySchedule.jamMasuk}–${todaySchedule.jamPulang} WIB (toleransi ${todaySchedule.toleransiMenit} mnt). Pegawai yang belum absen ditampilkan paling atas.`
                  : 'Hari ini tercatat sebagai hari non-aktif / libur rutin sekolah.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportMonitoringExcel}
                className="px-3.5 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5 shadow-xs whitespace-nowrap"
              >
                <FileSpreadsheet className="w-4 h-4" /> Excel (.xlsx)
              </button>
              <button
                type="button"
                onClick={handleExportMonitoringPdf}
                className="px-3.5 py-2.5 bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5 shadow-xs whitespace-nowrap"
              >
                <Download className="w-4 h-4" /> PDF Harian
              </button>
              {missingNames.length > 0 && (
                <a
                  href={reminderWaUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3.5 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold rounded-xl inline-flex items-center justify-center gap-1.5 shadow-xs whitespace-nowrap tabular-nums"
                >
                  <MessageSquare className="w-4 h-4" /> WA Masuk ({missingNames.length})
                </a>
              )}
              {pendingCheckoutNames.length > 0 && (
                <>
                  <a
                    href={checkoutReminderWaUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3.5 py-2.5 bg-sky-700 hover:bg-sky-800 text-white text-xs font-bold rounded-xl inline-flex items-center justify-center gap-1.5 shadow-xs whitespace-nowrap tabular-nums"
                  >
                    <LogOut className="w-4 h-4" /> WA Pulang ({pendingCheckoutNames.length})
                  </a>
                  <button
                    type="button"
                    onClick={handleCopyGroupCheckoutReminder}
                    className={`px-3 py-2.5 text-xs font-bold rounded-xl inline-flex items-center gap-1.5 border whitespace-nowrap ${
                      copiedReminderId === 'group_pulang'
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : darkMode
                          ? 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-800 border-slate-300'
                    }`}
                  >
                    {copiedReminderId === 'group_pulang' ? (
                      <>
                        <Check className="w-3.5 h-3.5" /> Tersalin
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" /> Salin Pulang
                      </>
                    )}
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <button
              type="button"
              onClick={() => setMonStatus(monStatus === 'BELUM_ABSEN' ? 'ALL' : 'BELUM_ABSEN')}
              className={`p-4 rounded-2xl border text-left transition ${
                monStatus === 'BELUM_ABSEN'
                  ? 'border-red-500 ring-2 ring-red-500/30'
                  : darkMode
                    ? 'bg-red-950/30 border-red-900'
                    : 'bg-red-50 border-red-200'
              }`}
            >
              <p className="text-[11px] font-bold uppercase tracking-wider text-red-600">Belum Absen</p>
              <p className="text-2xl font-extrabold mt-1 tabular-nums">{monitoringSummary.belumAbsen}</p>
            </button>
            <button
              type="button"
              onClick={() => setMonStatus(monStatus === 'TERLAMBAT' ? 'ALL' : 'TERLAMBAT')}
              className={`p-4 rounded-2xl border text-left transition ${
                monStatus === 'TERLAMBAT'
                  ? 'border-amber-500 ring-2 ring-amber-500/30'
                  : darkMode
                    ? 'bg-amber-950/30 border-amber-900'
                    : 'bg-amber-50 border-amber-200'
              }`}
            >
              <p className="text-[11px] font-bold uppercase tracking-wider text-amber-600">Terlambat</p>
              <p className="text-2xl font-extrabold mt-1 tabular-nums">{monitoringSummary.terlambat}</p>
            </button>
            <button
              type="button"
              onClick={() => setMonStatus(monStatus === 'IZIN' ? 'ALL' : 'IZIN')}
              className={`p-4 rounded-2xl border text-left transition ${
                monStatus === 'IZIN'
                  ? 'border-sky-500 ring-2 ring-sky-500/30'
                  : darkMode
                    ? 'bg-sky-950/30 border-sky-900'
                    : 'bg-sky-50 border-sky-200'
              }`}
            >
              <p className="text-[11px] font-bold uppercase tracking-wider text-sky-600">Izin / Cuti</p>
              <p className="text-2xl font-extrabold mt-1 tabular-nums">{monitoringSummary.izin}</p>
            </button>
            <button
              type="button"
              onClick={() => setMonStatus(monStatus === 'HADIR_TEPAT' ? 'ALL' : 'HADIR_TEPAT')}
              className={`p-4 rounded-2xl border text-left transition ${
                monStatus === 'HADIR_TEPAT'
                  ? 'border-emerald-500 ring-2 ring-emerald-500/30'
                  : darkMode
                    ? 'bg-emerald-950/30 border-emerald-900'
                    : 'bg-emerald-50 border-emerald-200'
              }`}
            >
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-600">Hadir Tepat</p>
              <p className="text-2xl font-extrabold mt-1 tabular-nums">{monitoringSummary.hadirTepat}</p>
            </button>
            <button
              type="button"
              onClick={() =>
                setMonCondition(monCondition === 'BELUM_PULANG' ? 'ALL' : 'BELUM_PULANG')
              }
              className={`p-4 rounded-2xl border text-left transition ${
                monCondition === 'BELUM_PULANG'
                  ? 'border-indigo-500 ring-2 ring-indigo-500/30'
                  : darkMode
                    ? 'bg-indigo-950/30 border-indigo-900'
                    : 'bg-indigo-50 border-indigo-200'
              }`}
            >
              <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-600">Belum Pulang</p>
              <p className="text-2xl font-extrabold mt-1 tabular-nums">{monitoringSummary.belumPulang}</p>
            </button>
            <button
              type="button"
              onClick={() =>
                setMonCondition(monCondition === 'LUAR_RADIUS' ? 'ALL' : 'LUAR_RADIUS')
              }
              className={`p-4 rounded-2xl border text-left transition ${
                monCondition === 'LUAR_RADIUS'
                  ? 'border-rose-500 ring-2 ring-rose-500/30'
                  : darkMode
                    ? 'bg-rose-950/30 border-rose-900'
                    : 'bg-rose-50 border-rose-200'
              }`}
            >
              <p className="text-[11px] font-bold uppercase tracking-wider text-rose-600">Luar Radius</p>
              <p className="text-2xl font-extrabold mt-1 tabular-nums">{monitoringSummary.luarRadius}</p>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={monSearch}
                onChange={e => setMonSearch(e.target.value)}
                placeholder="Cari nama, NIP, atau jabatan..."
                className={`${inputClass} pl-9`}
              />
            </div>
            <select
              aria-label="Filter unit monitoring"
              value={monUnit}
              onChange={e => setMonUnit(e.target.value)}
              className={inputClass}
            >
              <option value="ALL">Semua Unit Kerja</option>
              {unitOptions.map(u => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter status monitoring"
              value={monStatus}
              onChange={e => setMonStatus(e.target.value)}
              className={inputClass}
            >
              <option value="ALL">Semua Status ({monitoringSummary.total})</option>
              <option value="BELUM_ABSEN">Belum Absen ({monitoringSummary.belumAbsen})</option>
              <option value="TERLAMBAT">Terlambat ({monitoringSummary.terlambat})</option>
              <option value="IZIN">Izin / Cuti ({monitoringSummary.izin})</option>
              <option value="HADIR_TEPAT">Hadir Tepat Waktu ({monitoringSummary.hadirTepat})</option>
            </select>
            <select
              aria-label="Filter kondisi pulang dan radius"
              value={monCondition}
              onChange={e => setMonCondition(e.target.value as MonitoringConditionFilter)}
              className={inputClass}
            >
              <option value="ALL">Semua Kondisi Pulang &amp; Area</option>
              <option value="BELUM_PULANG">Belum Absen Pulang ({monitoringSummary.belumPulang})</option>
              <option value="SUDAH_PULANG">Sudah Absen Pulang ({monitoringSummary.sudahPulang})</option>
              <option value="LUAR_RADIUS">Absen di Luar Radius ({monitoringSummary.luarRadius})</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr
                  className={`border-b text-[11px] font-bold uppercase tracking-wider ${
                    darkMode ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-600'
                  }`}
                >
                  <th className="p-3">Pegawai</th>
                  <th className="p-3">Unit</th>
                  <th className="p-3">Status Hari Ini</th>
                  <th className="p-3 text-center">Masuk</th>
                  <th className="p-3 text-center">Pulang</th>
                  <th className="p-3 text-right">Aksi & Pengingat</th>
                </tr>
              </thead>
              <tbody>
                {filteredMonitoringRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className={`p-6 text-center text-sm ${muted}`}>
                      Tidak ada pegawai yang sesuai filter.
                    </td>
                  </tr>
                ) : (
                  filteredMonitoringRows.map(row => {
                    const cleanPhone = row.telepon.replace(/[^0-9]/g, '').replace(/^0/, '62');
                    const personalMsg = buildPersonalReminderWhatsAppMessage({
                      schoolName: config.schoolName,
                      tanggal: todayInfo.tanggal,
                      nama: row.nama,
                      unit: row.unit,
                      jamMasuk: todaySchedule.jamMasuk,
                      toleransiMenit: todaySchedule.toleransiMenit
                    });
                    const personalCheckoutMsg = buildPersonalCheckoutReminderWhatsAppMessage({
                      schoolName: config.schoolName,
                      tanggal: todayInfo.tanggal,
                      nama: row.nama,
                      unit: row.unit,
                      masukWaktu: row.masukWaktu,
                      jamPulang: todaySchedule.jamPulang
                    });
                    const isCopied = copiedReminderId === row.pegawaiId;
                    const isCheckoutCopied = copiedReminderId === `pulang_${row.pegawaiId}`;
                    return (
                      <tr
                        key={row.pegawaiId}
                        className={`border-b ${
                          darkMode ? 'border-slate-800 hover:bg-slate-800/40' : 'border-slate-100 hover:bg-slate-50'
                        }`}
                      >
                        <td className="p-3">
                          <p className="font-bold">{row.nama}</p>
                          <p className={`text-xs ${muted}`}>{row.jabatan || row.nipNik}</p>
                        </td>
                        <td className="p-3 text-xs">{row.unit}</td>
                        <td className="p-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {row.status === 'BELUM_ABSEN' ? (
                              <span className="px-2.5 py-0.5 rounded-lg text-xs font-bold bg-red-100 text-red-800 inline-flex items-center gap-1">
                                <UserX className="w-3 h-3" /> Belum Absen
                              </span>
                            ) : row.status === 'TERLAMBAT' ? (
                              <span className="px-2.5 py-0.5 rounded-lg text-xs font-bold bg-amber-100 text-amber-800 tabular-nums">
                                Terlambat ({row.terlambatMenit} mnt)
                              </span>
                            ) : row.status === 'IZIN' ? (
                              <span className="px-2.5 py-0.5 rounded-lg text-xs font-bold bg-sky-100 text-sky-800">
                                {row.leaveJenis || 'Izin'}
                              </span>
                            ) : (
                              <span className="px-2.5 py-0.5 rounded-lg text-xs font-bold bg-emerald-100 text-emerald-800 inline-flex items-center gap-1">
                                <UserCheck className="w-3 h-3" /> Tepat Waktu
                              </span>
                            )}
                            {row.belumPulang && (
                              <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-indigo-100 text-indigo-800">
                                Belum Pulang
                              </span>
                            )}
                            {row.luarRadius && (
                              <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-rose-100 text-rose-800">
                                Luar Radius
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-3 text-center text-xs font-mono tabular-nums">
                          {row.masukWaktu || '-'}
                        </td>
                        <td className="p-3 text-center text-xs font-mono tabular-nums">
                          <div>{row.pulangWaktu || '-'}</div>
                          {(row.kerjaMenit || 0) > 0 && (
                            <div className={`text-[10px] font-sans font-semibold tabular-nums ${muted}`}>
                              {formatWorkDuration(row.kerjaMenit)}
                            </div>
                          )}
                        </td>
                        <td className="p-3 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            {row.status === 'BELUM_ABSEN' && canManageAdmin && (
                              <button
                                type="button"
                                onClick={() => {
                                  setQuickCorrectTarget({
                                    pegawaiId: row.pegawaiId,
                                    nama: row.nama,
                                    unit: row.unit,
                                    jabatan: row.jabatan,
                                    jenis: 'MASUK'
                                  });
                                  setQuickCorrectWaktu(todaySchedule.jamMasuk || '07:00');
                                  setQuickCorrectAlasan('Koreksi hadir langsung dari Monitoring Hari Ini');
                                }}
                                className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-lg whitespace-nowrap"
                              >
                                Koreksi Hadir
                              </button>
                            )}
                            {row.belumPulang && canManageAdmin && (
                              <button
                                type="button"
                                onClick={() => {
                                  setQuickCorrectTarget({
                                    pegawaiId: row.pegawaiId,
                                    nama: row.nama,
                                    unit: row.unit,
                                    jabatan: row.jabatan,
                                    jenis: 'PULANG'
                                  });
                                  setQuickCorrectWaktu(todaySchedule.jamPulang || '14:00');
                                  setQuickCorrectAlasan('Koreksi pulang langsung dari Monitoring Hari Ini');
                                }}
                                className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg whitespace-nowrap"
                              >
                                Koreksi Pulang
                              </button>
                            )}
                            {row.status === 'BELUM_ABSEN' && (
                              <button
                                type="button"
                                onClick={() => handleCopyPersonalReminder(row)}
                                aria-label={`Salin pengingat masuk untuk ${row.nama}`}
                                className={`px-2.5 py-1 text-xs font-bold rounded-lg inline-flex items-center gap-1 whitespace-nowrap transition ${
                                  isCopied
                                    ? 'bg-emerald-700 text-white'
                                    : darkMode
                                      ? 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700'
                                      : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                                }`}
                              >
                                {isCopied ? (
                                  <>
                                    <Check className="w-3 h-3" /> Tersalin
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" /> Salin Pesan
                                  </>
                                )}
                              </button>
                            )}
                            {row.belumPulang && (
                              <button
                                type="button"
                                onClick={() => handleCopyPersonalCheckoutReminder(row)}
                                aria-label={`Salin pengingat pulang untuk ${row.nama}`}
                                className={`px-2.5 py-1 text-xs font-bold rounded-lg inline-flex items-center gap-1 whitespace-nowrap transition ${
                                  isCheckoutCopied
                                    ? 'bg-emerald-700 text-white'
                                    : darkMode
                                      ? 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700'
                                      : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                                }`}
                              >
                                {isCheckoutCopied ? (
                                  <>
                                    <Check className="w-3 h-3" /> Tersalin
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" /> Salin Pulang
                                  </>
                                )}
                              </button>
                            )}
                            {row.status === 'BELUM_ABSEN' && cleanPhone && (
                              <a
                                href={`https://wa.me/${cleanPhone}?text=${encodeURIComponent(personalMsg)}`}
                                target="_blank"
                                rel="noreferrer"
                                className="px-2.5 py-1 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-lg inline-flex items-center gap-1"
                              >
                                <MessageSquare className="w-3 h-3" /> WA
                              </a>
                            )}
                            {row.belumPulang && cleanPhone && (
                              <a
                                href={`https://wa.me/${cleanPhone}?text=${encodeURIComponent(personalCheckoutMsg)}`}
                                target="_blank"
                                rel="noreferrer"
                                className="px-2.5 py-1 bg-sky-700 hover:bg-sky-800 text-white text-xs font-bold rounded-lg inline-flex items-center gap-1"
                              >
                                <MessageSquare className="w-3 h-3" /> WA Pulang
                              </a>
                            )}
                            {row.status !== 'BELUM_ABSEN' && !row.belumPulang && (
                              <span className={`text-xs ${muted}`}>—</span>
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
        </div>
  );
}
