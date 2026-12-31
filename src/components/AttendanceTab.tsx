import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Clock,
  LogOut,
  MapPin,
  PenTool,
  RefreshCw,
  Upload,
  UserCheck,
  Zap
} from 'lucide-react';
import QrGateFallbackPanel, { QrVerificationMode } from './QrGateFallbackPanel';

const GeofenceMap = lazy(() => import('./GeofenceMap'));
import { Absensi, BLUEPRINT_LIMITS, HariLibur, QrGateConfig, SchoolConfig, StaffShiftOverride, UserProfile } from '../types';
import {
  checkHolidayOrOffDay,
  EARLY_CHECKOUT_NOTE_MIN_LEN,
  evaluateCheckInStatus,
  evaluateEarlyCheckout,
  formatFileSizeKb,
  getLocalDateAndTime,
  haversineDistance,
  isAdminRole,
  OUTSIDE_GEOFENCE_NOTE_MIN_LEN,
  validateEarlyCheckoutNote,
  validateOutsideGeofenceNote
} from '../utils/attendance';
import { getSavedSignatureDataUrl, setSavedSignatureDataUrl } from '../utils/branding';
import { estimateDataUrlBytes, pickCompressedDataUrl, TARGET_SELFIE_MAX_BYTES } from '../utils/mediaArchive';
import {
  evaluateGpsCheckInEligibility,
  extractActionErrorMessage,
  formatDeviceWithTag,
  formatGeolocationError,
  getCachedGoodGpsFix,
  getOrCreateClientDeviceId,
  GpsFixSample,
  isMorningAttendanceWindow,
  MORNING_GOOD_GPS_MAX_AGE_MS,
  pickBestGpsPosition,
  resolveSmartGpsFallback,
  saveCachedGoodGpsFix,
  SmartGpsResolutionResult,
  validateAttendanceSubmissionInput
} from '../utils/opsTools';
import { resolveEffectiveStaffSchedule } from '../utils/staffSchedule';
import { formatSelfieWatermarkLines, SelfieWatermarkMeta } from '../utils/pegawaiImport';
import { recordAttendance } from '../services/firestoreService';
import {
  buildOfflinePreviewRecord,
  enqueueOfflineAttendance,
  isTransientNetworkError
} from '../services/offlineAttendanceQueue';

interface AttendanceTabProps {
  profile: UserProfile;
  config: SchoolConfig;
  qrGateConfig?: QrGateConfig;
  staffShifts?: StaffShiftOverride[];
  existingToday: Absensi[];
  libur?: HariLibur[];
  darkMode: boolean;
  onSuccess: (record: Absensi) => void;
  onOfflineQueued?: (record: Absensi) => void;
  onToast: (text: string, type: 'success' | 'error' | 'info') => void;
}

