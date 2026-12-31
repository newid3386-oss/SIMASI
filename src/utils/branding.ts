import { BLUEPRINT_LIMITS, DEFAULT_SCHOOL_BRANDING, SchoolBranding } from '../types';

const BRANDING_CACHE_KEY = 'smart_absensi_school_branding_v1';
const SAVED_SIGNATURE_PREFIX = 'smart_absensi_saved_signature_v1:';

export function isValidBrandingImageDataUrl(value?: string): boolean {
  if (!value || typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > BLUEPRINT_LIMITS.BRANDING_IMAGE_MAX) return false;
  return /^data:image\/(png|jpeg|jpg|webp);base64,[a-zA-Z0-9+/=]+$/i.test(trimmed);
}

export function detectPdfImageFormat(dataUrl: string): 'PNG' | 'JPEG' | 'WEBP' {
  const lower = dataUrl.toLowerCase();
  if (lower.startsWith('data:image/png')) return 'PNG';
  if (lower.startsWith('data:image/webp')) return 'WEBP';
  return 'JPEG';
}

export function sanitizeSchoolBranding(
  raw?: Partial<SchoolBranding> | null
): SchoolBranding {
  const logo =
    raw?.schoolLogoData && isValidBrandingImageDataUrl(raw.schoolLogoData)
      ? raw.schoolLogoData.trim()
      : '';
  const stamp =
    raw?.schoolStampData && isValidBrandingImageDataUrl(raw.schoolStampData)
      ? raw.schoolStampData.trim()
      : '';
  return {
    schoolLogoData: logo,
    schoolStampData: stamp,
    updatedBy:
      typeof raw?.updatedBy === 'string' && raw.updatedBy.trim()
        ? raw.updatedBy.trim().slice(0, 128)
        : 'system',
    updatedAt: raw?.updatedAt
  };
}

export function validateBrandingPayload(
  data: Pick<SchoolBranding, 'schoolLogoData' | 'schoolStampData' | 'updatedBy'>
): string[] {
  const issues: string[] = [];
  if (typeof data.schoolLogoData !== 'string') {
    issues.push('schoolLogoData');
  } else if (data.schoolLogoData.length > 0 && !isValidBrandingImageDataUrl(data.schoolLogoData)) {
    issues.push('schoolLogoData_format_or_size');
  }
  if (typeof data.schoolStampData !== 'string') {
    issues.push('schoolStampData');
  } else if (data.schoolStampData.length > 0 && !isValidBrandingImageDataUrl(data.schoolStampData)) {
    issues.push('schoolStampData_format_or_size');
  }
  if (typeof data.updatedBy !== 'string' || data.updatedBy.trim().length === 0 || data.updatedBy.length > 128) {
    issues.push('updatedBy');
  }
  return issues;
}

export function getCachedSchoolBranding(): SchoolBranding {
  try {
    const raw = localStorage.getItem(BRANDING_CACHE_KEY);
    if (!raw) return DEFAULT_SCHOOL_BRANDING;
    const parsed = JSON.parse(raw) as Partial<SchoolBranding>;
    return sanitizeSchoolBranding(parsed);
  } catch {
    return DEFAULT_SCHOOL_BRANDING;
  }
}

export function setCachedSchoolBranding(branding: SchoolBranding): void {
  try {
    const clean = sanitizeSchoolBranding(branding);
    localStorage.setItem(
      BRANDING_CACHE_KEY,
      JSON.stringify({
        schoolLogoData: clean.schoolLogoData,
        schoolStampData: clean.schoolStampData,
        updatedBy: clean.updatedBy
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function getSavedSignatureDataUrl(uid: string): string {
  if (!uid) return '';
  try {
    const value = localStorage.getItem(`${SAVED_SIGNATURE_PREFIX}${uid}`) || '';
    return value.startsWith('data:image/png;base64,') && value.length <= BLUEPRINT_LIMITS.TTD_MAX
      ? value
      : '';
  } catch {
    return '';
  }
}

export function setSavedSignatureDataUrl(uid: string, dataUrl: string): void {
  if (!uid) return;
  try {
    if (!dataUrl) {
      localStorage.removeItem(`${SAVED_SIGNATURE_PREFIX}${uid}`);
      return;
    }
    if (dataUrl.startsWith('data:image/png;base64,') && dataUrl.length <= BLUEPRINT_LIMITS.TTD_MAX) {
      localStorage.setItem(`${SAVED_SIGNATURE_PREFIX}${uid}`, dataUrl);
    }
  } catch {
    // Ignore storage errors
  }
}

/**
 * Resizes and compresses an uploaded school logo or stamp image so it fits
 * safely within the Firestore document limit (<= 100 KB) while preserving
 * transparency for PNG/WebP stamps and logos.
 */
export function compressBrandingImageFile(
  file: File,
  kind: 'logo' | 'stamp'
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('File harus berupa gambar (PNG, JPG, atau WebP).'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format gambar tidak dapat dimuat.'));
      img.onload = () => {
        const targetMaxDim = kind === 'logo' ? 220 : 280;
        const maxLen = BLUEPRINT_LIMITS.BRANDING_IMAGE_MAX - 1000;
        const srcW = Math.max(1, img.naturalWidth || 200);
        const srcH = Math.max(1, img.naturalHeight || 200);

        const tryEncode = (maxDim: number, mime: 'image/png' | 'image/jpeg', quality?: number): string => {
          const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
          const w = Math.max(48, Math.round(srcW * scale));
          const h = Math.max(48, Math.round(srcH * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) return '';
          if (mime === 'image/jpeg') {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, w, h);
          }
          ctx.drawImage(img, 0, 0, w, h);
          return canvas.toDataURL(mime, quality);
        };

        // First try PNG to preserve transparent background for official stamps and logos
        for (const dim of [targetMaxDim, 180, 140, 110]) {
          const png = tryEncode(dim, 'image/png');
          if (png && png.length <= maxLen) {
            resolve(png);
            return;
          }
        }

        // Fall back to JPEG if PNG exceeds size limit
        for (const dim of [targetMaxDim, 180, 140]) {
          for (const q of [0.82, 0.7, 0.56]) {
            const jpg = tryEncode(dim, 'image/jpeg', q);
            if (jpg && jpg.length <= maxLen) {
              resolve(jpg);
              return;
            }
          }
        }

        reject(
          new Error(
            'Ukuran gambar masih terlalu besar setelah dikompresi. Gunakan gambar lebih sederhana atau beresolusi lebih kecil.'
          )
        );
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}
