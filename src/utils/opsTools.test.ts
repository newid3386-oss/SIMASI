import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildQrGatePayload,
  buildRotatingQrPayload,
  buildWeeklyPrincipalRecapMessage,
  buildWhatsAppDirectUrl,
  computeAttendanceReminderState,
  computeDailyQrCode,
  computeRotatingQrCode,
  computeWeeklyPrincipalRecap,
  estimateSmartIndoorPosition,
  evaluateGpsCheckInEligibility,
  extractActionErrorMessage,
  extractDeviceTag,
  formatDeviceWithTag,
  formatGeolocationError,
  getQrRotationSlot,
  getQrSlotRemainingSeconds,
  isMorningAttendanceWindow,
  isMonthLocked,
  parseQrGateInput,
  parseRotatingQrInput,
  resolveSmartGpsFallback,
  sanitizeLockedMonths,
  shiftDateKey,
  toggleLockedMonth,
  validateAnnouncementForm,
  validateAttendanceSubmissionInput,
  validateCorrectionRequestForm,
  validateEmployeeForm,
  validateHolidayForm,
  validateLeaveRequestForm,
  validatePersonalProfileForm,
  validateQuickCorrectionForm,
  verifyQrGateInput,
  verifyRotatingQrGateInput
} from './opsTools';
import { DEFAULT_SCHOOL_CONFIG } from '../types';

describe('opsTools - period locks', () => {
  it('sanitizes, deduplicates, and sorts locked months', () => {
    const out = sanitizeLockedMonths(['2026-12', 'bad', '2026-10', '2026-12', 42, '2026-11']);
    assert.deepEqual(out, ['2026-10', '2026-11', '2026-12']);
  });

  it('toggles a month on and off', () => {
    const locked = toggleLockedMonth('2026-12', ['2026-11']);
    assert.deepEqual(locked, ['2026-11', '2026-12']);
    assert.equal(isMonthLocked('2026-12', locked), true);
    const unlocked = toggleLockedMonth('2026-12', locked);
    assert.deepEqual(unlocked, ['2026-11']);
    assert.equal(isMonthLocked('2026-12', unlocked), false);
  });
});

describe('opsTools - rotating school-gate QR', () => {
  it('computes a deterministic 6-digit daily code that rotates by date and secret', () => {
    const codeA = computeDailyQrCode('SDNT6SECRET1', '2026-12-30');
    const codeB = computeDailyQrCode('SDNT6SECRET1', '2026-12-30');
    const codeNextDay = computeDailyQrCode('SDNT6SECRET1', '2026-12-31');
    const codeOtherSecret = computeDailyQrCode('SDNT6SECRET2', '2026-12-30');

    assert.match(codeA, /^\d{6}$/);
    assert.equal(codeA, codeB);
    assert.notEqual(codeA, codeNextDay);
    assert.notEqual(codeA, codeOtherSecret);
  });

  it('parses and verifies full QR payload and raw 6-digit code', () => {
    const secret = 'GATEKEY99';
    const today = '2026-12-30';
    const code = computeDailyQrCode(secret, today);
    const payload = buildQrGatePayload(today, code);

    assert.deepEqual(parseQrGateInput(payload), { date: today, code });
    assert.deepEqual(parseQrGateInput(code), { code });
    assert.equal(verifyQrGateInput(payload, secret, today).valid, true);
    assert.equal(verifyQrGateInput(code, secret, today).valid, true);
    assert.equal(verifyQrGateInput(buildQrGatePayload('2026-12-29', code), secret, today).valid, false);
    assert.equal(verifyQrGateInput('000000', secret, today).valid, code === '000000');
  });
});

