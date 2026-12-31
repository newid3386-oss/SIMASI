import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  DAY_LABELS,
  PersonalCalendarMonth,
  PersonalDayStatus,
  SchoolBranding,
  SchoolConfig
} from '../types';
import { formatWorkDuration } from './attendance';
import { detectPdfImageFormat, isValidBrandingImageDataUrl } from './branding';

const CARD_STATUS_LABEL: Record<PersonalDayStatus, string> = {
  TEPAT_WAKTU: 'Tepat Waktu',
  TERLAMBAT: 'Terlambat',
  IZIN: 'Izin / Cuti',
  LIBUR: 'Hari Libur',
  ALPA: 'Alpa',
  OFF: 'Libur Rutin',
  BELUM: '-'
};

function formatKopAddress(config: SchoolConfig): string {
  const parts = [config.schoolAddress];
  if (config.schoolNpsn?.trim()) {
    parts.push(`NPSN: ${config.schoolNpsn.trim()}`);
  }
  return parts.filter(Boolean).join(' • ');
}

function formatCityDate(config: SchoolConfig, dateText: string): string {
  const city = (config.schoolCity || 'Tangerang').trim() || 'Tangerang';
  return `${city}, ${dateText}`;
}

export interface AttendanceCardOptions {
  kepsekName?: string;
  kepsekTitle?: string;
  printedBy?: string;
  branding?: SchoolBranding;
}

export interface BulkAttendanceCardEntry {
  calendar: PersonalCalendarMonth;
  profile: { nama: string; jabatan?: string; unit?: string };
  privateInfo: { nipNik?: string } | null;
}

