import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { AlertCircle, Download, QrCode, RefreshCw, Save } from 'lucide-react';
import { QrGateConfig, SchoolConfig, UserProfile } from '../../types';
import { saveQrGateConfig } from '../../services/firestoreService';
import { getLocalDateAndTime } from '../../utils/attendance';
import { buildQrGatePayload, computeDailyQrCode, generateQrSecret } from '../../utils/opsTools';
import { formatFirestoreActionError } from '../../utils/schoolConfigPayload';

interface QrGateAdminCardProps {
  profile: UserProfile;
  config: SchoolConfig;
  qrGateConfig: QrGateConfig;
  onQrGateUpdated?: (next: QrGateConfig) => void;
  canManageAdmin: boolean;
  darkMode: boolean;
  cardClass: string;
  inputClass: string;
  muted: string;
  onToast: (text: string, type: 'success' | 'error' | 'info') => void;
  onRefresh: (scopes?: ('audit')[]) => Promise<void>;
}

export default function QrGateAdminCard({
  profile,
  config,
  qrGateConfig,
  onQrGateUpdated,
  canManageAdmin,
  darkMode,
  cardClass,
  inputClass,
  muted,
  onToast,
  onRefresh
}: QrGateAdminCardProps) {
  const [enabled, setEnabled] = useState(Boolean(qrGateConfig.enabled));
  const [secretCode, setSecretCode] = useState(qrGateConfig.secretCode || '');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const saveLockRef = useRef(false);

  useEffect(() => {
    setEnabled(Boolean(qrGateConfig.enabled));
    setSecretCode(qrGateConfig.secretCode || '');
    setSaveError('');
  }, [qrGateConfig.enabled, qrGateConfig.secretCode]);

  const todayStr = useMemo(() => getLocalDateAndTime(new Date(), config.timezone).tanggal, [config.timezone]);
  const dailyCode = useMemo(() => computeDailyQrCode(secretCode, todayStr), [secretCode, todayStr]);
  const qrPayload = useMemo(
    () => (dailyCode ? buildQrGatePayload(todayStr, dailyCode) : ''),
    [todayStr, dailyCode]
  );

  useEffect(() => {
    let active = true;
    if (!qrPayload) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(qrPayload, {
      width: 260,
      margin: 2,
      color: { dark: '#064e3b', light: '#ffffff' }
    })
      .then(url => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [qrPayload]);

  const handleSave = async () => {
    if (saveLockRef.current || saving) return;
    const cleanSecret = secretCode.trim() || generateQrSecret(16);
    if (!secretCode.trim()) setSecretCode(cleanSecret);
    saveLockRef.current = true;
    setSaveError('');
    setSaving(true);
    try {
      const saved = await saveQrGateConfig(profile, { enabled, secretCode: cleanSecret });
      onQrGateUpdated?.(saved);
      onToast(
        saved.enabled
          ? 'QR Gerbang Sekolah aktif dan siap digunakan sebagai cadangan GPS.'
          : 'Pengaturan QR Gerbang Sekolah disimpan (nonaktif).',
        'success'
      );
      try {
        await onRefresh(['audit']);
      } catch {
        // non-blocking
      }
    } catch (error) {
      const msg = formatFirestoreActionError(error, 'Gagal menyimpan pengaturan QR Gerbang.');
      setSaveError(msg);
      onToast(msg, 'error');
    } finally {
      saveLockRef.current = false;
      setSaving(false);
    }
  };

  const handleDownloadQr = () => {
    if (!qrDataUrl) return;
    const link = document.createElement('a');
    link.href = qrDataUrl;
    link.download = `qr-gerbang-${todayStr}.png`;
    link.click();
  };

  return (
    <div className={`rounded-3xl p-4 sm:p-6 border shadow-sm space-y-4 ${cardClass}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-lg font-bold flex items-center gap-2">
            <QrCode className="w-5 h-5 text-emerald-600" /> QR Gerbang Sekolah (Cadangan GPS)
          </h3>
          <p className={`text-xs ${muted}`}>
            Aktifkan agar pegawai yang mengalami kendala sinyal GPS di sekolah tetap bisa absen dengan memindai QR harian atau memasukkan kode 6 digit di gerbang/meja piket.
          </p>
        </div>
        <span
          className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold ${
            enabled ? 'bg-emerald-600 text-white' : darkMode ? 'bg-slate-800 text-slate-300' : 'bg-slate-200 text-slate-700'
          }`}
        >
          {enabled ? 'Aktif' : 'Nonaktif'}
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-center">
        <div className="space-y-3">
          <label className="inline-flex items-center gap-2.5 text-sm font-bold cursor-pointer">
            <input
              type="checkbox"
              disabled={!canManageAdmin || saving}
              checked={enabled}
              onChange={e => {
                setSaveError('');
                setEnabled(e.target.checked);
              }}
              className="w-4 h-4 rounded accent-emerald-700 disabled:opacity-50"
            />
            Izinkan absen cadangan dengan QR Gerbang harian
          </label>

          <div className="space-y-1">
            <label className={`text-xs font-bold ${muted}`}>Kode Rahasia Rotasi (otomatis berganti tiap hari)</label>
            <div className="flex gap-2">
              <input
                type="text"
                disabled={!canManageAdmin || saving}
                maxLength={32}
                value={secretCode}
                onChange={e => {
                  setSaveError('');
                  setSecretCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''));
                }}
                placeholder="Klik Acak Kode untuk membuat"
                className={`${inputClass} font-mono text-xs flex-1 disabled:opacity-50`}
              />
              {canManageAdmin && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    setSaveError('');
                    setSecretCode(generateQrSecret(16));
                  }}
                  className={`px-3 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap disabled:opacity-50 ${
                    darkMode ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700' : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Acak
                </button>
              )}
            </div>
          </div>

          {dailyCode && (
            <div
              className={`p-3.5 rounded-2xl border ${
                darkMode ? 'bg-emerald-950/30 border-emerald-800' : 'bg-emerald-50 border-emerald-200'
              }`}
            >
              <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                Kode 6 Digit Hari Ini ({todayStr})
              </p>
              <p className="text-2xl font-mono font-extrabold tracking-[0.25em] mt-0.5">{dailyCode}</p>
            </div>
          )}

          {saveError && (
            <div
              role="alert"
              className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                darkMode
                  ? 'bg-red-950/40 border-red-800 text-red-200'
                  : 'bg-red-50 border-red-300 text-red-800'
              }`}
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <span className="font-semibold">{saveError}</span>
            </div>
          )}

          {canManageAdmin && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave()}
                className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" /> {saving ? 'Menyimpan...' : 'Simpan Pengaturan QR'}
              </button>
              {qrDataUrl && (
                <button
                  type="button"
                  onClick={handleDownloadQr}
                  className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border ${
                    darkMode ? 'bg-slate-800 border-slate-700 text-slate-100 hover:bg-slate-700' : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  <Download className="w-3.5 h-3.5" /> Unduh Gambar QR
                </button>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-col items-center justify-center">
          {qrDataUrl ? (
            <div className="p-3 bg-white rounded-2xl border border-slate-200 shadow-sm text-center space-y-1.5">
              <img src={qrDataUrl} alt={`QR Gerbang ${todayStr}`} className="w-48 h-48 mx-auto rounded-lg" />
              <p className="text-[11px] font-bold text-slate-800">{config.schoolName}</p>
              <p className="text-[10px] font-mono text-slate-500">{todayStr} • Kode {dailyCode}</p>
            </div>
          ) : (
            <div
              className={`w-52 h-52 rounded-2xl border-2 border-dashed flex flex-col items-center justify-center text-center p-4 gap-2 ${
                darkMode ? 'border-slate-700 text-slate-400' : 'border-slate-300 text-slate-500'
              }`}
            >
              <QrCode className="w-8 h-8 opacity-50" />
              <p className="text-xs font-semibold">Klik &ldquo;Acak&rdquo; lalu simpan untuk menampilkan QR harian.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