describe('opsTools - WhatsApp & weekly recap', () => {
  it('normalizes Indonesian phone numbers to wa.me deep links', () => {
    assert.equal(
      buildWhatsAppDirectUrl('0812-3456-7890', 'Halo Guru'),
      'https://wa.me/6281234567890?text=Halo%20Guru'
    );
    assert.equal(buildWhatsAppDirectUrl('', 'Halo'), '');
    assert.equal(buildWhatsAppDirectUrl('123', 'Halo'), '');
  });

  it('shifts dates cleanly across month boundaries', () => {
    assert.equal(shiftDateKey('2026-12-03', -6), '2026-11-27');
  });

  it('computes weekly recap metrics and message text', () => {
    const recap = computeWeeklyPrincipalRecap({
      endDate: '2026-12-30',
      pegawai: [
        { pegawaiId: 'p1', userId: 'u1', nama: 'Budi', nipNik: '123', jabatan: 'Guru', unit: 'Kelas 1', email: '', telepon: '', status: 'AKTIF' },
        { pegawaiId: 'p2', userId: 'u2', nama: 'Siti', nipNik: '124', jabatan: 'Guru', unit: 'Kelas 2', email: '', telepon: '', status: 'AKTIF' }
      ],
      absensi: [
        {
          absenId: 'a1', tanggal: '2026-12-30', bulan: '2026-12', userId: 'u1', nama: 'Budi', unit: 'Kelas 1', jabatan: 'Guru',
          jenis: 'MASUK', waktuIso: '2026-12-30T00:00:00Z', waktuLokal: '06:50', statusKehadiran: 'TEPAT_WAKTU', terlambatMenit: 0,
          lat: 0, lng: 0, akurasiM: 10, jarakM: 5, statusLokasi: 'DALAM_AREA', fotoData: '', ttdData: '', catatan: '', device: ''
        },
        {
          absenId: 'a2', tanggal: '2026-12-29', bulan: '2026-12', userId: 'u2', nama: 'Siti', unit: 'Kelas 2', jabatan: 'Guru',
          jenis: 'MASUK', waktuIso: '2026-12-29T00:30:00Z', waktuLokal: '07:30', statusKehadiran: 'TERLAMBAT', terlambatMenit: 15,
          lat: 0, lng: 0, akurasiM: 10, jarakM: 250, statusLokasi: 'LUAR_AREA', fotoData: '', ttdData: '', catatan: '', device: ''
        }
      ],
      pengajuan: [
        {
          pengajuanId: 'pg1', userId: 'u1', nama: 'Budi', unit: 'Kelas 1', jenis: 'IZIN', tanggalMulai: '2026-12-28',
          tanggalSelesai: '2026-12-28', bulan: '2026-12', alasan: 'Keperluan', status: 'DISETUJUI', catatanAdmin: '', diprosesOleh: 'Admin', fileName: '', fileData: ''
        }
      ]
    });

    assert.equal(recap.startDate, '2026-12-24');
    assert.equal(recap.activeStaffCount, 2);
    assert.equal(recap.totalCheckIns, 2);
    assert.equal(recap.onTimeCount, 1);
    assert.equal(recap.lateCount, 1);
    assert.equal(recap.outsideAreaCount, 1);
    assert.equal(recap.onTimeRatePercent, 50);
    assert.deepEqual(recap.topLateStaff, [{ nama: 'Siti', count: 1 }]);

    const msg = buildWeeklyPrincipalRecapMessage({
      config: DEFAULT_SCHOOL_CONFIG,
      endDate: '2026-12-30',
      pegawai: [],
      absensi: [],
      pengajuan: []
    });
    assert.match(msg, /RINGKASAN KEHADIRAN MINGGUAN/);
    assert.match(msg, /SD Negeri Tangerang 6/);
  });
});