export function appendAttendanceCardPage(
  doc: jsPDF,
  calendar: PersonalCalendarMonth,
  profile: { nama: string; jabatan?: string; unit?: string },
  privateInfo: { nipNik?: string } | null,
  config: SchoolConfig,
  options?: AttendanceCardOptions
): void {
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  // Top emerald accent bar
  doc.setFillColor(6, 78, 59);
  doc.rect(0, 0, pageWidth, 6, 'F');

  // Optional school logo in letterhead
  const logoData = options?.branding?.schoolLogoData;
  if (logoData && isValidBrandingImageDataUrl(logoData)) {
    try {
      doc.addImage(logoData, detectPdfImageFormat(logoData), margin, 9, 16, 16, undefined, 'FAST');
    } catch {
      // Ignore invalid image rendering
    }
  }

  // Official Letterhead
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(6, 78, 59);
  doc.text('PEMERINTAH KOTA TANGERANG • DINAS PENDIDIKAN', pageWidth / 2, 13.5, { align: 'center' });

  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(config.schoolName.toUpperCase(), pageWidth / 2, 20, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(formatKopAddress(config), pageWidth / 2, 25, { align: 'center' });

  doc.setDrawColor(6, 78, 59);
  doc.setLineWidth(0.7);
  doc.line(margin, 28, pageWidth - margin, 28);

  // Card Title
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(6, 78, 59);
  doc.text('KARTU KEHADIRAN PEGAWAI BULANAN', pageWidth / 2, 34.5, { align: 'center' });

  // Identity Card Box
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.roundedRect(margin, 38, contentWidth, 21, 2, 2, 'FD');

  doc.setFontSize(8.5);
  doc.setTextColor(30, 41, 59);

  doc.setFont('helvetica', 'bold');
  doc.text('Nama Pegawai', margin + 4, 44);
  doc.text('NIP / NIK', margin + 4, 49.5);
  doc.text('Jabatan / Unit', margin + 4, 55);

  doc.setFont('helvetica', 'normal');
  doc.text(`: ${profile.nama}`, margin + 30, 44);
  doc.text(`: ${privateInfo?.nipNik || '-'}`, margin + 30, 49.5);
  doc.text(`: ${profile.jabatan || '-'} / ${profile.unit || '-'}`, margin + 30, 55);

  doc.setFont('helvetica', 'bold');
  doc.text('Periode', pageWidth - margin - 52, 44);
  doc.text('Hari Kerja', pageWidth - margin - 52, 49.5);
  doc.text('Kehadiran', pageWidth - margin - 52, 55);

  doc.setFont('helvetica', 'normal');
  doc.text(`: ${calendar.month}`, pageWidth - margin - 32, 44);
  doc.text(`: ${calendar.summary.workingDays} hari`, pageWidth - margin - 32, 49.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(6, 78, 59);
  doc.text(`: ${calendar.summary.persentase}%`, pageWidth - margin - 32, 55);

  // 6 KPI Boxes
  const s = calendar.summary;
  const kpis: Array<{ label: string; value: string; bg: [number, number, number]; fg: [number, number, number] }> = [
    { label: 'HADIR', value: `${s.hadir}/${s.workingDays}`, bg: [236, 253, 245], fg: [6, 95, 70] },
    { label: 'TEPAT WAKTU', value: String(s.tepatWaktu), bg: [240, 253, 250], fg: [15, 118, 110] },
    { label: 'TERLAMBAT', value: `${s.terlambat} (${s.totalTerlambatMenit}m)`, bg: [255, 251, 235], fg: [180, 83, 9] },
    { label: 'IZIN / CUTI', value: String(s.izin), bg: [240, 249, 255], fg: [3, 105, 161] },
    { label: 'ALPA', value: String(s.alpa), bg: [255, 241, 242], fg: [190, 18, 60] },
    { label: 'TOTAL KERJA', value: formatWorkDuration(s.totalKerjaMenit), bg: [238, 242, 255], fg: [67, 56, 202] }
  ];
  const gap = 2.5;
  const boxW = (contentWidth - gap * 5) / 6;
  kpis.forEach((k, i) => {
    const x = margin + i * (boxW + gap);
    doc.setFillColor(...k.bg);
    doc.setDrawColor(...k.fg);
    doc.setLineWidth(0.2);
    doc.roundedRect(x, 62.5, boxW, 13.5, 1.5, 1.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);
    doc.setTextColor(...k.fg);
    doc.text(k.label, x + boxW / 2, 67, { align: 'center' });

    doc.setFontSize(8.8);
    doc.text(k.value, x + boxW / 2, 73, { align: 'center' });
  });

  // Day-by-day Attendance Table
  autoTable(doc, {
    startY: 79.5,
    head: [['Tgl', 'Hari', 'Status', 'Masuk', 'Pulang', 'Durasi', 'Lokasi / Tinjauan', 'Catatan']],
    body: calendar.days.map(d => {
      const lokasiNotes: string[] = [];
      if (d.masuk?.statusLokasi === 'LUAR_AREA') lokasiNotes.push('Luar Radius');
      else if (d.masuk?.statusLokasi === 'DALAM_AREA') lokasiNotes.push('Dalam Area');
      if (d.masuk?.reviewStatus === 'TERVERIFIKASI') lokasiNotes.push('Terverifikasi');
      else if (d.masuk?.reviewStatus === 'DITANDAI') lokasiNotes.push('Ditandai');
      const note =
        d.holidayLabel ||
        (d.leave ? `${d.leave.jenis}: ${d.leave.alasan}` : d.masuk?.catatan || '');

      return [
        String(d.dayNumber).padStart(2, '0'),
        DAY_LABELS[d.dayKey] || d.dayKey,
        CARD_STATUS_LABEL[d.status] || d.status,
        d.masuk?.waktuLokal || '-',
        d.pulang?.waktuLokal || '-',
        formatWorkDuration(d.workMinutes),
        lokasiNotes.join(', ') || '-',
        note.slice(0, 48)
      ];
    }),
    styles: {
      fontSize: 6.8,
      cellPadding: 1.55,
      textColor: [30, 41, 59],
      lineColor: [203, 213, 225],
      lineWidth: 0.1
    },
    headStyles: {
      fillColor: [6, 78, 59],
      textColor: [255, 255, 255],
      fontStyle: 'bold'
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 9 },
      1: { cellWidth: 16 },
      2: { cellWidth: 22 },
      3: { halign: 'center', cellWidth: 14 },
      4: { halign: 'center', cellWidth: 14 },
      5: { halign: 'center', cellWidth: 16 },
      6: { cellWidth: 32 }
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252]
    },
    margin: { left: margin, right: margin }
  });

  // Signature Block
  const lastY =
    ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 228) + 8;
  const pageHeight = doc.internal.pageSize.getHeight();
  let sigY = lastY;
  if (lastY > pageHeight - 36) {
    doc.addPage();
    sigY = 22;
  }

  const todayFormatted = new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  }).format(new Date());

  const stampData = options?.branding?.schoolStampData;
  if (stampData && isValidBrandingImageDataUrl(stampData)) {
    try {
      doc.addImage(stampData, detectPdfImageFormat(stampData), margin + 1, sigY + 2, 24, 20, undefined, 'FAST');
    } catch {
      // Ignore invalid stamp rendering
    }
  }

  const signerRoleTitle = options?.kepsekTitle || `Kepala ${config.schoolName}`;
  doc.setFontSize(8.5);
  doc.setTextColor(30, 41, 59);
  doc.setFont('helvetica', 'normal');
  doc.text('Mengetahui,', margin + 4, sigY);
  doc.setFont('helvetica', 'bold');
  doc.text(signerRoleTitle, margin + 4, sigY + 4.5);
  doc.text(options?.kepsekName || 'Kepala Sekolah', margin + 4, sigY + 20);
  if (config.kepsekNip?.trim()) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.text(`NIP. ${config.kepsekNip.trim()}`, margin + 4, sigY + 24);
  }

  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.text(formatCityDate(config, todayFormatted), pageWidth - margin - 62, sigY);
  doc.setFont('helvetica', 'bold');
  doc.text('Pegawai Yang Bersangkutan,', pageWidth - margin - 62, sigY + 4.5);
  doc.text(profile.nama, pageWidth - margin - 62, sigY + 20);
  if (privateInfo?.nipNik) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.text(`NIP/NIK. ${privateInfo.nipNik}`, pageWidth - margin - 62, sigY + 24);
  }
}

