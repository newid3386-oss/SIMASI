import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  Absensi,
  AuditLog,
  Pegawai,
  Pengajuan,
  RekapRow,
  SchoolBranding,
  SchoolConfig,
  TodayMonitoringRow,
  TodayMonitoringSummary
} from '../types';
import {
  buildRekapUnitSummary,
  computeDisciplineScore,
  EmployeeDisciplineRow,
  formatAuditTimestamp,
  formatWorkDuration,
  getDisciplinePredicate
} from './attendance';
import { detectPdfImageFormat, isValidBrandingImageDataUrl } from './branding';

export { formatAuditTimestamp };

function drawPdfLogo(doc: jsPDF, branding: SchoolBranding | undefined, x: number, y: number, size: number): void {
  const data = branding?.schoolLogoData;
  if (!data || !isValidBrandingImageDataUrl(data)) return;
  try {
    doc.addImage(data, detectPdfImageFormat(data), x, y, size, size, undefined, 'FAST');
  } catch {
    // Ignore invalid logo rendering
  }
}

function drawPdfStamp(
  doc: jsPDF,
  branding: SchoolBranding | undefined,
  x: number,
  y: number,
  width = 24,
  height = 20
): void {
  const data = branding?.schoolStampData;
  if (!data || !isValidBrandingImageDataUrl(data)) return;
  try {
    doc.addImage(data, detectPdfImageFormat(data), x, y, width, height, undefined, 'FAST');
  } catch {
    // Ignore invalid stamp rendering
  }
}

export function buildExcelWorkbookBytes(
  rekap: RekapRow[],
  absensi: Absensi[],
  month: string,
  schoolName: string,
  options?: { months?: string[]; periodLabel?: string }
): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  const displayPeriod = options?.periodLabel || month;
  const monthFilterSet =
    options?.months && options.months.length > 0 ? new Set(options.months) : null;

  const summaryRows = [
    [`REKAPITULASI KEHADIRAN PEGAWAI - ${schoolName.toUpperCase()}`],
    [`Periode: ${displayPeriod}`],
    [],
    [
      'No',
      'Nama Pegawai',
      'NIP / NIK',
      'Jabatan',
      'Unit Kerja',
      'Hari Kerja',
      'Total Hadir',
      'Tepat Waktu',
      'Terlambat',
      'Menit Terlambat',
      'Izin / Sakit / Cuti',
      'Alpa',
      'Persentase Kehadiran',
      'Total Jam Kerja',
      'Rata-Rata / Hari',
      'Pulang Cepat (Kali)',
      'Menit Pulang Cepat',
      'Skor Disiplin',
      'Predikat Disiplin'
    ],
    ...rekap.map((item, idx) => {
      const score =
        item.skorDisiplin ??
        computeDisciplineScore({
          persentase: item.persentase,
          tepatWaktu: item.tepatWaktu,
          totalHadir: item.totalHadir,
          terlambat: item.terlambat,
          totalTerlambatMenit: item.totalTerlambatMenit,
          totalAlpa: item.totalAlpa,
          pulangCepatCount: item.pulangCepatCount,
          totalIzin: item.totalIzin
        });
      const predikat = item.predikatDisiplin ?? getDisciplinePredicate(score);
      return [
        idx + 1,
        item.nama,
        item.nipNik,
        item.jabatan,
        item.unit,
        item.hariKerja,
        item.totalHadir,
        item.tepatWaktu,
        item.terlambat,
        item.totalTerlambatMenit,
        item.totalIzin,
        item.totalAlpa,
        `${item.persentase}%`,
        formatWorkDuration(item.totalKerjaMenit),
        formatWorkDuration(item.rataRataKerjaMenit),
        item.pulangCepatCount ?? 0,
        item.totalPulangCepatMenit ?? 0,
        score,
        predikat
      ];
    })
  ];

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary['!cols'] = [
    { wch: 5 },
    { wch: 28 },
    { wch: 22 },
    { wch: 20 },
    { wch: 16 },
    { wch: 11 },
    { wch: 12 },
    { wch: 13 },
    { wch: 11 },
    { wch: 15 },
    { wch: 17 },
    { wch: 8 },
    { wch: 18 },
    { wch: 15 },
    { wch: 16 },
    { wch: 17 },
    { wch: 18 },
    { wch: 13 },
    { wch: 18 }
  ];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Rekap Bulanan');

  const monthLogs = absensi
    .filter(a => (monthFilterSet ? monthFilterSet.has(a.bulan) : a.bulan === month))
    .sort((a, b) => (a.tanggal + a.waktuLokal).localeCompare(b.tanggal + b.waktuLokal));

  const logRows = [
    [
      'Tanggal',
      'Waktu',
      'Nama Pegawai',
      'Unit',
      'Jenis',
      'Status Kehadiran',
      'Terlambat (Menit)',
      'Jarak GPS (m)',
      'Status Lokasi',
      'Catatan'
    ],
    ...monthLogs.map(log => [
      log.tanggal,
      log.waktuLokal,
      log.nama,
      log.unit,
      log.jenis,
      log.statusKehadiran,
      log.terlambatMenit,
      log.jarakM,
      log.statusLokasi,
      log.catatan
    ])
  ];
  const wsLogs = XLSX.utils.aoa_to_sheet(logRows);
  wsLogs['!cols'] = [
    { wch: 12 },
    { wch: 9 },
    { wch: 26 },
    { wch: 15 },
    { wch: 10 },
    { wch: 16 },
    { wch: 16 },
    { wch: 13 },
    { wch: 14 },
    { wch: 28 }
  ];
  XLSX.utils.book_append_sheet(wb, wsLogs, 'Log Harian');

  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

