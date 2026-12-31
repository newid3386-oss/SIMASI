import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildArchiveExportPayload,
  computeArchiveSummary,
  computeCutoffDate,
  estimateDataUrlBytes,
  pickCompressedDataUrl
} from './mediaArchive';
import { Absensi } from '../types';

function makeAbsensi(absenId: string, tanggal: string, fotoLen = 400): Absensi {
  return {
    absenId,
    tanggal,
    bulan: tanggal.slice(0, 7),
    userId: 'u1',
    nama: 'Budi',
    unit: 'Guru',
    jabatan: 'Guru Kelas',
    jenis: 'MASUK',
    waktuIso: `${tanggal}T00:00:00.000Z`,
    waktuLokal: '07:00',
    statusKehadiran: 'TEPAT_WAKTU',
    terlambatMenit: 0,
    lat: -6.17,
    lng: 106.63,
    akurasiM: 10,
    jarakM: 12,
    statusLokasi: 'DALAM_AREA',
    fotoData: `data:image/jpeg;base64,${'A'.repeat(fotoLen)}`,
    ttdData: `data:image/png;base64,${'B'.repeat(200)}`,
    catatan: '',
    device: 'test'
  };
}

describe('mediaArchive utils', () => {
  it('estimates base64 data URL bytes accurately', () => {
    assert.equal(estimateDataUrlBytes(''), 0);
    assert.equal(estimateDataUrlBytes('data:image/jpeg;base64,AAAA'), 3);
    assert.equal(estimateDataUrlBytes('data:image/jpeg;base64,AA=='), 1);
  });

  it('picks first quality within maxBytes or falls back to smallest', () => {
    const picked = pickCompressedDataUrl(
      q => `data:image/jpeg;base64,${'A'.repeat(Math.round(q * 1000))}`,
      400,
      [0.68, 0.58, 0.48, 0.4]
    );
    assert.ok(estimateDataUrlBytes(picked) <= 400);

    const smallest = pickCompressedDataUrl(
      q => `data:image/jpeg;base64,${'A'.repeat(Math.round(q * 1000))}`,
      50,
      [0.68, 0.4]
    );
    assert.equal(estimateDataUrlBytes(smallest), estimateDataUrlBytes(`data:image/jpeg;base64,${'A'.repeat(400)}`));
  });

  it('computes archive cutoff, summary, and export payload correctly', () => {
    const ref = new Date('2026-12-30T00:00:00.000Z');
    const cutoff = computeCutoffDate(180, ref);
    assert.equal(cutoff, '2026-07-03');

    const rows = [
      makeAbsensi('old1', '2026-01-10', 800),
      makeAbsensi('old2', '2026-05-01', 400),
      makeAbsensi('new1', '2026-11-20', 400)
    ];
    const summary = computeArchiveSummary(rows, 180, ref);
    assert.equal(summary.totalLoaded, 3);
    assert.equal(summary.oldRecordCount, 2);
    assert.deepEqual(summary.oldRecordIds, ['old1', 'old2']);
    assert.ok(summary.estimatedOldMediaBytes > 0);
    assert.ok(summary.estimatedTotalMediaBytes > summary.estimatedOldMediaBytes);

    const payload = buildArchiveExportPayload(rows, 'SD Negeri Tangerang 6', cutoff, 180);
    assert.equal(payload.recordCount, 2);
    assert.equal(payload.schoolName, 'SD Negeri Tangerang 6');
  });
});
