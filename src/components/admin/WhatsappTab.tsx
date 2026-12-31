import React, { useMemo, useState } from 'react';
import { Check, Copy, FileText, MessageSquare, RefreshCw } from 'lucide-react';
import { buildPersonalReminderWhatsAppMessage } from '../../utils/attendance';
import { buildWeeklyPrincipalRecapMessage, buildWhatsAppDirectUrl } from '../../utils/opsTools';
import { AdminPanelContext } from './useAdminPanel';

export default function WhatsappTab({ ctx }: { ctx: AdminPanelContext }) {
  const {
    config,
    pegawai,
    absensi,
    pengajuan,
    darkMode,
    todayInfo,
    todaySchedule,
    missingEmployees,
    cardClass,
    inputClass,
    muted,
    copyTextToClipboard,
    copiedReminderId,
    waMessage,
    setWaMessage
  } = ctx;

  const [mode, setMode] = useState<'daily' | 'weekly'>('daily');
  const [weeklyDraft, setWeeklyDraft] = useState('');

  const generatedWeekly = useMemo(
    () =>
      buildWeeklyPrincipalRecapMessage({
        config,
        endDate: todayInfo.tanggal,
        pegawai,
        absensi,
        pengajuan
      }),
    [config, todayInfo.tanggal, pegawai, absensi, pengajuan]
  );

  const activeMessage = mode === 'weekly' ? (weeklyDraft || generatedWeekly) : waMessage;
  const setActiveMessage = mode === 'weekly' ? setWeeklyDraft : setWaMessage;
  const activeCopyKey = mode === 'weekly' ? 'weekly_recap' : 'group_wa';
  const activeCopyLabel = mode === 'weekly' ? 'ringkasan mingguan kepsek' : 'pengingat grup';

  const kepsekPhone = useMemo(() => {
    const kepsek = pegawai.find(
      p => p.status === 'AKTIF' && p.jabatan.toLowerCase().includes('kepala sekolah') && p.telepon
    );
    return kepsek?.telepon || '';
  }, [pegawai]);

  const directGroupOrKepsekUrl =
    mode === 'weekly' && kepsekPhone
      ? buildWhatsAppDirectUrl(kepsekPhone, activeMessage)
      : `https://wa.me/?text=${encodeURIComponent(activeMessage)}`;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div className={`rounded-2xl p-4 sm:p-6 border shadow-xs space-y-4 ${cardClass}`}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-lg font-bold">
              {mode === 'weekly'
                ? 'Ringkasan Mingguan Kepala Sekolah'
                : 'Pengingat Grup Sekolah via WhatsApp'}
            </h3>
            <p className={`text-xs ${muted}`}>
              {mode === 'weekly'
                ? 'Draf otomatis 7 hari terakhir berisi persentase tepat waktu, keterlambatan, izin, dan pegawai perlu perhatian.'
                : 'Susun pesan pengingat atau ringkasan kehadiran lalu salin atau buka langsung di WhatsApp untuk dibagikan.'}
            </p>
          </div>
          <div
            className={`inline-flex p-1 rounded-xl border text-xs font-bold ${
              darkMode ? 'bg-slate-800 border-slate-700' : 'bg-slate-100 border-slate-200'
            }`}
          >
            <button
              type="button"
              onClick={() => setMode('daily')}
              className={`px-3 py-1 rounded-lg transition ${
                mode === 'daily'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : darkMode
                    ? 'text-slate-300'
                    : 'text-slate-600'
              }`}
            >
              Harian
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('weekly');
                if (!weeklyDraft) setWeeklyDraft(generatedWeekly);
              }}
              className={`px-3 py-1 rounded-lg transition inline-flex items-center gap-1 ${
                mode === 'weekly'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : darkMode
                    ? 'text-slate-300'
                    : 'text-slate-600'
              }`}
            >
              <FileText className="w-3 h-3" /> Mingguan
            </button>
          </div>
        </div>

        <textarea
          rows={mode === 'weekly' ? 11 : 6}
          value={activeMessage}
          onChange={e => setActiveMessage(e.target.value)}
          className={`${inputClass} text-xs leading-relaxed`}
        />

        <div className="flex flex-wrap gap-2">
          {mode === 'weekly' && (
            <button
              type="button"
              onClick={() => setWeeklyDraft(generatedWeekly)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-bold border transition ${
                darkMode
                  ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                  : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100'
              }`}
            >
              <RefreshCw className="w-3.5 h-3.5" /> Perbarui Draf Otomatis
            </button>
          )}
          <button
            type="button"
            onClick={() => void copyTextToClipboard(activeMessage, activeCopyLabel, activeCopyKey)}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold border transition ${
              copiedReminderId === activeCopyKey
                ? 'bg-emerald-700 text-white border-emerald-700'
                : darkMode
                  ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                  : 'bg-slate-100 border-slate-300 text-slate-800 hover:bg-slate-200'
            }`}
          >
            {copiedReminderId === activeCopyKey ? (
              <>
                <Check className="w-4 h-4" /> Tersalin
              </>
            ) : (
              <>
                <Copy className="w-4 h-4" /> {mode === 'weekly' ? 'Salin Ringkasan' : 'Salin Pesan Grup'}
              </>
            )}
          </button>
          <a
            href={directGroupOrKepsekUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold"
          >
            <MessageSquare className="w-4 h-4" />
            {mode === 'weekly' && kepsekPhone ? 'Kirim ke Kepsek' : 'Buka di WhatsApp'}
          </a>
        </div>
      </div>

      <div className={`rounded-2xl p-4 sm:p-6 border shadow-xs space-y-4 ${cardClass}`}>
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-lg font-bold tabular-nums">
              Pengingat Personal Belum Absen ({missingEmployees.length})
            </h3>
            <p className={`text-xs tabular-nums ${muted}`}>
              Salin pesan atau kirim langsung satu ketuk via WhatsApp untuk guru/staf yang belum tercatat masuk hari ini ({todayInfo.tanggal}).
            </p>
          </div>
        </div>

        {missingEmployees.length === 0 ? (
          <div
            className={`p-5 rounded-2xl border text-center text-xs ${
              darkMode
                ? 'bg-emerald-950/30 border-emerald-900 text-emerald-200'
                : 'bg-emerald-50 border-emerald-200 text-emerald-900'
            }`}
          >
            Seluruh pegawai aktif sudah tercatat hadir atau memiliki izin resmi hari ini.
          </div>
        ) : (
          <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
            {missingEmployees.map(row => {
              const personalMsg = buildPersonalReminderWhatsAppMessage({
                schoolName: config.schoolName,
                tanggal: todayInfo.tanggal,
                nama: row.nama,
                unit: row.unit,
                jamMasuk: todaySchedule.jamMasuk,
                toleransiMenit: todaySchedule.toleransiMenit
              });
              const waUrl = buildWhatsAppDirectUrl(row.telepon, personalMsg);
              const isCopied = copiedReminderId === `wa_${row.pegawaiId}`;
              return (
                <div
                  key={row.pegawaiId}
                  className={`p-3.5 rounded-2xl border space-y-2 ${
                    darkMode ? 'bg-slate-800/50 border-slate-700' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-bold text-sm">{row.nama}</p>
                      <p className={`text-xs ${muted}`}>
                        {row.unit} {row.telepon ? `• ${row.telepon}` : '• No. WA belum diisi'}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          void copyTextToClipboard(
                            personalMsg,
                            `pengingat untuk ${row.nama}`,
                            `wa_${row.pegawaiId}`
                          )
                        }
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1 transition ${
                          isCopied
                            ? 'bg-emerald-700 text-white'
                            : darkMode
                              ? 'bg-slate-700 hover:bg-slate-600 text-slate-100'
                              : 'bg-white hover:bg-slate-100 text-slate-800 border border-slate-300'
                        }`}
                      >
                        {isCopied ? (
                          <>
                            <Check className="w-3.5 h-3.5" /> Tersalin
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" /> Salin
                          </>
                        )}
                      </button>
                      {waUrl ? (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1"
                        >
                          <MessageSquare className="w-3.5 h-3.5" /> WA Langsung
                        </a>
                      ) : (
                        <a
                          href={`https://wa.me/?text=${encodeURIComponent(personalMsg)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="px-3 py-1.5 bg-slate-600 hover:bg-slate-700 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1"
                          title="Nomor belum tercatat — pilih kontak secara manual di WhatsApp"
                        >
                          <MessageSquare className="w-3.5 h-3.5" /> Buka WA
                        </a>
                      )}
                    </div>
                  </div>
                  <p className={`text-[11px] leading-relaxed ${muted}`}>{personalMsg}</p>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
