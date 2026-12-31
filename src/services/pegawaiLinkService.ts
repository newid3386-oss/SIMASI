import { collection, doc, getDocs, limit, query, serverTimestamp, updateDoc, where } from 'firebase/firestore';
import { User } from 'firebase/auth';
import { db } from '../firebase';
import { Pegawai, UserPrivateInfo, UserProfile } from '../types';
import { normalizeEmailKey, selectUnlinkedPegawaiMatch } from '../utils/attendance';
import { writeAuditLog } from './firestoreService';

export { selectUnlinkedPegawaiMatch };

const LINK_CHECKED_UIDS = new Set<string>();
const LINK_FLAG_KEY_PREFIX = 'smart_absensi_peg_linked_';

export interface AutoLinkResult {
  linked: boolean;
  pegawaiNama?: string;
  pegawaiId?: string;
}

export async function tryAutoLinkPegawaiByEmail(
  firebaseUser: User,
  profile: UserProfile,
  _privateInfo: UserPrivateInfo | null
): Promise<AutoLinkResult> {
  const uid = firebaseUser.uid;
  const rawEmail = normalizeEmailKey(firebaseUser.email || '');
  if (!firebaseUser.emailVerified || !rawEmail) {
    return { linked: false };
  }

  if (LINK_CHECKED_UIDS.has(uid)) {
    return { linked: false };
  }
  const flagKey = `${LINK_FLAG_KEY_PREFIX}${uid}`;
  try {
    if (localStorage.getItem(flagKey) === '1') {
      LINK_CHECKED_UIDS.add(uid);
      return { linked: false };
    }
  } catch {
    // ignore storage read error
  }

  const markChecked = () => {
    LINK_CHECKED_UIDS.add(uid);
    try {
      localStorage.setItem(flagKey, '1');
    } catch {
      // ignore storage write error
    }
  };

  try {
    // 1. Check if this user is already linked to a pegawai record
    const existingSnap = await getDocs(
      query(collection(db, 'pegawai'), where('userId', '==', uid), limit(1))
    );
    if (!existingSnap.empty) {
      markChecked();
      return { linked: false };
    }

    // 2. Query unlinked pegawai records matching the exact verified Auth token email
    const candidateSnap = await getDocs(
      query(
        collection(db, 'pegawai'),
        where('email', '==', rawEmail),
        where('userId', '==', ''),
        limit(1)
      )
    );
    if (candidateSnap.empty) {
      markChecked();
      return { linked: false };
    }

    const candidate = candidateSnap.docs[0].data() as Pegawai;
    if (candidate.userId || normalizeEmailKey(candidate.email) !== rawEmail) {
      return { linked: false };
    }

    await updateDoc(doc(db, 'pegawai', candidate.pegawaiId), {
      userId: uid,
      updatedAt: serverTimestamp()
    });
    markChecked();
    await writeAuditLog(
      profile,
      'AUTO_LINK_PEGAWAI',
      `Akun ${rawEmail} tertaut otomatis ke ${candidate.nama} (${candidate.pegawaiId})`
    );
    return {
      linked: true,
      pegawaiNama: candidate.nama,
      pegawaiId: candidate.pegawaiId
    };
  } catch (err) {
    // Never block login if auto-link cannot run (e.g., offline or quota)
    console.warn('Auto-link pegawai skipped:', err);
    return { linked: false };
  }
}