export function downloadMonthlyExcel(
  rekap: RekapRow[],
  absensi: Absensi[],
  month: string,
  schoolName: string,
  options?: { months?: string[]; periodLabel?: string; fileCode?: string }
): void {
  const bytes = buildExcelWorkbookBytes(rekap, absensi, month, schoolName, options);
  const blob = new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `rekap_absensi_${options?.fileCode || month}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function downloadMonthlyPdf(
  rekap: RekapRow[],
  month: string,
  config: SchoolConfig,
  printedBy: string,
  kepsekName = 'Kepala Sekolah',
  branding?: SchoolBranding,
  options?: { periodLabel?: string; fileCode?: string }
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const displayPeriod = options?.periodLabel || month;

  // Official Header
  doc.setFillColor(6, 78, 59);
  doc.rect(0, 0, pageWidth, 6, 'F');
  drawPdfLogo(doc, branding, 16, 10, 19);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(6, 78, 59);
  doc.text('PEMERINTAH KOTA TANGERANG - DINAS PENDIDIKAN', pageWidth / 2, 16, {
    align: 'center'
  });

  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  doc.text(config.schoolName.toUpperCase(), pageWidth / 2, 23, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(formatPdfKopAddressLine(config), pageWidth / 2, 29, { align: 'center' });

  doc.setDrawColor(6, 78, 59);
  doc.setLineWidth(0.7);
  doc.line(14, 33, pageWidth - 14, 33);
  doc.setLineWidth(0.25);
  doc.line(14, 34.2, pageWidth - 14, 34.2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(`LAPORAN REKAPITULASI KEHADIRAN PEGAWAI — PERIODE ${displayPeriod.toUpperCase()}`, pageWidth / 2, 42, {
    align: 'center'
  });

  const totalHadir = rekap.reduce((s, r) => s + r.totalHadir, 0);
  const totalTepat = rekap.reduce((s, r) => s + r.tepatWaktu, 0);
  const totalTelat = rekap.reduce((s, r) => s + r.terlambat, 0);
  const totalIzin = rekap.reduce((s, r) => s + r.totalIzin, 0);
  const avgPct =
    rekap.length > 0
      ? Math.round(rekap.reduce((s, r) => s + r.persentase, 0) / rekap.length)
      : 0;
  const avgScore =
    rekap.length > 0
      ? Math.round(
          rekap.reduce(
            (s, r) =>
              s +
              (r.skorDisiplin ??
                computeDisciplineScore({
                  persentase: r.persentase,
                  tepatWaktu: r.tepatWaktu,
                  totalHadir: r.totalHadir,
                  terlambat: r.terlambat,
                  totalTerlambatMenit: r.totalTerlambatMenit,
                  totalAlpa: r.totalAlpa,
                  pulangCepatCount: r.pulangCepatCount,
                  totalIzin: r.totalIzin
                })),
            0
          ) / rekap.length
        )
      : 0;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `Jam Masuk: ${config.jamMasuk} (${config.timezone})  |  Ringkasan: ${totalHadir} hadir (${totalTepat} tepat, ${totalTelat} telat), ${totalIzin} izin/cuti  |  Rata-rata Hadir ${avgPct}% • Skor Disiplin ${avgScore}/100`,
    pageWidth / 2,
    48,
    { align: 'center' }
  );

  autoTable(doc, {
    startY: 53,
    head: [
      [
        'No',
        'Nama Pegawai',
        'NIP / NIK',
        'Jabatan',
        'Unit',
        'Hadir',
        'Tepat',
        'Telat',
        'Mnt Telat',
        'Izin/Cuti',
        'Alpa',
        'Jam Kerja',
        'Pulang Cepat',
        'Hadir %',
        'Skor Disiplin'
      ]
    ],
    body:
      rekap.length > 0
        ? rekap.map((row, idx) => {
            const score =
              row.skorDisiplin ??
              computeDisciplineScore({
                persentase: row.persentase,
                tepatWaktu: row.tepatWaktu,
                totalHadir: row.totalHadir,
                terlambat: row.terlambat,
                totalTerlambatMenit: row.totalTerlambatMenit,
                totalAlpa: row.totalAlpa,
                pulangCepatCount: row.pulangCepatCount,
                totalIzin: row.totalIzin
              });
            const predikat = row.predikatDisiplin ?? getDisciplinePredicate(score);
            return [
              idx + 1,
              row.nama,
              row.nipNik,
              row.jabatan,
              row.unit,
              `${row.totalHadir}/${row.hariKerja}`,
              row.tepatWaktu,
              row.terlambat,
              row.totalTerlambatMenit > 0 ? `${row.totalTerlambatMenit}m` : '0',
              row.totalIzin,
              row.totalAlpa,
              formatWorkDuration(row.totalKerjaMenit),
              (row.pulangCepatCount || 0) > 0
                ? `${row.pulangCepatCount}x (${row.totalPulangCepatMenit || 0}m)`
                : '0',
              `${row.persentase}%`,
              `${score} (${predikat})`
            ];
          })
        : [['-', 'Belum ada data pegawai aktif untuk periode ini', '', '', '', '', '', '', '', '', '', '', '', '', '']],
    styles: {
      fontSize: 7.5,
      cellPadding: 2.2,
      textColor: [30, 41, 59],
      lineColor: [203, 213, 225],
      lineWidth: 0.15
    },
    headStyles: {
      fillColor: [6, 78, 59],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center'
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 8 },
      5: { halign: 'center' },
      6: { halign: 'center' },
      7: { halign: 'center' },
      8: { halign: 'center' },
      9: { halign: 'center' },
      10: { halign: 'center' },
      11: { halign: 'center' },
      12: { halign: 'center' },
      13: { halign: 'center', fontStyle: 'bold' },
      14: { halign: 'center', fontStyle: 'bold' }
    },
    alternateRowStyles: {
      fillColor: [240, 253, 244]
    },
    margin: { left: 12, right: 12 }
  });

  const unitSummary = buildRekapUnitSummary(rekap);
  let cursorY =
    ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 120) + 8;

  if (unitSummary.length > 0) {
    if (cursorY > 152) {
      doc.addPage();
      cursorY = 18;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(6, 78, 59);
    doc.text('RINGKASAN KEPATUHAN PER UNIT KERJA', 14, cursorY);

    autoTable(doc, {
      startY: cursorY + 3,
      head: [
        [
          'Unit Kerja',
          'Jumlah Pegawai',
          'Total Hadir',
          'Tepat Waktu',
          'Terlambat',
          'Menit Telat',
          'Izin/Cuti',
          'Alpa',
          'Total Jam Kerja',
          'Rata-Rata Kehadiran'
        ]
      ],
      body: unitSummary.map(u => [
        u.unit,
        u.jumlahPegawai,
        u.totalHadir,
        u.totalHadir - u.totalTerlambat,
        u.totalTerlambat,
        u.totalTerlambatMenit > 0 ? `${u.totalTerlambatMenit}m` : '0',
        u.totalIzin,
        u.totalAlpa,
        formatWorkDuration(u.totalKerjaMenit),
        `${u.rataKehadiranPct}%`
      ]),
      styles: {
        fontSize: 8,
        cellPadding: 2.3,
        textColor: [30, 41, 59],
        lineColor: [203, 213, 225],
        lineWidth: 0.15
      },
      headStyles: {
        fillColor: [15, 118, 110],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        halign: 'center'
      },
      columnStyles: {
        1: { halign: 'center' },
        2: { halign: 'center' },
        3: { halign: 'center' },
        4: { halign: 'center' },
        5: { halign: 'center' },
        6: { halign: 'center' },
        7: { halign: 'center' },
        8: { halign: 'center' },
        9: { halign: 'center', fontStyle: 'bold' }
      },
      margin: { left: 14, right: 14 }
    });

    cursorY =
      ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || cursorY) + 10;
  }

  let sigY = cursorY + 2;
  if (sigY > 165) {
    doc.addPage();
    sigY = 24;
  }
  const todayFormatted = new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  }).format(new Date());

  drawPdfStamp(doc, branding, 36, sigY + 2, 26, 22);
  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);
  doc.text('Mengetahui,', 40, sigY);
  doc.setFont('helvetica', 'bold');
  doc.text(`Kepala ${config.schoolName}`, 40, sigY + 5);
  doc.text(kepsekName, 40, sigY + 24);
  const kepsekNipLine = formatKepsekNipLine(config);
  if (kepsekNipLine) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(kepsekNipLine, 40, sigY + 28.5);
  }

  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.text(formatPdfCityDateLine(config, todayFormatted), pageWidth - 95, sigY);
  doc.setFont('helvetica', 'bold');
  doc.text('Operator / Admin Absensi', pageWidth - 95, sigY + 5);
  doc.text(printedBy, pageWidth - 95, sigY + 24);

  doc.save(`rekap_absensi_${options?.fileCode || month}.pdf`);
}

export function downloadJsonBackup(data: Record<string, unknown>): void {
  const dateTag = new Date().toISOString().split('T')[0];
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `smart_absensi_backup_${dateTag}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

const PERSONAL_STATUS_LABEL: Record<string, string> = {
  TEPAT_WAKTU: 'Tepat Waktu',
  TERLAMBAT: 'Terlambat',
  IZIN: 'Izin / Sakit / Cuti',
  LIBUR: 'Hari Libur',
  OFF: 'Akhir Pekan / Libur Rutin',
  ALPA: 'Tidak Hadir',
  BELUM: '-'
};

export function buildPersonalExcelBytes(
  calendar: import('../types').PersonalCalendarMonth,
  profile: import('../types').UserProfile,
  privateInfo: import('../types').UserPrivateInfo | null,
  schoolName: string
): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  const s = calendar.summary;
  const summarySheet = XLSX.utils.aoa_to_sheet([
    [`REKAP KEHADIRAN PRIBADI - ${schoolName.toUpperCase()}`],
    [`Periode`, calendar.month],
    [`Nama`, profile.nama],
    [`NIP / NIK`, privateInfo?.nipNik || '-'],
    [`Jabatan`, profile.jabatan || '-'],
    [`Unit Kerja`, profile.unit || '-'],
    [`No. Telepon`, privateInfo?.telepon || '-'],
    [],
    ['Metrik', 'Nilai'],
    ['Hari Kerja Efektif', s.workingDays],
    ['Total Hadir', s.hadir],
    ['Tepat Waktu', s.tepatWaktu],
    ['Terlambat', s.terlambat],
    ['Total Menit Terlambat', s.totalTerlambatMenit],
    ['Izin / Sakit / Cuti', s.izin],
    ['Hari Libur', s.libur],
    ['Tidak Hadir (Alpa)', s.alpa],
    ['Total Jam Kerja Efektif', formatWorkDuration(s.totalKerjaMenit)],
    ['Rata-Rata Jam Kerja / Hari', formatWorkDuration(s.rataRataKerjaMenit)],
    ['Persentase Kehadiran', `${s.persentase}%`]
  ]);
  summarySheet['!cols'] = [{ wch: 26 }, { wch: 32 }];
  XLSX.utils.book_append_sheet(wb, summarySheet, 'Ringkasan Pribadi');

  const detailSheet = XLSX.utils.aoa_to_sheet([
    ['Tanggal', 'Status', 'Jam Masuk', 'Jam Pulang', 'Durasi Kerja', 'Terlambat (Menit)', 'Keterangan'],
    ...calendar.days.map(d => [
      d.tanggal,
      PERSONAL_STATUS_LABEL[d.status] || d.status,
      d.masuk?.waktuLokal || '-',
      d.pulang?.waktuLokal || '-',
      formatWorkDuration(d.workMinutes),
      d.masuk?.terlambatMenit || 0,
      d.holidayLabel || (d.leave ? `${d.leave.jenis}: ${d.leave.alasan}` : d.masuk?.catatan || '')
    ])
  ]);
  detailSheet['!cols'] = [
    { wch: 13 },
    { wch: 24 },
    { wch: 12 },
    { wch: 12 },
    { wch: 14 },
    { wch: 18 },
    { wch: 36 }
  ];
  XLSX.utils.book_append_sheet(wb, detailSheet, 'Rincian Harian');

  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

export function downloadPersonalExcel(
  calendar: import('../types').PersonalCalendarMonth,
  profile: import('../types').UserProfile,
  privateInfo: import('../types').UserPrivateInfo | null,
  schoolName: string
): void {
  const bytes = buildPersonalExcelBytes(calendar, profile, privateInfo, schoolName);
  const blob = new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  const safeName = profile.nama.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 24) || 'pegawai';
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `rekap_pribadi_${safeName}_${calendar.month}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function downloadPersonalPdf(
  calendar: import('../types').PersonalCalendarMonth,
  profile: { nama: string; jabatan?: string; unit?: string },
  privateInfo: { nipNik?: string } | null,
  config: SchoolConfig,
  options?: { printedBy?: string; kepsekName?: string; branding?: SchoolBranding }
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  doc.setFillColor(6, 78, 59);
  doc.rect(0, 0, pageWidth, 6, 'F');
  drawPdfLogo(doc, options?.branding, 14, 9.5, 17);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(6, 78, 59);
  doc.text('PEMERINTAH KOTA TANGERANG - DINAS PENDIDIKAN', pageWidth / 2, 15, { align: 'center' });

  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  doc.text(config.schoolName.toUpperCase(), pageWidth / 2, 22, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(formatPdfKopAddressLine(config), pageWidth / 2, 27.5, { align: 'center' });

  doc.setDrawColor(6, 78, 59);
  doc.setLineWidth(0.7);
  doc.line(14, 31, pageWidth - 14, 31);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(`LAPORAN KEHADIRAN PEGAWAI — ${calendar.month}`, pageWidth / 2, 39, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(`Nama: ${profile.nama}`, 14, 47);
  doc.text(`NIP / NIK: ${privateInfo?.nipNik || '-'}`, 14, 52.5);
  doc.text(`Jabatan / Unit: ${profile.jabatan || '-'} (${profile.unit || '-'})`, 14, 58);

  const s = calendar.summary;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(6, 78, 59);
  doc.text(
    `Hadir: ${s.hadir}/${s.workingDays} (${s.persentase}%) | Tepat: ${s.tepatWaktu} | Telat: ${s.terlambat} (${s.totalTerlambatMenit}m) | Izin: ${s.izin} | Total Kerja: ${formatWorkDuration(s.totalKerjaMenit)}`,
    14,
    65
  );

  autoTable(doc, {
    startY: 70,
    head: [['Tanggal', 'Status', 'Masuk', 'Pulang', 'Durasi', 'Telat', 'Keterangan']],
    body: calendar.days.map(d => [
      d.tanggal,
      PERSONAL_STATUS_LABEL[d.status] || d.status,
      d.masuk?.waktuLokal || '-',
      d.pulang?.waktuLokal || '-',
      formatWorkDuration(d.workMinutes),
      d.masuk?.terlambatMenit ? `${d.masuk.terlambatMenit} mnt` : '-',
      d.holidayLabel || (d.leave ? `${d.leave.jenis}: ${d.leave.alasan}` : d.masuk?.catatan || '')
    ]),
    styles: {
      fontSize: 7.3,
      cellPadding: 1.9,
      textColor: [30, 41, 59],
      lineColor: [203, 213, 225],
      lineWidth: 0.12
    },
    headStyles: {
      fillColor: [6, 78, 59],
      textColor: [255, 255, 255],
      fontStyle: 'bold'
    },
    alternateRowStyles: {
      fillColor: [240, 253, 244]
    },
    margin: { left: 14, right: 14 }
  });

  if (options?.printedBy || options?.kepsekName) {
    const finalY =
      ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 225) + 10;
    const pageHeight = doc.internal.pageSize.getHeight();
    const sigY = finalY > pageHeight - 40 ? 25 : finalY;
    if (finalY > pageHeight - 40) {
      doc.addPage();
    }
    const todayFormatted = new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    }).format(new Date());

    drawPdfStamp(doc, options?.branding, 15, sigY + 1.5, 24, 20);
    doc.setFontSize(9);
    doc.setTextColor(30, 41, 59);
    doc.setFont('helvetica', 'normal');
    doc.text('Mengetahui,', 18, sigY);
    doc.setFont('helvetica', 'bold');
    doc.text(`Kepala ${config.schoolName}`, 18, sigY + 4.5);
    doc.text(options.kepsekName || 'Kepala Sekolah', 18, sigY + 21);
    const nipLine = formatKepsekNipLine(config);
    if (nipLine) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.text(nipLine, 18, sigY + 25.5);
    }

    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.text(formatPdfCityDateLine(config, todayFormatted), pageWidth - 76, sigY);
    doc.setFont('helvetica', 'bold');
    doc.text('Dicetak Oleh', pageWidth - 76, sigY + 4.5);
    doc.text(options.printedBy || profile.nama, pageWidth - 76, sigY + 21);
  }

  const safeName = profile.nama.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 24) || 'pegawai';
  doc.save(`rekap_pegawai_${safeName}_${calendar.month}.pdf`);
}

const MONITORING_STATUS_LABEL: Record<TodayMonitoringRow['status'], string> = {
  BELUM_ABSEN: 'Belum Absen',
  TERLAMBAT: 'Terlambat',
  IZIN: 'Izin / Cuti / Sakit',
  HADIR_TEPAT: 'Hadir Tepat Waktu'
};

export function buildMonitoringExcelBytes(
  rows: TodayMonitoringRow[],
  summary: TodayMonitoringSummary,
  tanggal: string,
  schoolName: string
): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  const sheetRows = [
    [`MONITORING KEHADIRAN HARIAN - ${schoolName.toUpperCase()}`],
    [`Tanggal: ${tanggal}`],
    [
      `Ringkasan: Total ${summary.total} | Belum Absen ${summary.belumAbsen} | Terlambat ${summary.terlambat} | Izin/Cuti ${summary.izin} | Hadir Tepat Waktu ${summary.hadirTepat}`
    ],
    [],
    [
      'No',
      'Nama Pegawai',
      'NIP / NIK',
      'Jabatan',
      'Unit Kerja',
      'No. Telepon',
      'Status Hari Ini',
      'Jam Masuk',
      'Jam Pulang',
      'Terlambat (Menit)',
      'Jarak GPS (m)',
      'Keterangan'
    ],
    ...rows.map((row, idx) => [
      idx + 1,
      row.nama,
      row.nipNik,
      row.jabatan,
      row.unit,
      row.telepon || '-',
      MONITORING_STATUS_LABEL[row.status] || row.status,
      row.masukWaktu || '-',
      row.pulangWaktu || '-',
      row.terlambatMenit || 0,
      typeof row.jarakM === 'number' ? row.jarakM : '-',
      row.leaveJenis
        ? `${row.leaveJenis}${row.leaveAlasan ? `: ${row.leaveAlasan}` : ''}`
        : ''
    ])
  ];

  const ws = XLSX.utils.aoa_to_sheet(sheetRows);
  ws['!cols'] = [
    { wch: 5 },
    { wch: 28 },
    { wch: 22 },
    { wch: 20 },
    { wch: 16 },
    { wch: 16 },
    { wch: 19 },
    { wch: 11 },
    { wch: 11 },
    { wch: 16 },
    { wch: 13 },
    { wch: 28 }
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Monitoring Harian');
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

export function downloadMonitoringExcel(
  rows: TodayMonitoringRow[],
  summary: TodayMonitoringSummary,
  tanggal: string,
  schoolName: string
): void {
  const bytes = buildMonitoringExcelBytes(rows, summary, tanggal, schoolName);
  const blob = new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `monitoring_harian_${tanggal}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function downloadMonitoringPdf(
  rows: TodayMonitoringRow[],
  summary: TodayMonitoringSummary,
  tanggal: string,
  dayLabel: string,
  config: SchoolConfig,
  printedBy: string,
  kepsekName = 'Kepala Sekolah',
  branding?: SchoolBranding
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  doc.setFillColor(6, 78, 59);
  doc.rect(0, 0, pageWidth, 6, 'F');
  drawPdfLogo(doc, branding, 16, 9.5, 18);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(6, 78, 59);
  doc.text('PEMERINTAH KOTA TANGERANG - DINAS PENDIDIKAN', pageWidth / 2, 15, { align: 'center' });

  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  doc.text(config.schoolName.toUpperCase(), pageWidth / 2, 22, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(formatPdfKopAddressLine(config), pageWidth / 2, 27.5, { align: 'center' });

  doc.setDrawColor(6, 78, 59);
  doc.setLineWidth(0.7);
  doc.line(14, 31, pageWidth - 14, 31);
  doc.setLineWidth(0.25);
  doc.line(14, 32.2, pageWidth - 14, 32.2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(
    `LAPORAN MONITORING KEHADIRAN HARIAN — ${dayLabel.toUpperCase()}, ${tanggal}`,
    pageWidth / 2,
    40,
    { align: 'center' }
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `Total Aktif: ${summary.total}  |  Belum Absen: ${summary.belumAbsen}  |  Terlambat: ${summary.terlambat}  |  Izin/Cuti/Sakit: ${summary.izin}  |  Hadir Tepat Waktu: ${summary.hadirTepat}`,
    pageWidth / 2,
    46,
    { align: 'center' }
  );

  autoTable(doc, {
    startY: 51,
    head: [
      [
        'No',
        'Nama Pegawai',
        'NIP / NIK',
        'Jabatan',
        'Unit',
        'Status',
        'Masuk',
        'Pulang',
        'Telat',
        'Keterangan'
      ]
    ],
    body:
      rows.length > 0
        ? rows.map((row, idx) => [
            idx + 1,
            row.nama,
            row.nipNik,
            row.jabatan,
            row.unit,
            MONITORING_STATUS_LABEL[row.status] || row.status,
            row.masukWaktu || '-',
            row.pulangWaktu || '-',
            row.terlambatMenit > 0 ? `${row.terlambatMenit} mnt` : '-',
            row.leaveJenis
              ? `${row.leaveJenis}${row.leaveAlasan ? `: ${row.leaveAlasan}` : ''}`
              : ''
          ])
        : [['-', 'Tidak ada data pegawai sesuai filter', '', '', '', '', '', '', '', '']],
    styles: {
      fontSize: 8.5,
      cellPadding: 2.8,
      textColor: [30, 41, 59],
      lineColor: [203, 213, 225],
      lineWidth: 0.15
    },
    headStyles: {
      fillColor: [6, 78, 59],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center'
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 10 },
      5: { halign: 'center', fontStyle: 'bold' },
      6: { halign: 'center' },
      7: { halign: 'center' },
      8: { halign: 'center' }
    },
    alternateRowStyles: {
      fillColor: [240, 253, 244]
    },
    margin: { left: 14, right: 14 }
  });

  const finalY =
    ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 120) + 12;
  const pageHeight = doc.internal.pageSize.getHeight();
  let sigY = finalY;
  if (sigY > pageHeight - 36) {
    doc.addPage();
    sigY = 24;
  }

  drawPdfStamp(doc, branding, 36, sigY + 2, 26, 22);
  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);
  doc.text('Mengetahui,', 40, sigY);
  doc.setFont('helvetica', 'bold');
  doc.text(`Kepala ${config.schoolName}`, 40, sigY + 5);
  doc.text(kepsekName, 40, sigY + 24);
  const monKepsekNip = formatKepsekNipLine(config);
  if (monKepsekNip) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(monKepsekNip, 40, sigY + 28.5);
  }

  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.text(formatPdfCityDateLine(config, tanggal), pageWidth - 95, sigY);
  doc.setFont('helvetica', 'bold');
  doc.text('Operator / Admin Absensi', pageWidth - 95, sigY + 5);
  doc.text(printedBy, pageWidth - 95, sigY + 24);

  doc.save(`monitoring_harian_${tanggal}.pdf`);
}

