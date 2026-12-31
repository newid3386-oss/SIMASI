import { Absensi, AttendanceStatus, AttendanceType, LocationStatus, SchoolConfig, StaffShiftOverride, UserProfile } from '../types';
import {
  evaluateCheckInStatus,
  generateSafeId,
  haversineDistance
} from '../utils/attendance';
import { resolveEffectiveStaffSchedule } from '../utils/staffSchedule';
import { isFirestoreQuotaError } from '../utils/sheets';

export const OFFLINE_ATTENDANCE_QUEUE_KEY = 'smart_absensi_offline_attendance_queue';
const MAX_OFFLINE_QUEUE = 20;

export interface OfflineAttendancePayload {
  jenis: AttendanceType;
  lat: number;
  lng: number;
  accuracy: number;
  fotoData: string;
  ttdData: string;
  catatan: string;
  device: string;
  verifiedByQrCode?: boolean;
  qrVerificationMode?: 'ROTATING_30S' | 'DAILY_CODE';
  indoorFallbackConfirmed?: boolean;
  gpsNoteTag?: string;
}

export interface OfflineAttendanceItem {
  queueId: string;
  userId: string;
  payload: OfflineAttendancePayload;
  preview: {
    tanggal: string;
    bulan: string;
    waktuIso: string;
    waktuLokal: string;
    jenis: AttendanceType;
    jarakM: number;
    statusLokasi: LocationStatus;
    statusKehadiran: AttendanceStatus;
    terlambatMenit: number;
    createdAt: string;
  };
}

export function isTransientNetworkError(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  const code = String((error as { code?: string } | null)?.code || '').toLowerCase();
  const msg = String(error instanceof Error ? error.message : error || '').toLowerCase();
  return (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    code === 'cancelled' ||
    msg.includes('client is offline') ||
    msg.includes('network') ||
    msg.includes('failed to fetch') ||
    msg.includes('unavailable') ||
    msg.includes('offline')
  );
}

