import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AVAILABLE_HOLIDAY_PRESET_YEARS,
  getMissingPresetHolidays,
  INDONESIAN_HOLIDAY_PRESETS
} from './holidays';

test('getMissingPresetHolidays excludes existing dates and keeps preset list valid', () => {
  assert.ok(AVAILABLE_HOLIDAY_PRESET_YEARS.includes(2026));
  assert.ok(AVAILABLE_HOLIDAY_PRESET_YEARS.includes(2027));

  const all2026 = INDONESIAN_HOLIDAY_PRESETS[2026];
  assert.ok(all2026.length >= 15);
  for (const h of all2026) {
    assert.match(h.tanggal, /^2026-\d{2}-\d{2}$/);
    assert.ok(h.keterangan.length >= 2);
  }

  const missing = getMissingPresetHolidays(2026, [
    { tanggal: '2026-01-01' },
    { tanggal: '2026-08-17' }
  ]);
  assert.equal(missing.length, all2026.length - 2);
  assert.ok(!missing.some(h => h.tanggal === '2026-01-01'));
  assert.ok(!missing.some(h => h.tanggal === '2026-08-17'));
});