export interface BlankAttendanceSheetOptions {
  title: string;
  tanggal: string;
  waktuLokasi?: string;
  extraBlankRows?: number;
  kepsekName?: string;
  printedBy: string;
}

export function buildBlankAttendanceRows(
  activePegawai: Array<{ nama: string; nipNik: string; jabatan: string; unit: string }>,
  extraBlankRows = 5
): Array<[number, string, string, string, string, string]> {
  const safeExtra = Math.max(0, Math.min(30, Math.round(extraBlankRows)));
  const rows: Array<[number, string, string, string, string, string]> = activePegawai.map(
    (p, idx) => {
      const no = idx + 1;
      const sigColLeft = no % 2 === 1 ? `${no}. ................` : '';
      const sigColRight = no % 2 === 0 ? `${no}. ................` : '';
      return [no, p.nama, p.nipNik || '-', `${p.jabatan || '-'} (${p.unit || '-'})`, sigColLeft, sigColRight];
    }
  );
  for (let i = 0; i < safeExtra; i++) {
    const no = activePegawai.length + i + 1;
    rows.push([
      no,
      '',
      '',
      '',
      no % 2 === 1 ? `${no}. ................` : '',
      no % 2 === 0 ? `${no}. ................` : ''
    ]);
  }
  return rows;
}