describe('opsTools - attendance reminders', () => {
  it('fires check-in reminder near jamMasuk when not yet checked in', () => {
    const res = computeAttendanceReminderState({
      now: new Date('2026-12-30T00:05:00Z'), // 07:05 WIB
      timezone: 'Asia/Jakarta',
      isWorkDay: true,
      isHoliday: false,
      jamMasuk: '07:00',
      jamPulang: '14:00',
      hasMasuk: false,
      hasPulang: false
    });
    assert.equal(res.kind, 'MASUK');
  });

  it('fires check-out reminder near jamPulang when already checked in', () => {
    const res = computeAttendanceReminderState({
      now: new Date('2026-12-30T07:10:00Z'), // 14:10 WIB
      timezone: 'Asia/Jakarta',
      isWorkDay: true,
      isHoliday: false,
      jamMasuk: '07:00',
      jamPulang: '14:00',
      hasMasuk: true,
      hasPulang: false
    });
    assert.equal(res.kind, 'PULANG');
  });

  it('stays quiet on holidays or when check-out is already complete', () => {
    const holiday = computeAttendanceReminderState({
      now: new Date('2026-12-30T00:05:00Z'),
      timezone: 'Asia/Jakarta',
      isWorkDay: true,
      isHoliday: true,
      jamMasuk: '07:00',
      jamPulang: '14:00',
      hasMasuk: false,
      hasPulang: false
    });
    assert.equal(holiday.kind, null);
  });

  it('formats browser geolocation errors into clear Indonesian guidance', () => {
    assert.match(formatGeolocationError({ code: 1 }), /Izin lokasi ditolak/i);
    assert.match(formatGeolocationError({ code: 2 }), /GPS perangkat aktif/i);
    assert.match(formatGeolocationError({ code: 3 }), /Waktu pencarian lokasi habis/i);
    assert.match(formatGeolocationError({ message: 'Unknown' }), /Gagal membaca GPS/i);
  });

  it('allows indoor/Wi-Fi accuracy (±241m) when inside school radius, blocks extreme or outside-area poor GPS', () => {
    const insideWifi = evaluateGpsCheckInEligibility({
      distanceM: 0,
      schoolRadiusM: 200,
      accuracyM: 241,
      maxGpsAccuracyM: 100,
      allowOutsideGeofence: false
    });
    assert.equal(insideWifi.allowed, true);
    assert.equal(insideWifi.softWarning, true);
    assert.equal(insideWifi.hardBlocked, false);

    const insideIndoorPrompt = evaluateGpsCheckInEligibility({
      distanceM: 0,
      schoolRadiusM: 200,
      accuracyM: 900,
      maxGpsAccuracyM: 100,
      allowOutsideGeofence: false
    });
    assert.equal(insideIndoorPrompt.allowed, false);
    assert.equal(insideIndoorPrompt.hardBlocked, false);
    assert.equal(insideIndoorPrompt.canUseIndoorFallback, true);

    const insideExtreme = evaluateGpsCheckInEligibility({
      distanceM: 0,
      schoolRadiusM: 200,
      accuracyM: 1500,
      maxGpsAccuracyM: 100,
      allowOutsideGeofence: false
    });
    assert.equal(insideExtreme.allowed, false);
    assert.equal(insideExtreme.hardBlocked, true);

    const overlapPrompt = evaluateGpsCheckInEligibility({
      distanceM: 320,
      schoolRadiusM: 200,
      accuracyM: 241,
      maxGpsAccuracyM: 100,
      allowOutsideGeofence: true
    });
    assert.equal(overlapPrompt.allowed, false);
    assert.equal(overlapPrompt.overlapInArea, true);
    assert.equal(overlapPrompt.canUseIndoorFallback, true);

    const outsideLowAcc = evaluateGpsCheckInEligibility({
      distanceM: 700,
      schoolRadiusM: 200,
      accuracyM: 241,
      maxGpsAccuracyM: 100,
      allowOutsideGeofence: true
    });
    assert.equal(outsideLowAcc.allowed, false);
    assert.equal(outsideLowAcc.hardBlocked, true);
  });
});

