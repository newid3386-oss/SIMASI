export interface HolidayPresetItem {
  tanggal: string;
  keterangan: string;
}

export const INDONESIAN_HOLIDAY_PRESETS: Record<number, HolidayPresetItem[]> = {
  2026: [
    { tanggal: '2026-01-01', keterangan: 'Tahun Baru 2026 Masehi' },
    { tanggal: '2026-01-16', keterangan: 'Isra Mikraj Nabi Muhammad SAW (Perkiraan)' },
    { tanggal: '2026-02-17', keterangan: 'Tahun Baru Imlek 2577 Kongzili' },
    { tanggal: '2026-03-19', keterangan: 'Hari Suci Nyepi Tahun Baru Saka 1948' },
    { tanggal: '2026-03-20', keterangan: 'Idul Fitri 1447 H (Perkiraan)' },
    { tanggal: '2026-03-21', keterangan: 'Idul Fitri 1447 H (Hari ke-2 / Perkiraan)' },
    { tanggal: '2026-04-03', keterangan: 'Wafat Yesus Kristus' },
    { tanggal: '2026-04-05', keterangan: 'Hari Kebangkitan Yesus Kristus (Paskah)' },
    { tanggal: '2026-05-01', keterangan: 'Hari Buruh Internasional' },
    { tanggal: '2026-05-14', keterangan: 'Kenaikan Yesus Kristus' },
    { tanggal: '2026-05-27', keterangan: 'Idul Adha 1447 H (Perkiraan)' },
    { tanggal: '2026-05-31', keterangan: 'Hari Raya Waisak 2570 BE' },
    { tanggal: '2026-06-01', keterangan: 'Hari Lahir Pancasila' },
    { tanggal: '2026-06-16', keterangan: 'Tahun Baru Islam 1448 H (Perkiraan)' },
    { tanggal: '2026-08-17', keterangan: 'Hari Kemerdekaan Republik Indonesia' },
    { tanggal: '2026-08-25', keterangan: 'Maulid Nabi Muhammad SAW (Perkiraan)' },
    { tanggal: '2026-12-25', keterangan: 'Hari Raya Natal' }
  ],
  2027: [
    { tanggal: '2027-01-01', keterangan: 'Tahun Baru 2027 Masehi' },
    { tanggal: '2027-01-05', keterangan: 'Isra Mikraj Nabi Muhammad SAW (Perkiraan)' },
    { tanggal: '2027-02-06', keterangan: 'Tahun Baru Imlek 2578 Kongzili' },
    { tanggal: '2027-03-08', keterangan: 'Hari Suci Nyepi Tahun Baru Saka 1949' },
    { tanggal: '2027-03-10', keterangan: 'Idul Fitri 1448 H (Perkiraan)' },
    { tanggal: '2027-03-11', keterangan: 'Idul Fitri 1448 H (Hari ke-2 / Perkiraan)' },
    { tanggal: '2027-03-26', keterangan: 'Wafat Yesus Kristus' },
    { tanggal: '2027-03-28', keterangan: 'Hari Kebangkitan Yesus Kristus (Paskah)' },
    { tanggal: '2027-05-01', keterangan: 'Hari Buruh Internasional' },
    { tanggal: '2027-05-06', keterangan: 'Kenaikan Yesus Kristus' },
    { tanggal: '2027-05-16', keterangan: 'Idul Adha 1448 H (Perkiraan)' },
    { tanggal: '2027-05-20', keterangan: 'Hari Raya Waisak 2571 BE' },
    { tanggal: '2027-06-01', keterangan: 'Hari Lahir Pancasila' },
    { tanggal: '2027-06-06', keterangan: 'Tahun Baru Islam 1449 H (Perkiraan)' },
    { tanggal: '2027-08-15', keterangan: 'Maulid Nabi Muhammad SAW (Perkiraan)' },
    { tanggal: '2027-08-17', keterangan: 'Hari Kemerdekaan Republik Indonesia' },
    { tanggal: '2027-12-25', keterangan: 'Hari Raya Natal' }
  ]
};

export const AVAILABLE_HOLIDAY_PRESET_YEARS = Object.keys(INDONESIAN_HOLIDAY_PRESETS)
  .map(Number)
  .sort((a, b) => a - b);

export function getMissingPresetHolidays(
  year: number,
  existingHolidays: Array<{ tanggal: string }>
): HolidayPresetItem[] {
  const preset = INDONESIAN_HOLIDAY_PRESETS[year] || [];
  const existingDates = new Set(existingHolidays.map(h => h.tanggal));
  return preset.filter(item => !existingDates.has(item.tanggal));
}