function stampImageWithWatermark(
  imgSource: HTMLImageElement | HTMLVideoElement,
  meta: SelfieWatermarkMeta,
  maxW = 460,
  quality = 0.68
): string {
  const srcW = imgSource instanceof HTMLVideoElement ? imgSource.videoWidth || 640 : imgSource.naturalWidth || 640;
  const srcH = imgSource instanceof HTMLVideoElement ? imgSource.videoHeight || 480 : imgSource.naturalHeight || 480;
  const scale = Math.min(1, maxW / srcW);
  const w = Math.max(240, Math.round(srcW * scale));
  const h = Math.max(180, Math.round(srcH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.drawImage(imgSource, 0, 0, w, h);

  const lines = formatSelfieWatermarkLines(meta);
  const fontSize = Math.max(10, Math.min(13, Math.round(w * 0.028)));
  const lineHeight = fontSize + 5;
  const padX = 10;
  const padY = 8;
  const barHeight = lines.length * lineHeight + padY * 2;

  ctx.fillStyle = 'rgba(2, 44, 34, 0.78)';
  ctx.fillRect(0, h - barHeight, w, barHeight);
  ctx.fillStyle = '#10b981';
  ctx.fillRect(0, h - barHeight, 4, barHeight);

  ctx.textBaseline = 'top';
  lines.forEach((line, idx) => {
    ctx.font =
      idx === 0
        ? `bold ${fontSize}px ui-monospace, SFMono-Regular, monospace`
        : `${Math.max(9.5, fontSize - 1)}px system-ui, sans-serif`;
    ctx.fillStyle = idx === 0 ? '#a7f3d0' : '#f8fafc';
    ctx.fillText(line, padX + 2, h - barHeight + padY + idx * lineHeight, w - padX * 2 - 4);
  });

  return pickCompressedDataUrl(
    q => canvas.toDataURL('image/jpeg', q),
    TARGET_SELFIE_MAX_BYTES,
    [quality, 0.58, 0.48, 0.4, 0.34]
  );
}

function captureRawImageDataUrl(imgSource: HTMLImageElement | HTMLVideoElement, maxW = 460, quality = 0.85): string {
  const srcW = imgSource instanceof HTMLVideoElement ? imgSource.videoWidth || 640 : imgSource.naturalWidth || 640;
  const srcH = imgSource instanceof HTMLVideoElement ? imgSource.videoHeight || 480 : imgSource.naturalHeight || 480;
  const scale = Math.min(1, maxW / srcW);
  const w = Math.max(240, Math.round(srcW * scale));
  const h = Math.max(180, Math.round(srcH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.drawImage(imgSource, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', quality);
}

function getNetworkConnectionHint(): { effectiveType?: string; rtt?: number; downlink?: number } | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as Navigator & {
    connection?: { effectiveType?: string; rtt?: number; downlink?: number };
  };
  if (!nav.connection) return null;
  return {
    effectiveType: nav.connection.effectiveType,
    rtt: nav.connection.rtt,
    downlink: nav.connection.downlink
  };
}

export default function AttendanceTab({
  profile,
  config,
  qrGateConfig = { enabled: false, secretCode: '', updatedBy: 'system' },
  staffShifts = [],
  existingToday,
  libur = [],
  darkMode,
  onSuccess,
  onOfflineQueued,
  onToast
}: AttendanceTabProps) {
  const hasMasuk = existingToday.some(a => a.jenis === 'MASUK');
  const [jenis, setJenis] = useState<'MASUK' | 'PULANG'>(hasMasuk ? 'PULANG' : 'MASUK');
  const prevHasMasukRef = useRef(hasMasuk);
  const [gps, setGps] = useState<{ lat: number; lng: number; accuracy: number } | null>(null);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState('');
  const [indoorFallbackConfirmed, setIndoorFallbackConfirmed] = useState(false);
  const [smartGpsResolution, setSmartGpsResolution] = useState<SmartGpsResolutionResult | null>(null);
  const [cachedGpsFix, setCachedGpsFix] = useState<ReturnType<typeof getCachedGoodGpsFix>>(() => {
    const morning = isMorningAttendanceWindow(new Date(), config.timezone);
    return getCachedGoodGpsFix(
      profile.uid,
      Math.max(config.maxGpsAccuracyM, 150),
      Date.now(),
      morning ? MORNING_GOOD_GPS_MAX_AGE_MS : undefined
    );
  });
  const [qrOpenTrigger, setQrOpenTrigger] = useState(0);
  const [rawPhotoData, setRawPhotoData] = useState('');
  const [photoCapturedAt, setPhotoCapturedAt] = useState<Date | null>(null);
  const [photoData, setPhotoData] = useState('');
  const [cameraLoading, setCameraLoading] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [mediaError, setMediaError] = useState('');
  const [catatan, setCatatan] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [formErrorField, setFormErrorField] = useState<'account' | 'gps' | 'catatan' | 'photo' | 'signature' | null>(null);
  const [now, setNow] = useState(() => new Date());

  const [cameraActive, setCameraActive] = useState(false);
  const gpsSectionRef = useRef<HTMLDivElement | null>(null);
  const photoSectionRef = useRef<HTMLDivElement | null>(null);
  const notesInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isMountedRef = useRef(true);
  const cameraRequestedRef = useRef(false);
  const submitLockRef = useRef(false);
  const gpsBusyLockRef = useRef(false);
  const [isDrawing, setIsDrawing] = useState(false);
  const [hasSignature, setHasSignature] = useState(false);
  const [rememberSignature, setRememberSignature] = useState<boolean>(() =>
    Boolean(getSavedSignatureDataUrl(profile.uid))
  );
  const [loadedSavedSig, setLoadedSavedSig] = useState(false);
  const [qrVerified, setQrVerified] = useState(false);
  const [qrMode, setQrMode] = useState<QrVerificationMode>('DAILY_CODE');
  const autoGpsTriedRef = useRef(false);
  const gpsReqIdRef = useRef(0);
  const gpsWatchIdRef = useRef<number | null>(null);
  const gpsRefineTimerRef = useRef<number | null>(null);
  const gpsSamplesRef = useRef<GpsFixSample[]>([]);

  const stopGpsRefinement = () => {
    if (gpsWatchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(gpsWatchIdRef.current);
      gpsWatchIdRef.current = null;
    }
    if (gpsRefineTimerRef.current !== null) {
      window.clearTimeout(gpsRefineTimerRef.current);
      gpsRefineTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (prevHasMasukRef.current !== hasMasuk) {
      prevHasMasukRef.current = hasMasuk;
      setJenis(hasMasuk ? 'PULANG' : 'MASUK');
    }
  }, [hasMasuk]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const ratio = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(240, rect.width);
    const cssH = 150;
    canvas.width = cssW * ratio;
    canvas.height = cssH * ratio;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.8;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#065f46';

    const saved = getSavedSignatureDataUrl(profile.uid);
    if (saved) {
      const img = new Image();
      img.onload = () => {
        if (!isMountedRef.current || !canvasRef.current) return;
        ctx.drawImage(img, 0, 0, cssW, cssH);
        setHasSignature(true);
        setLoadedSavedSig(true);
      };
      img.src = saved;
    }
  }, [profile.uid]);

  // Silent one-time GPS pre-fetch prioritizing high accuracy with automatic smart indoor fallback
  useEffect(() => {
    if (autoGpsTriedRef.current || profile.status === 'NONAKTIF' || gps || !navigator.geolocation) return;
    autoGpsTriedRef.current = true;
    const reqId = ++gpsReqIdRef.current;
    const morningNow = isMorningAttendanceWindow(new Date(), config.timezone);
    const cacheMaxAgeMs = morningNow ? MORNING_GOOD_GPS_MAX_AGE_MS : undefined;
    const cacheAccCap = Math.max(config.maxGpsAccuracyM, 150);

    navigator.geolocation.getCurrentPosition(
      pos => {
        if (!isMountedRef.current || gpsReqIdRef.current !== reqId) return;
        const fix: GpsFixSample = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          timestampMs: pos.timestamp || Date.now()
        };
        gpsSamplesRef.current = [fix];
        let latestCache = getCachedGoodGpsFix(profile.uid, cacheAccCap, Date.now(), cacheMaxAgeMs);
        const fixDist = haversineDistance(fix.lat, fix.lng, config.schoolLat, config.schoolLng);
        if (fix.accuracy <= cacheAccCap && fixDist <= config.schoolRadiusM) {
          saveCachedGoodGpsFix(profile.uid, fix);
          latestCache = getCachedGoodGpsFix(profile.uid, cacheAccCap, Date.now(), cacheMaxAgeMs);
          setCachedGpsFix(latestCache);
        }
        const smart = resolveSmartGpsFallback({
          liveSamples: [fix],
          cachedFix: latestCache,
          schoolLat: config.schoolLat,
          schoolLng: config.schoolLng,
          schoolRadiusM: config.schoolRadiusM,
          maxGpsAccuracyM: config.maxGpsAccuracyM,
          allowOutsideGeofence: config.allowOutsideGeofence,
          isMorningWindow: morningNow,
          networkHint: getNetworkConnectionHint()
        });
        if (smart.resolved) {
          setGps({ lat: smart.lat, lng: smart.lng, accuracy: smart.accuracy });
          setSmartGpsResolution(smart);
          setIndoorFallbackConfirmed(smart.autoIndoorActivated);
        } else {
          setGps({ lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy });
          setSmartGpsResolution(null);
        }
      },
      err => {
        if (!isMountedRef.current || gpsReqIdRef.current !== reqId || err.code === 1 || !morningNow) {
          return;
        }
        const latestCache = getCachedGoodGpsFix(profile.uid, cacheAccCap, Date.now(), cacheMaxAgeMs);
        const smart = resolveSmartGpsFallback({
          liveSamples: [],
          cachedFix: latestCache,
          schoolLat: config.schoolLat,
          schoolLng: config.schoolLng,
          schoolRadiusM: config.schoolRadiusM,
          maxGpsAccuracyM: config.maxGpsAccuracyM,
          allowOutsideGeofence: config.allowOutsideGeofence,
          isMorningWindow: morningNow,
          networkHint: getNetworkConnectionHint(),
          fallbackErrorCode: err.code
        });
        if (smart.resolved) {
          setGps({ lat: smart.lat, lng: smart.lng, accuracy: smart.accuracy });
          setSmartGpsResolution(smart);
          setIndoorFallbackConfirmed(smart.autoIndoorActivated);
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  }, [
    profile.status,
    profile.uid,
    config.maxGpsAccuracyM,
    config.schoolLat,
    config.schoolLng,
    config.schoolRadiusM,
    config.allowOutsideGeofence,
    config.timezone,
    gps
  ]);

  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      cameraRequestedRef.current = false;
      stopGpsRefinement();
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(t => t.stop());
        streamRef.current = null;
      }
      if (videoRef.current?.srcObject) {
        const stream = videoRef.current.srcObject as MediaStream;
        stream.getTracks().forEach(t => t.stop());
        videoRef.current.srcObject = null;
      }
    };
  }, []);

  const todaySchedule = resolveEffectiveStaffSchedule({
    config,
    staffShifts,
    userId: profile.uid,
    nama: profile.nama,
    date: now
  });
  const liveEval = evaluateCheckInStatus(
    now,
    todaySchedule.jamMasuk,
    todaySchedule.toleransiMenit,
    config.timezone
  );
  const earlyEval = evaluateEarlyCheckout(now, todaySchedule.jamPulang, config.timezone);
  const distanceM = gps ? haversineDistance(gps.lat, gps.lng, config.schoolLat, config.schoolLng) : null;
  const inArea = distanceM !== null ? distanceM <= config.schoolRadiusM : null;
  const gpsEligibility = gps
    ? evaluateGpsCheckInEligibility({
        distanceM: distanceM ?? 0,
        schoolRadiusM: config.schoolRadiusM,
        accuracyM: gps.accuracy,
        maxGpsAccuracyM: config.maxGpsAccuracyM,
        allowOutsideGeofence: config.allowOutsideGeofence,
        verifiedByQrCode: qrVerified,
        indoorFallbackConfirmed
      })
    : null;
  const gpsAccuracySoftWarning = Boolean(gpsEligibility?.softWarning);
  const gpsCanUseIndoorFallback = Boolean(
    gps &&
      !qrVerified &&
      gpsEligibility &&
      gpsEligibility.canUseIndoorFallback &&
      !gpsEligibility.allowed
  );
  const gpsBlockedByAccuracy = Boolean(
    gps &&
      !qrVerified &&
      gpsEligibility &&
      !gpsEligibility.allowed &&
      !gpsCanUseIndoorFallback
  );
  const gpsQualityLabel =
    gps === null
      ? null
      : smartGpsResolution?.source === 'AUTO_CACHE_FALLBACK'
        ? 'Fallback Sekolah'
        : smartGpsResolution?.source === 'SMART_CACHE_ANCHOR' ||
            smartGpsResolution?.source === 'CELLULAR_INDOOR_ESTIMATE'
          ? 'Estimasi Seluler'
          : smartGpsResolution?.source === 'GPS_MULTI_SAMPLE'
            ? 'Terkalibrasi'
            : gps.accuracy <= Math.min(25, config.maxGpsAccuracyM * 0.5)
              ? 'Baik'
              : gps.accuracy <= config.maxGpsAccuracyM
                ? 'Cukup'
                : gpsAccuracySoftWarning || gpsEligibility?.indoorFallbackActive
                  ? 'Standar / Indoor'
                  : gpsCanUseIndoorFallback
                    ? 'Indoor Lemah'
                    : 'Terlalu Rendah';
  const holidayStatus = checkHolidayOrOffDay(liveEval.tanggal, libur, todaySchedule);
  const effectiveInAreaForNote = Boolean(qrVerified || gpsEligibility?.inArea || gpsEligibility?.indoorFallbackActive);
  const requiresOutsideNote = Boolean(gps && !effectiveInAreaForNote && config.allowOutsideGeofence);
  const outsideNoteCheck = validateOutsideGeofenceNote({
    inArea: gps ? effectiveInAreaForNote : true,
    allowOutsideGeofence: config.allowOutsideGeofence,
    catatan
  });
  const requiresEarlyNote = jenis === 'PULANG' && todaySchedule.aktif && earlyEval.isEarly;
  const earlyNoteCheck = validateEarlyCheckoutNote({
    jenis,
    isEarly: todaySchedule.aktif && earlyEval.isEarly,
    catatan
  });
  const noteRequired = requiresOutsideNote || requiresEarlyNote;
  const noteValid = outsideNoteCheck.valid && earlyNoteCheck.valid;

  const canSimulateGps = isAdminRole(profile.role);
  const isInactive = profile.status === 'NONAKTIF';

  // Auto-clear contextual errors cleanly as soon as the user fixes the underlying condition
  useEffect(() => {
    if (qrVerified && gpsError) {
      setGpsError('');
    }
  }, [qrVerified, gpsError]);

  useEffect(() => {
    if (photoData && mediaError) {
      setMediaError('');
    }
  }, [photoData, mediaError]);

  useEffect(() => {
    if (!formError) return;
    const gpsOk = qrVerified || Boolean(gps && gpsEligibility?.allowed);
    if (
      (formErrorField === 'account' && !isInactive) ||
      (formErrorField === 'gps' && gpsOk) ||
      (formErrorField === 'catatan' && noteValid) ||
      (formErrorField === 'photo' && Boolean(photoData)) ||
      (formErrorField === 'signature' && hasSignature)
    ) {
      setFormError('');
      setFormErrorField(null);
    }
  }, [
    formError,
    formErrorField,
    isInactive,
    qrVerified,
    gps,
    gpsEligibility?.allowed,
    noteValid,
    photoData,
    hasSignature
  ]);

  useEffect(() => {
    if (!rawPhotoData || !photoCapturedAt) {
      return;
    }
    const localTime = getLocalDateAndTime(photoCapturedAt, config.timezone);
    const meta: SelfieWatermarkMeta = {
      schoolName: config.schoolName,
      userName: profile.nama,
      jenis,
      tanggal: localTime.tanggal,
      waktuLokal: localTime.jamMenit,
      timezone: config.timezone,
      lat: gps?.lat ?? null,
      lng: gps?.lng ?? null,
      distanceM,
      inArea
    };
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (!cancelled) {
        setPhotoData(stampImageWithWatermark(img, meta, 460, 0.66));
      }
    };
    img.src = rawPhotoData;
    return () => {
      cancelled = true;
    };
  }, [rawPhotoData, photoCapturedAt, gps?.lat, gps?.lng, distanceM, inArea, jenis, profile.nama, config.schoolName, config.timezone]);

  const handleUseCachedGpsFix = () => {
    if (!cachedGpsFix || submitting || gpsLoading) return;
    stopGpsRefinement();
    const morningNow = isMorningAttendanceWindow(new Date(), config.timezone);
    const smart = resolveSmartGpsFallback({
      liveSamples: [],
      cachedFix: cachedGpsFix,
      schoolLat: config.schoolLat,
      schoolLng: config.schoolLng,
      schoolRadiusM: config.schoolRadiusM,
      maxGpsAccuracyM: config.maxGpsAccuracyM,
      allowOutsideGeofence: config.allowOutsideGeofence,
      isMorningWindow: morningNow,
      networkHint: getNetworkConnectionHint(),
      fallbackErrorCode: 3
    });
    setGpsError('');
    if (smart.resolved) {
      setIndoorFallbackConfirmed(smart.autoIndoorActivated);
      setSmartGpsResolution(smart);
      setGps({ lat: smart.lat, lng: smart.lng, accuracy: smart.accuracy });
      onToast(`${smart.title} (${cachedGpsFix.ageMinutes} mnt lalu).`, 'info');
    } else {
      setIndoorFallbackConfirmed(false);
      setSmartGpsResolution(null);
      setGps({
        lat: cachedGpsFix.lat,
        lng: cachedGpsFix.lng,
        accuracy: cachedGpsFix.accuracy
      });
      onToast(
        `Menggunakan titik GPS akurat terakhir (±${Math.round(cachedGpsFix.accuracy)} m, ${cachedGpsFix.ageMinutes} mnt lalu).`,
        'success'
      );
    }
  };

  const handleGetLocation = (simulate = false) => {
    if (submitting) return;
    if (simulate) {
      if (!canSimulateGps) {
        const msg = 'Simulasi titik sekolah hanya tersedia untuk Admin.';
        setGpsError(msg);
        onToast(msg, 'error');
        return;
      }
      if (gpsBusyLockRef.current || gpsLoading) return;
      stopGpsRefinement();
      setIndoorFallbackConfirmed(false);
      setSmartGpsResolution(null);
      setGpsError('');
      setGps({ lat: config.schoolLat, lng: config.schoolLng, accuracy: 8 });
      onToast('Koordinat simulasi area sekolah diterapkan (jarak 0 meter).', 'success');
      return;
    }
    if (isInactive) {
      const msg = 'Akun Anda berstatus Nonaktif dan tidak dapat mengambil lokasi absensi.';
      setGpsError(msg);
      onToast(msg, 'error');
      return;
    }
    if (!navigator.geolocation) {
      const msg = 'Browser Anda tidak mendukung GPS. Gunakan perangkat dengan layanan lokasi atau QR Gerbang.';
      setGpsError(msg);
      onToast(msg, 'error');
      return;
    }
    if (gpsBusyLockRef.current || gpsLoading) return;
    gpsBusyLockRef.current = true;
    const reqId = ++gpsReqIdRef.current;
    stopGpsRefinement();
    setIndoorFallbackConfirmed(false);
    setSmartGpsResolution(null);
    gpsSamplesRef.current = [];
    setGpsError('');
    setGpsLoading(true);

    const morningNow = isMorningAttendanceWindow(new Date(), config.timezone);
    const cacheMaxAgeMs = morningNow ? MORNING_GOOD_GPS_MAX_AGE_MS : undefined;
    const cacheAccCap = Math.max(config.maxGpsAccuracyM, 150);

    const resolveFromSamples = (
      samples: readonly GpsFixSample[],
      fallbackErrorCode?: number
    ): {
      smart: SmartGpsResolutionResult;
      bestRaw: GpsFixSample | null;
      latestCache: ReturnType<typeof getCachedGoodGpsFix>;
    } => {
      let latestCache = getCachedGoodGpsFix(profile.uid, cacheAccCap, Date.now(), cacheMaxAgeMs);
      const bestRaw = pickBestGpsPosition(samples);
      if (bestRaw) {
        const bestDist = haversineDistance(
          bestRaw.lat,
          bestRaw.lng,
          config.schoolLat,
          config.schoolLng
        );
        if (bestRaw.accuracy <= cacheAccCap && bestDist <= config.schoolRadiusM) {
          saveCachedGoodGpsFix(profile.uid, bestRaw);
          latestCache = getCachedGoodGpsFix(profile.uid, cacheAccCap, Date.now(), cacheMaxAgeMs);
          setCachedGpsFix(latestCache);
        }
      }
      const smart = resolveSmartGpsFallback({
        liveSamples: samples,
        cachedFix: latestCache,
        schoolLat: config.schoolLat,
        schoolLng: config.schoolLng,
        schoolRadiusM: config.schoolRadiusM,
        maxGpsAccuracyM: config.maxGpsAccuracyM,
        allowOutsideGeofence: config.allowOutsideGeofence,
        isMorningWindow: morningNow,
        networkHint: getNetworkConnectionHint(),
        fallbackErrorCode
      });
      return { smart, bestRaw, latestCache };
    };

    const startRefinementWatch = (initialAcc: number) => {
      if (!navigator.geolocation || typeof navigator.geolocation.watchPosition !== 'function') return;
      let currentWatchBestAcc = initialAcc;
      gpsWatchIdRef.current = navigator.geolocation.watchPosition(
        betterPos => {
          if (!isMountedRef.current || gpsReqIdRef.current !== reqId) {
            stopGpsRefinement();
            return;
          }
          const sample: GpsFixSample = {
            lat: betterPos.coords.latitude,
            lng: betterPos.coords.longitude,
            accuracy: betterPos.coords.accuracy,
            timestampMs: betterPos.timestamp || Date.now()
          };
          gpsSamplesRef.current = [...gpsSamplesRef.current.slice(-5), sample];
          const { smart, bestRaw } = resolveFromSamples(gpsSamplesRef.current);
          const candidateAcc = smart.resolved ? smart.accuracy : bestRaw?.accuracy ?? sample.accuracy;
          if (candidateAcc < currentWatchBestAcc - 3 || (smart.resolved && smart.source === 'GPS_MULTI_SAMPLE')) {
            currentWatchBestAcc = candidateAcc;
            if (smart.resolved) {
              setGps({ lat: smart.lat, lng: smart.lng, accuracy: smart.accuracy });
              setSmartGpsResolution(smart);
              setIndoorFallbackConfirmed(smart.autoIndoorActivated);
              if (smart.accuracy <= config.maxGpsAccuracyM && !smart.autoIndoorActivated) {
                stopGpsRefinement();
                onToast(`Akurasi GPS meningkat menjadi ±${Math.round(smart.accuracy)} m.`, 'success');
              }
            } else if (bestRaw) {
              setGps({ lat: bestRaw.lat, lng: bestRaw.lng, accuracy: bestRaw.accuracy });
              setSmartGpsResolution(null);
            }
          }
        },
        () => {
          stopGpsRefinement();
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 4500 }
      );
      gpsRefineTimerRef.current = window.setTimeout(() => {
        stopGpsRefinement();
      }, 4000);
    };

    const handleSuccess = (pos: GeolocationPosition, isFallback: boolean) => {
      if (!isMountedRef.current || gpsReqIdRef.current !== reqId) return;
      const sample: GpsFixSample = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
        timestampMs: pos.timestamp || Date.now()
      };
      gpsSamplesRef.current = [...gpsSamplesRef.current.slice(-5), sample];
      const { smart, bestRaw } = resolveFromSamples(gpsSamplesRef.current);

      gpsBusyLockRef.current = false;
      setGpsLoading(false);
      setGpsError('');

      if (smart.resolved) {
        setGps({ lat: smart.lat, lng: smart.lng, accuracy: smart.accuracy });
        setSmartGpsResolution(smart);
        setIndoorFallbackConfirmed(smart.autoIndoorActivated);
        if (smart.source === 'GPS_PRESISI' || smart.source === 'GPS_MULTI_SAMPLE') {
          onToast(
            `Lokasi diperoleh (akurasi ±${Math.round(smart.accuracy)} m${isFallback ? ', mode standar' : ''}).`,
            'success'
          );
        } else {
          startRefinementWatch(smart.accuracy);
          onToast(`${smart.title}. Absensi pagi tetap dapat dilanjutkan.`, 'info');
        }
        return;
      }

      const fallbackRaw = bestRaw || sample;
      const nextAcc = fallbackRaw.accuracy;
      const nextDist = haversineDistance(
        fallbackRaw.lat,
        fallbackRaw.lng,
        config.schoolLat,
        config.schoolLng
      );
      const evalNext = evaluateGpsCheckInEligibility({
        distanceM: nextDist,
        schoolRadiusM: config.schoolRadiusM,
        accuracyM: nextAcc,
        maxGpsAccuracyM: config.maxGpsAccuracyM,
        allowOutsideGeofence: config.allowOutsideGeofence,
        verifiedByQrCode: qrVerified
      });
      setGps({ lat: fallbackRaw.lat, lng: fallbackRaw.lng, accuracy: nextAcc });
      setSmartGpsResolution(null);

      if (nextAcc > config.maxGpsAccuracyM) {
        startRefinementWatch(nextAcc);
      }
      if (!evalNext.allowed) {
        onToast(evalNext.reason, 'error');
      } else {
        onToast(`Lokasi diperoleh (akurasi ±${Math.round(nextAcc)} m).`, 'success');
      }
    };

    navigator.geolocation.getCurrentPosition(
      pos => handleSuccess(pos, false),
      err => {
        if (!isMountedRef.current || gpsReqIdRef.current !== reqId) return;
        // Fallback once to standard/cellular accuracy on timeout/unavailable (common indoors/desktop)
        if (err.code === 2 || err.code === 3) {
          navigator.geolocation.getCurrentPosition(
            pos => handleSuccess(pos, true),
            fallbackErr => {
              if (!isMountedRef.current || gpsReqIdRef.current !== reqId) return;
              gpsBusyLockRef.current = false;
              setGpsLoading(false);
              const { smart } = resolveFromSamples([], fallbackErr.code);
              if (smart.resolved) {
                setGps({ lat: smart.lat, lng: smart.lng, accuracy: smart.accuracy });
                setSmartGpsResolution(smart);
                setIndoorFallbackConfirmed(smart.autoIndoorActivated);
                setGpsError('');
                onToast(smart.title, 'info');
                return;
              }
              const errMsg = formatGeolocationError(fallbackErr);
              setGpsError(errMsg);
              onToast(errMsg, 'error');
            },
            { enableHighAccuracy: false, timeout: 10000, maximumAge: 30000 }
          );
          return;
        }
        gpsBusyLockRef.current = false;
        setGpsLoading(false);
        const errMsg = formatGeolocationError(err);
        setGpsError(errMsg);
        onToast(errMsg, 'error');
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  };

  const startCamera = async () => {
    if (isInactive || submitting || cameraLoading || uploadingPhoto || cameraRequestedRef.current) {
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      const msg = config.requireLiveCameraOnly
        ? 'Kamera tidak tersedia atau tidak didukung di browser ini.'
        : 'Kamera tidak tersedia di browser ini. Anda dapat mengunggah foto.';
      setMediaError(msg);
      onToast(msg, 'error');
      return;
    }
    cameraRequestedRef.current = true;
    setMediaError('');
    setCameraLoading(true);
    try {
      setCameraActive(true);
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } });
      if (!isMountedRef.current || !cameraRequestedRef.current) {
        stream.getTracks().forEach(t => t.stop());
        return;
      }
      if (videoRef.current) {
        streamRef.current = stream;
        videoRef.current.srcObject = stream;
      } else {
        stream.getTracks().forEach(t => t.stop());
        cameraRequestedRef.current = false;
        setCameraActive(false);
        setMediaError('Pratinjau kamera gagal dimuat. Silakan coba buka kamera kembali.');
      }
    } catch {
      cameraRequestedRef.current = false;
      if (isMountedRef.current) {
        setCameraActive(false);
        const msg = config.requireLiveCameraOnly
          ? 'Tidak dapat mengakses kamera. Aktifkan izin kamera pada browser lalu coba ulang.'
          : 'Tidak dapat mengakses kamera. Anda dapat mengunggah foto.';
        setMediaError(msg);
        onToast(msg, 'error');
      }
    } finally {
      if (isMountedRef.current) {
        setCameraLoading(false);
      }
    }
  };

  const stopCamera = () => {
    cameraRequestedRef.current = false;
    setCameraLoading(false);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current?.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks().forEach(t => t.stop());
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  };

  const capturePhoto = () => {
    if (submitting || uploadingPhoto || !videoRef.current) return;
    if (videoRef.current.videoWidth === 0 || videoRef.current.videoHeight === 0) {
      const msg = 'Kamera sedang memuat gambar, silakan tunggu sebentar lalu tekan Ambil Foto lagi.';
      setMediaError(msg);
      onToast(msg, 'info');
      return;
    }
    setMediaError('');
    const raw = captureRawImageDataUrl(videoRef.current, 460, 0.85);
    const capturedTime = new Date();
    setRawPhotoData(raw);
    setPhotoCapturedAt(capturedTime);
    const localTime = getLocalDateAndTime(capturedTime, config.timezone);
    setPhotoData(
      stampImageWithWatermark(
        videoRef.current,
        {
          schoolName: config.schoolName,
          userName: profile.nama,
          jenis,
          tanggal: localTime.tanggal,
          waktuLokal: localTime.jamMenit,
          timezone: config.timezone,
          lat: gps?.lat ?? null,
          lng: gps?.lng ?? null,
          distanceM,
          inArea
        },
        460,
        0.66
      )
    );
    stopCamera();
    onToast('Foto selfie berhasil diambil dengan watermark waktu & lokasi.', 'success');
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    if (submitting || uploadingPhoto || cameraLoading || isInactive) {
      inputEl.value = '';
      return;
    }
    if (config.requireLiveCameraOnly) {
      inputEl.value = '';
      const msg = 'Mode wajib kamera langsung aktif — unggah foto galeri dinonaktifkan.';
      setMediaError(msg);
      onToast(msg, 'error');
      return;
    }
    const file = inputEl.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      inputEl.value = '';
      const msg = 'File foto harus berupa gambar (JPG, PNG, atau WebP).';
      setMediaError(msg);
      onToast(msg, 'error');
      return;
    }
    setMediaError('');
    setUploadingPhoto(true);
    const reader = new FileReader();
    reader.onerror = () => {
      inputEl.value = '';
      if (isMountedRef.current) {
        setUploadingPhoto(false);
        const msg = 'Gagal membaca file foto yang dipilih.';
        setMediaError(msg);
        onToast(msg, 'error');
      }
    };
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => {
        inputEl.value = '';
        if (isMountedRef.current) {
          setUploadingPhoto(false);
          const msg = 'Format foto tidak dapat dimuat. Silakan pilih foto lain.';
          setMediaError(msg);
          onToast(msg, 'error');
        }
      };
      img.onload = () => {
        if (!isMountedRef.current) return;
        const raw = captureRawImageDataUrl(img, 460, 0.85);
        setRawPhotoData(raw);
        setPhotoCapturedAt(new Date());
        setUploadingPhoto(false);
        setMediaError('');
        inputEl.value = '';
        onToast('Foto kehadiran siap digunakan dengan watermark otomatis.', 'success');
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  const startDrawing = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (submitting) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    setIsDrawing(true);
    setHasSignature(true);
    if (formErrorField === 'signature') {
      setFormError('');
      setFormErrorField(null);
    }
    ctx.beginPath();
    ctx.moveTo(e.clientX - rect.left, e.clientY - rect.top);
    canvas.setPointerCapture(e.pointerId);
  };

  const draw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawing || !canvasRef.current) return;
    const ctx = canvasRef.current.getContext('2d');
    if (!ctx) return;
    const rect = canvasRef.current.getBoundingClientRect();
    ctx.lineTo(e.clientX - rect.left, e.clientY - rect.top);
    ctx.stroke();
  };

  const clearSignature = () => {
    if (submitting) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    setHasSignature(false);
    setLoadedSavedSig(false);
  };

  const handleSubmit = async () => {
    if (submitLockRef.current || submitting || gpsLoading || cameraLoading || uploadingPhoto) {
      return;
    }

    const effectiveGps = gps
      ? gps
      : qrVerified
        ? { lat: config.schoolLat, lng: config.schoolLng, accuracy: 1 }
        : null;
    const submitGpsCheck = effectiveGps
      ? evaluateGpsCheckInEligibility({
          distanceM: haversineDistance(
            effectiveGps.lat,
            effectiveGps.lng,
            config.schoolLat,
            config.schoolLng
          ),
          schoolRadiusM: config.schoolRadiusM,
          accuracyM: effectiveGps.accuracy,
          maxGpsAccuracyM: config.maxGpsAccuracyM,
          allowOutsideGeofence: config.allowOutsideGeofence,
          verifiedByQrCode: qrVerified,
          indoorFallbackConfirmed
        })
      : null;

    const validation = validateAttendanceSubmissionInput({
      isInactive,
      hasEffectiveGps: Boolean(effectiveGps),
      gpsEligibilityAllowed: Boolean(submitGpsCheck?.allowed),
      gpsEligibilityReason: submitGpsCheck?.reason,
      outsideNoteValid: outsideNoteCheck.valid,
      outsideNoteReason:
        outsideNoteCheck.reason ||
        `Catatan alasan luar radius wajib diisi minimal ${OUTSIDE_GEOFENCE_NOTE_MIN_LEN} karakter.`,
      earlyNoteValid: earlyNoteCheck.valid,
      earlyNoteReason:
        earlyNoteCheck.reason ||
        `Catatan alasan pulang lebih awal wajib diisi minimal ${EARLY_CHECKOUT_NOTE_MIN_LEN} karakter.`,
      hasPhotoData: Boolean(photoData),
      hasSignature: Boolean(hasSignature && canvasRef.current)
    });

    if (!validation.valid) {
      setFormError(validation.reason);
      setFormErrorField(validation.field ?? null);
      onToast(validation.reason, 'error');
      if (validation.field === 'gps') {
        gpsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else if (validation.field === 'photo') {
        photoSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else if (validation.field === 'catatan') {
        notesInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        notesInputRef.current?.focus();
      } else if (validation.field === 'signature') {
        canvasRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      return;
    }

    if (!effectiveGps || !canvasRef.current) return;

    setFormError('');
    setFormErrorField(null);
    submitLockRef.current = true;

    try {
      const ttdData = canvasRef.current.toDataURL('image/png');
      if (rememberSignature) {
        setSavedSignatureDataUrl(profile.uid, ttdData);
      } else {
        setSavedSignatureDataUrl(profile.uid, '');
      }

      const resetFormAfterAccept = () => {
        setRawPhotoData('');
        setPhotoCapturedAt(null);
        setPhotoData('');
        setCatatan('');
        setGps(null);
        setGpsError('');
        setIndoorFallbackConfirmed(false);
        setSmartGpsResolution(null);
        setMediaError('');
        setFormError('');
        setFormErrorField(null);
        setQrVerified(false);
        setQrMode('DAILY_CODE');
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (canvas && ctx) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
        }
        setHasSignature(false);
        setLoadedSavedSig(false);
      };

      const activeGpsNoteTag = !qrVerified ? smartGpsResolution?.noteTag || '' : '';
      const rawUa = typeof navigator !== 'undefined' ? navigator.userAgent : 'Browser';
      const taggedDevice = formatDeviceWithTag(
        rawUa,
        getOrCreateClientDeviceId(),
        BLUEPRINT_LIMITS.DEVICE_MAX
      );

      const queueAndNotify = () => {
        const indoorTag =
          activeGpsNoteTag ||
          (!qrVerified && submitGpsCheck?.indoorFallbackActive
            ? `[Mode Indoor ±${Math.round(effectiveGps.accuracy)}m]`
            : '');
        const qrTag = qrMode === 'ROTATING_30S' ? '[QR Dinamis 30d]' : '[QR Gerbang Terverifikasi]';
        const queuedCatatan = [
          qrVerified ? qrTag : indoorTag,
          catatan
        ]
          .filter(Boolean)
          .join(' ')
          .trim();
        const queued = enqueueOfflineAttendance({
          profile,
          config,
          staffShifts,
          payload: {
            jenis,
            lat: effectiveGps.lat,
            lng: effectiveGps.lng,
            accuracy: Math.max(1, effectiveGps.accuracy),
            fotoData: photoData,
            ttdData,
            catatan: queuedCatatan,
            device: taggedDevice,
            verifiedByQrCode: qrVerified,
            qrVerificationMode: qrVerified ? qrMode : undefined,
            indoorFallbackConfirmed,
            gpsNoteTag: activeGpsNoteTag || undefined
          }
        });
        const previewRecord = buildOfflinePreviewRecord(queued, profile);
        onToast(
          'Tersimpan di antrian offline — akan disinkronkan otomatis saat online.',
          'info'
        );
        resetFormAfterAccept();
        if (onOfflineQueued) {
          onOfflineQueued(previewRecord);
        } else {
          onSuccess(previewRecord);
        }
      };

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        queueAndNotify();
        return;
      }

      setSubmitting(true);
      try {
        const saved = await recordAttendance({
          profile,
          config,
          jenis,
          lat: effectiveGps.lat,
          lng: effectiveGps.lng,
          accuracy: Math.max(1, effectiveGps.accuracy),
          fotoData: photoData,
          ttdData,
          catatan,
          device: taggedDevice,
          existingToday,
          verifiedByQrCode: qrVerified,
          qrVerificationMode: qrVerified ? qrMode : undefined,
          indoorFallbackConfirmed,
          gpsNoteTag: activeGpsNoteTag || undefined,
          staffShifts
        });
        const statusText =
          saved.statusKehadiran === 'TERLAMBAT'
            ? `Terlambat ${saved.terlambatMenit} menit`
            : saved.statusKehadiran === 'TEPAT_WAKTU'
              ? 'Tepat waktu'
              : 'Absen pulang';
        const destText =
          saved.savedTo === 'SHEETS_FAILOVER'
            ? ' (Limit Firestore: aman tersimpan ke Google Sheets)'
            : saved.savedTo === 'LOCAL_QUEUE'
              ? ' (Limit Firestore: masuk antrian failover lokal)'
              : saved.savedTo === 'FIRESTORE_AND_SHEETS'
                ? ' (Firestore & Google Sheets)'
                : '';
        onToast(
          `Absen ${jenis.toLowerCase()} tersimpan — ${statusText} (${saved.waktuLokal})${destText}.`,
          saved.savedTo === 'LOCAL_QUEUE' || saved.savedTo === 'SHEETS_FAILOVER' ? 'info' : 'success'
        );
        resetFormAfterAccept();
        onSuccess(saved);
      } catch (error) {
        if (isTransientNetworkError(error)) {
          queueAndNotify();
        } else {
          const msg = extractActionErrorMessage(error, 'Gagal menyimpan absensi. Silakan coba lagi.');
          setFormError(msg);
          setFormErrorField(null);
          onToast(msg, 'error');
        }
      }
    } finally {
      submitLockRef.current = false;
      if (isMountedRef.current) {
        setSubmitting(false);
      }
    }
  };

  const cardClass = darkMode
    ? 'bg-slate-900 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200/90 text-slate-900';

  const mutedText = darkMode ? 'text-slate-400' : 'text-slate-500';

  const gpsReady =
    qrVerified ||
    Boolean(gps && gpsEligibility?.allowed);
  const photoReady = Boolean(photoData);
  const sigReady = hasSignature;
  const completedStepsCount = (gpsReady ? 1 : 0) + (photoReady ? 1 : 0) + (sigReady ? 1 : 0);
  const allReadyForQuickSubmit = !isInactive && gpsReady && photoReady && sigReady && noteValid;
  const photoSizeBytes = photoData ? estimateDataUrlBytes(photoData) : 0;

  const handleOneTapCheckIn = () => {
    if (isInactive || submitting || submitLockRef.current || gpsLoading || cameraLoading || uploadingPhoto) {
      return;
    }
    if (!gpsReady) {
      if (gpsCanUseIndoorFallback && !indoorFallbackConfirmed) {
        gpsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        onToast('Aktifkan Mode Indoor (+Tinjauan), gunakan QR Gerbang, atau coba perbarui GPS.', 'info');
        return;
      }
      handleGetLocation(false);
      return;
    }
    if (!photoData) {
      photoSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (!cameraActive) {
        void startCamera();
      } else {
        capturePhoto();
      }
      return;
    }
    if (!hasSignature) {
      const msg = 'Silakan lengkapi tanda tangan digital sekali, lalu centang Simpan untuk absen lebih cepat berikutnya.';
      setFormError(msg);
      setFormErrorField('signature');
      onToast(msg, 'info');
      canvasRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (noteRequired && !noteValid) {
      notesInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      notesInputRef.current?.focus();
      onToast('Lengkapi catatan singkat pada kolom catatan terlebih dahulu.', 'info');
      return;
    }
    void handleSubmit();
  };

  return (
    <div className={`max-w-2xl mx-auto rounded-2xl p-4 sm:p-6 border shadow-xs space-y-5 ${cardClass}`}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold tracking-tight">Catat Kehadiran</h2>
          <p className={`text-xs sm:text-sm mt-0.5 ${mutedText}`}>
            Ambil lokasi GPS, foto selfie otomatis hemat kuota, dan tanda tangan digital.
          </p>
        </div>
      </div>

      {/* Quick Mobile Check-In Readiness Bar */}
      {!isInactive && (
        <div
          className={`rounded-xl p-3.5 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            darkMode
              ? 'bg-emerald-950/30 border-emerald-800/80'
              : 'bg-emerald-50/70 border-emerald-200'
          }`}
        >
          <div className="space-y-1.5">
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5" /> Absen Cepat Mobile
            </p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-bold tabular-nums">
              <span className={gpsReady ? 'text-emerald-700 dark:text-emerald-400' : mutedText}>
                {gpsReady ? '✓ GPS Siap' : gpsLoading ? '• Mencari GPS' : '○ GPS'}
              </span>
              <span className={photoReady ? 'text-emerald-700 dark:text-emerald-400' : mutedText}>
                {photoReady ? '✓ Selfie Siap' : '○ Selfie'}
              </span>
              <span className={sigReady ? 'text-emerald-700 dark:text-emerald-400' : mutedText}>
                {sigReady ? '✓ TTD Siap' : '○ TTD'}
              </span>
              {noteRequired && (
                <span className={noteValid ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                  {noteValid ? '✓ Catatan' : '! Catatan Wajib'}
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={
              submitting ||
              gpsLoading ||
              cameraLoading ||
              uploadingPhoto ||
              (!qrVerified && gpsBlockedByAccuracy)
            }
            onClick={handleOneTapCheckIn}
            className={`px-4 py-2.5 rounded-xl text-xs font-extrabold shadow-sm transition whitespace-nowrap inline-flex items-center justify-center gap-1.5 ${
              allReadyForQuickSubmit
                ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                : 'bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-300 dark:bg-slate-900 dark:text-emerald-200 dark:border-emerald-700'
            } disabled:opacity-60 disabled:cursor-not-allowed`}
          >
            <Zap className="w-3.5 h-3.5" />
            {submitting
              ? 'Menyimpan...'
              : gpsLoading
                ? 'Mencari GPS...'
                : cameraLoading
                  ? 'Membuka Kamera...'
                  : uploadingPhoto
                    ? 'Memproses Foto...'
                    : !gpsReady
                      ? '1. Ambil GPS'
                      : !photoData
                        ? cameraActive
                          ? '2. Jepret Selfie'
                          : '2. Buka Kamera'
                        : !hasSignature
                          ? '3. Lengkapi TTD'
                          : `Absen ${jenis === 'MASUK' ? 'Masuk' : 'Pulang'} Sekarang`}
          </button>
        </div>
      )}

      {!isInactive && (
        <QrGateFallbackPanel
          qrGateConfig={qrGateConfig}
          todayStr={getLocalDateAndTime(now, config.timezone).tanggal}
          verified={qrVerified}
          verifiedMode={qrMode}
          onVerified={mode => {
            setQrVerified(true);
            setQrMode(mode);
            setIndoorFallbackConfirmed(false);
          }}
          onClear={() => {
            setQrVerified(false);
            setQrMode('DAILY_CODE');
          }}
          darkMode={darkMode}
          onToast={onToast}
          openTrigger={qrOpenTrigger}
        />
      )}

      {isInactive && (
        <div
          role="alert"
          className={`rounded-2xl p-4 border flex items-start gap-3 text-xs ${
            darkMode
              ? 'bg-red-950/50 border-red-700 text-red-100'
              : 'bg-red-50 border-red-300 text-red-950'
          }`}
        >
          <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-bold text-sm">Akun Berstatus Nonaktif — Absensi Dibatasi</p>
            <p className="opacity-90">
              Anda tidak dapat mengirim catatan kehadiran selama status akun Nonaktif. Silakan hubungi Operator TU atau Kepala Sekolah untuk mengaktifkan kembali akun Anda.
            </p>
          </div>
        </div>
      )}

      {/* Holiday / Non-Working Day Warning */}
      {holidayStatus.isHolidayOrOff && (
        <div
          role="status"
          className={`rounded-2xl p-4 border flex items-start gap-3 text-xs ${
            darkMode
              ? 'bg-purple-950/40 border-purple-700 text-purple-100'
              : 'bg-purple-50 border-purple-300 text-purple-950'
          }`}
        >
          <AlertCircle className="w-5 h-5 text-purple-600 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-bold text-sm">
              Peringatan: {holidayStatus.reasonLabel}
            </p>
            <p className="opacity-90">
              Hari ini termasuk hari libur / non-aktif sekolah. Anda hanya perlu mencatat kehadiran apabila sedang bertugas piket, dinas, atau kegiatan khusus sekolah (sertakan keterangan pada kolom catatan).
            </p>
          </div>
        </div>
      )}

      {/* Live Automatic Lateness Schedule Banner */}
      <div
        className={`rounded-2xl p-4 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          jenis === 'MASUK' && liveEval.statusKehadiran === 'TERLAMBAT'
            ? darkMode
              ? 'bg-amber-950/40 border-amber-800 text-amber-200'
              : 'bg-amber-50 border-amber-200 text-amber-900'
            : darkMode
              ? 'bg-emerald-950/40 border-emerald-800 text-emerald-200'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
        }`}
      >
        <div className="flex items-center gap-3">
          <Clock className="w-5 h-5 shrink-0" />
          <div className="text-xs space-y-0.5">
            <p className="font-bold text-sm flex flex-wrap items-center gap-2">
              <span>
                {todaySchedule.dayLabel} • Waktu Saat Ini: {liveEval.waktuLokal} ({config.timezone})
              </span>
              {todaySchedule.overrideLabel && (
                <span className="px-2 py-0.5 rounded-lg text-[10px] font-extrabold bg-emerald-700 text-white">
                  {todaySchedule.isStaffShift
                    ? `Shift Khusus: ${todaySchedule.overrideLabel}`
                    : `Jadwal Khusus: ${todaySchedule.overrideLabel}`}
                </span>
              )}
            </p>
            <p className="opacity-85">
              {todaySchedule.aktif ? (
                <>
                  Masuk {todaySchedule.jamMasuk} – Pulang {todaySchedule.jamPulang} + Toleransi{' '}
                  {todaySchedule.toleransiMenit} mnt = Batas Tepat Waktu{' '}
                  <strong>{liveEval.batasWaktu}</strong>
                </>
              ) : (
                <>Hari ini tercatat sebagai hari non-aktif / libur rutin sekolah.</>
              )}
            </p>
          </div>
        </div>
        {jenis === 'MASUK' && (
          <span
            className={`px-3 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap inline-flex items-center gap-1.5 ${
              liveEval.statusKehadiran === 'TERLAMBAT'
                ? 'bg-amber-600 text-white'
                : 'bg-emerald-600 text-white'
            }`}
          >
            {liveEval.statusKehadiran === 'TERLAMBAT' ? (
              <>
                <AlertCircle className="w-3.5 h-3.5" /> Terlambat {liveEval.terlambatMenit} mnt
              </>
            ) : (
              <>
                <CheckCircle2 className="w-3.5 h-3.5" /> Tepat Waktu
              </>
            )}
          </span>
        )}
      </div>

      {jenis === 'PULANG' && todaySchedule.aktif && earlyEval.isEarly && (
        <div
          className={`rounded-2xl p-4 border flex items-start gap-3 text-xs ${
            darkMode
              ? 'bg-amber-950/40 border-amber-700 text-amber-200'
              : 'bg-amber-50 border-amber-300 text-amber-950'
          }`}
        >
          <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-bold text-sm">
              Peringatan: Pulang Lebih Awal ({earlyEval.pulangCepatMenit} menit)
            </p>
            <p className="opacity-90">
              Jadwal pulang hari {todaySchedule.dayLabel} adalah pukul{' '}
              <strong>{todaySchedule.jamPulang} WIB</strong>. Anda wajib mengisi alasan singkat minimal{' '}
              {EARLY_CHECKOUT_NOTE_MIN_LEN} karakter pada kolom catatan di bawah sebelum menyimpan absen pulang.
            </p>
          </div>
        </div>
      )}

      {/* Attendance Type */}
      <div>
        <span className="block text-xs font-bold uppercase mb-2">Jenis Absensi</span>
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            disabled={submitting}
            onClick={() => {
              setJenis('MASUK');
              setIndoorFallbackConfirmed(false);
              setFormError('');
              setFormErrorField(null);
            }}
            className={`py-3 px-4 rounded-2xl font-bold text-sm border transition flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed ${
              jenis === 'MASUK'
                ? 'bg-emerald-700 text-white border-emerald-700 shadow'
                : darkMode
                  ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <UserCheck className="w-4 h-4" /> Absen Masuk
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => {
              setJenis('PULANG');
              setIndoorFallbackConfirmed(false);
              setFormError('');
              setFormErrorField(null);
            }}
            className={`py-3 px-4 rounded-2xl font-bold text-sm border transition flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed ${
              jenis === 'PULANG'
                ? 'bg-emerald-700 text-white border-emerald-700 shadow'
                : darkMode
                  ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <LogOut className="w-4 h-4" /> Absen Pulang
          </button>
        </div>
      </div>

      {/* GPS Geofencing Section */}
      <div
        ref={gpsSectionRef}
        className={`p-4 rounded-2xl border space-y-3 ${
          darkMode ? 'bg-slate-800/40 border-slate-700' : 'bg-slate-50 border-slate-200'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <MapPin className="w-4 h-4 text-emerald-600" />
            <span className="font-bold text-sm">Verifikasi Lokasi & Radius Geofencing</span>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => handleGetLocation(false)}
              disabled={gpsLoading || submitting || isInactive}
              className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 disabled:cursor-not-allowed text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${gpsLoading ? 'animate-spin' : ''}`} />
              {gpsLoading ? 'Mencari GPS...' : gps ? 'Perbarui GPS' : 'Ambil GPS'}
            </button>
            {canSimulateGps && (
              <button
                type="button"
                onClick={() => handleGetLocation(true)}
                disabled={gpsLoading || submitting || isInactive}
                title="Shortcut khusus Admin untuk uji coba lokasi sekolah"
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition disabled:opacity-60 disabled:cursor-not-allowed ${
                  darkMode ? 'bg-slate-700 text-slate-200 hover:bg-slate-600' : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                }`}
              >
                Titik Sekolah (Admin)
              </button>
            )}
          </div>
        </div>

        <Suspense fallback={<div className="w-full h-64 rounded-2xl bg-slate-100 dark:bg-slate-800/50 animate-pulse" />}>
          <GeofenceMap
            schoolLat={config.schoolLat}
            schoolLng={config.schoolLng}
            schoolRadius={config.schoolRadiusM}
            userLat={gps?.lat}
            userLng={gps?.lng}
            userAccuracyM={gps?.accuracy}
            gpsSourceLabel={smartGpsResolution?.title}
          />
        </Suspense>

        {gps ? (
          <div className="space-y-2.5">
            <div
              className={`text-xs p-3 rounded-xl border ${
                inArea
                  ? darkMode
                    ? 'bg-emerald-950/40 border-emerald-800 text-emerald-100'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : gpsEligibility?.indoorFallbackActive
                    ? darkMode
                      ? 'bg-indigo-950/40 border-indigo-800 text-indigo-100'
                      : 'bg-indigo-50 border-indigo-200 text-indigo-950'
                    : darkMode
                      ? 'bg-red-950/40 border-red-800 text-red-100'
                      : 'bg-red-50 border-red-200 text-red-900'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-bold tabular-nums">
                  {inArea
                    ? 'Dalam Area Sekolah'
                    : gpsEligibility?.indoorFallbackActive
                      ? 'Menjangkau Area Sekolah (Estimasi Indoor)'
                      : 'Di Luar Area Sekolah'}{' '}
                  — Jarak {distanceM} meter (Maks. {config.schoolRadiusM} m)
                </p>
                <span
                  className={`px-2 py-0.5 rounded-lg text-[11px] font-bold tabular-nums ${
                    gpsQualityLabel === 'Baik' || gpsQualityLabel === 'Terkalibrasi'
                      ? 'bg-emerald-600 text-white'
                      : gpsQualityLabel === 'Estimasi Seluler' || gpsQualityLabel === 'Fallback Sekolah'
                        ? 'bg-indigo-600 text-white'
                        : gpsQualityLabel === 'Cukup' || gpsQualityLabel === 'Standar / Indoor'
                          ? 'bg-amber-600 text-white'
                          : gpsQualityLabel === 'Indoor Lemah'
                            ? 'bg-amber-700 text-white'
                            : 'bg-red-600 text-white'
                  }`}
                >
                  {gpsQualityLabel === 'Estimasi Seluler' ||
                  gpsQualityLabel === 'Fallback Sekolah' ||
                  gpsQualityLabel === 'Terkalibrasi'
                    ? `${gpsQualityLabel} (±${Math.round(gps.accuracy)} m)`
                    : `Akurasi: ${gpsQualityLabel} (±${Math.round(gps.accuracy)} m)`}
                </span>
              </div>
              <p className="mt-1 font-mono text-[11px] tabular-nums">
                {gps.lat.toFixed(6)}, {gps.lng.toFixed(6)} • Batas ideal akurasi ±{config.maxGpsAccuracyM} m
              </p>
            </div>

            {!qrVerified &&
              smartGpsResolution &&
              (smartGpsResolution.source === 'CELLULAR_INDOOR_ESTIMATE' ||
                smartGpsResolution.source === 'SMART_CACHE_ANCHOR' ||
                smartGpsResolution.source === 'AUTO_CACHE_FALLBACK') && (
                <div
                  role="status"
                  className={`rounded-xl p-3 border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                    darkMode
                      ? 'border-indigo-700 bg-indigo-950/45 text-indigo-100'
                      : 'border-indigo-200 bg-indigo-50 text-indigo-950'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <MapPin className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold">{smartGpsResolution.title}</p>
                      <p className="opacity-90">{smartGpsResolution.description}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 shrink-0">
                    {gpsEligibility?.indoorFallbackActive && (
                      <button
                        type="button"
                        onClick={() => {
                          setIndoorFallbackConfirmed(false);
                          setSmartGpsResolution(null);
                        }}
                        className={`px-2.5 py-1.5 rounded-lg border font-bold whitespace-nowrap ${
                          darkMode
                            ? 'border-indigo-600 text-indigo-200 hover:bg-indigo-900/50'
                            : 'border-indigo-300 text-indigo-900 hover:bg-indigo-100'
                        }`}
                      >
                        Batalkan Estimasi
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleGetLocation(false)}
                      disabled={gpsLoading || isInactive}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 disabled:cursor-not-allowed text-white font-bold whitespace-nowrap"
                    >
                      {gpsLoading ? 'Mencari...' : 'Perbarui GPS'}
                    </button>
                  </div>
                </div>
              )}

            {gpsAccuracySoftWarning &&
              !qrVerified &&
              (!smartGpsResolution ||
                (smartGpsResolution.source !== 'CELLULAR_INDOOR_ESTIMATE' &&
                  smartGpsResolution.source !== 'SMART_CACHE_ANCHOR' &&
                  smartGpsResolution.source !== 'AUTO_CACHE_FALLBACK')) && (
              <div
                role="status"
                className={`rounded-xl p-3 border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                  darkMode
                    ? 'border-amber-700 bg-amber-950/40 text-amber-100'
                    : 'border-amber-300 bg-amber-50 text-amber-950'
                }`}
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold">
                      {gpsEligibility?.indoorFallbackActive
                        ? `Mode Indoor Aktif (±${Math.round(gps.accuracy)} m)`
                        : `Akurasi Sinyal Standar / Wi-Fi (±${Math.round(gps.accuracy)} m)`}
                    </p>
                    <p className="opacity-90">
                      {gpsEligibility?.indoorFallbackActive
                        ? 'Absensi akan tetap dikirim dengan penanda Mode Indoor agar masuk antrian Tinjauan Admin/Kepsek.'
                        : `Posisi Anda terdeteksi di Dalam Area Sekolah (${distanceM} m), sehingga absensi tetap dapat dikirim (otomatis masuk antrian Tinjauan).`}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 shrink-0">
                  {gpsEligibility?.indoorFallbackActive && (
                    <button
                      type="button"
                      onClick={() => setIndoorFallbackConfirmed(false)}
                      className={`px-2.5 py-1.5 rounded-lg border font-bold whitespace-nowrap ${
                        darkMode
                          ? 'border-amber-600 text-amber-200 hover:bg-amber-900/50'
                          : 'border-amber-400 text-amber-900 hover:bg-amber-100'
                      }`}
                    >
                      Batalkan Mode Indoor
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleGetLocation(false)}
                    disabled={gpsLoading || isInactive}
                    className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 disabled:cursor-not-allowed text-white font-bold whitespace-nowrap"
                  >
                    {gpsLoading ? 'Mencari...' : 'Perbarui GPS'}
                  </button>
                </div>
              </div>
            )}

            {gpsCanUseIndoorFallback && (
              <div
                role="status"
                className={`rounded-xl p-3 border text-xs space-y-2.5 ${
                  darkMode
                    ? 'border-amber-700 bg-amber-950/40 text-amber-100'
                    : 'border-amber-300 bg-amber-50 text-amber-950'
                }`}
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold">Sinyal GPS Indoor Lemah (±{Math.round(gps.accuracy)} m)</p>
                    <p className="opacity-90">{gpsEligibility?.reason}</p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIndoorFallbackConfirmed(true);
                      setGpsError('');
                      if (formErrorField === 'gps') {
                        setFormError('');
                        setFormErrorField(null);
                      }
                      onToast('Mode Indoor diaktifkan. Absensi akan ditandai otomatis untuk Tinjauan.', 'info');
                    }}
                    disabled={submitting || isInactive}
                    className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold whitespace-nowrap"
                  >
                    Gunakan Mode Indoor (+Tinjauan)
                  </button>
                  {qrGateConfig.enabled && qrGateConfig.secretCode && (
                    <button
                      type="button"
                      onClick={() => setQrOpenTrigger(v => v + 1)}
                      className={`px-3 py-1.5 rounded-lg border font-bold whitespace-nowrap ${
                        darkMode
                          ? 'bg-slate-900 border-slate-600 text-slate-100 hover:bg-slate-800'
                          : 'bg-white border-amber-400 text-amber-900 hover:bg-amber-100'
                      }`}
                    >
                      Pakai QR Gerbang
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleGetLocation(false)}
                    disabled={gpsLoading || isInactive}
                    className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white font-bold whitespace-nowrap"
                  >
                    {gpsLoading ? 'Mencari...' : 'Perbarui GPS'}
                  </button>
                </div>
              </div>
            )}

            {gpsBlockedByAccuracy && (
              <div
                role="alert"
                className={`rounded-xl p-3 border text-xs space-y-2.5 ${
                  darkMode
                    ? 'border-red-700 bg-red-950/50 text-red-100'
                    : 'border-red-300 bg-red-50 text-red-900'
                }`}
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold">Lokasi Belum Memenuhi Syarat (±{Math.round(gps.accuracy)} m)</p>
                    <p className="opacity-90">
                      {gpsEligibility?.reason || `Sistem mewajibkan akurasi maksimal ±${config.maxGpsAccuracyM} m.`}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleGetLocation(false)}
                    disabled={gpsLoading || isInactive}
                    className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 disabled:cursor-not-allowed text-white font-bold whitespace-nowrap"
                  >
                    {gpsLoading ? 'Mencari...' : 'Coba Ulang GPS'}
                  </button>
                  {cachedGpsFix && (
                    <button
                      type="button"
                      onClick={handleUseCachedGpsFix}
                      disabled={gpsLoading || isInactive}
                      className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold whitespace-nowrap"
                    >
                      Pakai Titik Terakhir (±{Math.round(cachedGpsFix.accuracy)} m • {cachedGpsFix.ageMinutes}m lalu)
                    </button>
                  )}
                  {qrGateConfig.enabled && qrGateConfig.secretCode && (
                    <button
                      type="button"
                      onClick={() => setQrOpenTrigger(v => v + 1)}
                      className={`px-3 py-1.5 rounded-lg border font-bold whitespace-nowrap ${
                        darkMode
                          ? 'bg-slate-900 border-slate-600 text-slate-100 hover:bg-slate-800'
                          : 'bg-white border-red-300 text-red-900 hover:bg-red-100'
                      }`}
                    >
                      Pakai QR Gerbang
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            <p className={`text-xs ${mutedText}`}>
              Peta menampilkan titik pusat {config.schoolName} dengan radius {config.schoolRadiusM} m (maks. ideal akurasi ±{config.maxGpsAccuracyM} m).
            </p>
            {cachedGpsFix && !isInactive && (
              <button
                type="button"
                onClick={handleUseCachedGpsFix}
                disabled={gpsLoading || submitting}
                className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition ${
                  darkMode
                    ? 'bg-slate-800 border-emerald-700 text-emerald-300 hover:bg-slate-700'
                    : 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                }`}
              >
                Gunakan Titik Akurat Terakhir (±{Math.round(cachedGpsFix.accuracy)} m, {cachedGpsFix.ageMinutes} mnt lalu)
              </button>
            )}
          </div>
        )}
        {gpsError && (
          <div
            role="alert"
            className={`rounded-xl p-3 border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
              darkMode
                ? 'bg-red-950/50 border-red-700 text-red-100'
                : 'bg-red-50 border-red-300 text-red-900'
            }`}
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <p className="font-semibold">{gpsError}</p>
            </div>
            {!isInactive && (
              <div className="flex flex-wrap gap-2 shrink-0">
                {cachedGpsFix && (
                  <button
                    type="button"
                    onClick={handleUseCachedGpsFix}
                    disabled={gpsLoading || submitting}
                    className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold whitespace-nowrap"
                  >
                    Titik Terakhir (±{Math.round(cachedGpsFix.accuracy)} m)
                  </button>
                )}
                {qrGateConfig.enabled && qrGateConfig.secretCode && (
                  <button
                    type="button"
                    onClick={() => setQrOpenTrigger(v => v + 1)}
                    className={`px-3 py-1.5 rounded-lg border font-bold whitespace-nowrap ${
                      darkMode
                        ? 'bg-slate-900 border-slate-600 text-slate-100'
                        : 'bg-white border-red-300 text-red-900'
                    }`}
                  >
                    QR Gerbang
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleGetLocation(false)}
                  disabled={gpsLoading || submitting}
                  className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 disabled:cursor-not-allowed text-white font-bold whitespace-nowrap"
                >
                  {gpsLoading ? 'Mencari...' : 'Coba Ulang GPS'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Selfie Photo */}
      <div ref={photoSectionRef} className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="block text-xs font-bold uppercase">Foto Selfie Kehadiran</span>
          {config.requireLiveCameraOnly && (
            <span className="px-2 py-0.5 rounded-lg text-[10px] font-extrabold bg-emerald-700 text-white">
              Wajib Kamera Langsung
            </span>
          )}
        </div>
        {cameraActive ? (
          <div className="space-y-3">
            <div className="relative rounded-2xl overflow-hidden bg-black aspect-video">
              <video ref={videoRef} autoPlay playsInline className="w-full h-full object-cover" />
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={capturePhoto}
                disabled={cameraLoading || submitting}
                className="flex-1 py-2.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 disabled:cursor-not-allowed text-white rounded-xl text-xs font-bold"
              >
                {cameraLoading ? 'Menyiapkan Kamera...' : 'Ambil Foto'}
              </button>
              <button
                type="button"
                onClick={stopCamera}
                disabled={submitting}
                className="px-4 py-2.5 bg-slate-200 hover:bg-slate-300 disabled:opacity-60 text-slate-800 rounded-xl text-xs font-bold"
              >
                Batal
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {photoData && (
              <div className="space-y-1.5">
                <div className="rounded-2xl overflow-hidden border border-slate-200 bg-black flex items-center justify-center max-h-60">
                  <img src={photoData} alt="Pratinjau selfie kehadiran berwatermark" className="max-h-60 object-contain" />
                </div>
                <p className={`text-[11px] ${mutedText}`}>
                  Watermark otomatis berisi tanggal, jam, nama, dan lokasi GPS
                  {photoSizeBytes > 0 ? ` • Ukuran dioptimalkan: ${formatFileSizeKb(photoSizeBytes)}` : ''}.
                </p>
              </div>
            )}
            <div className={`grid grid-cols-1 ${config.requireLiveCameraOnly ? '' : 'sm:grid-cols-2'} gap-2`}>
              <button
                type="button"
                onClick={startCamera}
                disabled={cameraLoading || uploadingPhoto || submitting || isInactive}
                className={`py-3 rounded-xl font-bold text-xs flex items-center justify-center gap-2 border transition disabled:opacity-60 disabled:cursor-not-allowed ${
                  darkMode
                    ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                    : 'bg-slate-50 border-slate-300 text-slate-800 hover:bg-slate-100'
                }`}
              >
                <Camera className="w-4 h-4 text-emerald-600" />
                {cameraLoading ? 'Membuka Kamera...' : 'Buka Kamera Depan'}
              </button>
              {!config.requireLiveCameraOnly && (
                <label
                  aria-disabled={uploadingPhoto || cameraLoading || submitting || isInactive}
                  className={`py-3 rounded-xl font-bold text-xs flex items-center justify-center gap-2 border transition ${
                    uploadingPhoto || cameraLoading || submitting || isInactive
                      ? 'opacity-60 cursor-not-allowed pointer-events-none'
                      : 'cursor-pointer'
                  } ${
                    darkMode
                      ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                      : 'bg-slate-50 border-slate-300 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  <Upload className="w-4 h-4 text-emerald-600" />
                  {uploadingPhoto ? 'Memproses Foto...' : 'Unggah Foto'}
                  <input
                    type="file"
                    accept="image/*"
                    disabled={uploadingPhoto || cameraLoading || submitting || isInactive}
                    onChange={handlePhotoUpload}
                    className="hidden"
                  />
                </label>
              )}
            </div>
            {config.requireLiveCameraOnly && (
              <p className={`text-[11px] ${mutedText}`}>
                Mode anti-fraud aktif: unggah foto galeri dinonaktifkan oleh sekolah. Pastikan izin kamera browser diaktifkan.
              </p>
            )}
          </div>
        )}
        {mediaError && (
          <div
            role="alert"
            className={`rounded-xl p-3 border text-xs flex items-start gap-2 ${
              darkMode
                ? 'bg-red-950/50 border-red-700 text-red-100'
                : 'bg-red-50 border-red-300 text-red-900'
            }`}
          >
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <p className="font-semibold">{mediaError}</p>
          </div>
        )}
      </div>

      {/* Signature Pad */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold uppercase flex items-center gap-1.5">
            <PenTool className="w-4 h-4 text-emerald-600" /> Tanda Tangan Digital
          </span>
          <button
            type="button"
            onClick={clearSignature}
            disabled={submitting}
            className="text-xs text-red-500 font-bold hover:underline disabled:opacity-50"
          >
            Hapus
          </button>
        </div>
        <div className="border border-slate-300 rounded-2xl overflow-hidden bg-white">
          <canvas
            ref={canvasRef}
            data-testid="signature-canvas"
            className="w-full h-[150px] touch-none cursor-crosshair block"
            onPointerDown={startDrawing}
            onPointerMove={draw}
            onPointerUp={() => setIsDrawing(false)}
            onPointerLeave={() => setIsDrawing(false)}
          />
        </div>
        <label className={`flex items-center gap-2 text-xs font-medium cursor-pointer ${mutedText}`}>
          <input
            type="checkbox"
            checked={rememberSignature}
            onChange={e => {
              const checked = e.target.checked;
              setRememberSignature(checked);
              if (!checked) {
                setSavedSignatureDataUrl(profile.uid, '');
              }
            }}
          />
          <span>
            Simpan tanda tangan di perangkat ini untuk absen cepat berikutnya
            {loadedSavedSig ? ' (dimuat otomatis)' : ''}
          </span>
        </label>
      </div>

      {/* Notes */}
      <div className="space-y-1.5">
        <label htmlFor="attendance-notes" className="block text-xs font-bold uppercase">
          {requiresOutsideNote && requiresEarlyNote
            ? 'Catatan / Alasan Luar Radius & Pulang Cepat (Wajib minimal 5 karakter)'
            : requiresOutsideNote
              ? 'Catatan / Alasan Luar Radius (Wajib minimal 5 karakter)'
              : requiresEarlyNote
                ? 'Alasan Pulang Lebih Awal (Wajib minimal 5 karakter)'
                : 'Catatan (Opsional)'}
        </label>
        <input
          ref={notesInputRef}
          id="attendance-notes"
          type="text"
          value={catatan}
          onChange={e => {
            setCatatan(e.target.value);
            if (formErrorField === 'catatan') {
              setFormError('');
              setFormErrorField(null);
            }
          }}
          maxLength={400}
          required={noteRequired}
          placeholder={
            requiresOutsideNote
              ? 'Wajib isi alasan/lokasi tugas, misal: Rapat KKG di Dinas Pendidikan'
              : requiresEarlyNote
                ? 'Wajib isi alasan pulang awal, misal: Izin kontrol dokter atau tugas dinas luar'
                : 'Contoh: Apel pagi selesai / tugas piket gerbang'
          }
          className={`w-full px-4 py-2.5 border rounded-xl text-sm ${
            noteRequired && !noteValid
              ? darkMode
                ? 'bg-amber-950/30 border-amber-500 text-white'
                : 'bg-amber-50 border-amber-500 text-slate-900'
              : darkMode
                ? 'bg-slate-800 border-slate-700 text-white'
                : 'bg-white border-slate-300 text-slate-900'
          }`}
        />
        {noteRequired && (
          <p
            className={`text-xs font-semibold ${
              noteValid ? 'text-emerald-600' : 'text-amber-600'
            }`}
          >
            {noteValid
              ? `Catatan wajib terpenuhi (${catatan.trim().length} karakter).`
              : requiresOutsideNote
                ? `Lokasi di luar radius sekolah (${distanceM} m). Wajib isi keterangan minimal ${OUTSIDE_GEOFENCE_NOTE_MIN_LEN} karakter (${catatan.trim().length}/${OUTSIDE_GEOFENCE_NOTE_MIN_LEN}).`
                : `Pulang lebih awal ${earlyEval.pulangCepatMenit} menit sebelum ${todaySchedule.jamPulang} WIB. Wajib isi alasan minimal ${EARLY_CHECKOUT_NOTE_MIN_LEN} karakter (${catatan.trim().length}/${EARLY_CHECKOUT_NOTE_MIN_LEN}).`}
          </p>
        )}
      </div>

      {formError && (
        <div
          role="alert"
          className={`rounded-xl p-3 border text-xs flex items-start gap-2 ${
            darkMode
              ? 'bg-red-950/50 border-red-700 text-red-100'
              : 'bg-red-50 border-red-300 text-red-900'
          }`}
        >
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <p className="font-semibold">{formError}</p>
        </div>
      )}

      <button
        type="button"
        onClick={handleSubmit}
        disabled={
          submitting ||
          isInactive ||
          gpsLoading ||
          cameraLoading ||
          uploadingPhoto ||
          (!qrVerified && gpsBlockedByAccuracy)
        }
        className="w-full py-3.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 disabled:cursor-not-allowed text-white font-bold rounded-2xl shadow-md transition flex items-center justify-center gap-2"
      >
        {isInactive
          ? 'Akun Nonaktif — Absensi Dinonaktifkan'
          : !qrVerified && gpsBlockedByAccuracy
            ? `Lokasi Belum Memenuhi Syarat (±${Math.round(gps?.accuracy || 0)} m)`
            : submitting
              ? 'Menyimpan...'
              : gpsLoading
                ? 'Menunggu Lokasi GPS...'
                : cameraLoading || uploadingPhoto
                  ? 'Memproses Foto...'
                  : `Simpan Absen ${jenis === 'MASUK' ? 'Masuk' : 'Pulang'}`}
      </button>

      {/* Compact Mobile Sticky Quick Action Bar (strictly <= 56px, above mobile nav) */}
      {!isInactive && (
        <div
          className={`sm:hidden sticky bottom-[4.5rem] z-20 rounded-2xl px-3 py-2 border shadow-lg flex items-center justify-between gap-2 backdrop-blur ${
            darkMode
              ? 'bg-slate-900/95 border-slate-700 text-slate-100'
              : 'bg-white/95 border-emerald-200 text-slate-900'
          }`}
        >
          <span className="text-xs font-bold tabular-nums truncate">
            {allReadyForQuickSubmit
              ? `Siap kirim Absen ${jenis === 'MASUK' ? 'Masuk' : 'Pulang'}`
              : `${completedStepsCount}/3 syarat siap`}
          </span>
          <button
            type="button"
            disabled={
              submitting ||
              gpsLoading ||
              cameraLoading ||
              uploadingPhoto ||
              (!qrVerified && gpsBlockedByAccuracy)
            }
            onClick={handleOneTapCheckIn}
            className={`px-3 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap inline-flex items-center gap-1.5 transition disabled:opacity-60 ${
              allReadyForQuickSubmit
                ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                : 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/60 dark:text-emerald-200'
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            {submitting
              ? 'Menyimpan...'
              : !gpsReady
                ? gpsCanUseIndoorFallback
                  ? 'Atur Lokasi'
                  : 'Ambil GPS'
                : !photoReady
                  ? cameraActive
                    ? 'Jepret Foto'
                    : 'Ambil Selfie'
                  : !sigReady
                    ? 'Lengkapi TTD'
                    : noteRequired && !noteValid
                      ? 'Isi Catatan'
                      : `Kirim ${jenis === 'MASUK' ? 'Masuk' : 'Pulang'}`}
          </button>
        </div>
      )}
    </div>
  );
}
