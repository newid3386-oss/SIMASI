import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDisciplineCoachingWhatsAppMessage,
  buildLatePatternAlerts
} from './attendance';
import { RekapRow } from '../types';

function makeRekap(overrides: Partial<RekapRow> = {}): RekapRow {
  return {
    pegawaiId: 'p1',
    nama: 'Guru Uji',
    nipNik: '19900101',
    jabatan: 'Guru',
    unit: 'Kelas',
    totalHadir: 18,
    tepatWaktu: 18,
    terlambat: 0,
    totalTerlambatMenit: 0,
    totalIzin: 0,
    totalAlpa: 0,
    hariKerja: 20,
    persentase: 90,
    ...overrides
  };
}

describe('monthly discipline trend alerts', () => {
  it('flags critical and warning staff and sorts critical first', () => {
    const rows = [
      makeRekap({ pegawaiId: 'ok', nama: 'Aman', terlambat: 1, totalTerlambatMenit: 10, totalAlpa: 0 }),
      makeRekap({ pegawaiId: 'warn', nama: 'Budi', terlambat: 3, totalTerlambatMenit: 35, totalAlpa: 0 }),
      makeRekap({ pegawaiId: 'crit', nama: 'Citra', terlambat: 5, totalTerlambatMenit: 75, totalAlpa: 2 })
    ];
    const alerts = buildLatePatternAlerts(rows);
    assert.equal(alerts.length, 2);
    assert.equal(alerts[0].nama, 'Citra');
    assert.equal(alerts[0].severity, 'KRITIS');
    assert.equal(alerts[1].nama, 'Budi');
    assert.equal(alerts[1].severity, 'WASPADA');
    assert.ok(alerts[0].reasons.length >= 2);

    const msg = buildDisciplineCoachingWhatsAppMessage('SD Negeri Tangerang 6', '2026-12', alerts[0]);
    assert.ok(msg.includes('Citra'));
    assert.ok(msg.includes('SD Negeri Tangerang 6'));
    assert.ok(msg.includes('2026-12'));
  });
});
