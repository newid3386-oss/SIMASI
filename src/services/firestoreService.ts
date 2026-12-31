import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import { auth, db, getSheetsAccessToken, handleFirestoreError, OperationType } from '../firebase';
import {
  Absensi,
  AnnouncementPriority,
  ApprovalDelegationConfig,
  AttendanceReviewStatus,
  AuditLog,
  BLUEPRINT_LIMITS,
  DEFAULT_SCHOOL_BRANDING,
  DEFAULT_SCHOOL_CONFIG,
  HariLibur,
  isBootstrappedAdminEmail,
  KoreksiAbsen,
  Pegawai,
  Pengajuan,
  Pengumuman,
  PeriodLocks,
  QrGateConfig,
  RequestStatus,
  RequestType,
  SchoolBranding,
  SchoolConfig,
  StaffShiftConfig,
  StaffShiftOverride,
  UserPrivateInfo,
  UserProfile,
  UserRole
} from '../types';
import {
  computeCorrectionAttendanceEval,
  evaluateCheckInStatus,
  evaluateEarlyCheckout,
  findActiveScheduleOverride,
  generateSafeId,
  getDayKeyForDateString,
  getEffectiveDaySchedule,
  getLocalDateAndTime,
  haversineDistance,
  isManagementRole,
  localDateTimeToIso,
  normalizeDailySchedule,
  normalizeEmailKey,
  normalizeScheduleOverrides,
  parseTimeToMinutes,
  sanitizeText,
  sortAnnouncements,
  validateEarlyCheckoutNote,
  validateOutsideGeofenceNote
} from '../utils/attendance';
import {
  absensiToRow,
  isFirestoreQuotaError,
  liburToRow,
  pegawaiToRow,
  pengajuanToRow,
  pengumumanToRow
} from '../utils/sheets';
import {
  getStoredAutoBackup,
  getStoredSpreadsheetId,
  setStoredAutoBackup,
  setStoredSpreadsheetId
} from './failoverQueue';
import {
  AppDataBundle,
  DataRefreshScope,
  getNinetyDayCutoffDate,
  getPreviousYearStartDate,
  mirrorOrFailover,
  normalizeKeyList,
  SaveOutcome,
  SEED_CHECKED_UIDS,
  SEED_FLAG_KEY_PREFIX
} from './firestoreHelpers';
import { buildSchoolConfigData, validateSchoolConfigPayload } from '../utils/schoolConfigPayload';
import {
  getCachedSchoolBranding,
  sanitizeSchoolBranding,
  setCachedSchoolBranding,
  validateBrandingPayload
} from '../utils/branding';
import {
  evaluateGpsCheckInEligibility,
  formatApproverWithDelegation,
  sanitizeLockedMonths,
  validateApprovalDelegationForm
} from '../utils/opsTools';
import { normalizeStaffShifts, resolveEffectiveStaffSchedule } from '../utils/staffSchedule';

export type { AppDataBundle, DataRefreshScope, SaveOutcome };

export async function ensureUserProfile(firebaseUser: User): Promise<{
  profile: UserProfile;
  privateInfo: UserPrivateInfo | null;
}> {
  const uid = firebaseUser.uid;
  const userPath = `users/${uid}`;
  const isBootstrapAdmin =
    Boolean(firebaseUser.emailVerified) &&
    isBootstrappedAdminEmail(firebaseUser.email);

  let profile: UserProfile | null = null;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (snap.exists()) {
      profile = snap.data() as UserProfile;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  if (!profile) {
    const newProfile: UserProfile = {
      uid,
      nama: sanitizeText(firebaseUser.displayName || firebaseUser.email || 'Pegawai', BLUEPRINT_LIMITS.NAMA_MAX),
      role: isBootstrapAdmin ? 'SUPERADMIN' : 'PEGAWAI',
      jabatan: isBootstrapAdmin ? 'Operator / Super Admin' : 'Guru / Staf Sekolah',
      unit: isBootstrapAdmin ? 'Tata Usaha' : 'Dewan Guru',
      status: 'AKTIF',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    };
    try {
      await setDoc(doc(db, 'users', uid), newProfile);
      profile = newProfile;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, userPath);
    }
  } else if (isBootstrapAdmin && profile.role !== 'SUPERADMIN') {
    try {
      await updateDoc(doc(db, 'users', uid), {
        role: 'SUPERADMIN',
        updatedAt: serverTimestamp()
      });
      profile = { ...profile, role: 'SUPERADMIN' };
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, userPath);
    }
  }

  const privatePath = `users/${uid}/private/info`;
  let privateInfo: UserPrivateInfo | null = null;
  try {
    const pSnap = await getDoc(doc(db, 'users', uid, 'private', 'info'));
    if (pSnap.exists()) {
      privateInfo = pSnap.data() as UserPrivateInfo;
    } else {
      const created: UserPrivateInfo = {
        uid,
        email: sanitizeText(firebaseUser.email || '', BLUEPRINT_LIMITS.EMAIL_MAX),
        nipNik: '',
        telepon: '',
        updatedAt: serverTimestamp()
      };
      await setDoc(doc(db, 'users', uid, 'private', 'info'), created);
      privateInfo = created;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, privatePath);
  }

  return { profile, privateInfo };
}

export async function updateOwnProfileAndPrivateInfo(
  profile: UserProfile,
  privateInfo: UserPrivateInfo | null,
  input: {
    nama: string;
    jabatan: string;
    unit: string;
    nipNik: string;
    telepon: string;
    email?: string;
  }
): Promise<{ profile: UserProfile; privateInfo: UserPrivateInfo }> {
  const safeNama = sanitizeText(input.nama, BLUEPRINT_LIMITS.NAMA_MAX);
  if (safeNama.length < 2) {
    throw new Error('Nama lengkap minimal 2 karakter.');
  }
  const safeJabatan = sanitizeText(input.jabatan, BLUEPRINT_LIMITS.JABATAN_MAX);
  const safeUnit = sanitizeText(input.unit || 'Dewan Guru', BLUEPRINT_LIMITS.UNIT_MAX);
  const safeNip = sanitizeText(input.nipNik, BLUEPRINT_LIMITS.NIP_MAX);
  const safeTelp = sanitizeText(input.telepon, BLUEPRINT_LIMITS.TELEPON_MAX);
  const safeEmail = sanitizeText(input.email || privateInfo?.email || '', BLUEPRINT_LIMITS.EMAIL_MAX);

  try {
    await updateDoc(doc(db, 'users', profile.uid), {
      nama: safeNama,
      jabatan: safeJabatan,
      unit: safeUnit,
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${profile.uid}`);
  }

  const preservedSeenDecisions = normalizeKeyList(privateInfo?.seenDecisionKeys);
  const preservedSeenCorrections = normalizeKeyList(privateInfo?.seenCorrectionKeys);
  const privatePayload: UserPrivateInfo = {
    uid: profile.uid,
    email: safeEmail,
    nipNik: safeNip,
    telepon: safeTelp,
    ...(preservedSeenDecisions.length > 0 ? { seenDecisionKeys: preservedSeenDecisions } : {}),
    ...(preservedSeenCorrections.length > 0 ? { seenCorrectionKeys: preservedSeenCorrections } : {}),
    updatedAt: serverTimestamp()
  };

  try {
    await setDoc(doc(db, 'users', profile.uid, 'private', 'info'), privatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${profile.uid}/private/info`);
  }

  const nextProfile: UserProfile = {
    ...profile,
    nama: safeNama,
    jabatan: safeJabatan,
    unit: safeUnit
  };
  const nextPrivate: UserPrivateInfo = {
    uid: profile.uid,
    email: safeEmail,
    nipNik: safeNip,
    telepon: safeTelp,
    ...(preservedSeenDecisions.length > 0 ? { seenDecisionKeys: preservedSeenDecisions } : {}),
    ...(preservedSeenCorrections.length > 0 ? { seenCorrectionKeys: preservedSeenCorrections } : {})
  };
  await writeAuditLog(nextProfile, 'UPDATE_PROFIL', `${safeNama} (${safeUnit})`);
  return { profile: nextProfile, privateInfo: nextPrivate };
}

export async function saveSeenNotificationKeys(
  uid: string,
  privateInfo: UserPrivateInfo | null,
  patch: {
    seenDecisionKeys?: string[];
    seenCorrectionKeys?: string[];
  }
): Promise<UserPrivateInfo> {
  const nextDecisions =
    patch.seenDecisionKeys !== undefined
      ? normalizeKeyList(patch.seenDecisionKeys)
      : normalizeKeyList(privateInfo?.seenDecisionKeys);
  const nextCorrections =
    patch.seenCorrectionKeys !== undefined
      ? normalizeKeyList(patch.seenCorrectionKeys)
      : normalizeKeyList(privateInfo?.seenCorrectionKeys);

  const ref = doc(db, 'users', uid, 'private', 'info');
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp()
  };
  if (patch.seenDecisionKeys !== undefined) {
    payload.seenDecisionKeys = nextDecisions;
  }
  if (patch.seenCorrectionKeys !== undefined) {
    payload.seenCorrectionKeys = nextCorrections;
  }

  try {
    await updateDoc(ref, payload);
  } catch {
    await setDoc(ref, {
      uid,
      email: privateInfo?.email || '',
      nipNik: privateInfo?.nipNik || '',
      telepon: privateInfo?.telepon || '',
      seenDecisionKeys: nextDecisions,
      seenCorrectionKeys: nextCorrections,
      updatedAt: serverTimestamp()
    });
  }

  return {
    uid,
    email: privateInfo?.email || '',
    nipNik: privateInfo?.nipNik || '',
    telepon: privateInfo?.telepon || '',
    seenDecisionKeys: nextDecisions,
    seenCorrectionKeys: nextCorrections
  };
}

export async function seedInitialSchoolData(profile: UserProfile): Promise<void> {
  if (!isManagementRole(profile.role)) return;

  const isAdmin = profile.role === 'SUPERADMIN' || profile.role === 'ADMIN';
  if (!isAdmin) return;

  if (SEED_CHECKED_UIDS.has(profile.uid)) return;
  const seedFlagKey = `${SEED_FLAG_KEY_PREFIX}${profile.uid}`;
  try {
    if (localStorage.getItem(seedFlagKey) === '1') {
      SEED_CHECKED_UIDS.add(profile.uid);
      return;
    }
  } catch {
    // ignore storage read issue
  }

  try {
    const sentinelSnap = await getDoc(doc(db, 'meta', 'seed'));
    if (sentinelSnap.exists()) {
      SEED_CHECKED_UIDS.add(profile.uid);
      try {
        localStorage.setItem(seedFlagKey, '1');
      } catch {
        // ignore storage write issue
      }
      return;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'meta/seed');
  }

  // Seed default school config if missing
  try {
    const cfgSnap = await getDoc(doc(db, 'config', 'school'));
    if (!cfgSnap.exists()) {
      const payload = buildSchoolConfigPayload(auth.currentUser?.uid || profile.uid, DEFAULT_SCHOOL_CONFIG);
      await writeSchoolConfigWithTokenRetry(payload);
    }
  } catch (error) {
    console.warn('Initial config/school seed skipped:', error);
    if (!isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.CREATE, 'config/school');
    }
  }

  // Parallel check for starter holidays, announcement, and seed sentinel
  const starterHolidays = [
    { liburId: 'libur_2026_01_01', tanggal: '2026-01-01', keterangan: 'Tahun Baru Masehi' },
    { liburId: 'libur_2026_05_01', tanggal: '2026-05-01', keterangan: 'Hari Buruh Internasional' },
    { liburId: 'libur_2026_08_17', tanggal: '2026-08-17', keterangan: 'Hari Kemerdekaan RI' }
  ];
  const today = getLocalDateAndTime(new Date()).tanggal;
  const starterRefs = [
    ...starterHolidays.map(h => doc(db, 'libur', h.liburId)),
    doc(db, 'pengumuman', 'pengumuman_awal'),
    doc(db, 'meta', 'seed')
  ];

  try {
    const snaps = await Promise.all(starterRefs.map(r => getDoc(r)));
    const batch = writeBatch(db);
    let hasWrites = false;

    starterHolidays.forEach((h, idx) => {
      if (!snaps[idx].exists()) {
        batch.set(starterRefs[idx], {
          ...h,
          createdAt: serverTimestamp()
        });
        hasWrites = true;
      }
    });

    const annSnap = snaps[starterHolidays.length];
    if (!annSnap.exists()) {
      batch.set(starterRefs[starterHolidays.length], {
        pengumumanId: 'pengumuman_awal',
        judul: 'Selamat Datang di Smart Absensi SDN Tangerang 6',
        isi: 'Seluruh guru dan staf diharapkan hadir tepat waktu sesuai jadwal masuk sekolah dan melakukan absensi di dalam radius geofence.',
        tanggal: today,
        pembuat: profile.nama,
        createdBy: auth.currentUser?.uid || profile.uid,
        createdAt: serverTimestamp()
      });
      hasWrites = true;
    }

    const seedSnap = snaps[starterHolidays.length + 1];
    if (!seedSnap.exists()) {
      batch.set(starterRefs[starterHolidays.length + 1], {
        seeded: true,
        seededBy: auth.currentUser?.uid || profile.uid,
        createdAt: serverTimestamp()
      });
      hasWrites = true;
    }

    if (hasWrites) {
      await batch.commit();
    }
    SEED_CHECKED_UIDS.add(profile.uid);
    try {
      localStorage.setItem(`${SEED_FLAG_KEY_PREFIX}${profile.uid}`, '1');
    } catch {
      // ignore storage write issue
    }
  } catch (error) {
    console.warn('Initial starter data seed skipped:', error);
    if (!isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.WRITE, 'meta/seed');
    }
  }
}