describe('opsTools - form validation and safe error extraction', () => {
  it('extracts readable messages cleanly and avoids blank/[object Object]', () => {
    assert.equal(extractActionErrorMessage(new Error('Koneksi terputus'), 'Fallback'), 'Koneksi terputus');
    assert.equal(extractActionErrorMessage('  Permintaan gagal  ', 'Fallback'), 'Permintaan gagal');
    assert.equal(extractActionErrorMessage({ message: '[object Object]' }, 'Fallback'), 'Fallback');
    assert.equal(extractActionErrorMessage(new Error('   '), 'Fallback'), 'Fallback');
  });

  it('validates attendance submission preconditions in deterministic order', () => {
    assert.equal(
      validateAttendanceSubmissionInput({
        isInactive: true,
        hasEffectiveGps: false,
        gpsEligibilityAllowed: false,
        outsideNoteValid: false,
        earlyNoteValid: false,
        hasPhotoData: false,
        hasSignature: false
      }).field,
      'account'
    );
    assert.equal(
      validateAttendanceSubmissionInput({
        isInactive: false,
        hasEffectiveGps: false,
        gpsEligibilityAllowed: false,
        outsideNoteValid: true,
        earlyNoteValid: true,
        hasPhotoData: true,
        hasSignature: true
      }).field,
      'gps'
    );
    assert.equal(
      validateAttendanceSubmissionInput({
        isInactive: false,
        hasEffectiveGps: true,
        gpsEligibilityAllowed: true,
        outsideNoteValid: false,
        earlyNoteValid: true,
        hasPhotoData: true,
        hasSignature: true
      }).field,
      'catatan'
    );
    assert.equal(
      validateAttendanceSubmissionInput({
        isInactive: false,
        hasEffectiveGps: true,
        gpsEligibilityAllowed: true,
        outsideNoteValid: true,
        earlyNoteValid: true,
        hasPhotoData: false,
        hasSignature: true
      }).field,
      'photo'
    );
    assert.equal(
      validateAttendanceSubmissionInput({
        isInactive: false,
        hasEffectiveGps: true,
        gpsEligibilityAllowed: true,
        outsideNoteValid: true,
        earlyNoteValid: true,
        hasPhotoData: true,
        hasSignature: false
      }).field,
      'signature'
    );
    assert.equal(
      validateAttendanceSubmissionInput({
        isInactive: false,
        hasEffectiveGps: true,
        gpsEligibilityAllowed: true,
        outsideNoteValid: true,
        earlyNoteValid: true,
        hasPhotoData: true,
        hasSignature: true
      }).valid,
      true
    );
  });

  it('rejects reversed date ranges and whitespace-only reasons in leave and correction forms', () => {
    const badRange = validateLeaveRequestForm({
      isInactive: false,
      mulai: '2026-12-30',
      selesai: '2026-12-28',
      alasan: 'Urusan keluarga'
    });
    assert.equal(badRange.valid, false);
    assert.equal(badRange.field, 'selesai');

    const blankReason = validateLeaveRequestForm({
      isInactive: false,
      mulai: '2026-12-28',
      selesai: '2026-12-30',
      alasan: '     '
    });
    assert.equal(blankReason.valid, false);
    assert.equal(blankReason.field, 'alasan');

    const badTime = validateCorrectionRequestForm({
      isInactive: false,
      tanggal: '2026-12-30',
      todayStr: '2026-12-30',
      waktuLokal: '25:99',
      alasan: 'Lupa absen masuk',
      hasFileData: true
    });
    assert.equal(badTime.valid, false);
    assert.equal(badTime.field, 'waktuLokal');

    const missingFile = validateCorrectionRequestForm({
      isInactive: false,
      tanggal: '2026-12-30',
      todayStr: '2026-12-30',
      waktuLokal: '07:05',
      alasan: 'Lupa absen masuk',
      hasFileData: false
    });
    assert.equal(missingFile.valid, false);
    assert.equal(missingFile.field, 'file');
  });

  it('validates personal profile, employee, announcement, holiday, and quick correction forms with trimming', () => {
    assert.equal(validatePersonalProfileForm({ nama: '   A  ' }).valid, false);
    assert.equal(validatePersonalProfileForm({ nama: 'Siti Aminah' }).valid, true);

    assert.equal(validateEmployeeForm({ nama: 'Budi', nipNik: '   ', email: '' }).field, 'nipNik');
    assert.equal(validateEmployeeForm({ nama: 'Budi', nipNik: '1980', email: 'not-an-email' }).field, 'email');
    assert.equal(validateEmployeeForm({ nama: 'Budi', nipNik: '1980', email: 'budi@sdn6.sch.id' }).valid, true);

    assert.equal(validateAnnouncementForm({ judul: '  ', isi: 'Isi pengumuman valid' }).field, 'judul');
    assert.equal(validateAnnouncementForm({ judul: 'Info Rapat', isi: '  a  ' }).field, 'isi');

    assert.equal(validateHolidayForm({ tanggal: '2026-12-25', keterangan: ' ' }).field, 'keterangan');
    assert.equal(validateQuickCorrectionForm({ waktuLokal: '07:00', alasan: '    ' }).field, 'alasan');
  });
});

