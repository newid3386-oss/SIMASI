import React, { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, QrCode, X } from 'lucide-react';
import { QrGateConfig } from '../types';
import { verifyRotatingQrGateInput } from '../utils/opsTools';

export type QrVerificationMode = 'ROTATING_30S' | 'DAILY_CODE';

interface QrGateFallbackPanelProps {
  qrGateConfig: QrGateConfig;
  todayStr: string;
  verified: boolean;
  verifiedMode?: QrVerificationMode;
  onVerified: (mode: QrVerificationMode) => void;
  onClear: () => void;
  darkMode: boolean;
  onToast: (text: string, type: 'success' | 'error' | 'info') => void;
  openTrigger?: number;
}

interface BarcodeDetectorLike {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
}

export default function QrGateFallbackPanel({
  qrGateConfig,
  todayStr,
  verified,
  verifiedMode = 'DAILY_CODE',
  onVerified,
  onClear,
  darkMode,
  onToast,
  openTrigger = 0
}: QrGateFallbackPanelProps) {
  const [open, setOpen] = useState(false);
  const [codeInput, setCodeInput] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [scanning, setScanning] = useState(false);
  const [startingCamera, setStartingCamera] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const scannerLockRef = useRef(false);
  const mountedRef = useRef(true);

  const stopScanner = () => {
    scannerLockRef.current = false;
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    if (mountedRef.current) {
      setScanning(false);
      setStartingCamera(false);
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopScanner();
    };
  }, []);

  useEffect(() => {
    if (openTrigger > 0 && !verified) {
      setOpen(true);
      setErrorMsg('');
      window.setTimeout(() => {
        containerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 40);
    }
  }, [openTrigger, verified]);

  if (!qrGateConfig.enabled || !qrGateConfig.secretCode) return null;

  const checkCode = (raw: string) => {
    if (!raw.trim()) {
      setErrorMsg('Masukkan 6 digit kode gerbang terlebih dahulu.');
      return;
    }
    const res = verifyRotatingQrGateInput(raw, qrGateConfig.secretCode, todayStr, Date.now());
    if (res.valid) {
      const mode: QrVerificationMode = res.mode || 'DAILY_CODE';
      stopScanner();
      setErrorMsg('');
      setCodeInput('');
      setOpen(false);
      onVerified(mode);
      onToast(
        mode === 'ROTATING_30S'
          ? 'QR Kios Dinamis (30 detik) terverifikasi! Lanjutkan foto selfie dan tanda tangan.'
          : 'QR Gerbang Sekolah terverifikasi! Anda dapat melanjutkan absen meski GPS kurang akurat.',
        'success'
      );
    } else {
      setErrorMsg(res.reason || 'Kode QR tidak valid.');
    }
  };

  const startScanner = async () => {
    if (scannerLockRef.current || startingCamera || scanning) return;
    setErrorMsg('');
    const DetectorCtor = (
      window as unknown as {
        BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike;
      }
    ).BarcodeDetector;
    if (!DetectorCtor) {
      setErrorMsg('Browser ini belum mendukung pemindaian kamera langsung. Silakan ketik 6 digit kode di papan gerbang.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorMsg('Kamera tidak tersedia pada perangkat ini. Ketik 6 digit kode gerbang.');
      return;
    }
    scannerLockRef.current = true;
    setStartingCamera(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false
      });
      if (!mountedRef.current || !scannerLockRef.current) {
        stream.getTracks().forEach(t => t.stop());
        return;
      }
      streamRef.current = stream;
      setScanning(true);
      setStartingCamera(false);
      const detector = new DetectorCtor({ formats: ['qr_code'] });
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      }, 60);
      timerRef.current = window.setInterval(async () => {
        if (!videoRef.current || videoRef.current.readyState < 2) return;
        try {
          const hits = await detector.detect(videoRef.current);
          const first = hits[0]?.rawValue;
          if (first) {
            checkCode(first);
          }
        } catch {
          // ignore transient frame errors
        }
      }, 450);
    } catch {
      stopScanner();
      if (mountedRef.current) {
        setErrorMsg('Izin kamera ditolak. Ketik 6 digit kode yang tampil di gerbang.');
      }
    }
  };

  if (verified) {
    return (
      <div
        className={`rounded-2xl p-3 border flex items-center justify-between gap-2 text-xs ${
          darkMode
            ? 'bg-emerald-950/40 border-emerald-700 text-emerald-100'
            : 'bg-emerald-50 border-emerald-300 text-emerald-900'
        }`}
      >
        <span className="inline-flex items-center gap-2 font-bold">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          {verifiedMode === 'ROTATING_30S'
            ? 'QR Kios Dinamis 30d Terverifikasi (anti-titip & cadangan GPS aktif)'
            : 'QR Gerbang Sekolah Terverifikasi (cadangan GPS aktif)'}
        </span>
        <button
          type="button"
          onClick={() => {
            setErrorMsg('');
            onClear();
          }}
          className="text-[11px] font-bold underline opacity-80 hover:opacity-100 shrink-0"
        >
          Batalkan
        </button>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`rounded-2xl border p-3 space-y-2.5 text-xs ${
        darkMode ? 'bg-slate-800/50 border-slate-700' : 'bg-slate-50 border-slate-200'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-bold inline-flex items-center gap-1.5">
          <QrCode className="w-4 h-4 text-emerald-600" />
          Sinyal GPS lemah di sekolah?
        </span>
        <button
          type="button"
          onClick={() => {
            if (open) stopScanner();
            setOpen(v => !v);
            setErrorMsg('');
          }}
          className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-[11px]"
        >
          {open ? 'Tutup' : 'Pakai QR Gerbang'}
        </button>
      </div>

      {open && (
        <div className="space-y-2.5 pt-1">
          <p className={`text-[11px] ${darkMode ? 'text-slate-300' : 'text-slate-600'}`}>
            Pindai QR Kios dinamis 30 detik di tablet gerbang atau masukkan 6 digit kode hari ini ({todayStr}).
          </p>

          {scanning ? (
            <div className="relative rounded-xl overflow-hidden border border-emerald-500 bg-black">
              <video ref={videoRef} playsInline muted className="w-full h-44 object-cover" />
              <button
                type="button"
                onClick={stopScanner}
                className="absolute top-2 right-2 p-1.5 rounded-full bg-black/70 text-white"
                aria-label="Hentikan pemindai QR"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={startingCamera}
              onClick={() => void startScanner()}
              className={`w-full py-2 rounded-xl border font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-60 disabled:cursor-not-allowed ${
                darkMode
                  ? 'bg-slate-900 border-slate-700 text-slate-100 hover:bg-slate-800'
                  : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100'
              }`}
            >
              <Camera className="w-3.5 h-3.5" />
              {startingCamera ? 'Membuka Kamera...' : 'Pindai QR dengan Kamera'}
            </button>
          )}

          <div className="flex gap-2">
            <input
              type="text"
              inputMode="numeric"
              maxLength={32}
              disabled={startingCamera}
              value={codeInput}
              onChange={e => {
                setCodeInput(e.target.value);
                if (errorMsg) setErrorMsg('');
              }}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  checkCode(codeInput);
                }
              }}
              placeholder="Atau ketik 6 digit kode gerbang"
              className={`flex-1 px-3 py-2 rounded-xl border font-mono text-xs disabled:opacity-60 ${
                darkMode ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
              }`}
            />
            <button
              type="button"
              disabled={startingCamera}
              onClick={() => checkCode(codeInput)}
              className="px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 disabled:cursor-not-allowed text-white rounded-xl font-bold whitespace-nowrap"
            >
              Verifikasi
            </button>
          </div>

          {errorMsg && (
            <p role="alert" className="text-[11px] font-semibold text-red-600 dark:text-red-400">
              {errorMsg}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