export function readOfflineAttendanceQueue(userId?: string): OfflineAttendanceItem[] {
  try {
    const raw = localStorage.getItem(OFFLINE_ATTENDANCE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid = parsed.filter(
      (item): item is OfflineAttendanceItem =>
        Boolean(item && typeof item.queueId === 'string' && typeof item.userId === 'string' && item.payload && item.preview)
    );
    return userId ? valid.filter(item => item.userId === userId) : valid;
  } catch {
    return [];
  }
}

function writeQueue(items: OfflineAttendanceItem[]): void {
  try {
    localStorage.setItem(OFFLINE_ATTENDANCE_QUEUE_KEY, JSON.stringify(items.slice(-MAX_OFFLINE_QUEUE)));
  } catch {
    // Fallback: drop oldest heavy entries if localStorage quota is tight
    const trimmed = items.slice(-5);
    try {
      localStorage.setItem(OFFLINE_ATTENDANCE_QUEUE_KEY, JSON.stringify(trimmed));
    } catch {
      // ignore storage failure
    }
  }
}

export function buildOfflinePreviewRecord(
  item: OfflineAttendanceItem,
  profile: UserProfile
): Absensi {
  return {
    absenId: item.queueId,
    tanggal: item.preview.tanggal,
    bulan: item.preview.bulan,
    userId: profile.uid,
    nama: profile.nama,
    unit: profile.unit || 'Dewan Guru',
    jabatan: profile.jabatan || 'Pegawai',
    jenis: item.preview.jenis,
    waktuIso: item.preview.waktuIso,
    waktuLokal: item.preview.waktuLokal,
    statusKehadiran: item.preview.statusKehadiran,
    terlambatMenit: item.preview.terlambatMenit,
    lat: item.payload.lat,
    lng: item.payload.lng,
    akurasiM: Math.max(1, Math.round(item.payload.accuracy)),
    jarakM: item.preview.jarakM,
    statusLokasi: item.preview.statusLokasi,
    fotoData: item.payload.fotoData,
    ttdData: item.payload.ttdData,
    catatan: item.payload.catatan ? `[Offline Queue] ${item.payload.catatan}` : '[Offline Queue]',
    device: item.payload.device,
    createdAt: item.preview.createdAt
  };
}

export function enqueueOfflineAttendance(params: {
  profile: UserProfile;
  config: SchoolConfig;
  payload: OfflineAttendancePayload;
  staffShifts?: StaffShiftOverride[];
}): OfflineAttendanceItem {
  const { profile, config, payload, staffShifts } = params;
  const now = new Date();
  const effectiveSchedule = resolveEffectiveStaffSchedule({
    config,
    staffShifts,
    userId: profile.uid,
    nama: profile.nama,
    date: now
  });
  const evaluation = evaluateCheckInStatus(
    now,
    effectiveSchedule.jamMasuk,
    effectiveSchedule.toleransiMenit,
    config.timezone
  );
  const jarakM = haversineDistance(payload.lat, payload.lng, config.schoolLat, config.schoolLng);
  const statusLokasi: LocationStatus =
    payload.verifiedByQrCode || jarakM <= config.schoolRadiusM ? 'DALAM_AREA' : 'LUAR_AREA';
  const statusKehadiran: AttendanceStatus =
    payload.jenis === 'PULANG' ? 'PULANG' : evaluation.statusKehadiran;
  const terlambatMenit = payload.jenis === 'PULANG' ? 0 : evaluation.terlambatMenit;

  const item: OfflineAttendanceItem = {
    queueId: generateSafeId('off'),
    userId: profile.uid,
    payload,
    preview: {
      tanggal: evaluation.tanggal,
      bulan: evaluation.bulan,
      waktuIso: now.toISOString(),
      waktuLokal: evaluation.waktuLokal,
      jenis: payload.jenis,
      jarakM,
      statusLokasi,
      statusKehadiran,
      terlambatMenit,
      createdAt: now.toISOString()
    }
  };

  const current = readOfflineAttendanceQueue();
  writeQueue([...current, item]);
  return item;
}

export function removeOfflineAttendanceItem(queueId: string): void {
  const next = readOfflineAttendanceQueue().filter(item => item.queueId !== queueId);
  writeQueue(next);
}

export async function flushOfflineAttendanceQueue(params: {
  profile: UserProfile;
  config: SchoolConfig;
  existingToday: Absensi[];
  staffShifts?: StaffShiftOverride[];
  submitFn: (args: {
    profile: UserProfile;
    config: SchoolConfig;
    jenis: AttendanceType;
    lat: number;
    lng: number;
    accuracy: number;
    fotoData: string;
    ttdData: string;
    catatan: string;
    device: string;
    existingToday: Absensi[];
    capturedAtIso?: string;
    verifiedByQrCode?: boolean;
    qrVerificationMode?: 'ROTATING_30S' | 'DAILY_CODE';
    indoorFallbackConfirmed?: boolean;
    gpsNoteTag?: string;
    staffShifts?: StaffShiftOverride[];
  }) => Promise<Absensi>;
}): Promise<{
  sent: number;
  skippedDuplicate: number;
  failed: number;
  remaining: number;
  syncedRecords: Absensi[];
}> {
  const { profile, config, submitFn, staffShifts } = params;
  const allQueue = readOfflineAttendanceQueue();
  const mine = allQueue.filter(item => item.userId === profile.uid);
  if (mine.length === 0) {
    return { sent: 0, skippedDuplicate: 0, failed: 0, remaining: 0, syncedRecords: [] };
  }

  let sent = 0;
  let skippedDuplicate = 0;
  let failed = 0;
  const syncedRecords: Absensi[] = [];
  const runningExisting = [...params.existingToday];

  const remainingAll: OfflineAttendanceItem[] = allQueue.filter(item => item.userId !== profile.uid);
  let halted = false;

  for (const item of mine) {
    if (halted) {
      remainingAll.push(item);
      continue;
    }

    // Check duplicates for the item's own date
    const sameDateSameType = runningExisting.some(
      a => a.userId === profile.uid && a.tanggal === item.preview.tanggal && a.jenis === item.payload.jenis
    );
    if (sameDateSameType) {
      skippedDuplicate += 1;
      continue;
    }

    try {
      const saved = await submitFn({
        profile,
        config,
        ...item.payload,
        existingToday: runningExisting.filter(a => a.userId === profile.uid && a.tanggal === item.preview.tanggal),
        capturedAtIso: item.preview.waktuIso,
        staffShifts
      });
      runningExisting.push(saved);
      syncedRecords.push(saved);
      sent += 1;
    } catch (error) {
      if (isTransientNetworkError(error) || isFirestoreQuotaError(error)) {
        halted = true;
        remainingAll.push(item);
      } else {
        failed += 1;
      }
    }
  }

  writeQueue(remainingAll);
  return {
    sent,
    skippedDuplicate,
    failed,
    remaining: remainingAll.filter(item => item.userId === profile.uid).length,
    syncedRecords
  };
}