export function downloadBlankAttendanceSheetPdf(
  activePegawai: Array<{ nama: string; nipNik: string; jabatan: string; unit: string }>,
  config: SchoolConfig,
  options: BlankAttendanceSheetOptions & { branding?: SchoolBranding }
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  doc.setFillColor(6, 78, 59);
  doc.rect(0, 0, pageWidth, 5.5, 'F');
  drawPdfLogo(doc, options.branding, 14, 9, 17);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(6, 78, 59);
  doc.text('PEMERINTAH KOTA TANGERANG - DINAS PENDIDIKAN', pageWidth / 2, 14, { align: 'center' });

  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  doc.text(config.schoolName.toUpperCase(), pageWidth / 2, 20.5, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(formatPdfKopAddressLine(config), pageWidth / 2, 25.5, { align: 'center' });

  doc.setDrawColor(6, 78, 59);
  doc.setLineWidth(0.7);
  doc.line(14, 29, pageWidth - 14, 29);
  doc.setLineWidth(0.25);
  doc.line(14, 30.2, pageWidth - 14, 30.2);

  const safeTitle = options.title.trim() || 'DAFTAR HADIR RAPAT DEWAN GURU & STAF';
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(15, 23, 42);
  doc.text(safeTitle.toUpperCase(), pageWidth / 2, 38, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(51, 65, 85);
  doc.text(`Hari / Tanggal : ${options.tanggal}`, 14, 46);
  doc.text(`Waktu / Tempat : ${options.waktuLokasi?.trim() || '........................................................'}`, 14, 51.5);

  const bodyRows = buildBlankAttendanceRows(activePegawai, options.extraBlankRows ?? 5);

  autoTable(doc, {
    startY: 56,
    head: [
      [
        { content: 'No', styles: { halign: 'center' } },
        { content: 'Nama Lengkap' },
        { content: 'NIP / NIK' },
        { content: 'Jabatan / Unit' },
        { content: 'Tanda Tangan', colSpan: 2, styles: { halign: 'center' } }
      ]
    ],
    body: bodyRows,
    styles: {
      fontSize: 8.5,
      minCellHeight: 11,
      valign: 'middle',
      cellPadding: 2.2,
      textColor: [30, 41, 59],
      lineColor: [148, 163, 184],
      lineWidth: 0.2
    },
    headStyles: {
      fillColor: [6, 78, 59],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      minCellHeight: 8.5
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 10 },
      1: { cellWidth: 46 },
      2: { cellWidth: 34, fontSize: 7.5 },
      3: { cellWidth: 38, fontSize: 7.5 },
      4: { cellWidth: 27, textColor: [100, 116, 139], fontSize: 8 },
      5: { cellWidth: 27, textColor: [100, 116, 139], fontSize: 8 }
    },
    margin: { left: 14, right: 14 }
  });

  const finalY =
    ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 220) + 12;
  const pageHeight = doc.internal.pageSize.getHeight();
  const sigY = finalY > pageHeight - 40 ? 25 : finalY;
  if (finalY > pageHeight - 40) {
    doc.addPage();
  }

  drawPdfStamp(doc, options.branding, 16, sigY + 2.5, 25, 21);
  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);
  doc.setFont('helvetica', 'normal');
  doc.text('Mengetahui,', 20, sigY);
  doc.setFont('helvetica', 'bold');
  doc.text(`Kepala ${config.schoolName}`, 20, sigY + 5);
  doc.text(options.kepsekName || 'Kepala Sekolah', 20, sigY + 25);
  const blankKepsekNip = formatKepsekNipLine(config);
  if (blankKepsekNip) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(blankKepsekNip, 20, sigY + 29.5);
  }

  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.text(formatPdfCityDateLine(config, options.tanggal), pageWidth - 78, sigY);
  doc.setFont('helvetica', 'bold');
  doc.text('Notulis / Operator TU', pageWidth - 78, sigY + 5);
  doc.text(options.printedBy, pageWidth - 78, sigY + 25);

  doc.save(`daftar_hadir_fisik_${options.tanggal}.pdf`);
}

