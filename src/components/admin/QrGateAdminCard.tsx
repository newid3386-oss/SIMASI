import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { AlertCircle, Download, Monitor, QrCode, RefreshCw, Save } from 'lucide-react';
import { QrGateConfig, SchoolConfig, UserProfile } from '../../types';
import { saveQrGateConfig } from '../../services/firestoreService';
import { getLocalDateAndTime } from '../../utils/attendance';
import {
  buildQrGatePayload,
  computeDailyQrCode,
  computeRotatingQrCode,
  generateQrSecret,
  getQrRotationSlot,
  getQrSlotRemainingSeconds
} from '../../utils/opsTools';
import { formatFirestoreActionError } from '../../utils/schoolConfigPayload';
import QrKioskDisplay from './QrKioskDisplay';

interface QrGateAdminCardProps {
  profile: UserProfile;
  config: SchoolConfig;
  qrGateConfig: QrGateConfig;
  schoolLogoData?: string;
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
  schoolLogoData,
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
  const [kioskOpen, setKioskOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const saveLockRef = useRef(false);

  useEffect(() => {
    setEnabled(Boolean(qrGateConfig.enabled));
    setSecretCode(qrGateConfig.secretCode || '');
    setSaveError('');
  }, [qrGateConfig.enabled, qrGateConfig.secretCode]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const todayStr = useMemo(
    () => getLocalDateAndTime(new Date(nowMs), config.timezone).tanggal,
    [nowMs, config.timezone]
  );
  const dailyCode = useMemo(() => computeDailyQrCode(secretCode, todayStr), [secretCode, todayStr]);
  const slot = getQrRotationSlot(nowMs);
  const remainingSec = getQrSlotRemainingSeconds(nowMs);
  const rotatingCode = useMemo(
    () => computeRotatingQrCode(secretCode, todayStr, slot),
    [secretCode, todayStr, slot]
  );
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
          ? 'QR Gerbang Sekolah aktif dan siap digunakan untuk Mode Kios 30 detik maupun cadangan GPS.'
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
    <>
      <div className={`rounded-2xl p-4 sm:p-6 border shadow-xs space-y-4 ${cardClass}`}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-lg font-bold flex items-center gap-2">
              <QrCode className="w-5 h-5 text-emerald-600" /> QR Gerbang &amp; Mode Kios Tablet (30 Detik)
            </h3>
            <p className={`text-xs ${muted}`}>
              Tampilkan Mode Kios di tablet gerbang sekolah dengan kode QR yang berotasi otomatis tiap 30 detik untuk mencegah titip absen sekaligus mengatasi kendala GPS ruang kelas.
            </p>
          </div>
          <span
            className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold ${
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
              Izinkan absen lewat Kios QR 30 detik &amp; QR Gerbang harian
            </label>

            <div className="space-y-1">
              <label className={`text-xs font-bold ${muted}`}>Kode Rahasia Rotasi Sekolah</label>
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

            {rotatingCode && (
              <div
                className={`p-3.5 rounded-2xl border space-y-2 ${
                  darkMode ? 'bg-emerald-950/30 border-emerald-800' : 'bg-emerald-50 border-emerald-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                    Kode Kios Dinamis 30 Detik
                  </p>
                  <span className="px-2 py-0.5 rounded-lg bg-emerald-700 text-white text-[10px] font-extrabold tabular-nums">
                    Berubah dlm {remainingSec}d
                  </span>
                </div>
                <p className="text-2xl font-mono font-extrabold tracking-[0.25em] tabular-nums">
                  {rotatingCode}
                </p>
                <div className="w-full h-1.5 rounded-full bg-emerald-200 dark:bg-emerald-950 overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 transition-all duration-700 ease-linear"
                    style={{ width: `${Math.round((remainingSec / 30) * 100)}%` }}
                  />
                </div>
                {dailyCode && (
                  <p className={`text-[11px] tabular-nums ${muted}`}>
                    Cadangan Kode Harian ({todayStr}):{' '}
                    <span className="font-mono font-bold text-slate-800 dark:text-slate-200">{dailyCode}</span>
                  </p>
                )}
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

            <div className="flex flex-wrap gap-2">
              {rotatingCode && (
                <button
                  type="button"
                  onClick={() => setKioskOpen(true)}
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Monitor className="w-3.5 h-3.5" /> Buka Layar Kios Tablet
                </button>
              )}
              {canManageAdmin && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave()}
                  className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" /> {saving ? 'Menyimpan...' : 'Simpan Pengaturan QR'}
                </button>
              )}
              {qrDataUrl && (
                <button
                  type="button"
                  onClick={handleDownloadQr}
                  className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border ${
                    darkMode ? 'bg-slate-800 border-slate-700 text-slate-100 hover:bg-slate-700' : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  <Download className="w-3.5 h-3.5" /> Unduh QR Harian
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-col items-center justify-center">
            {qrDataUrl ? (
              <div className="p-3 bg-white rounded-2xl border border-slate-200 shadow-xs text-center space-y-1.5">
                <img src={qrDataUrl} alt={`QR Gerbang ${todayStr}`} className="w-48 h-48 mx-auto rounded-lg" />
                <p className="text-[11px] font-bold text-slate-800">{config.schoolName}</p>
                <p className="text-[10px] font-mono text-slate-500 tabular-nums">
                  {todayStr} &bull; Harian {dailyCode}
                </p>
              </div>
            ) : (
              <div
                className={`w-52 h-52 rounded-2xl border-2 border-dashed flex flex-col items-center justify-center text-center p-4 gap-2 ${
                  darkMode ? 'border-slate-700 text-slate-400' : 'border-slate-300 text-slate-500'
                }`}
              >
                <QrCode className="w-8 h-8 opacity-50" />
                <p className="text-xs font-semibold">Klik &ldquo;Acak&rdquo; lalu simpan untuk menampilkan QR gerbang &amp; Kios 30 detik.</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {kioskOpen && (
        <QrKioskDisplay
          config={config}
          secretCode={secretCode}
          schoolLogoData={schoolLogoData}
          initialDarkMode={darkMode}
          onClose={() => setKioskOpen(false)}
        />
      )}
    </>
  );
}