describe('opsTools - smart indoor GPS & cellular fallback', () => {
  const schoolLat = -6.172482;
  const schoolLng = 106.634795;

  it('detects morning arrival window in Asia/Jakarta', () => {
    assert.equal(
      isMorningAttendanceWindow(new Date('2026-12-30T00:05:00Z'), 'Asia/Jakarta'), // 07:05 WIB
      true
    );
    assert.equal(
      isMorningAttendanceWindow(new Date('2026-12-30T07:00:00Z'), 'Asia/Jakarta'), // 14:00 WIB
      false
    );
  });

  it('computes inverse-variance weighted centroid and rejects gross tower outliers', () => {
    const estimate = estimateSmartIndoorPosition([
      { lat: -6.17248, lng: 106.63479, accuracy: 80 },
      { lat: -6.17252, lng: 106.63483, accuracy: 90 },
      { lat: -6.19, lng: 106.65, accuracy: 2500 } // extreme outlier > 4x minAcc
    ]);
    assert.ok(estimate);
    assert.equal(estimate.method, 'MULTI_SAMPLE_CENTROID');
    assert.equal(estimate.usedCount, 2);
    assert.ok(Math.abs(estimate.lat - -6.172498) < 0.0001);
    assert.ok(estimate.accuracy <= 80 && estimate.accuracy >= 52);
  });

  it('automatically activates cellular indoor estimate when coarse indoor GPS overlaps school', () => {
    const res = resolveSmartGpsFallback({
      liveSamples: [{ lat: -6.175, lng: 106.634795, accuracy: 780 }],
      cachedFix: null,
      schoolLat,
      schoolLng,
      schoolRadiusM: 200,
      maxGpsAccuracyM: 100,
      allowOutsideGeofence: false,
      isMorningWindow: true,
      networkHint: { effectiveType: '4g' }
    });
    assert.equal(res.resolved, true);
    assert.equal(res.source, 'CELLULAR_INDOOR_ESTIMATE');
    assert.equal(res.autoIndoorActivated, true);
    assert.match(res.noteTag, /\[Estimasi Seluler\/Indoor ±780m\]/);
  });

  it('anchors extreme cell-tower drift using consistent verified in-school cached fix', () => {
    const res = resolveSmartGpsFallback({
      liveSamples: [{ lat: -6.179, lng: 106.638, accuracy: 1650 }],
      cachedFix: { lat: schoolLat, lng: schoolLng, accuracy: 22, ageMinutes: 14 },
      schoolLat,
      schoolLng,
      schoolRadiusM: 200,
      maxGpsAccuracyM: 100,
      allowOutsideGeofence: false,
      isMorningWindow: true,
      networkHint: { effectiveType: '4g' }
    });
    assert.equal(res.resolved, true);
    assert.equal(res.source, 'SMART_CACHE_ANCHOR');
    assert.equal(res.autoIndoorActivated, true);
    assert.ok(res.accuracy <= 1200);
    assert.match(res.noteTag, /\[Estimasi Seluler\+Titik Sekolah/);
  });

  it('automatically falls back to recent in-school cache on GPS timeout/unavailable but never on permission denial', () => {
    const timeoutFallback = resolveSmartGpsFallback({
      liveSamples: [],
      cachedFix: { lat: schoolLat, lng: schoolLng, accuracy: 28, ageMinutes: 18 },
      schoolLat,
      schoolLng,
      schoolRadiusM: 200,
      maxGpsAccuracyM: 100,
      allowOutsideGeofence: false,
      isMorningWindow: true,
      fallbackErrorCode: 3
    });
    assert.equal(timeoutFallback.resolved, true);
    assert.equal(timeoutFallback.source, 'AUTO_CACHE_FALLBACK');
    assert.equal(timeoutFallback.autoIndoorActivated, true);
    assert.ok(timeoutFallback.accuracy >= 120);
    assert.match(timeoutFallback.noteTag, /\[Fallback Titik Sekolah/);

    const permissionDenied = resolveSmartGpsFallback({
      liveSamples: [],
      cachedFix: { lat: schoolLat, lng: schoolLng, accuracy: 28, ageMinutes: 5 },
      schoolLat,
      schoolLng,
      schoolRadiusM: 200,
      maxGpsAccuracyM: 100,
      allowOutsideGeofence: false,
      isMorningWindow: true,
      fallbackErrorCode: 1
    });
    assert.equal(permissionDenied.resolved, false);
  });

  it('never spoofs genuine distant outside-school fixes', () => {
    const farOutside = resolveSmartGpsFallback({
      liveSamples: [{ lat: -6.185, lng: 106.645, accuracy: 60 }], // > 1.5 km away
      cachedFix: { lat: schoolLat, lng: schoolLng, accuracy: 20, ageMinutes: 10 },
      schoolLat,
      schoolLng,
      schoolRadiusM: 200,
      maxGpsAccuracyM: 100,
      allowOutsideGeofence: false,
      isMorningWindow: true
    });
    assert.equal(farOutside.resolved, false);
    assert.equal(farOutside.autoIndoorActivated, false);
  });
});

describe('opsTools - 30s rotating Kiosk QR & anti-titip device tags', () => {
  it('rotates deterministic QR codes every 30 seconds and enforces grace window', () => {
    const secret = 'KIOSKSECRET88';
    const today = '2026-12-30';
    const baseMs = Date.parse('2026-12-30T00:05:12.000Z'); // mid-slot
    const slot = getQrRotationSlot(baseMs);
    const remaining = getQrSlotRemainingSeconds(baseMs);
    assert.ok(remaining >= 1 && remaining <= 30);

    const codeCurrent = computeRotatingQrCode(secret, today, slot);
    const codePrev = computeRotatingQrCode(secret, today, slot - 1);
    const codeExpired = computeRotatingQrCode(secret, today, slot - 2);
    assert.match(codeCurrent, /^\d{6}$/);
    assert.notEqual(codeCurrent, codePrev);
    assert.notEqual(codeCurrent, codeExpired);

    const payloadCurrent = buildRotatingQrPayload(today, slot, codeCurrent);
    assert.deepEqual(parseRotatingQrInput(payloadCurrent), {
      kind: 'ROTATING',
      date: today,
      slot,
      code: codeCurrent
    });

    // Current slot and previous slot (-1, 30s grace) are accepted as ROTATING_30S
    const okNow = verifyRotatingQrGateInput(payloadCurrent, secret, today, baseMs);
    assert.equal(okNow.valid, true);
    assert.equal(okNow.mode, 'ROTATING_30S');

    const okPrevGrace = verifyRotatingQrGateInput(
      buildRotatingQrPayload(today, slot - 1, codePrev),
      secret,
      today,
      baseMs
    );
    assert.equal(okPrevGrace.valid, true);
    assert.equal(okPrevGrace.mode, 'ROTATING_30S');

    // Older than 1 slot boundary is rejected with expired message
    const expiredRes = verifyRotatingQrGateInput(
      buildRotatingQrPayload(today, slot - 2, codeExpired),
      secret,
      today,
      baseMs
    );
    assert.equal(expiredRes.valid, false);
    assert.match(expiredRes.reason || '', /kedaluwarsa/i);

    // Typed raw 6-digit rotating code works too
    assert.equal(verifyRotatingQrGateInput(codeCurrent, secret, today, baseMs).mode, 'ROTATING_30S');

    // Daily code fallback works when enabled and is rejected when disabled
    const dailyCode = computeDailyQrCode(secret, today);
    assert.equal(verifyRotatingQrGateInput(dailyCode, secret, today, baseMs).mode, 'DAILY_CODE');
    assert.equal(
      verifyRotatingQrGateInput(dailyCode, secret, today, baseMs, { allowDailyFallback: false }).valid,
      false
    );
  });

  it('embeds and extracts persistent DEV tags cleanly within device max length', () => {
    const longUa = 'Mozilla/5.0 '.repeat(40);
    const tagged = formatDeviceWithTag(longUa, 'ab12cd34', 300);
    assert.ok(tagged.length <= 300);
    assert.equal(extractDeviceTag(tagged), 'DEV:AB12CD34');
    assert.equal(extractDeviceTag('Chrome Android without tag'), '');
  });
});