export async function fetchSchoolConfig(): Promise<SchoolConfig> {
  try {
    const snap = await getDoc(doc(db, 'config', 'school'));
    if (snap.exists()) {
      const data = snap.data() as Partial<SchoolConfig>;
      const sheetsSpreadsheetId = typeof data.sheetsSpreadsheetId === 'string' ? data.sheetsSpreadsheetId : '';
      const sheetsAutoBackup = Boolean(data.sheetsAutoBackup);
      const sheetsLastSyncAt = typeof data.sheetsLastSyncAt === 'string' ? data.sheetsLastSyncAt : '';
      setStoredSpreadsheetId(sheetsSpreadsheetId);
      setStoredAutoBackup(sheetsAutoBackup);
      return {
        schoolName: data.schoolName || DEFAULT_SCHOOL_CONFIG.schoolName,
        schoolAddress: data.schoolAddress || DEFAULT_SCHOOL_CONFIG.schoolAddress,
        schoolNpsn: typeof data.schoolNpsn === 'string' ? data.schoolNpsn : '',
        schoolCity: typeof data.schoolCity === 'string' && data.schoolCity.trim() ? data.schoolCity : DEFAULT_SCHOOL_CONFIG.schoolCity,
        kepsekNip: typeof data.kepsekNip === 'string' ? data.kepsekNip : '',
        schoolLat: Number.isFinite(data.schoolLat) ? Number(data.schoolLat) : DEFAULT_SCHOOL_CONFIG.schoolLat,
        schoolLng: Number.isFinite(data.schoolLng) ? Number(data.schoolLng) : DEFAULT_SCHOOL_CONFIG.schoolLng,
        schoolRadiusM: Number.isFinite(data.schoolRadiusM) ? Number(data.schoolRadiusM) : DEFAULT_SCHOOL_CONFIG.schoolRadiusM,
        maxGpsAccuracyM: Number.isFinite(data.maxGpsAccuracyM) ? Number(data.maxGpsAccuracyM) : DEFAULT_SCHOOL_CONFIG.maxGpsAccuracyM,
        jamMasuk: data.jamMasuk || DEFAULT_SCHOOL_CONFIG.jamMasuk,
        jamPulang: data.jamPulang || DEFAULT_SCHOOL_CONFIG.jamPulang,
        toleransiMenit: Number.isFinite(data.toleransiMenit) ? Number(data.toleransiMenit) : DEFAULT_SCHOOL_CONFIG.toleransiMenit,
        allowOutsideGeofence: Boolean(data.allowOutsideGeofence),
        requireLiveCameraOnly: Boolean(data.requireLiveCameraOnly),
        timezone: data.timezone || DEFAULT_SCHOOL_CONFIG.timezone,
        kuotaCutiTahunan: Number.isFinite(data.kuotaCutiTahunan) ? Number(data.kuotaCutiTahunan) : DEFAULT_SCHOOL_CONFIG.kuotaCutiTahunan,
        dailySchedule: normalizeDailySchedule(data.dailySchedule, {
          jamMasuk: data.jamMasuk || DEFAULT_SCHOOL_CONFIG.jamMasuk,
          jamPulang: data.jamPulang || DEFAULT_SCHOOL_CONFIG.jamPulang,
          toleransiMenit: Number.isFinite(data.toleransiMenit)
            ? Number(data.toleransiMenit)
            : DEFAULT_SCHOOL_CONFIG.toleransiMenit
        }),
        scheduleOverrides: normalizeScheduleOverrides(data.scheduleOverrides),
        sheetsSpreadsheetId,
        sheetsAutoBackup,
        sheetsLastSyncAt,
        updatedBy: data.updatedBy || 'system',
        updatedAt: data.updatedAt
      };
    }
    return {
      ...DEFAULT_SCHOOL_CONFIG,
      sheetsSpreadsheetId: getStoredSpreadsheetId(),
      sheetsAutoBackup: getStoredAutoBackup()
    };
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      return {
        ...DEFAULT_SCHOOL_CONFIG,
        sheetsSpreadsheetId: getStoredSpreadsheetId(),
        sheetsAutoBackup: getStoredAutoBackup()
      };
    }
    handleFirestoreError(error, OperationType.GET, 'config/school');
  }
}

function isPermissionDeniedError(error: unknown): boolean {
  const code = (error as { code?: string })?.code || '';
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return code === 'permission-denied' || msg.includes('insufficient permissions');
}

function buildSchoolConfigPayload(
  actorUid: string,
  nextConfig: Omit<SchoolConfig, 'updatedBy' | 'updatedAt'>
) {
  const built = buildSchoolConfigData(
    actorUid,
    nextConfig,
    getStoredSpreadsheetId(),
    getStoredAutoBackup()
  );

  return {
    safeSheetId: built.safeSheetId,
    safeAutoBackup: built.safeAutoBackup,
    data: {
      ...built.data,
      updatedAt: serverTimestamp()
    }
  };
}

async function writeSchoolConfigWithTokenRetry(
  built: ReturnType<typeof buildSchoolConfigPayload>
): Promise<void> {
  try {
    await setDoc(doc(db, 'config', 'school'), built.data);
  } catch (error) {
    if (isPermissionDeniedError(error) && auth.currentUser) {
      await auth.currentUser.getIdToken(true);
      await setDoc(doc(db, 'config', 'school'), {
        ...built.data,
        updatedBy: auth.currentUser.uid,
        updatedAt: serverTimestamp()
      });
      return;
    }
    throw error;
  }
}

export async function saveSchoolConfig(
  actor: UserProfile,
  nextConfig: Omit<SchoolConfig, 'updatedBy' | 'updatedAt'>
): Promise<void> {
  const effectiveUid = auth.currentUser?.uid || actor.uid;
  const built = buildSchoolConfigPayload(effectiveUid, nextConfig);
  const { updatedAt: _ts, ...payloadWithoutTs } = built.data;
  void _ts;
  const violations = validateSchoolConfigPayload(payloadWithoutTs);
  if (violations.length > 0) {
    throw new Error(`Konfigurasi tidak valid (${violations.join(', ')}). Periksa kembali isian formulir.`);
  }

  try {
    await writeSchoolConfigWithTokenRetry(built);
    setStoredSpreadsheetId(built.safeSheetId);
    setStoredAutoBackup(built.safeAutoBackup);
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      setStoredSpreadsheetId(built.safeSheetId);
      setStoredAutoBackup(built.safeAutoBackup);
    }
    let tokenHasEmail = false;
    let tokenEmailVerified = false;
    let tokenEmailMatchesAdmin = false;
    let canGetConfig = false;
    let configExists = false;
    let canGetSeed = false;
    let userDocRole = '';
    try {
      if (auth.currentUser) {
        const res = await auth.currentUser.getIdTokenResult();
        const emailClaim = typeof res.claims.email === 'string' ? res.claims.email.toLowerCase() : '';
        tokenHasEmail = Boolean(emailClaim);
        tokenEmailVerified = res.claims.email_verified === true;
        tokenEmailMatchesAdmin = isBootstrappedAdminEmail(emailClaim);
        try {
          const cfgCheck = await getDoc(doc(db, 'config', 'school'));
          canGetConfig = true;
          configExists = cfgCheck.exists();
        } catch {
          canGetConfig = false;
        }
        try {
          await getDoc(doc(db, 'meta', 'seed'));
          canGetSeed = true;
        } catch {
          canGetSeed = false;
        }
        try {
          const uCheck = await getDoc(doc(db, 'users', auth.currentUser.uid));
          userDocRole = uCheck.exists() ? String(uCheck.data()?.role || '') : 'MISSING';
        } catch {
          userDocRole = 'READ_ERROR';
        }
      }
    } catch {
      // ignore token inspection failure
    }
    const diag = {
      code: (error as { code?: string })?.code || '',
      violations,
      keysCount: Object.keys(built.data).length,
      overridesCount: built.data.scheduleOverrides.length,
      sheetIdLen: built.data.sheetsSpreadsheetId.length,
      sheetIdRegexOk: /^[a-zA-Z0-9_-]*$/.test(built.data.sheetsSpreadsheetId),
      lastSyncLen: built.data.sheetsLastSyncAt.length,
      schoolNameLen: built.data.schoolName.length,
      jamMasuk: built.data.jamMasuk,
      jamPulang: built.data.jamPulang,
      dailyKeysCount: Object.keys(built.data.dailySchedule).length,
      nums: [
        built.data.schoolLat,
        built.data.schoolLng,
        built.data.schoolRadiusM,
        built.data.maxGpsAccuracyM,
        built.data.toleransiMenit,
        built.data.kuotaCutiTahunan
      ],
      uidMatchesAuth: Boolean(auth.currentUser?.uid && auth.currentUser.uid === built.data.updatedBy),
      tokenHasEmail,
      tokenEmailVerified,
      tokenEmailMatchesAdmin,
      profileRole: actor.role,
      canGetConfig,
      configExists,
      canGetSeed,
      userDocRole,
      projectId: db.app.options.projectId || '',
      databaseId: (db as unknown as { _databaseId?: { database?: string } })._databaseId?.database || ''
    };
    console.warn('config/school write failed diagnostic:', diag);
    handleFirestoreError(
      new Error(`${error instanceof Error ? error.message : String(error)} | diag=${JSON.stringify(diag)}`),
      OperationType.WRITE,
      'config/school'
    );
  }

  try {
    await writeAuditLog(
      actor,
      'UPDATE_CONFIG',
      `Jadwal ${built.data.jamMasuk}-${built.data.jamPulang}, toleransi ${built.data.toleransiMenit} mnt, radius ${built.data.schoolRadiusM}m`
    );
  } catch (auditError) {
    console.warn('UPDATE_CONFIG audit log skipped after config/school save:', auditError);
  }
}

export async function fetchSchoolBranding(): Promise<SchoolBranding> {
  try {
    const snap = await getDoc(doc(db, 'config', 'branding'));
    if (snap.exists()) {
      const clean = sanitizeSchoolBranding(snap.data() as Partial<SchoolBranding>);
      setCachedSchoolBranding(clean);
      return clean;
    }
    return getCachedSchoolBranding();
  } catch (error) {
    if (isFirestoreQuotaError(error) || isPermissionDeniedError(error)) {
      return getCachedSchoolBranding();
    }
    console.warn('config/branding fetch fallback to cache:', error);
    return getCachedSchoolBranding();
  }
}

