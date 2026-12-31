import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Maximize2, Minimize2, Moon, QrCode, RefreshCw, ShieldCheck, Sun, X } from 'lucide-react';
import { SchoolConfig } from '../../types';
import { getLocalDateAndTime } from '../../utils/attendance';
import {
  buildRotatingQrPayload,
  computeRotatingQrCode,
  getQrRotationSlot,
  getQrSlotRemainingSeconds
} from '../../utils/opsTools';

interface QrKioskDisplayProps {
  config: SchoolConfig;
  secretCode: string;
  schoolLogoData?: string;
  initialDarkMode: boolean;
  onClose: () => void;
}

export default function QrKioskDisplay({
  config,
  secretCode,
  schoolLogoData,
  initialDarkMode,
  onClose
}: QrKioskDisplayProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [kioskDark, setKioskDark] = useState(initialDarkMode);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('fullscreenchange', onFsChange);
    };
  }, [onClose]);

  const localNow = useMemo(() => {
    const dt = new Date(nowMs);
    const { tanggal } = getLocalDateAndTime(dt, config.timezone);
    const timeText = new Intl.DateTimeFormat('id-ID', {
      timeZone: config.timezone,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    }).format(dt);
    const datePretty = new Intl.DateTimeFormat('id-ID', {
      timeZone: config.timezone,
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    }).format(dt);
    return { tanggal, timeText: timeText.replace(/\./g, ':'), datePretty };
  }, [nowMs, config.timezone]);

  const slot = getQrRotationSlot(nowMs);
  const remaining = getQrSlotRemainingSeconds(nowMs);
  const progressPct = Math.max(0, Math.min(100, Math.round((remaining / 30) * 100)));

  const rotatingCode = useMemo(
    () => computeRotatingQrCode(secretCode, localNow.tanggal, slot),
    [secretCode, localNow.tanggal, slot]
  );

  const qrPayload = useMemo(
    () => (rotatingCode ? buildRotatingQrPayload(localNow.tanggal, slot, rotatingCode) : ''),
    [localNow.tanggal, slot, rotatingCode]
  );

  useEffect(() => {
    let active = true;
    if (!qrPayload) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(qrPayload, {
      width: 440,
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

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen?.();
      } else {
        await document.exitFullscreen?.();
      }
    } catch {
      // Fullscreen may be blocked inside embedded preview iframes
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Layar Kios QR Absensi Sekolah"
      className={`fixed inset-0 z-50 flex flex-col justify-between p-4 sm:p-8 overflow-y-auto transition-colors ${
        kioskDark ? 'bg-slate-950 text-slate-100' : 'bg-slate-100 text-slate-900'
      }`}
    >
      {/* Top Kiosk Header */}
      <header className="max-w-5xl w-full mx-auto flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {schoolLogoData ? (
            <img
              src={schoolLogoData}
              alt={config.schoolName}
              className="w-11 h-11 rounded-xl object-contain bg-white p-1 border border-slate-200 shrink-0"
            />
          ) : (
            <div className="w-11 h-11 rounded-xl bg-emerald-700 text-white flex items-center justify-center shrink-0">
              <QrCode className="w-6 h-6" />
            </div>
          )}
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              Mode Kios Tablet Gerbang Sekolah
            </p>
            <h2 className="text-base sm:text-xl font-extrabold tracking-tight truncate">
              {config.schoolName}
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setKioskDark(v => !v)}
            className={`px-3 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition ${
              kioskDark
                ? 'bg-slate-900 border-slate-800 text-slate-200 hover:bg-slate-800'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
            title={kioskDark ? 'Tampilan Terang' : 'Tampilan Gelap'}
          >
            {kioskDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            <span className="hidden sm:inline">{kioskDark ? 'Terang' : 'Gelap'}</span>
          </button>
          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            className={`px-3 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition ${
              kioskDark
                ? 'bg-slate-900 border-slate-800 text-slate-200 hover:bg-slate-800'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
            title={isFullscreen ? 'Keluar Layar Penuh' : 'Layar Penuh'}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            <span className="hidden sm:inline">{isFullscreen ? 'Normal' : 'Layar Penuh'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition"
          >
            <X className="w-4 h-4" /> Keluar Kios
          </button>
        </div>
      </header>

      {/* Main Centered QR Card */}
      <main className="max-w-4xl w-full mx-auto my-6">
        <div
          className={`rounded-2xl border shadow-xs p-5 sm:p-8 grid grid-cols-1 md:grid-cols-2 gap-6 sm:gap-8 items-center ${
            kioskDark
              ? 'bg-slate-900 border-slate-800'
              : 'bg-white border-slate-200'
          }`}
        >
          {/* QR Box (Always white card for reliable camera scanning) */}
          <div className="flex flex-col items-center justify-center">
            {qrDataUrl ? (
              <div className="p-4 sm:p-5 bg-white rounded-2xl border border-slate-200 shadow-xs text-center space-y-2.5">
                <img
                  src={qrDataUrl}
                  alt={`QR Kios Dinamis ${localNow.tanggal}`}
                  className="w-60 h-60 sm:w-72 sm:h-72 mx-auto rounded-lg"
                />
                <div className="flex items-center justify-center gap-1.5 text-[11px] font-bold text-emerald-800">
                  <RefreshCw className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Rotasi Otomatis 30 Detik</span>
                </div>
              </div>
            ) : (
              <div className="w-64 h-64 rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 flex flex-col items-center justify-center p-4 text-center gap-2">
                <QrCode className="w-10 h-10 opacity-40" />
                <p className="text-xs font-semibold opacity-75">
                  Kode rahasia QR Gerbang belum dikonfigurasi oleh Admin.
                </p>
              </div>
            )}
          </div>

          {/* Live Clock + 6-Digit Dynamic Code + Countdown */}
          <div className="space-y-5 text-center md:text-left">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {localNow.datePretty}
              </p>
              <p className="text-4xl sm:text-5xl font-black tracking-tight tabular-nums mt-1">
                {localNow.timeText}{' '}
                <span className="text-lg sm:text-xl font-extrabold text-emerald-600 dark:text-emerald-400">
                  WIB
                </span>
              </p>
            </div>

            {rotatingCode && (
              <div
                className={`rounded-2xl p-4 sm:p-5 border space-y-3 ${
                  kioskDark
                    ? 'bg-emerald-950/30 border-emerald-800/80'
                    : 'bg-emerald-50/80 border-emerald-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs font-bold">
                  <span className="text-emerald-700 dark:text-emerald-300 uppercase tracking-wider">
                    Kode Dinamis Saat Ini
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-lg text-[11px] font-extrabold tabular-nums ${
                      remaining <= 6
                        ? 'bg-amber-600 text-white'
                        : 'bg-emerald-700 text-white'
                    }`}
                  >
                    {remaining} detik
                  </span>
                </div>

                <p className="text-4xl sm:text-5xl font-mono font-black tracking-[0.22em] tabular-nums text-emerald-900 dark:text-emerald-100">
                  {rotatingCode}
                </p>

                <div className="space-y-1.5">
                  <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-700 ease-linear ${
                        remaining <= 6 ? 'bg-amber-500' : 'bg-emerald-600'
                      }`}
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 tabular-nums">
                    Berubah dalam {remaining}d &bull; Slot #{slot}
                  </p>
                </div>
              </div>
            )}

            <div
              className={`rounded-xl p-3.5 border flex items-start gap-2.5 text-left text-xs ${
                kioskDark
                  ? 'bg-slate-800/70 border-slate-700 text-slate-300'
                  : 'bg-slate-50 border-slate-200 text-slate-600'
              }`}
            >
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                Pindai QR atau ketik 6 digit kode di atas melalui menu{' '}
                <span className="font-bold">Pakai QR Gerbang</span> pada ponsel pribadi masing-masing pegawai.
              </p>
            </div>
          </div>
        </div>
      </main>

      {/* Subtle Bottom Footer */}
      <footer className="max-w-5xl w-full mx-auto flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
        <span>Jam Kerja: {config.jamMasuk} &ndash; {config.jamPulang} WIB &bull; Tekan Esc untuk keluar kios</span>
        <span className="tabular-nums">Periode Tanggal: {localNow.tanggal}</span>
      </footer>
    </div>
  );
}
