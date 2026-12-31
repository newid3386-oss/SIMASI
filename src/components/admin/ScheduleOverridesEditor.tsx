import React, { useState } from 'react';
import { AlertCircle, Calendar, Plus, Trash2 } from 'lucide-react';
import { ScheduleOverride } from '../../types';
import { generateSafeId } from '../../utils/attendance';

interface ScheduleOverridesEditorProps {
  overrides: ScheduleOverride[];
  canManage: boolean;
  darkMode: boolean;
  inputClass: string;
  muted: string;
  onChange: (next: ScheduleOverride[]) => void;
  onToast: (text: string, type: 'success' | 'error' | 'info') => void;
}

export default function ScheduleOverridesEditor({
  overrides,
  canManage,
  darkMode,
  inputClass,
  muted,
  onChange,
  onToast
}: ScheduleOverridesEditorProps) {
  const [draft, setDraft] = useState({
    label: '',
    startDate: '',
    endDate: '',
    jamMasuk: '07:30',
    jamPulang: '13:00',
    toleransiMenit: '15'
  });

  const [overrideError, setOverrideError] = useState('');

  const handleAdd = () => {
    const label = draft.label.trim();
    if (label.length < 2) {
      const msg = 'Nama jadwal khusus minimal 2 karakter.';
      setOverrideError(msg);
      onToast(msg, 'error');
      return;
    }
    if (!draft.startDate || !draft.endDate || draft.endDate < draft.startDate) {
      const msg = 'Rentang tanggal jadwal khusus tidak valid.';
      setOverrideError(msg);
      onToast(msg, 'error');
      return;
    }
    if (overrides.length >= 20) {
      const msg = 'Maksimal 20 jadwal khusus dapat disimpan sekaligus.';
      setOverrideError(msg);
      onToast(msg, 'error');
      return;
    }
    setOverrideError('');
    const nextItem: ScheduleOverride = {
      id: generateSafeId('sch'),
      label: label.slice(0, 60),
      startDate: draft.startDate,
      endDate: draft.endDate,
      jamMasuk: draft.jamMasuk || '07:30',
      jamPulang: draft.jamPulang || '13:00',
      toleransiMenit: Math.max(0, Math.min(120, Math.round(Number(draft.toleransiMenit) || 0)))
    };
    onChange([...overrides, nextItem].sort((a, b) => a.startDate.localeCompare(b.startDate)));
    setDraft({
      label: '',
      startDate: '',
      endDate: '',
      jamMasuk: '07:30',
      jamPulang: '13:00',
      toleransiMenit: '15'
    });
    onToast(`Jadwal "${nextItem.label}" ditambahkan. Klik Simpan Konfigurasi untuk menerapkan.`, 'info');
  };

  const handleRemove = (id: string) => {
    setOverrideError('');
    onChange(overrides.filter(o => o.id !== id));
  };

  const handleDraftKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleAdd();
    }
  };

  return (
    <div
      className={`rounded-2xl p-4 border space-y-3 ${
        darkMode ? 'bg-slate-800/40 border-slate-700' : 'bg-slate-50 border-slate-200'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold flex items-center gap-1.5">
            <Calendar className="w-4 h-4 text-emerald-600" /> Jadwal Khusus Berdasarkan Rentang Tanggal
          </h4>
          <p className={`text-[11px] ${muted}`}>
            Contoh: Jam Ramadan, Pekan Ujian (PTS/PAS), atau kegiatan sekolah. Menggantikan jam harian pada hari kerja aktif.
          </p>
        </div>
        <span className={`text-[11px] font-bold ${muted}`}>{overrides.length}/20</span>
      </div>

      {overrides.length > 0 ? (
        <div className="space-y-2">
          {overrides.map(ov => (
            <div
              key={ov.id}
              className={`rounded-xl p-3 border flex flex-wrap items-center justify-between gap-2 text-xs ${
                darkMode ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-200'
              }`}
            >
              <div>
                <p className="font-bold">{ov.label}</p>
                <p className={muted}>
                  {ov.startDate} s.d. {ov.endDate} • Masuk {ov.jamMasuk} – Pulang {ov.jamPulang} (Tol. {ov.toleransiMenit} mnt)
                </p>
              </div>
              {canManage && (
                <button
                  type="button"
                  aria-label={`Hapus jadwal ${ov.label}`}
                  onClick={() => handleRemove(ov.id)}
                  className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          ))}
        </div>
      ) : (
        <p className={`text-xs ${muted}`}>Belum ada jadwal khusus aktif.</p>
      )}

      {canManage && (
        <div className={`pt-2 border-t space-y-2 ${darkMode ? 'border-slate-700' : 'border-slate-200'}`}>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              type="text"
              placeholder="Label (mis: Ramadan 1447H)"
              aria-label="Label jadwal khusus"
              maxLength={60}
              value={draft.label}
              onKeyDown={handleDraftKeyDown}
              onChange={e => {
                setOverrideError('');
                setDraft({ ...draft, label: e.target.value });
              }}
              className={inputClass}
            />
            <input
              type="date"
              aria-label="Tanggal mulai jadwal khusus"
              value={draft.startDate}
              onKeyDown={handleDraftKeyDown}
              onChange={e => {
                setOverrideError('');
                setDraft({ ...draft, startDate: e.target.value });
              }}
              className={inputClass}
            />
            <input
              type="date"
              aria-label="Tanggal selesai jadwal khusus"
              value={draft.endDate}
              onKeyDown={handleDraftKeyDown}
              onChange={e => {
                setOverrideError('');
                setDraft({ ...draft, endDate: e.target.value });
              }}
              className={inputClass}
            />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-center">
            <input
              type="time"
              aria-label="Jam masuk jadwal khusus"
              value={draft.jamMasuk}
              onKeyDown={handleDraftKeyDown}
              onChange={e => {
                setOverrideError('');
                setDraft({ ...draft, jamMasuk: e.target.value });
              }}
              className={inputClass}
            />
            <input
              type="time"
              aria-label="Jam pulang jadwal khusus"
              value={draft.jamPulang}
              onKeyDown={handleDraftKeyDown}
              onChange={e => {
                setOverrideError('');
                setDraft({ ...draft, jamPulang: e.target.value });
              }}
              className={inputClass}
            />
            <input
              type="number"
              aria-label="Toleransi menit jadwal khusus"
              placeholder="Toleransi (mnt)"
              value={draft.toleransiMenit}
              onKeyDown={handleDraftKeyDown}
              onChange={e => {
                setOverrideError('');
                setDraft({ ...draft, toleransiMenit: e.target.value });
              }}
              className={inputClass}
            />
            <button
              type="button"
              onClick={handleAdd}
              className="px-3 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" /> Tambah
            </button>
          </div>
          {overrideError && (
            <div
              role="alert"
              className={`p-2.5 rounded-xl border text-xs flex items-start gap-2 ${
                darkMode
                  ? 'bg-red-950/40 border-red-800 text-red-200'
                  : 'bg-red-50 border-red-300 text-red-800'
              }`}
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <span className="font-semibold">{overrideError}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