export async function saveSchoolBranding(
  actor: UserProfile,
  next: { schoolLogoData: string; schoolStampData: string }
): Promise<SchoolBranding> {
  const effectiveUid = auth.currentUser?.uid || actor.uid;
  const payload = {
    schoolLogoData: next.schoolLogoData.trim(),
    schoolStampData: next.schoolStampData.trim(),
    updatedBy: effectiveUid
  };
  const issues = validateBrandingPayload(payload);
  if (issues.length > 0) {
    throw new Error(`Gambar branding tidak valid (${issues.join(', ')}). Gunakan PNG/JPG/WebP maksimal ~70 KB.`);
  }
  try {
    await setDoc(doc(db, 'config', 'branding'), {
      ...payload,
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    if (isPermissionDeniedError(error) && auth.currentUser) {
      await auth.currentUser.getIdToken(true);
      await setDoc(doc(db, 'config', 'branding'), {
        ...payload,
        updatedBy: auth.currentUser.uid,
        updatedAt: serverTimestamp()
      });
    } else {
      handleFirestoreError(error, OperationType.WRITE, 'config/branding');
    }
  }
  const saved: SchoolBranding = {
    ...payload,
    updatedAt: new Date().toISOString()
  };
  setCachedSchoolBranding(saved);
  try {
    await writeAuditLog(
      actor,
      'UPDATE_BRANDING',
      `Logo: ${payload.schoolLogoData ? 'terpasang' : 'kosong'}, Stempel: ${payload.schoolStampData ? 'terpasang' : 'kosong'}`
    );
  } catch (auditError) {
    console.warn('UPDATE_BRANDING audit log skipped:', auditError);
  }
  return saved;
}

export async function fetchPeriodLocks(): Promise<PeriodLocks> {
  try {
    const snap = await getDoc(doc(db, 'config', 'period_locks'));
    if (snap.exists()) {
      const data = snap.data() as Partial<PeriodLocks>;
      return {
        lockedMonths: sanitizeLockedMonths(data.lockedMonths),
        updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : 'system',
        updatedAt: data.updatedAt
      };
    }
    return { lockedMonths: [], updatedBy: 'system' };
  } catch (error) {
    if (isFirestoreQuotaError(error) || isPermissionDeniedError(error)) {
      return { lockedMonths: [], updatedBy: 'system' };
    }
    console.warn('config/period_locks fetch fallback:', error);
    return { lockedMonths: [], updatedBy: 'system' };
  }
}

export async function savePeriodLocks(
  actor: UserProfile,
  nextLockedMonths: string[],
  auditDetail: string
): Promise<PeriodLocks> {
  const effectiveUid = auth.currentUser?.uid || actor.uid;
  const lockedMonths = sanitizeLockedMonths(nextLockedMonths);
  try {
    await setDoc(doc(db, 'config', 'period_locks'), {
      lockedMonths,
      updatedBy: effectiveUid,
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    if (isPermissionDeniedError(error) && auth.currentUser) {
      await auth.currentUser.getIdToken(true);
      await setDoc(doc(db, 'config', 'period_locks'), {
        lockedMonths,
        updatedBy: auth.currentUser.uid,
        updatedAt: serverTimestamp()
      });
    } else {
      handleFirestoreError(error, OperationType.WRITE, 'config/period_locks');
    }
  }
  try {
    await writeAuditLog(actor, 'PERIODE_KUNCI', sanitizeText(auditDetail, BLUEPRINT_LIMITS.DETAIL_MAX));
  } catch (auditError) {
    console.warn('PERIODE_KUNCI audit log skipped:', auditError);
  }
  return {
    lockedMonths,
    updatedBy: effectiveUid,
    updatedAt: new Date().toISOString()
  };
}

export async function fetchQrGateConfig(): Promise<QrGateConfig> {
  try {
    const snap = await getDoc(doc(db, 'config', 'qr_gate'));
    if (snap.exists()) {
      const data = snap.data() as Partial<QrGateConfig>;
      return {
        enabled: Boolean(data.enabled),
        secretCode: typeof data.secretCode === 'string' ? data.secretCode.slice(0, 32) : '',
        updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : 'system',
        updatedAt: data.updatedAt
      };
    }
    return { enabled: false, secretCode: '', updatedBy: 'system' };
  } catch (error) {
    if (isFirestoreQuotaError(error) || isPermissionDeniedError(error)) {
      return { enabled: false, secretCode: '', updatedBy: 'system' };
    }
    console.warn('config/qr_gate fetch fallback:', error);
    return { enabled: false, secretCode: '', updatedBy: 'system' };
  }
}

export async function saveQrGateConfig(
  actor: UserProfile,
  next: { enabled: boolean; secretCode: string }
): Promise<QrGateConfig> {
  const effectiveUid = auth.currentUser?.uid || actor.uid;
  const secretCode = next.secretCode.trim().slice(0, 32);
  if (secretCode.length < 6) {
    throw new Error('Kode rahasia QR Gerbang minimal 6 karakter.');
  }
  try {
    await setDoc(doc(db, 'config', 'qr_gate'), {
      enabled: Boolean(next.enabled),
      secretCode,
      updatedBy: effectiveUid,
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    if (isPermissionDeniedError(error) && auth.currentUser) {
      await auth.currentUser.getIdToken(true);
      await setDoc(doc(db, 'config', 'qr_gate'), {
        enabled: Boolean(next.enabled),
        secretCode,
        updatedBy: auth.currentUser.uid,
        updatedAt: serverTimestamp()
      });
    } else {
      handleFirestoreError(error, OperationType.WRITE, 'config/qr_gate');
    }
  }
  try {
    await writeAuditLog(
      actor,
      'UPDATE_QR_GERBANG',
      `QR Gerbang: ${next.enabled ? 'AKTIF' : 'NONAKTIF'} (kode diperbarui)`
    );
  } catch (auditError) {
    console.warn('UPDATE_QR_GERBANG audit log skipped:', auditError);
  }
  return {
    enabled: Boolean(next.enabled),
    secretCode,
    updatedBy: effectiveUid,
    updatedAt: new Date().toISOString()
  };
}

export async function fetchStaffShifts(): Promise<StaffShiftOverride[]> {
  try {
    const snap = await getDoc(doc(db, 'config', 'staff_shifts'));
    if (snap.exists()) {
      const data = snap.data() as Partial<StaffShiftConfig>;
      return normalizeStaffShifts(data.shifts);
    }
    return [];
  } catch (error) {
    if (isFirestoreQuotaError(error) || isPermissionDeniedError(error)) {
      return [];
    }
    console.warn('config/staff_shifts fetch fallback:', error);
    return [];
  }
}

export async function saveStaffShifts(
  actor: UserProfile,
  shifts: StaffShiftOverride[],
  auditDetail?: string
): Promise<StaffShiftOverride[]> {
  const effectiveUid = auth.currentUser?.uid || actor.uid;
  const normalized = normalizeStaffShifts(shifts).map(item => ({
    ...item,
    nama: sanitizeText(item.nama || 'Pegawai', BLUEPRINT_LIMITS.NAMA_MAX) || 'Pegawai',
    days: item.days.length > 0 ? item.days : (['mon', 'tue', 'wed', 'thu', 'fri'] as StaffShiftOverride['days'])
  }));

  try {
    await setDoc(doc(db, 'config', 'staff_shifts'), {
      shifts: normalized,
      updatedBy: effectiveUid,
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    if (isPermissionDeniedError(error) && auth.currentUser) {
      await auth.currentUser.getIdToken(true);
      await setDoc(doc(db, 'config', 'staff_shifts'), {
        shifts: normalized,
        updatedBy: auth.currentUser.uid,
        updatedAt: serverTimestamp()
      });
    } else {
      handleFirestoreError(error, OperationType.WRITE, 'config/staff_shifts');
    }
  }

  try {
    await writeAuditLog(
      actor,
      'SIMPAN_SHIFT_PEGAWAI',
      sanitizeText(auditDetail || `${normalized.length} jadwal shift khusus pegawai tersimpan`, BLUEPRINT_LIMITS.DETAIL_MAX)
    );
  } catch (auditError) {
    console.warn('SIMPAN_SHIFT_PEGAWAI audit log skipped:', auditError);
  }
  return normalized;
}

export async function fetchApprovalDelegation(): Promise<ApprovalDelegationConfig | null> {
  try {
    const snap = await getDoc(doc(db, 'config', 'approval_delegation'));
    if (snap.exists()) {
      const data = snap.data() as Partial<ApprovalDelegationConfig>;
      return {
        enabled: Boolean(data.enabled),
        delegateUid: typeof data.delegateUid === 'string' ? data.delegateUid : '',
        delegateNama: typeof data.delegateNama === 'string' ? data.delegateNama : '',
        delegateRole: (data.delegateRole as UserRole) || 'PEGAWAI',
        delegatorNama: typeof data.delegatorNama === 'string' ? data.delegatorNama : '',
        startDate: typeof data.startDate === 'string' ? data.startDate : '',
        endDate: typeof data.endDate === 'string' ? data.endDate : '',
        reason: typeof data.reason === 'string' ? data.reason : '',
        validFrom: data.validFrom,
        validUntil: data.validUntil,
        updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : 'system',
        updatedAt: data.updatedAt
      };
    }
    return null;
  } catch (error) {
    if (isFirestoreQuotaError(error) || isPermissionDeniedError(error)) {
      return null;
    }
    console.warn('config/approval_delegation fetch fallback:', error);
    return null;
  }
}

export async function saveApprovalDelegation(
  actor: UserProfile,
  input: {
    enabled: boolean;
    delegateUid: string;
    delegateNama: string;
    delegateRole: UserRole;
    startDate: string;
    endDate: string;
    reason: string;
  }
): Promise<ApprovalDelegationConfig> {
  const effectiveUid = auth.currentUser?.uid || actor.uid;
  const todayStr = getLocalDateAndTime(new Date()).tanggal;
  const safeStart = BLUEPRINT_LIMITS.DATE_PATTERN.test(input.startDate) ? input.startDate : todayStr;
  const safeEnd =
    BLUEPRINT_LIMITS.DATE_PATTERN.test(input.endDate) && input.endDate >= safeStart
      ? input.endDate
      : safeStart;

  if (input.enabled) {
    const check = validateApprovalDelegationForm({
      delegateUid: input.delegateUid,
      startDate: safeStart,
      endDate: safeEnd,
      reason: input.reason
    });
    if (!check.valid) {
      throw new Error(check.reason);
    }
  }

  const validFromDate = new Date(`${safeStart}T00:00:00+07:00`);
  const validUntilDate = new Date(`${safeEnd}T23:59:59+07:00`);
  const payload = {
    enabled: Boolean(input.enabled),
    delegateUid: sanitizeText(input.delegateUid, 128),
    delegateNama: sanitizeText(input.delegateNama, BLUEPRINT_LIMITS.NAMA_MAX),
    delegateRole: input.delegateRole || 'PEGAWAI',
    delegatorNama: sanitizeText(actor.nama, BLUEPRINT_LIMITS.NAMA_MAX) || 'Kepala Sekolah',
    startDate: safeStart,
    endDate: safeEnd,
    reason: sanitizeText(input.reason, 300),
    validFrom: Timestamp.fromDate(validFromDate),
    validUntil: Timestamp.fromDate(validUntilDate),
    updatedBy: effectiveUid,
    updatedAt: serverTimestamp()
  };

  try {
    await setDoc(doc(db, 'config', 'approval_delegation'), payload);
  } catch (error) {
    if (isPermissionDeniedError(error) && auth.currentUser) {
      await auth.currentUser.getIdToken(true);
      await setDoc(doc(db, 'config', 'approval_delegation'), {
        ...payload,
        updatedBy: auth.currentUser.uid,
        updatedAt: serverTimestamp()
      });
    } else {
      handleFirestoreError(error, OperationType.WRITE, 'config/approval_delegation');
    }
  }

  try {
    await writeAuditLog(
      actor,
      'ATUR_DELEGASI_APPROVAL',
      payload.enabled
        ? `Plh. Kepsek -> ${payload.delegateNama} (${safeStart} s.d. ${safeEnd})`
        : 'Delegasi Plh. Kepsek dinonaktifkan'
    );
  } catch (auditError) {
    console.warn('ATUR_DELEGASI_APPROVAL audit log skipped:', auditError);
  }

  return {
    ...payload,
    updatedAt: new Date().toISOString()
  };
}

export async function writeAuditLog(
  actor: Pick<UserProfile, 'uid' | 'nama'>,
  aksi: string,
  detail: string
): Promise<void> {
  const logId = generateSafeId('log');
  try {
    await setDoc(doc(db, 'audit_logs', logId), {
      logId,
      userId: actor.uid,
      actorNama: sanitizeText(actor.nama, BLUEPRINT_LIMITS.NAMA_MAX),
      aksi: sanitizeText(aksi, 80),
      detail: sanitizeText(detail, BLUEPRINT_LIMITS.DETAIL_MAX),
      createdAt: serverTimestamp()
    });
  } catch (error) {
    console.warn('Audit log write failed:', error);
  }
}

export async function fetchScopedAppData(
  profile: UserProfile,
  scopes: DataRefreshScope[],
  isDelegatedApprover = false
): Promise<Partial<AppDataBundle>> {
  const management = isManagementRole(profile.role) || isDelegatedApprover;
  const scopeSet = new Set<DataRefreshScope>(scopes);
  const loadAll = scopeSet.has('all');
  const cutoff90 = getNinetyDayCutoffDate();
  const prevYearStart = getPreviousYearStartDate();

  const tasks: Array<Promise<void>> = [];
  const result: Partial<AppDataBundle> = {};

  if (loadAll || scopeSet.has('absensi')) {
    tasks.push(
      getDocs(
        management
          ? query(collection(db, 'absensi'), where('tanggal', '>=', cutoff90), limit(300))
          : query(
              collection(db, 'absensi'),
              where('userId', '==', profile.uid),
              where('tanggal', '>=', cutoff90),
              limit(120)
            )
      )
        .then(snap => {
          result.absensi = snap.docs
            .map(d => d.data() as Absensi)
            .sort((a, b) => (b.waktuIso || '').localeCompare(a.waktuIso || ''));
        })
        .catch(err => handleFirestoreError(err, OperationType.LIST, 'absensi'))
    );
  }

  if (loadAll || scopeSet.has('pengajuan')) {
    tasks.push(
      getDocs(
        management
          ? query(collection(db, 'pengajuan'), limit(150))
          : query(collection(db, 'pengajuan'), where('userId', '==', profile.uid), limit(60))
      )
        .then(snap => {
          result.pengajuan = snap.docs
            .map(d => d.data() as Pengajuan)
            .sort((a, b) => (b.tanggalMulai || '').localeCompare(a.tanggalMulai || ''));
        })
        .catch(err => handleFirestoreError(err, OperationType.LIST, 'pengajuan'))
    );
  }

  if (loadAll || scopeSet.has('koreksi')) {
    tasks.push(
      getDocs(
        management
          ? query(collection(db, 'koreksi_absen'), limit(150))
          : query(collection(db, 'koreksi_absen'), where('userId', '==', profile.uid), limit(60))
      )
        .then(snap => {
          result.koreksiAbsen = snap.docs
            .map(d => d.data() as KoreksiAbsen)
            .sort((a, b) => `${b.tanggal} ${b.waktuLokal}`.localeCompare(`${a.tanggal} ${a.waktuLokal}`));
        })
        .catch(err => handleFirestoreError(err, OperationType.LIST, 'koreksi_absen'))
    );
  }

  if (loadAll || scopeSet.has('pegawai')) {
    tasks.push(
      getDocs(
        management
          ? query(collection(db, 'pegawai'), limit(250))
          : query(collection(db, 'pegawai'), where('userId', '==', profile.uid), limit(5))
      )
        .then(snap => {
          result.pegawai = snap.docs
            .map(d => d.data() as Pegawai)
            .sort((a, b) => a.nama.localeCompare(b.nama));
        })
        .catch(err => handleFirestoreError(err, OperationType.LIST, 'pegawai'))
    );
  }

  if (loadAll || scopeSet.has('users')) {
    if (management) {
      tasks.push(
        getDocs(query(collection(db, 'users'), limit(250)))
          .then(snap => {
            result.users = snap.docs
              .map(d => d.data() as UserProfile)
              .sort((a, b) => a.nama.localeCompare(b.nama));
          })
          .catch(err => handleFirestoreError(err, OperationType.LIST, 'users'))
      );
    } else {
      result.users = [profile];
    }
  }

  if (loadAll || scopeSet.has('libur')) {
    tasks.push(
      getDocs(query(collection(db, 'libur'), where('tanggal', '>=', prevYearStart), limit(100)))
        .then(snap => {
          result.libur = snap.docs
            .map(d => d.data() as HariLibur)
            .sort((a, b) => a.tanggal.localeCompare(b.tanggal));
        })
        .catch(err => handleFirestoreError(err, OperationType.LIST, 'libur'))
    );
  }

  if (loadAll || scopeSet.has('pengumuman')) {
    tasks.push(
      getDocs(query(collection(db, 'pengumuman'), where('tanggal', '>=', prevYearStart), limit(30)))
        .then(snap => {
          result.pengumuman = sortAnnouncements(snap.docs.map(d => d.data() as Pengumuman));
        })
        .catch(err => handleFirestoreError(err, OperationType.LIST, 'pengumuman'))
    );
  }

  if (loadAll || scopeSet.has('audit')) {
    if (management) {
      tasks.push(
        getDocs(query(collection(db, 'audit_logs'), limit(100)))
          .then(snap => {
            result.auditLogs = snap.docs
              .map(d => d.data() as AuditLog)
              .sort((a, b) => {
                const at = (a.createdAt as { seconds?: number } | undefined)?.seconds || 0;
                const bt = (b.createdAt as { seconds?: number } | undefined)?.seconds || 0;
                return bt - at;
              });
          })
          .catch(err => handleFirestoreError(err, OperationType.LIST, 'audit_logs'))
      );
    } else {
      result.auditLogs = [];
    }
  }

  await Promise.all(tasks);
  return result;
}

export async function fetchAllAppData(
  profile: UserProfile,
  isDelegatedApprover = false
): Promise<AppDataBundle> {
  const data = await fetchScopedAppData(profile, ['all'], isDelegatedApprover);
  return {
    absensi: data.absensi || [],
    pengajuan: data.pengajuan || [],
    koreksiAbsen: data.koreksiAbsen || [],
    pegawai: data.pegawai || [],
    users: data.users || [profile],
    libur: data.libur || [],
    pengumuman: data.pengumuman || [],
    auditLogs: data.auditLogs || []
  };
}

export async function fetchAbsensiForMonth(
  profile: UserProfile,
  month: string,
  isDelegatedApprover = false
): Promise<Absensi[]> {
  if (!/^\d{4}-\d{2}$/.test(month)) return [];
  const management = isManagementRole(profile.role) || isDelegatedApprover;
  try {
    const snap = await getDocs(
      management
        ? query(collection(db, 'absensi'), where('bulan', '==', month), limit(500))
        : query(
            collection(db, 'absensi'),
            where('userId', '==', profile.uid),
            where('bulan', '==', month),
            limit(120)
          )
    );
    return snap.docs
      .map(d => d.data() as Absensi)
      .sort((a, b) => (b.waktuIso || '').localeCompare(a.waktuIso || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'absensi');
  }
}

export async function recordAttendance(params: {
  profile: UserProfile;
  config: SchoolConfig;
  jenis: 'MASUK' | 'PULANG';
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
}): Promise<Absensi & { savedTo: SaveOutcome }> {
  const {
    profile,
    config,
    jenis,
    lat,
    lng,
    accuracy,
    fotoData,
    ttdData,
    catatan,
    device,
    existingToday,
    capturedAtIso,
    verifiedByQrCode = false,
    qrVerificationMode = 'DAILY_CODE',
    indoorFallbackConfirmed = false,
    gpsNoteTag = '',
    staffShifts
  } = params;

  if (profile.status === 'NONAKTIF') {
    throw new Error('Akun Anda berstatus Nonaktif dan tidak dapat mencatat absensi.');
  }
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    throw new Error('Koordinat GPS tidak valid.');
  }
  if (!Number.isFinite(accuracy) || accuracy <= 0) {
    throw new Error('Akurasi GPS tidak valid.');
  }
  if (!fotoData || !ttdData) {
    throw new Error('Foto selfie dan tanda tangan wajib dilampirkan.');
  }
  if (existingToday.some(a => a.jenis === jenis)) {
    throw new Error(`Absen ${jenis.toLowerCase()} hari ini sudah tercatat.`);
  }
  if (jenis === 'PULANG' && !existingToday.some(a => a.jenis === 'MASUK')) {
    throw new Error('Anda harus melakukan absen masuk terlebih dahulu.');
  }

  const dist = verifiedByQrCode
    ? Math.min(haversineDistance(lat, lng, config.schoolLat, config.schoolLng), config.schoolRadiusM)
    : haversineDistance(lat, lng, config.schoolLat, config.schoolLng);
  const gpsEligibility = evaluateGpsCheckInEligibility({
    distanceM: dist,
    schoolRadiusM: config.schoolRadiusM,
    accuracyM: accuracy,
    maxGpsAccuracyM: config.maxGpsAccuracyM,
    allowOutsideGeofence: config.allowOutsideGeofence,
    verifiedByQrCode,
    indoorFallbackConfirmed
  });
  if (!gpsEligibility.allowed) {
    throw new Error(gpsEligibility.reason);
  }
  const inArea = gpsEligibility.inArea || gpsEligibility.indoorFallbackActive;
  const outsideCheck = validateOutsideGeofenceNote({
    inArea,
    allowOutsideGeofence: config.allowOutsideGeofence,
    catatan
  });
  if (!outsideCheck.valid) {
    throw new Error(outsideCheck.reason);
  }

  const parsedCapturedAt = capturedAtIso ? new Date(capturedAtIso) : null;
  const now = parsedCapturedAt && Number.isFinite(parsedCapturedAt.getTime()) ? parsedCapturedAt : new Date();
  const effectiveSchedule = resolveEffectiveStaffSchedule({
    config,
    staffShifts,
    userId: profile.uid,
    nama: profile.nama,
    date: now
  });
  const earlyEval =
    jenis === 'PULANG' && effectiveSchedule.aktif
      ? evaluateEarlyCheckout(now, effectiveSchedule.jamPulang, config.timezone)
      : { isEarly: false, pulangCepatMenit: 0, jamPulang: effectiveSchedule.jamPulang, waktuLokal: '' };
  const earlyNoteCheck = validateEarlyCheckoutNote({
    jenis,
    isEarly: earlyEval.isEarly,
    catatan
  });
  if (!earlyNoteCheck.valid) {
    throw new Error(earlyNoteCheck.reason);
  }

  const evaluation = evaluateCheckInStatus(
    now,
    effectiveSchedule.jamMasuk,
    effectiveSchedule.toleransiMenit,
    config.timezone
  );

  const absenId = generateSafeId('abs');
  const statusKehadiran = jenis === 'PULANG' ? 'PULANG' : evaluation.statusKehadiran;
  const terlambatMenit = jenis === 'PULANG' ? 0 : evaluation.terlambatMenit;

  let finalCatatan = sanitizeText(catatan, BLUEPRINT_LIMITS.CATATAN_MAX);
  if (verifiedByQrCode) {
    const qrTag =
      qrVerificationMode === 'ROTATING_30S' ? '[QR Dinamis 30d]' : '[QR Gerbang Terverifikasi]';
    if (!finalCatatan.includes(qrTag)) {
      finalCatatan = sanitizeText(
        finalCatatan ? `${qrTag} ${finalCatatan}` : qrTag,
        BLUEPRINT_LIMITS.CATATAN_MAX
      );
    }
  } else {
    const cleanGpsTag = sanitizeText(gpsNoteTag, 80);
    if (cleanGpsTag) {
      if (!finalCatatan.includes(cleanGpsTag)) {
        finalCatatan = sanitizeText(
          finalCatatan ? `${cleanGpsTag} ${finalCatatan}` : cleanGpsTag,
          BLUEPRINT_LIMITS.CATATAN_MAX
        );
      }
    } else if (gpsEligibility.indoorFallbackActive) {
      const indoorTag = `[Mode Indoor ±${Math.round(accuracy)}m]`;
      if (!finalCatatan.includes(indoorTag)) {
        finalCatatan = sanitizeText(
          finalCatatan ? `${indoorTag} ${finalCatatan}` : indoorTag,
          BLUEPRINT_LIMITS.CATATAN_MAX
        );
      }
    }
  }
  if (earlyEval.isEarly) {
    const tag = `[Pulang Cepat ${earlyEval.pulangCepatMenit} mnt sebelum ${effectiveSchedule.jamPulang}]`;
    finalCatatan = sanitizeText(
      finalCatatan ? `${tag} ${finalCatatan}` : tag,
      BLUEPRINT_LIMITS.CATATAN_MAX
    );
  }

  const record: Absensi = {
    absenId,
    tanggal: evaluation.tanggal,
    bulan: evaluation.bulan,
    userId: profile.uid,
    nama: sanitizeText(profile.nama, BLUEPRINT_LIMITS.NAMA_MAX),
    unit: sanitizeText(profile.unit || 'Dewan Guru', BLUEPRINT_LIMITS.UNIT_MAX),
    jabatan: sanitizeText(profile.jabatan || 'Pegawai', BLUEPRINT_LIMITS.JABATAN_MAX),
    jenis,
    waktuIso: now.toISOString(),
    waktuLokal: evaluation.waktuLokal,
    statusKehadiran,
    terlambatMenit,
    lat: Number(lat),
    lng: Number(lng),
    akurasiM: Math.min(10000, Math.max(1, Math.round(accuracy))),
    jarakM: dist,
    statusLokasi: dist <= config.schoolRadiusM ? 'DALAM_AREA' : 'LUAR_AREA',
    fotoData: fotoData.slice(0, BLUEPRINT_LIMITS.FOTO_MAX),
    ttdData: ttdData.slice(0, BLUEPRINT_LIMITS.TTD_MAX),
    catatan: finalCatatan,
    device: sanitizeText(device, BLUEPRINT_LIMITS.DEVICE_MAX),
    createdAt: serverTimestamp()
  };

  const localRecord: Absensi = { ...record, createdAt: now.toISOString() };

  try {
    await setDoc(doc(db, 'absensi', absenId), record);
    await writeAuditLog(
      profile,
      `ABSEN_${jenis}`,
      `${statusKehadiran}${terlambatMenit > 0 ? ` (${terlambatMenit} mnt)` : ''} - Jarak ${dist}m`
    );
    const outcome = await mirrorOrFailover(
      'Absensi',
      `${localRecord.nama} (${jenis} ${localRecord.tanggal})`,
      absensiToRow(localRecord, 'FIRESTORE'),
      config,
      false
    );
    return { ...localRecord, savedTo: outcome };
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      const outcome = await mirrorOrFailover(
        'Absensi',
        `${localRecord.nama} (${jenis} ${localRecord.tanggal})`,
        absensiToRow(localRecord, 'SHEETS_FAILOVER'),
        config,
        true
      );
      return { ...localRecord, savedTo: outcome };
    }
    handleFirestoreError(error, OperationType.CREATE, `absensi/${absenId}`);
  }
}

export async function createManualAttendanceCorrection(params: {
  actor: UserProfile;
  target: Pick<Pegawai, 'userId' | 'pegawaiId' | 'nama' | 'unit' | 'jabatan'>;
  tanggal: string;
  waktuLokal: string;
  jenis: 'MASUK' | 'PULANG';
  alasan: string;
  config: SchoolConfig;
  staffShifts?: StaffShiftOverride[];
}): Promise<SaveOutcome> {
  const { actor, target, tanggal, waktuLokal, jenis, alasan, config, staffShifts } = params;
  if (!BLUEPRINT_LIMITS.DATE_PATTERN.test(tanggal)) {
    throw new Error('Format tanggal tidak valid.');
  }
  if (!BLUEPRINT_LIMITS.TIME_PATTERN.test(waktuLokal)) {
    throw new Error('Format waktu tidak valid (gunakan HH:mm).');
  }
  const safeReason = sanitizeText(alasan, 320);
  if (safeReason.length < 5) {
    throw new Error('Alasan koreksi manual minimal 5 karakter.');
  }
  const targetUserId = sanitizeText(target.userId || target.pegawaiId, 128);
  if (!targetUserId || !BLUEPRINT_LIMITS.ID_PATTERN.test(targetUserId)) {
    throw new Error('ID pegawai tidak valid untuk koreksi manual.');
  }

  const sched = resolveEffectiveStaffSchedule({
    config,
    staffShifts,
    userId: target.userId,
    pegawaiId: target.pegawaiId,
    nama: target.nama,
    dateStr: tanggal
  });
  const actualMin = parseTimeToMinutes(waktuLokal);
  const deadlineMin = parseTimeToMinutes(sched.jamMasuk) + Math.max(0, Math.round(sched.toleransiMenit));

  let statusKehadiran: Absensi['statusKehadiran'] = 'PULANG';
  let terlambatMenit = 0;
  let notePrefix = '[Koreksi Manual Admin]';
  if (jenis === 'MASUK') {
    if (actualMin > deadlineMin) {
      statusKehadiran = 'TERLAMBAT';
      terlambatMenit = Math.min(720, actualMin - deadlineMin);
    } else {
      statusKehadiran = 'TEPAT_WAKTU';
    }
  } else if (sched.aktif) {
    const targetPulangMin = parseTimeToMinutes(sched.jamPulang);
    if (actualMin < targetPulangMin) {
      notePrefix = `[Koreksi Manual Admin] [Pulang Cepat ${targetPulangMin - actualMin} mnt sebelum ${sched.jamPulang}]`;
    }
  }

  const absenId = generateSafeId('abs');
  const waktuIso = localDateTimeToIso(tanggal, waktuLokal, config.timezone);
  const record: Absensi = {
    absenId,
    tanggal,
    bulan: tanggal.slice(0, 7),
    userId: targetUserId,
    nama: sanitizeText(target.nama, BLUEPRINT_LIMITS.NAMA_MAX),
    unit: sanitizeText(target.unit || 'Dewan Guru', BLUEPRINT_LIMITS.UNIT_MAX),
    jabatan: sanitizeText(target.jabatan || 'Pegawai', BLUEPRINT_LIMITS.JABATAN_MAX),
    jenis,
    waktuIso,
    waktuLokal,
    statusKehadiran,
    terlambatMenit,
    lat: Number(config.schoolLat),
    lng: Number(config.schoolLng),
    akurasiM: 1,
    jarakM: 0,
    statusLokasi: 'DALAM_AREA',
    fotoData: '',
    ttdData: '',
    catatan: sanitizeText(`${notePrefix} ${safeReason}`, BLUEPRINT_LIMITS.CATATAN_MAX),
    device: 'Koreksi Manual Admin',
    createdAt: serverTimestamp()
  };
  const localRecord: Absensi = { ...record, createdAt: new Date().toISOString() };

  try {
    await setDoc(doc(db, 'absensi', absenId), record);
    await writeAuditLog(
      actor,
      'KOREKSI_ABSENSI_MANUAL',
      `${localRecord.nama} (${jenis} ${tanggal} ${waktuLokal}) — ${safeReason}`
    );
    return await mirrorOrFailover(
      'Absensi',
      `${localRecord.nama} (Koreksi ${jenis} ${tanggal})`,
      absensiToRow(localRecord, 'FIRESTORE'),
      config,
      false
    );
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      return await mirrorOrFailover(
        'Absensi',
        `${localRecord.nama} (Koreksi ${jenis} ${tanggal})`,
        absensiToRow(localRecord, 'SHEETS_FAILOVER'),
        config,
        true
      );
    }
    handleFirestoreError(error, OperationType.CREATE, `absensi/${absenId}`);
  }
}

export async function reviewAttendanceRecord(
  actor: UserProfile,
  record: Absensi,
  reviewStatus: AttendanceReviewStatus,
  reviewNote: string,
  isDelegateActive = false
): Promise<{
  reviewStatus: AttendanceReviewStatus;
  reviewNote: string;
  reviewedBy: string;
  reviewedAt: string;
}> {
  if (!record.absenId || !BLUEPRINT_LIMITS.ID_PATTERN.test(record.absenId)) {
    throw new Error('ID catatan absensi tidak valid.');
  }
  if (record.absenId.startsWith('off_')) {
    throw new Error('Catatan absensi offline masih menunggu sinkronisasi ke database sebelum dapat ditinjau.');
  }
  const safeNote = sanitizeText(reviewNote, 240);
  const reviewedBy = formatApproverWithDelegation(sanitizeText(actor.nama, 120) || 'Admin', isDelegateActive);
  const reviewedAt = new Date().toISOString().slice(0, 40);
  try {
    await updateDoc(doc(db, 'absensi', record.absenId), {
      reviewStatus,
      reviewNote: safeNote,
      reviewedBy,
      reviewedAt
    });
    await writeAuditLog(
      actor,
      reviewStatus === 'TERVERIFIKASI' ? 'VERIFIKASI_ABSENSI' : 'TANDAI_ABSENSI',
      `${record.nama} (${record.jenis} ${record.tanggal} ${record.waktuLokal})${safeNote ? ` — ${safeNote}` : ''}`
    );
    return { reviewStatus, reviewNote: safeNote, reviewedBy, reviewedAt };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `absensi/${record.absenId}`);
  }
}

export async function bulkReviewAttendanceRecords(
  actor: UserProfile,
  records: Absensi[],
  reviewStatus: AttendanceReviewStatus,
  reviewNote: string,
  isDelegateActive = false
): Promise<{ updated: number; skippedOffline: number }> {
  const validRecords = records.filter(
    r => r.absenId && BLUEPRINT_LIMITS.ID_PATTERN.test(r.absenId) && !r.absenId.startsWith('off_')
  );
  const skippedOffline = records.length - validRecords.length;
  if (validRecords.length === 0) {
    return { updated: 0, skippedOffline };
  }
  const safeNote = sanitizeText(reviewNote, 240);
  const reviewedBy = formatApproverWithDelegation(sanitizeText(actor.nama, 120) || 'Admin', isDelegateActive);
  const reviewedAt = new Date().toISOString().slice(0, 40);
  const chunkSize = 200;
  let updated = 0;
  try {
    for (let i = 0; i < validRecords.length; i += chunkSize) {
      const slice = validRecords.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      for (const r of slice) {
        batch.update(doc(db, 'absensi', r.absenId), {
          reviewStatus,
          reviewNote: safeNote,
          reviewedBy,
          reviewedAt
        });
      }
      await batch.commit();
      updated += slice.length;
    }
    try {
      await writeAuditLog(
        actor,
        reviewStatus === 'TERVERIFIKASI' ? 'BULK_VERIFIKASI_ABSENSI' : 'BULK_TANDAI_ABSENSI',
        `${updated} catatan absensi ditinjau massal${safeNote ? ` — ${safeNote}` : ''}`
      );
    } catch (auditError) {
      console.warn('BULK_REVIEW audit log skipped:', auditError);
    }
    return { updated, skippedOffline };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'absensi/bulk-review');
  }
}

export async function deleteAbsensiRecord(
  actor: UserProfile,
  record: Absensi
): Promise<void> {
  if (!record.absenId || !BLUEPRINT_LIMITS.ID_PATTERN.test(record.absenId)) {
    throw new Error('ID catatan absensi tidak valid.');
  }
  try {
    await deleteDoc(doc(db, 'absensi', record.absenId));
    await writeAuditLog(
      actor,
      'HAPUS_LOG_ABSENSI',
      `${record.nama} (${record.jenis} ${record.tanggal} ${record.waktuLokal}) [${record.absenId}]`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `absensi/${record.absenId}`);
  }
}

/**
 * Deletes archived attendance records in bounded batches (<= 200 per batch)
 * after an administrator has exported an offline archive backup.
 */
export async function deleteArchivedAbsensiBatch(
  actor: UserProfile,
  absenIds: string[],
  cutoffDate: string
): Promise<{ deleted: number }> {
  const validIds = Array.from(
    new Set(absenIds.filter(id => Boolean(id) && BLUEPRINT_LIMITS.ID_PATTERN.test(id)))
  );
  if (validIds.length === 0) {
    return { deleted: 0 };
  }
  const chunkSize = 200;
  let deleted = 0;
  try {
    for (let i = 0; i < validIds.length; i += chunkSize) {
      const slice = validIds.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      for (const id of slice) {
        batch.delete(doc(db, 'absensi', id));
      }
      await batch.commit();
      deleted += slice.length;
    }
    try {
      await writeAuditLog(
        actor,
        'ARSIP_HAPUS_ABSENSI',
        `Hapus ${deleted} log absensi lama (< ${cutoffDate})`
      );
    } catch (auditError) {
      console.warn('ARSIP_HAPUS_ABSENSI audit log skipped:', auditError);
    }
    return { deleted };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'absensi/archive-batch');
  }
}

export async function createLeaveRequest(params: {
  profile: UserProfile;
  config?: SchoolConfig;
  jenis: RequestType;
  tanggalMulai: string;
  tanggalSelesai: string;
  alasan: string;
  fileName: string;
  fileData: string;
}): Promise<SaveOutcome> {
  const { profile, config, jenis, tanggalMulai, tanggalSelesai, alasan, fileName, fileData } = params;
  if (profile.status === 'NONAKTIF') {
    throw new Error('Akun Anda berstatus Nonaktif dan tidak dapat mengajukan izin/cuti.');
  }
  const trimmedReason = sanitizeText(alasan, BLUEPRINT_LIMITS.ALASAN_MAX);
  if (!BLUEPRINT_LIMITS.DATE_PATTERN.test(tanggalMulai) || !BLUEPRINT_LIMITS.DATE_PATTERN.test(tanggalSelesai)) {
    throw new Error('Format tanggal tidak valid.');
  }
  if (tanggalSelesai < tanggalMulai) {
    throw new Error('Tanggal selesai tidak boleh sebelum tanggal mulai.');
  }
  if (trimmedReason.length < BLUEPRINT_LIMITS.ALASAN_MIN) {
    throw new Error(`Alasan minimal ${BLUEPRINT_LIMITS.ALASAN_MIN} karakter.`);
  }

  const pengajuanId = generateSafeId('req');
  const reqBase: Pengajuan = {
    pengajuanId,
    userId: profile.uid,
    nama: sanitizeText(profile.nama, BLUEPRINT_LIMITS.NAMA_MAX),
    unit: sanitizeText(profile.unit || 'Dewan Guru', BLUEPRINT_LIMITS.UNIT_MAX),
    jenis,
    tanggalMulai,
    tanggalSelesai,
    bulan: tanggalMulai.slice(0, 7),
    alasan: trimmedReason,
    status: 'MENUNGGU' as RequestStatus,
    catatanAdmin: '',
    diprosesOleh: '',
    fileName: sanitizeText(fileName, BLUEPRINT_LIMITS.FILE_NAME_MAX),
    fileData: fileData.slice(0, BLUEPRINT_LIMITS.FILE_MAX)
  };
  try {
    await setDoc(doc(db, 'pengajuan', pengajuanId), {
      ...reqBase,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    await writeAuditLog(profile, `AJUKAN_${jenis}`, `${tanggalMulai} s.d. ${tanggalSelesai}`);
    return await mirrorOrFailover(
      'Pengajuan',
      `${reqBase.nama} (${jenis} ${tanggalMulai})`,
      pengajuanToRow(reqBase, 'FIRESTORE'),
      config,
      false
    );
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      return await mirrorOrFailover(
        'Pengajuan',
        `${reqBase.nama} (${jenis} ${tanggalMulai})`,
        pengajuanToRow(reqBase, 'SHEETS_FAILOVER'),
        config,
        true
      );
    }
    handleFirestoreError(error, OperationType.CREATE, `pengajuan/${pengajuanId}`);
  }
}

export async function processLeaveRequest(
  actor: UserProfile,
  pengajuanId: string,
  status: 'DISETUJUI' | 'DITOLAK',
  catatanAdmin: string,
  isDelegateActive = false
): Promise<void> {
  const safeApprover = formatApproverWithDelegation(
    sanitizeText(actor.nama, BLUEPRINT_LIMITS.NAMA_MAX),
    isDelegateActive
  );
  try {
    await updateDoc(doc(db, 'pengajuan', pengajuanId), {
      status,
      catatanAdmin: sanitizeText(catatanAdmin, BLUEPRINT_LIMITS.CATATAN_MAX),
      diprosesOleh: safeApprover,
      updatedAt: serverTimestamp()
    });
    await writeAuditLog(actor, 'PROSES_PENGAJUAN', `${pengajuanId} -> ${status}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `pengajuan/${pengajuanId}`);
  }
}

export async function bulkProcessLeaveRequests(
  actor: UserProfile,
  items: Pengajuan[],
  status: 'DISETUJUI' | 'DITOLAK',
  catatanAdmin: string,
  isDelegateActive = false
): Promise<{ succeeded: number; failed: number; errors: string[] }> {
  const safeNotes = sanitizeText(catatanAdmin, BLUEPRINT_LIMITS.CATATAN_MAX);
  const safeApprover = formatApproverWithDelegation(
    sanitizeText(actor.nama, BLUEPRINT_LIMITS.NAMA_MAX),
    isDelegateActive
  );
  let succeeded = 0;
  let failed = 0;
  const errors: string[] = [];

  const pendingItems = items.filter(item => item.status === 'MENUNGGU');
  const BATCH_SIZE = 200;

  for (let i = 0; i < pendingItems.length; i += BATCH_SIZE) {
    const chunk = pendingItems.slice(i, i + BATCH_SIZE);
    const batch = writeBatch(db);
    for (const item of chunk) {
      batch.update(doc(db, 'pengajuan', item.pengajuanId), {
        status,
        catatanAdmin: safeNotes,
        diprosesOleh: safeApprover,
        updatedAt: serverTimestamp()
      });
    }
    try {
      await batch.commit();
      succeeded += chunk.length;
    } catch {
      // Fallback per item if any record in the chunk fails validation/rules
      for (const item of chunk) {
        try {
          await updateDoc(doc(db, 'pengajuan', item.pengajuanId), {
            status,
            catatanAdmin: safeNotes,
            diprosesOleh: safeApprover,
            updatedAt: serverTimestamp()
          });
          succeeded++;
        } catch (error) {
          failed++;
          errors.push(`${item.nama}: ${error instanceof Error ? error.message : 'Gagal memproses'}`);
        }
      }
    }
  }

  if (succeeded > 0) {
    await writeAuditLog(
      actor,
      'PROSES_PENGAJUAN_MASSAL',
      `${succeeded} pengajuan -> ${status}${failed > 0 ? ` (${failed} gagal)` : ''}`
    );
  }
  return { succeeded, failed, errors };
}

export async function cancelPendingLeaveRequest(
  actor: UserProfile,
  pengajuanId: string,
  detail = ''
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'pengajuan', pengajuanId));
    await writeAuditLog(actor, 'BATAL_PENGAJUAN', `${pengajuanId}${detail ? ` — ${detail}` : ''}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `pengajuan/${pengajuanId}`);
  }
}

export async function createCorrectionRequest(params: {
  profile: UserProfile;
  tanggal: string;
  jenis: 'MASUK' | 'PULANG';
  waktuLokal: string;
  alasan: string;
  fileName: string;
  fileData: string;
}): Promise<KoreksiAbsen> {
  const { profile, tanggal, jenis, waktuLokal, alasan, fileName, fileData } = params;
  if (profile.status === 'NONAKTIF') {
    throw new Error('Akun Anda berstatus Nonaktif dan tidak dapat mengirim klaim koreksi absen.');
  }
  if (!BLUEPRINT_LIMITS.DATE_PATTERN.test(tanggal)) {
    throw new Error('Format tanggal tidak valid.');
  }
  if (!BLUEPRINT_LIMITS.TIME_PATTERN.test(waktuLokal)) {
    throw new Error('Format jam tidak valid (gunakan HH:mm).');
  }
  const trimmedReason = sanitizeText(alasan, BLUEPRINT_LIMITS.ALASAN_MAX);
  if (trimmedReason.length < BLUEPRINT_LIMITS.ALASAN_MIN) {
    throw new Error(`Alasan minimal ${BLUEPRINT_LIMITS.ALASAN_MIN} karakter.`);
  }

  const koreksiId = generateSafeId('kor');
  const docData: KoreksiAbsen = {
    koreksiId,
    userId: profile.uid,
    nama: sanitizeText(profile.nama, BLUEPRINT_LIMITS.NAMA_MAX),
    unit: sanitizeText(profile.unit || 'Dewan Guru', BLUEPRINT_LIMITS.UNIT_MAX),
    jabatan: sanitizeText(profile.jabatan || 'Pegawai', BLUEPRINT_LIMITS.JABATAN_MAX),
    tanggal,
    bulan: tanggal.slice(0, 7),
    jenis,
    waktuLokal,
    alasan: trimmedReason,
    status: 'MENUNGGU',
    catatanAdmin: '',
    diprosesOleh: '',
    fileName: sanitizeText(fileName, BLUEPRINT_LIMITS.FILE_NAME_MAX),
    fileData: fileData.slice(0, BLUEPRINT_LIMITS.FILE_MAX),
    absenId: ''
  };

  try {
    await setDoc(doc(db, 'koreksi_absen', koreksiId), {
      ...docData,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    await writeAuditLog(
      profile,
      `AJUKAN_KOREKSI_${jenis}`,
      `${tanggal} ${waktuLokal} — ${trimmedReason.slice(0, 80)}`
    );
    return {
      ...docData,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `koreksi_absen/${koreksiId}`);
  }
}

export async function cancelPendingCorrectionRequest(
  actor: UserProfile,
  koreksiId: string,
  detail = ''
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'koreksi_absen', koreksiId));
    await writeAuditLog(actor, 'BATAL_KOREKSI_ABSEN', `${koreksiId}${detail ? ` — ${detail}` : ''}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `koreksi_absen/${koreksiId}`);
  }
}

export async function processCorrectionRequest(params: {
  actor: UserProfile;
  item: KoreksiAbsen;
  status: 'DISETUJUI' | 'DITOLAK';
  catatanAdmin: string;
  config: SchoolConfig;
  existingAbsensi?: Absensi[];
  staffShifts?: StaffShiftOverride[];
  isDelegateActive?: boolean;
}): Promise<{ absenRecord: Absensi | null; savedTo?: SaveOutcome }> {
  const {
    actor,
    item,
    status,
    catatanAdmin,
    config,
    existingAbsensi = [],
    staffShifts,
    isDelegateActive = false
  } = params;
  const safeNotes = sanitizeText(catatanAdmin, BLUEPRINT_LIMITS.CATATAN_MAX);
  const safeApprover = formatApproverWithDelegation(
    sanitizeText(actor.nama, BLUEPRINT_LIMITS.NAMA_MAX),
    isDelegateActive
  );

  if (status === 'DITOLAK') {
    try {
      await updateDoc(doc(db, 'koreksi_absen', item.koreksiId), {
        status: 'DITOLAK',
        catatanAdmin: safeNotes,
        diprosesOleh: safeApprover,
        absenId: '',
        updatedAt: serverTimestamp()
      });
      await writeAuditLog(
        actor,
        'TOLAK_KOREKSI_ABSEN',
        `${item.nama} (${item.jenis} ${item.tanggal} ${item.waktuLokal})${safeNotes ? ` — ${safeNotes}` : ''}`
      );
      return { absenRecord: null };
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `koreksi_absen/${item.koreksiId}`);
    }
  }

  const alreadyExists = existingAbsensi.find(
    a => a.userId === item.userId && a.tanggal === item.tanggal && a.jenis === item.jenis
  );
  if (alreadyExists) {
    throw new Error(
      `Absen ${item.jenis} untuk ${item.nama} pada ${item.tanggal} sudah tercatat (${alreadyExists.waktuLokal} WIB). Tolak klaim ini atau hapus log ganda terlebih dahulu.`
    );
  }

  const evalRes = computeCorrectionAttendanceEval({
    tanggal: item.tanggal,
    jenis: item.jenis,
    waktuLokal: item.waktuLokal,
    config,
    staffShifts,
    userId: item.userId,
    nama: item.nama
  });

  const absenId = generateSafeId('abs');
  const waktuIso = localDateTimeToIso(item.tanggal, item.waktuLokal, config.timezone);
  const tagParts = ['[Koreksi Mandiri Disetujui]'];
  if (evalRes.pulangCepatMenit > 0) {
    tagParts.push(`[Pulang Cepat ${evalRes.pulangCepatMenit} mnt sebelum ${evalRes.jamPulangJadwal}]`);
  }
  const combinedNotes = sanitizeText(`${tagParts.join(' ')} ${item.alasan}`, BLUEPRINT_LIMITS.CATATAN_MAX);
  const fotoData =
    item.fileData && item.fileData.startsWith('data:image/') && item.fileData.length <= BLUEPRINT_LIMITS.FOTO_MAX
      ? item.fileData
      : '';

  const absRecord: Absensi = {
    absenId,
    tanggal: item.tanggal,
    bulan: item.bulan,
    userId: item.userId,
    nama: sanitizeText(item.nama, BLUEPRINT_LIMITS.NAMA_MAX),
    unit: sanitizeText(item.unit || 'Dewan Guru', BLUEPRINT_LIMITS.UNIT_MAX),
    jabatan: sanitizeText(item.jabatan || 'Pegawai', BLUEPRINT_LIMITS.JABATAN_MAX),
    jenis: item.jenis,
    waktuIso,
    waktuLokal: item.waktuLokal,
    statusKehadiran: evalRes.statusKehadiran,
    terlambatMenit: evalRes.terlambatMenit,
    lat: Number(config.schoolLat),
    lng: Number(config.schoolLng),
    akurasiM: 1,
    jarakM: 0,
    statusLokasi: 'DALAM_AREA',
    fotoData,
    ttdData: '',
    catatan: combinedNotes,
    device: 'Koreksi Mandiri Disetujui',
    createdAt: serverTimestamp()
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'absensi', absenId), absRecord);
    batch.update(doc(db, 'koreksi_absen', item.koreksiId), {
      status: 'DISETUJUI',
      catatanAdmin: safeNotes,
      diprosesOleh: safeApprover,
      absenId,
      updatedAt: serverTimestamp()
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `koreksi_absen/${item.koreksiId}`);
  }

  const localAbs: Absensi = { ...absRecord, createdAt: new Date().toISOString() };
  await writeAuditLog(
    actor,
    'SETUJUI_KOREKSI_ABSEN',
    `${item.nama} (${item.jenis} ${item.tanggal} ${item.waktuLokal}) -> Log ${absenId}`
  );
  const outcome = await mirrorOrFailover(
    'Absensi',
    `${localAbs.nama} (Koreksi ${item.jenis} ${item.tanggal})`,
    absensiToRow(localAbs, 'FIRESTORE'),
    config,
    false
  );
  return { absenRecord: localAbs, savedTo: outcome };
}

export async function bulkProcessCorrectionRequests(params: {
  actor: UserProfile;
  items: KoreksiAbsen[];
  status: 'DISETUJUI' | 'DITOLAK';
  catatanAdmin: string;
  config: SchoolConfig;
  existingAbsensi?: Absensi[];
  staffShifts?: StaffShiftOverride[];
  isDelegateActive?: boolean;
}): Promise<{ succeeded: number; failed: number; skippedConflict: number; errors: string[] }> {
  const {
    actor,
    items,
    status,
    catatanAdmin,
    config,
    existingAbsensi = [],
    staffShifts,
    isDelegateActive = false
  } = params;
  const safeNotes = sanitizeText(catatanAdmin, BLUEPRINT_LIMITS.CATATAN_MAX);
  const safeApprover = formatApproverWithDelegation(
    sanitizeText(actor.nama, BLUEPRINT_LIMITS.NAMA_MAX),
    isDelegateActive
  );
  let succeeded = 0;
  let failed = 0;
  let skippedConflict = 0;
  const errors: string[] = [];
  const runningAbsensi = [...existingAbsensi];

  for (const item of items) {
    if (item.status !== 'MENUNGGU') continue;
    try {
      if (status === 'DISETUJUI') {
        const conflict = runningAbsensi.find(
          a => a.userId === item.userId && a.tanggal === item.tanggal && a.jenis === item.jenis
        );
        if (conflict) {
          skippedConflict++;
          errors.push(`${item.nama} (${item.tanggal} ${item.jenis}): log absen sudah ada`);
          continue;
        }
        const res = await processCorrectionRequest({
          actor,
          item,
          status: 'DISETUJUI',
          catatanAdmin: safeNotes,
          config,
          existingAbsensi: runningAbsensi,
          staffShifts,
          isDelegateActive
        });
        if (res.absenRecord) runningAbsensi.push(res.absenRecord);
      } else {
        await updateDoc(doc(db, 'koreksi_absen', item.koreksiId), {
          status: 'DITOLAK',
          catatanAdmin: safeNotes,
          diprosesOleh: safeApprover,
          absenId: '',
          updatedAt: serverTimestamp()
        });
      }
      succeeded++;
    } catch (error) {
      failed++;
      errors.push(`${item.nama}: ${error instanceof Error ? error.message : 'Gagal memproses'}`);
    }
  }

  if (succeeded > 0) {
    await writeAuditLog(
      actor,
      'PROSES_KOREKSI_MASSAL',
      `${succeeded} koreksi -> ${status}${skippedConflict > 0 ? ` (${skippedConflict} bentrok dilewati)` : ''}`
    );
  }
  return { succeeded, failed, skippedConflict, errors };
}

export async function savePegawai(
  actor: UserProfile,
  input: Omit<Pegawai, 'pegawaiId' | 'createdAt' | 'updatedAt'> & { pegawaiId?: string },
  config?: SchoolConfig
): Promise<SaveOutcome> {
  const nama = sanitizeText(input.nama, BLUEPRINT_LIMITS.NAMA_MAX);
  const nipNik = sanitizeText(input.nipNik, BLUEPRINT_LIMITS.NIP_MAX);
  if (nama.length < 2 || nipNik.length < 3) {
    throw new Error('Nama (min 2 karakter) dan NIP/NIK (min 3 karakter) wajib diisi.');
  }

  const isEdit = Boolean(input.pegawaiId);
  const pegawaiId = input.pegawaiId || generateSafeId('peg');
  const pegBase: Pegawai = {
    pegawaiId,
    userId: sanitizeText(input.userId, 128),
    nama,
    nipNik,
    jabatan: sanitizeText(input.jabatan, BLUEPRINT_LIMITS.JABATAN_MAX),
    unit: sanitizeText(input.unit || 'Dewan Guru', BLUEPRINT_LIMITS.UNIT_MAX),
    email: normalizeEmailKey(sanitizeText(input.email, BLUEPRINT_LIMITS.EMAIL_MAX)),
    telepon: sanitizeText(input.telepon, BLUEPRINT_LIMITS.TELEPON_MAX),
    status: input.status
  };

  try {
    if (isEdit) {
      await updateDoc(doc(db, 'pegawai', pegawaiId), {
        userId: pegBase.userId,
        nama: pegBase.nama,
        nipNik: pegBase.nipNik,
        jabatan: pegBase.jabatan,
        unit: pegBase.unit,
        email: pegBase.email,
        telepon: pegBase.telepon,
        status: pegBase.status,
        updatedAt: serverTimestamp()
      });
      await writeAuditLog(actor, 'EDIT_PEGAWAI', nama);
    } else {
      await setDoc(doc(db, 'pegawai', pegawaiId), {
        ...pegBase,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      await writeAuditLog(actor, 'TAMBAH_PEGAWAI', nama);
    }
    return await mirrorOrFailover(
      'Pegawai',
      `${nama} (${nipNik})`,
      pegawaiToRow(pegBase, 'FIRESTORE'),
      config,
      false
    );
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      return await mirrorOrFailover(
        'Pegawai',
        `${nama} (${nipNik})`,
        pegawaiToRow(pegBase, 'SHEETS_FAILOVER'),
        config,
        true
      );
    }
    handleFirestoreError(
      error,
      isEdit ? OperationType.UPDATE : OperationType.CREATE,
      `pegawai/${pegawaiId}`
    );
  }
}

export async function togglePegawaiStatus(
  actor: UserProfile,
  target: Pegawai,
  nextStatus: 'AKTIF' | 'NONAKTIF',
  config?: SchoolConfig
): Promise<SaveOutcome> {
  const updatedBase: Pegawai = { ...target, status: nextStatus };
  try {
    await updateDoc(doc(db, 'pegawai', target.pegawaiId), {
      status: nextStatus,
      updatedAt: serverTimestamp()
    });
    await writeAuditLog(
      actor,
      'UBAH_STATUS_PEGAWAI',
      `${target.nama} (${target.nipNik}) -> ${nextStatus}`
    );
    return await mirrorOrFailover(
      'Pegawai',
      `${target.nama} (${nextStatus})`,
      pegawaiToRow(updatedBase, 'FIRESTORE'),
      config,
      false
    );
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      return await mirrorOrFailover(
        'Pegawai',
        `${target.nama} (${nextStatus})`,
        pegawaiToRow(updatedBase, 'SHEETS_FAILOVER'),
        config,
        true
      );
    }
    handleFirestoreError(error, OperationType.UPDATE, `pegawai/${target.pegawaiId}`);
  }
}

export interface BulkImportPegawaiSummary {
  created: number;
  updated: number;
  failover: number;
  failed: number;
  errors: string[];
}

export async function bulkImportPegawai(
  actor: UserProfile,
  items: Array<{
    existingPegawaiId?: string;
    existingUserId?: string;
    nama: string;
    nipNik: string;
    jabatan: string;
    unit: string;
    email: string;
    telepon: string;
    status: 'AKTIF' | 'NONAKTIF';
  }>,
  config?: SchoolConfig
): Promise<BulkImportPegawaiSummary> {
  let created = 0;
  let updated = 0;
  let failover = 0;
  let failed = 0;
  const errors: string[] = [];

  const prepared: Array<{ isEdit: boolean; pegBase: Pegawai }> = [];

  for (const item of items) {
    const nama = sanitizeText(item.nama, BLUEPRINT_LIMITS.NAMA_MAX);
    const nipNik = sanitizeText(item.nipNik, BLUEPRINT_LIMITS.NIP_MAX);
    if (nama.length < 2 || nipNik.length < 3) {
      failed++;
      errors.push(`Baris dilewati: nama/NIP tidak valid (${nama || '-'})`);
      continue;
    }

    const isEdit = Boolean(item.existingPegawaiId);
    const pegawaiId = item.existingPegawaiId || generateSafeId('peg');
    prepared.push({
      isEdit,
      pegBase: {
        pegawaiId,
        userId: isEdit ? sanitizeText(item.existingUserId || '', 128) : '',
        nama,
        nipNik,
        jabatan: sanitizeText(item.jabatan, BLUEPRINT_LIMITS.JABATAN_MAX),
        unit: sanitizeText(item.unit || 'Dewan Guru', BLUEPRINT_LIMITS.UNIT_MAX),
        email: normalizeEmailKey(sanitizeText(item.email, BLUEPRINT_LIMITS.EMAIL_MAX)),
        telepon: sanitizeText(item.telepon, BLUEPRINT_LIMITS.TELEPON_MAX),
        status: item.status
      }
    });
  }

  const BATCH_SIZE = 200;
  for (let i = 0; i < prepared.length; i += BATCH_SIZE) {
    const chunk = prepared.slice(i, i + BATCH_SIZE);
    const batch = writeBatch(db);
    for (const { isEdit, pegBase } of chunk) {
      const ref = doc(db, 'pegawai', pegBase.pegawaiId);
      if (isEdit) {
        batch.update(ref, {
          nama: pegBase.nama,
          nipNik: pegBase.nipNik,
          jabatan: pegBase.jabatan,
          unit: pegBase.unit,
          email: pegBase.email,
          telepon: pegBase.telepon,
          status: pegBase.status,
          updatedAt: serverTimestamp()
        });
      } else {
        batch.set(ref, {
          ...pegBase,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
      }
    }

    try {
      await batch.commit();
      for (const { isEdit, pegBase } of chunk) {
        if (isEdit) updated++;
        else created++;
      }
      for (const { pegBase } of chunk) {
        await mirrorOrFailover(
          'Pegawai',
          `${pegBase.nama} (${pegBase.nipNik})`,
          pegawaiToRow(pegBase, 'FIRESTORE'),
          config,
          false
        );
      }
    } catch (batchErr) {
      if (isFirestoreQuotaError(batchErr)) {
        for (const { pegBase } of chunk) {
          await mirrorOrFailover(
            'Pegawai',
            `${pegBase.nama} (${pegBase.nipNik})`,
            pegawaiToRow(pegBase, 'SHEETS_FAILOVER'),
            config,
            true
          );
          failover++;
        }
      } else {
        for (const { isEdit, pegBase } of chunk) {
          try {
            if (isEdit) {
              await updateDoc(doc(db, 'pegawai', pegBase.pegawaiId), {
                nama: pegBase.nama,
                nipNik: pegBase.nipNik,
                jabatan: pegBase.jabatan,
                unit: pegBase.unit,
                email: pegBase.email,
                telepon: pegBase.telepon,
                status: pegBase.status,
                updatedAt: serverTimestamp()
              });
              updated++;
            } else {
              await setDoc(doc(db, 'pegawai', pegBase.pegawaiId), {
                ...pegBase,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp()
              });
              created++;
            }
            await mirrorOrFailover(
              'Pegawai',
              `${pegBase.nama} (${pegBase.nipNik})`,
              pegawaiToRow(pegBase, 'FIRESTORE'),
              config,
              false
            );
          } catch (error) {
            if (isFirestoreQuotaError(error)) {
              await mirrorOrFailover(
                'Pegawai',
                `${pegBase.nama} (${pegBase.nipNik})`,
                pegawaiToRow(pegBase, 'SHEETS_FAILOVER'),
                config,
                true
              );
              failover++;
            } else {
              failed++;
              errors.push(`${pegBase.nama}: ${error instanceof Error ? error.message : 'Gagal menyimpan'}`);
            }
          }
        }
      }
    }
  }

  await writeAuditLog(
    actor,
    'IMPOR_PEGAWAI_MASSAL',
    `Baru: ${created}, Diperbarui: ${updated}, Failover: ${failover}, Gagal: ${failed}`
  );

  return { created, updated, failover, failed, errors };
}

export async function updateUserRole(
  actor: UserProfile,
  targetUid: string,
  role: UserRole
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      role,
      updatedAt: serverTimestamp()
    });
    await writeAuditLog(actor, 'UBAH_ROLE', `${targetUid} -> ${role}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetUid}`);
  }
}

export async function updateUserAccountStatus(
  actor: UserProfile,
  targetUid: string,
  targetNama: string,
  status: 'AKTIF' | 'NONAKTIF'
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      status,
      updatedAt: serverTimestamp()
    });
    await writeAuditLog(actor, 'UBAH_STATUS_AKUN', `${targetNama} (${targetUid}) -> ${status}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetUid}`);
  }
}

export async function addHariLibur(
  actor: UserProfile,
  tanggal: string,
  keterangan: string,
  config?: SchoolConfig
): Promise<SaveOutcome> {
  if (!BLUEPRINT_LIMITS.DATE_PATTERN.test(tanggal)) {
    throw new Error('Tanggal libur tidak valid.');
  }
  const ket = sanitizeText(keterangan, BLUEPRINT_LIMITS.KETERANGAN_MAX);
  if (ket.length < 2) {
    throw new Error('Keterangan libur wajib diisi.');
  }
  const liburId = `libur_${tanggal.replace(/-/g, '_')}`;
  const liburBase: HariLibur = { liburId, tanggal, keterangan: ket };
  const liburRef = doc(db, 'libur', liburId);
  let isUpdate = false;
  try {
    const existingSnap = await getDoc(liburRef);
    isUpdate = existingSnap.exists();
    if (isUpdate) {
      await updateDoc(liburRef, {
        tanggal,
        keterangan: ket
      });
      await writeAuditLog(actor, 'UBAH_LIBUR', `${tanggal} - ${ket}`);
    } else {
      await setDoc(liburRef, {
        ...liburBase,
        createdAt: serverTimestamp()
      });
      await writeAuditLog(actor, 'TAMBAH_LIBUR', `${tanggal} - ${ket}`);
    }
    return await mirrorOrFailover(
      'Libur',
      `${tanggal} - ${ket}`,
      liburToRow(liburBase, 'FIRESTORE'),
      config,
      false
    );
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      return await mirrorOrFailover(
        'Libur',
        `${tanggal} - ${ket}`,
        liburToRow(liburBase, 'SHEETS_FAILOVER'),
        config,
        true
      );
    }
    handleFirestoreError(error, isUpdate ? OperationType.UPDATE : OperationType.CREATE, `libur/${liburId}`);
  }
}

export async function bulkAddHariLibur(
  actor: UserProfile,
  items: Array<{ tanggal: string; keterangan: string }>,
  yearLabel: number,
  config?: SchoolConfig,
  existingLibur?: HariLibur[]
): Promise<{ added: number; failover: number; failed: number }> {
  let added = 0;
  let failover = 0;
  let failed = 0;

  const validItems: HariLibur[] = [];
  for (const item of items) {
    if (!BLUEPRINT_LIMITS.DATE_PATTERN.test(item.tanggal)) {
      failed++;
      continue;
    }
    const ket = sanitizeText(item.keterangan, BLUEPRINT_LIMITS.KETERANGAN_MAX);
    if (ket.length < 2) {
      failed++;
      continue;
    }
    const liburId = `libur_${item.tanggal.replace(/-/g, '_')}`;
    validItems.push({ liburId, tanggal: item.tanggal, keterangan: ket });
  }

  if (validItems.length > 0) {
    const existingIds = new Set<string>();
    if (existingLibur) {
      for (const h of existingLibur) {
        if (h.liburId) existingIds.add(h.liburId);
        else if (h.tanggal) existingIds.add(`libur_${h.tanggal.replace(/-/g, '_')}`);
      }
    } else {
      try {
        const snap = await getDocs(collection(db, 'libur'));
        snap.docs.forEach(d => existingIds.add(d.id));
      } catch {
        // Ignore prefetch error and rely on fallback if needed
      }
    }

    const BATCH_SIZE = 200;
    for (let i = 0; i < validItems.length; i += BATCH_SIZE) {
      const chunk = validItems.slice(i, i + BATCH_SIZE);
      const batch = writeBatch(db);
      for (const liburBase of chunk) {
        const liburRef = doc(db, 'libur', liburBase.liburId);
        if (existingIds.has(liburBase.liburId)) {
          batch.update(liburRef, {
            tanggal: liburBase.tanggal,
            keterangan: liburBase.keterangan
          });
        } else {
          batch.set(liburRef, {
            ...liburBase,
            createdAt: serverTimestamp()
          });
        }
      }

      try {
        await batch.commit();
        added += chunk.length;
        for (const liburBase of chunk) {
          await mirrorOrFailover(
            'Libur',
            `${liburBase.tanggal} - ${liburBase.keterangan}`,
            liburToRow(liburBase, 'FIRESTORE'),
            config,
            false
          );
        }
      } catch (batchErr) {
        if (isFirestoreQuotaError(batchErr)) {
          for (const liburBase of chunk) {
            await mirrorOrFailover(
              'Libur',
              `${liburBase.tanggal} - ${liburBase.keterangan}`,
              liburToRow(liburBase, 'SHEETS_FAILOVER'),
              config,
              true
            );
            failover++;
          }
        } else {
          for (const liburBase of chunk) {
            const liburRef = doc(db, 'libur', liburBase.liburId);
            try {
              const existingSnap = await getDoc(liburRef);
              if (existingSnap.exists()) {
                await updateDoc(liburRef, {
                  tanggal: liburBase.tanggal,
                  keterangan: liburBase.keterangan
                });
              } else {
                await setDoc(liburRef, {
                  ...liburBase,
                  createdAt: serverTimestamp()
                });
              }
              added++;
              await mirrorOrFailover(
                'Libur',
                `${liburBase.tanggal} - ${liburBase.keterangan}`,
                liburToRow(liburBase, 'FIRESTORE'),
                config,
                false
              );
            } catch (error) {
              if (isFirestoreQuotaError(error)) {
                await mirrorOrFailover(
                  'Libur',
                  `${liburBase.tanggal} - ${liburBase.keterangan}`,
                  liburToRow(liburBase, 'SHEETS_FAILOVER'),
                  config,
                  true
                );
                failover++;
              } else {
                failed++;
              }
            }
          }
        }
      }
    }
  }

  await writeAuditLog(
    actor,
    'IMPOR_PRESET_LIBUR',
    `Preset ${yearLabel}: ditambah ${added}, failover ${failover}, gagal ${failed}`
  );
  return { added, failover, failed };
}

export async function removeHariLibur(actor: UserProfile, liburId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'libur', liburId));
    await writeAuditLog(actor, 'HAPUS_LIBUR', liburId);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `libur/${liburId}`);
  }
}

export async function addPengumuman(
  actor: UserProfile,
  judul: string,
  isi: string,
  config?: SchoolConfig,
  options?: { pinned?: boolean; prioritas?: AnnouncementPriority }
): Promise<SaveOutcome> {
  const j = sanitizeText(judul, BLUEPRINT_LIMITS.JUDUL_MAX);
  const body = sanitizeText(isi, BLUEPRINT_LIMITS.ISI_MAX);
  if (j.length < 2 || body.length < 2) {
    throw new Error('Judul dan isi pengumuman wajib diisi.');
  }
  const pengumumanId = generateSafeId('ann');
  const today = getLocalDateAndTime(new Date(), config?.timezone).tanggal;
  const pinned = Boolean(options?.pinned);
  const prioritas: AnnouncementPriority = options?.prioritas || 'BIASA';
  const annBase: Pengumuman = {
    pengumumanId,
    judul: j,
    isi: body,
    tanggal: today,
    pembuat: sanitizeText(actor.nama, BLUEPRINT_LIMITS.NAMA_MAX),
    createdBy: actor.uid,
    pinned,
    prioritas,
    readBy: []
  };
  try {
    await setDoc(doc(db, 'pengumuman', pengumumanId), {
      ...annBase,
      createdAt: serverTimestamp()
    });
    await writeAuditLog(
      actor,
      'BUAT_PENGUMUMAN',
      `${j}${pinned ? ' [Disematkan]' : ''} [${prioritas}]`
    );
    return await mirrorOrFailover(
      'Pengumuman',
      j,
      pengumumanToRow(annBase, 'FIRESTORE'),
      config,
      false
    );
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      return await mirrorOrFailover(
        'Pengumuman',
        j,
        pengumumanToRow(annBase, 'SHEETS_FAILOVER'),
        config,
        true
      );
    }
    handleFirestoreError(error, OperationType.CREATE, `pengumuman/${pengumumanId}`);
  }
}

export async function updatePengumuman(
  actor: UserProfile,
  pengumumanId: string,
  judul: string,
  isi: string,
  tanggal: string,
  options?: { pinned?: boolean; prioritas?: AnnouncementPriority }
): Promise<void> {
  const j = sanitizeText(judul, BLUEPRINT_LIMITS.JUDUL_MAX);
  const body = sanitizeText(isi, BLUEPRINT_LIMITS.ISI_MAX);
  if (j.length < 2 || body.length < 2) {
    throw new Error('Judul dan isi pengumuman minimal 2 karakter.');
  }
  if (!BLUEPRINT_LIMITS.DATE_PATTERN.test(tanggal)) {
    throw new Error('Format tanggal pengumuman tidak valid.');
  }
  const payload: Record<string, unknown> = {
    judul: j,
    isi: body,
    tanggal
  };
  if (typeof options?.pinned === 'boolean') {
    payload.pinned = options.pinned;
  }
  if (options?.prioritas) {
    payload.prioritas = options.prioritas;
  }
  try {
    await updateDoc(doc(db, 'pengumuman', pengumumanId), payload);
    await writeAuditLog(actor, 'EDIT_PENGUMUMAN', `${j} (${tanggal})`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `pengumuman/${pengumumanId}`);
  }
}

export async function togglePengumumanPin(
  actor: UserProfile,
  item: Pick<Pengumuman, 'pengumumanId' | 'judul'>,
  pinned: boolean
): Promise<void> {
  try {
    await updateDoc(doc(db, 'pengumuman', item.pengumumanId), { pinned });
    await writeAuditLog(
      actor,
      pinned ? 'SEMATKAN_PENGUMUMAN' : 'LEPAS_SEMATAN_PENGUMUMAN',
      item.judul
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `pengumuman/${item.pengumumanId}`);
  }
}

export async function markPengumumanAsRead(
  profile: UserProfile,
  pengumumanId: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'pengumuman', pengumumanId), {
      readBy: arrayUnion(profile.uid)
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `pengumuman/${pengumumanId}`);
  }
}

export async function deletePengumuman(
  actor: UserProfile,
  pengumumanId: string,
  judul: string
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'pengumuman', pengumumanId));
    await writeAuditLog(actor, 'HAPUS_PENGUMUMAN', judul);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `pengumuman/${pengumumanId}`);
  }
}