export function buildIndividualAttendanceCardPdf(
  calendar: PersonalCalendarMonth,
  profile: { nama: string; jabatan?: string; unit?: string },
  privateInfo: { nipNik?: string } | null,
  config: SchoolConfig,
  options?: AttendanceCardOptions
): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  appendAttendanceCardPage(doc, calendar, profile, privateInfo, config, options);
  return doc;
}

export function buildIndividualAttendanceCardPdfBytes(
  calendar: PersonalCalendarMonth,
  profile: { nama: string; jabatan?: string; unit?: string },
  privateInfo: { nipNik?: string } | null,
  config: SchoolConfig,
  options?: AttendanceCardOptions
): ArrayBuffer {
  return buildIndividualAttendanceCardPdf(calendar, profile, privateInfo, config, options).output(
    'arraybuffer'
  );
}

export function downloadIndividualAttendanceCardPdf(
  calendar: PersonalCalendarMonth,
  profile: { nama: string; jabatan?: string; unit?: string },
  privateInfo: { nipNik?: string } | null,
  config: SchoolConfig,
  options?: AttendanceCardOptions
): void {
  const doc = buildIndividualAttendanceCardPdf(calendar, profile, privateInfo, config, options);
  const safeName =
    profile.nama
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .slice(0, 24) || 'pegawai';
  doc.save(`kartu_kehadiran_${safeName}_${calendar.month}.pdf`);
}

export function buildBulkAttendanceCardsPdf(
  entries: BulkAttendanceCardEntry[],
  config: SchoolConfig,
  options?: AttendanceCardOptions
): jsPDF {
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error('Tidak ada data pegawai untuk dicetak menjadi kartu kehadiran.');
  }
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  entries.forEach((entry, idx) => {
    if (idx > 0) {
      doc.addPage();
    }
    appendAttendanceCardPage(doc, entry.calendar, entry.profile, entry.privateInfo, config, options);
  });
  return doc;
}

export function buildBulkAttendanceCardsPdfBytes(
  entries: BulkAttendanceCardEntry[],
  config: SchoolConfig,
  options?: AttendanceCardOptions
): ArrayBuffer {
  return buildBulkAttendanceCardsPdf(entries, config, options).output('arraybuffer');
}

export function downloadBulkAttendanceCardsPdf(
  entries: BulkAttendanceCardEntry[],
  month: string,
  config: SchoolConfig,
  options?: AttendanceCardOptions
): number {
  const doc = buildBulkAttendanceCardsPdf(entries, config, options);
  doc.save(`kartu_kehadiran_kolektif_${month}.pdf`);
  return doc.getNumberOfPages();
}