export function buildPegawaiExcelBytes(pegawai: Pegawai[], schoolName: string): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  const rows = [
    [
      'Nama Lengkap',
      'NIP/NIK',
      'Jabatan',
      'Unit Kerja',
      'Email',
      'Telepon',
      'Status'
    ],
    ...pegawai.map(p => [
      p.nama,
      p.nipNik,
      p.jabatan || '',
      p.unit || '',
      p.email || '',
      p.telepon || '',
      p.status
    ])
  ];
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [
    { wch: 28 },
    { wch: 22 },
    { wch: 22 },
    { wch: 16 },
    { wch: 28 },
    { wch: 16 },
    { wch: 12 }
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Data Pegawai');

  const metaSheet = XLSX.utils.aoa_to_sheet([
    ['Sekolah', schoolName],
    ['Diekspor Pada', new Date().toISOString()],
    ['Total Baris', pegawai.length],
    ['Catatan', 'File ini kompatibel langsung dengan fitur Impor CSV / Excel pegawai.']
  ]);
  metaSheet['!cols'] = [{ wch: 18 }, { wch: 56 }];
  XLSX.utils.book_append_sheet(wb, metaSheet, 'Info');
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

export function downloadPegawaiExcel(pegawai: Pegawai[], schoolName: string): void {
  const bytes = buildPegawaiExcelBytes(pegawai, schoolName);
  const dateTag = new Date().toISOString().split('T')[0];
  const blob = new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `data_pegawai_${dateTag}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function buildAuditLogsExcelBytes(
  auditLogs: AuditLog[],
  schoolName: string,
  timezone = 'Asia/Jakarta'
): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  const sheetRows = [
    [`CATATAN AUDIT SISTEM - ${schoolName.toUpperCase()}`],
    [`Diekspor Pada: ${formatAuditTimestamp(new Date().toISOString(), timezone)} (${timezone})`],
    [],
    ['No', 'Waktu', 'Pelaku', 'ID Pengguna', 'Aksi', 'Detail'],
    ...auditLogs.map((log, idx) => [
      idx + 1,
      formatAuditTimestamp(log.createdAt, timezone),
      log.actorNama,
      log.userId,
      log.aksi,
      log.detail
    ])
  ];
  const ws = XLSX.utils.aoa_to_sheet(sheetRows);
  ws['!cols'] = [
    { wch: 6 },
    { wch: 21 },
    { wch: 24 },
    { wch: 28 },
    { wch: 24 },
    { wch: 52 }
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Log Audit');
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

export function downloadAuditLogsExcel(
  auditLogs: AuditLog[],
  schoolName: string,
  timezone = 'Asia/Jakarta'
): void {
  const bytes = buildAuditLogsExcelBytes(auditLogs, schoolName, timezone);
  const dateTag = new Date().toISOString().split('T')[0];
  const blob = new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `log_audit_${dateTag}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function downloadAttendanceProofPdf(
  record: Absensi,
  config: SchoolConfig,
  printedBy: string,
  branding?: SchoolBranding
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  doc.setFillColor(6, 78, 59);
  doc.rect(0, 0, pageWidth, 6, 'F');
  drawPdfLogo(doc, branding, 14, 9.5, 17);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(6, 78, 59);
  doc.text('PEMERINTAH KOTA TANGERANG - DINAS PENDIDIKAN', pageWidth / 2, 15, { align: 'center' });

  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  doc.text(config.schoolName.toUpperCase(), pageWidth / 2, 22, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(formatPdfKopAddressLine(config), pageWidth / 2, 27.5, { align: 'center' });

  doc.setDrawColor(6, 78, 59);
  doc.setLineWidth(0.7);
  doc.line(14, 31, pageWidth - 14, 31);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text('KARTU BUKTI KEHADIRAN PEGAWAI', pageWidth / 2, 40, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(`ID Transaksi: ${record.absenId}`, pageWidth / 2, 45.5, { align: 'center' });

  const statusLabel =
    record.statusKehadiran === 'TERLAMBAT'
      ? `Terlambat (${record.terlambatMenit} menit)`
      : record.statusKehadiran === 'TEPAT_WAKTU'
        ? 'Tepat Waktu'
        : 'Absen Pulang';

  autoTable(doc, {
    startY: 50,
    body: [
      ['Nama Pegawai', record.nama],
      ['Jabatan / Unit', `${record.jabatan || '-'} (${record.unit || '-'})`],
      ['Jenis & Waktu', `${record.jenis} — ${record.tanggal} pukul ${record.waktuLokal} WIB`],
      ['Status Kehadiran', statusLabel],
      [
        'Lokasi GPS',
        `${record.statusLokasi === 'DALAM_AREA' ? 'Dalam Area Sekolah' : 'Di Luar Area'} (Jarak ${record.jarakM} m, Akurasi ±${record.akurasiM} m)`
      ],
      ['Koordinat', `${record.lat.toFixed(6)}, ${record.lng.toFixed(6)}`],
      ['Catatan', record.catatan || '-'],
      ['Perangkat', record.device || '-']
    ],
    styles: {
      fontSize: 9,
      cellPadding: 2.8,
      textColor: [30, 41, 59],
      lineColor: [203, 213, 225],
      lineWidth: 0.15
    },
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 46, fillColor: [240, 253, 244] },
      1: { cellWidth: 'auto' }
    },
    margin: { left: 14, right: 14 }
  });

  const pageHeight = doc.internal.pageSize.getHeight();
  let afterTableY =
    ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 135) + 8;
  if (afterTableY + 82 > pageHeight - 10) {
    doc.addPage();
    afterTableY = 20;
  }

  // Evidence boxes
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Foto Selfie Kehadiran (Berwatermark)', 14, afterTableY);
  doc.text('Tanda Tangan Digital', 110, afterTableY);

  doc.setDrawColor(203, 213, 225);
  doc.rect(14, afterTableY + 3, 86, 62);
  doc.rect(110, afterTableY + 3, 86, 62);

  if (record.fotoData && record.fotoData.startsWith('data:image/')) {
    try {
      const fmt = record.fotoData.includes('image/png') ? 'PNG' : 'JPEG';
      doc.addImage(record.fotoData, fmt, 16, afterTableY + 5, 82, 58, undefined, 'FAST');
    } catch {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.text('Foto tidak dapat dirender di PDF', 57, afterTableY + 34, { align: 'center' });
    }
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text('Tanpa foto selfie', 57, afterTableY + 34, { align: 'center' });
  }

  if (record.ttdData && record.ttdData.startsWith('data:image/')) {
    try {
      const fmt = record.ttdData.includes('image/jpeg') ? 'JPEG' : 'PNG';
      doc.addImage(record.ttdData, fmt, 116, afterTableY + 12, 74, 42, undefined, 'FAST');
    } catch {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.text('Tanda tangan tidak dapat dirender', 153, afterTableY + 34, { align: 'center' });
    }
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text('Tanpa tanda tangan digital', 153, afterTableY + 34, { align: 'center' });
  }

  const footerY = afterTableY + 78;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Dicetak oleh: ${printedBy} • ${config.schoolName}`, 14, footerY);

  const safeName = record.nama.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 24) || 'pegawai';
  doc.save(`bukti_absensi_${safeName}_${record.tanggal}_${record.jenis.toLowerCase()}.pdf`);
}

export function buildAbsensiLogsExcelBytes(
  logs: Absensi[],
  schoolName: string
): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  const rows = [
    [`LOG KEHADIRAN & GPS - ${schoolName.toUpperCase()}`],
    [`Total Catatan: ${logs.length} | Diekspor: ${new Date().toISOString().split('T')[0]}`],
    [],
    [
      'No',
      'Tanggal',
      'Jam Lokal',
      'Nama Pegawai',
      'Unit Kerja',
      'Jabatan',
      'Jenis',
      'Status Kehadiran',
      'Terlambat (Menit)',
      'Jarak GPS (m)',
      'Akurasi (m)',
      'Status Lokasi',
      'Catatan',
      'Perangkat'
    ],
    ...logs.map((log, idx) => [
      idx + 1,
      log.tanggal,
      log.waktuLokal,
      log.nama,
      log.unit,
      log.jabatan || '-',
      log.jenis,
      log.statusKehadiran,
      log.terlambatMenit,
      log.jarakM,
      log.akurasiM,
      log.statusLokasi,
      log.catatan || '',
      log.device || ''
    ])
  ];

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [
    { wch: 5 },
    { wch: 12 },
    { wch: 10 },
    { wch: 26 },
    { wch: 16 },
    { wch: 20 },
    { wch: 9 },
    { wch: 16 },
    { wch: 15 },
    { wch: 13 },
    { wch: 12 },
    { wch: 14 },
    { wch: 32 },
    { wch: 26 }
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Log Absensi');
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

export function downloadAbsensiLogsExcel(logs: Absensi[], schoolName: string): void {
  const bytes = buildAbsensiLogsExcelBytes(logs, schoolName);
  const dateTag = new Date().toISOString().split('T')[0];
  const blob = new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `log_absensi_${dateTag}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function buildPengajuanExcelBytes(
  requests: Pengajuan[],
  schoolName: string
): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  const rows = [
    [`RIWAYAT PENGAJUAN IZIN / CUTI / SAKIT - ${schoolName.toUpperCase()}`],
    [`Total Pengajuan: ${requests.length} | Diekspor: ${new Date().toISOString().split('T')[0]}`],
    [],
    [
      'No',
      'Nama Pegawai',
      'Unit Kerja',
      'Jenis',
      'Tanggal Mulai',
      'Tanggal Selesai',
      'Status',
      'Alasan',
      'Diproses Oleh',
      'Catatan Pimpinan'
    ],
    ...requests.map((req, idx) => [
      idx + 1,
      req.nama,
      req.unit,
      req.jenis,
      req.tanggalMulai,
      req.tanggalSelesai,
      req.status,
      req.alasan,
      req.diprosesOleh || '-',
      req.catatanAdmin || ''
    ])
  ];

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [
    { wch: 5 },
    { wch: 26 },
    { wch: 16 },
    { wch: 13 },
    { wch: 14 },
    { wch: 14 },
    { wch: 13 },
    { wch: 36 },
    { wch: 22 },
    { wch: 32 }
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Riwayat Pengajuan');
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

export function downloadPengajuanExcel(requests: Pengajuan[], schoolName: string): void {
  const bytes = buildPengajuanExcelBytes(requests, schoolName);
  const dateTag = new Date().toISOString().split('T')[0];
  const blob = new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `riwayat_pengajuan_${dateTag}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function buildDisciplineExcelBytes(
  rows: EmployeeDisciplineRow[],
  month: string,
  schoolName: string
): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  const data = [
    [`REKAP PERINGKAT DISIPLIN PEGAWAI - ${schoolName.toUpperCase()}`],
    [`Periode: ${month} | Total Pegawai: ${rows.length}`],
    [],
    [
      'Peringkat',
      'Nama Pegawai',
      'NIP / NIK',
      'Unit Kerja',
      'Jabatan',
      'Hari Kerja',
      'Total Hadir',
      'Tepat Waktu',
      'Terlambat (Kali)',
      'Total Terlambat (Menit)',
      'Izin / Cuti',
      'Alpa',
      'Kehadiran (%)',
      'Ketepatan Waktu (%)',
      'Skor Disiplin (0-100)',
      'Predikat Disiplin'
    ],
    ...rows.map(r => {
      const skor =
        r.skorDisiplin ??
        computeDisciplineScore({
          persentase: r.persentase,
          tepatWaktu: r.tepatWaktu,
          totalHadir: r.totalHadir,
          terlambat: r.terlambat,
          totalTerlambatMenit: r.totalTerlambatMenit,
          totalAlpa: r.totalAlpa,
          pulangCepatCount: r.pulangCepatCount,
          totalIzin: r.totalIzin
        });
      const predikat = r.predikat ?? r.predikatDisiplin ?? getDisciplinePredicate(skor);
      return [
        r.rank,
        r.nama,
        r.nipNik,
        r.unit,
        r.jabatan || '-',
        r.hariKerja,
        r.totalHadir,
        r.tepatWaktu,
        r.terlambat,
        r.totalTerlambatMenit,
        r.totalIzin,
        r.totalAlpa,
        r.persentase,
        r.ketepatanPct,
        skor,
        predikat
      ];
    })
  ];

  const ws = XLSX.utils.aoa_to_sheet(data);
  ws['!cols'] = [
    { wch: 10 },
    { wch: 26 },
    { wch: 18 },
    { wch: 16 },
    { wch: 20 },
    { wch: 11 },
    { wch: 12 },
    { wch: 12 },
    { wch: 15 },
    { wch: 20 },
    { wch: 11 },
    { wch: 8 },
    { wch: 14 },
    { wch: 18 },
    { wch: 18 },
    { wch: 18 }
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Disiplin Pegawai');
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

export function downloadDisciplineExcel(
  rows: EmployeeDisciplineRow[],
  month: string,
  schoolName: string,
  fileCode?: string
): void {
  const bytes = buildDisciplineExcelBytes(rows, month, schoolName);
  const blob = new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `disiplin_pegawai_${fileCode || month}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function formatPdfKopAddressLine(
  config: Pick<SchoolConfig, 'schoolAddress' | 'schoolNpsn'>
): string {
  const npsn = config.schoolNpsn?.trim();
  const addr = config.schoolAddress?.trim() || '';
  if (npsn && addr) return `${addr} • NPSN: ${npsn}`;
  if (npsn) return `NPSN: ${npsn}`;
  return addr;
}

export function formatPdfCityDateLine(
  config: Pick<SchoolConfig, 'schoolCity'>,
  dateLabel: string
): string {
  const city = config.schoolCity?.trim() || 'Tangerang';
  return `${city}, ${dateLabel}`;
}

export function formatKepsekNipLine(
  config: Pick<SchoolConfig, 'kepsekNip'>
): string {
  const nip = config.kepsekNip?.trim();
  return nip ? `NIP. ${nip}` : '';
}

const REQUEST_TYPE_TITLE: Record<Pengajuan['jenis'], string> = {
  IZIN: 'IZIN TIDAK MASUK KERJA',
  SAKIT: 'IZIN SAKIT',
  CUTI: 'CUTI TAHUNAN / KHUSUS',
  TUGAS_LUAR: 'SURAT TUGAS LUAR KEDINASAN'
};

export function downloadLeaveApprovalPdf(
  req: Pengajuan,
  config: SchoolConfig,
  options?: {
    workingDays?: number;
    kepsekName?: string;
    kepsekTitle?: string;
    printedBy?: string;
    branding?: SchoolBranding;
  }
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  doc.setFillColor(6, 78, 59);
  doc.rect(0, 0, pageWidth, 6, 'F');
  drawPdfLogo(doc, options?.branding, 14, 9.5, 17);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(6, 78, 59);
  doc.text('PEMERINTAH KOTA TANGERANG - DINAS PENDIDIKAN', pageWidth / 2, 15, { align: 'center' });

  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  doc.text(config.schoolName.toUpperCase(), pageWidth / 2, 22, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(71, 85, 105);
  doc.text(formatPdfKopAddressLine(config), pageWidth / 2, 27.5, { align: 'center' });

  doc.setDrawColor(6, 78, 59);
  doc.setLineWidth(0.7);
  doc.line(14, 31, pageWidth - 14, 31);
  doc.setLineWidth(0.25);
  doc.line(14, 32.2, pageWidth - 14, 32.2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text(`SURAT KETERANGAN PERSETUJUAN ${REQUEST_TYPE_TITLE[req.jenis] || req.jenis}`, pageWidth / 2, 41, {
    align: 'center'
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(`Nomor Referensi: ${req.pengajuanId}`, pageWidth / 2, 46.5, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);
  doc.text(
    'Yang bertanda tangan di bawah ini, Pimpinan / Pejabat Berwenang menerangkan bahwa pengajuan pegawai berikut telah disetujui:',
    14,
    55,
    { maxWidth: pageWidth - 28 }
  );

  const daysText =
    options?.workingDays !== undefined ? `${options.workingDays} hari kerja efektif` : '-';

  autoTable(doc, {
    startY: 63,
    body: [
      ['Nama Pegawai', req.nama],
      ['Unit Kerja', req.unit || '-'],
      ['Jenis Pengajuan', `${req.jenis} (${REQUEST_TYPE_TITLE[req.jenis] || req.jenis})`],
      ['Periode Tanggal', `${req.tanggalMulai} s.d. ${req.tanggalSelesai}`],
      ['Durasi Hari Kerja', daysText],
      ['Alasan Pengajuan', req.alasan || '-'],
      ['Status Keputusan', req.status],
      ['Disetujui Oleh', req.diprosesOleh || 'Pimpinan Sekolah'],
      ['Catatan Pimpinan', req.catatanAdmin || '-']
    ],
    styles: {
      fontSize: 9.5,
      cellPadding: 3,
      textColor: [30, 41, 59],
      lineColor: [203, 213, 225],
      lineWidth: 0.15
    },
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 48, fillColor: [240, 253, 244] },
      1: { cellWidth: 'auto' }
    },
    margin: { left: 14, right: 14 }
  });

  const pageHeight = doc.internal.pageSize.getHeight();
  let afterY =
    ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 145) + 12;
  if (afterY + 56 > pageHeight - 18) {
    doc.addPage();
    afterY = 24;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);
  doc.text(
    'Demikian surat keterangan persetujuan ini diterbitkan secara resmi melalui Sistem Smart Absensi untuk dipergunakan sebagaimana mestinya.',
    14,
    afterY,
    { maxWidth: pageWidth - 28 }
  );

  const sigY = afterY + 18;
  const todayFormatted = new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  }).format(new Date());

  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.text('Pemohon,', 20, sigY);
  doc.setFont('helvetica', 'bold');
  doc.text(req.nama, 20, sigY + 24);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(req.unit || '', 20, sigY + 28.5);

  drawPdfStamp(doc, options?.branding, pageWidth - 82, sigY + 2, 26, 22);
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.text(formatPdfCityDateLine(config, todayFormatted), pageWidth - 78, sigY);
  doc.setFont('helvetica', 'bold');
  doc.text(options?.kepsekTitle || `Kepala ${config.schoolName}`, pageWidth - 78, sigY + 5);
  doc.text(options?.kepsekName || req.diprosesOleh || 'Kepala Sekolah', pageWidth - 78, sigY + 24);
  const kepsekNip = formatKepsekNipLine(config);
  if (kepsekNip) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(kepsekNip, pageWidth - 78, sigY + 28.5);
  }

  if (options?.printedBy) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`Dicetak oleh: ${options.printedBy} • ${config.schoolName}`, 14, 282);
  }

  const safeName = req.nama.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 24) || 'pegawai';
  doc.save(`surat_${req.jenis.toLowerCase()}_${safeName}_${req.tanggalMulai}.pdf`);
}



