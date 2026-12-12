import PDFDocument from 'pdfkit';
import sharp from 'sharp';
import { readFile } from 'fs/promises';
import path from 'path';
import type { DeliveryReport } from './report-email-data';

const physical = ['Soccer','Basketball','Table Tennis','Volleyball','Athletics','Swimming'];
const affective = ['Punctuality','Neatness','Etiquette','Leadership','Team Communication','Emotional Stability'];
const safeNumber = (n: number | null) => n === null ? '-' : String(n);
const ordinal = (n: number) => n <= 0 ? '-' : `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th'}`;
const remark = (n: number) => n >= 75 ? 'Excellent' : n >= 65 ? 'Very Good' : n >= 55 ? 'Good' : n >= 45 ? 'Fair' : n >= 40 ? 'Pass' : 'Poor';

/** Only public, non-sensitive failure codes and messages may reach the browser. */
export class ReportPdfError extends Error {
  constructor(public code: string, message: string) { super(message); this.name = 'ReportPdfError'; }
}

async function photoBytes(imageUrl: string | null): Promise<Buffer | null> {
  if (!imageUrl) return null;
  let parsed: URL;
  try { parsed = new URL(imageUrl); }
  catch { throw new ReportPdfError('PHOTO_SOURCE', 'The student photo has an unsupported address. Ask the school administrator to check the photo.'); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port || !/^[a-z0-9-]+\.public\.blob\.vercel-storage\.com$/i.test(parsed.hostname)) {
    throw new ReportPdfError('PHOTO_SOURCE', 'The student photo is not stored on an approved photo service. Ask the school administrator to check the photo.');
  }
  // Do not silently omit the photo or accept a client-supplied replacement.
  // The authenticated server fetches only the student's saved, allowlisted URL.
  // Some school connections transfer student photos slowly. Keep a bounded
  // timeout while allowing enough time for a complete, verified image.
  const signal = AbortSignal.timeout(60_000);
  try {
    const response = await fetch(parsed, { redirect: 'error', cache: 'no-store', signal });
    if (!response.ok || !response.body) throw new ReportPdfError('PHOTO_UNAVAILABLE', 'The report server could not retrieve the student photo. Please retry or ask the administrator to check the photo service.');
    if (Number(response.headers.get('content-length') || 0) > 2_500_000) throw new ReportPdfError('PHOTO_TOO_LARGE', 'The student photo is too large for the PDF.');
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = []; let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read(); if (done) break;
        total += value.length;
        if (total > 2_500_000) throw new ReportPdfError('PHOTO_TOO_LARGE', 'The student photo is too large for the PDF.');
        chunks.push(value);
      }
    } finally { await reader.cancel().catch(() => {}); }
    try { return await sharp(Buffer.concat(chunks), { limitInputPixels: 20_000_000 }).rotate().resize(400,400,{fit:'cover'}).jpeg({quality:80}).toBuffer(); }
    catch { throw new ReportPdfError('PHOTO_FORMAT', 'The student photo could not be processed for the PDF. Ask the administrator to check the photo.'); }
  } catch (error) {
    if (error instanceof ReportPdfError) throw error;
    if (signal.aborted) throw new ReportPdfError('PHOTO_TIMEOUT', 'The report server timed out while loading the student photo. Check the server’s connection to the photo service.');
    throw new ReportPdfError('PHOTO_UNAVAILABLE', 'The report server could not reach the student photo. Check the server’s connection to the photo service.');
  }
}

export async function createReportPdf(report: DeliveryReport): Promise<Buffer> {
  const [regular, bold, logo, photo] = await Promise.all([
    readFile(path.join(process.cwd(), 'assets/report-fonts/DejaVuSans.ttf')),
    readFile(path.join(process.cwd(), 'assets/report-fonts/DejaVuSans-Bold.ttf')),
    readFile(path.join(process.cwd(), 'public/logo.jpg')),
    photoBytes(report.photoUrl)
  ]);
  return await new Promise<Buffer>((resolve, reject) => {
    // Explicitly choose the bundled font at construction time. Otherwise
    // PDFKit loads its Helvetica AFM from an internal path that Turbopack
    // can rewrite incorrectly in Next.js server bundles.
    const doc = new PDFDocument({ font: path.join(process.cwd(), 'assets/report-fonts/DejaVuSans.ttf'), size: 'A4', margin: 36,
      info: { Title: 'Ditmur Academy Report', Author: 'Ditmur Academy' } });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    try {
      doc.registerFont('Report', regular).registerFont('ReportBold', bold);
      const left = 36, width = doc.page.width - 72, bottom = doc.page.height - 38;
      const navy = '#0033A0', ink = '#1e293b', gray = '#64748b', border = '#cbd5e1', light = '#f8fafc';
      let cursor = 36;
      const text = (value: string, x: number, y: number, w: number, size = 8, boldText = false, color = ink,
        align: 'left' | 'center' | 'right' = 'left') => {
        doc.font(boldText ? 'ReportBold' : 'Report').fontSize(size).fillColor(color)
          .text(value, x, y, { width: w, align });
      };
      const textHeight = (value: string, w: number, size = 8, boldText = false) => {
        doc.font(boldText ? 'ReportBold' : 'Report').fontSize(size);
        return doc.heightOfString(value || ' ', { width: w });
      };
      const line = (x1: number, y1: number, x2: number, y2: number) => {
        doc.moveTo(x1, y1).lineTo(x2, y2).lineWidth(0.45).strokeColor(border).stroke();
      };
      const newPage = () => { doc.addPage(); cursor = 36; };
      const ensure = (needed: number) => {
        if (needed > bottom - 36) throw new Error('Report content is too long to fit safely in the PDF.');
        if (cursor + needed > bottom) newPage();
      };

      // Branding, matching the report sheet: school crest and address above a centered title.
      const schoolName = 'DITMUR ACADEMY';
      const schoolAddress = '11 Adeshina Close, Off Pipeline, Ishasi Akute Ogun State';
      const schoolPhone = '08038164705';
      const titleWidth = doc.font('ReportBold').fontSize(20).widthOfString(schoolName);
      const addressWidth = doc.font('Report').fontSize(8).widthOfString(schoolAddress);
      const phoneWidth = doc.font('Report').fontSize(8).widthOfString(schoolPhone);
      const brandTextWidth = Math.min(width - 76, Math.max(titleWidth, addressWidth, phoneWidth) + 1);
      const brandX = left + (width - (76 + brandTextWidth)) / 2;
      doc.image(logo, brandX, cursor, { fit: [60, 60] });
      text(schoolName, brandX + 76, cursor + 3, brandTextWidth, 20, true, navy);
      text(schoolAddress, brandX + 76, cursor + 31, brandTextWidth, 8, false, '#334155');
      text(schoolPhone, brandX + 76, cursor + 44, brandTextWidth, 8, false, '#334155');
      cursor += 72;
      text('ACADEMIC REPORT SHEET', left, cursor, width, 13, true, '#0f172a', 'center');
      cursor += 18;
      const termHeight = textHeight(report.term, width, 9, true);
      text(report.term, left, cursor, width, 9, true, '#475569', 'center');
      cursor += termHeight + 10;
      doc.moveTo(left, cursor).lineTo(left + width, cursor).lineWidth(1.1).strokeColor(navy).stroke();
      cursor += 13;

      // The first column retains the photo and student identity; the other two
      // match the screen's class summary and compact attendance figures.
      const colGap = 12, colWidth = (width - 32 - colGap * 2) / 3;
      const x1 = left + 12, x2 = x1 + colWidth + colGap, x3 = x2 + colWidth + colGap;
      const identity = [`NAME: ${report.name}`, `CLASS: ${report.className}`, `STUDENT ID: ${report.studentId}`];
      const stats = [`NO OF STUDENT IN CLASS: ${report.classSize}`, `FINAL GRADE: ${report.overallGrade}`, `PERCENTAGE: ${report.average.toFixed(2)}%`];
      const attendance = report.attendance ? ['ATTENDANCE', `School Opened: ${report.attendance.opened}`,
        `Present: ${report.attendance.present}`, `Absent: ${report.attendance.absent}`,
        report.attendance.throughDate ? `Through ${report.attendance.throughDate}` : 'Term has not started']
        : ['Attendance totals unavailable; check term dates in Configuration.'];
      const groupHeight = (rows: string[], w: number) => rows.reduce((sum, row) => sum + textHeight(row, w, 7.5, true) + 5, 0);
      const panelHeight = Math.max(74 + groupHeight(identity, colWidth), groupHeight(stats, colWidth), groupHeight(attendance, colWidth)) + 24;
      if (cursor + panelHeight > bottom) throw new Error('Student details are too long for the PDF.');
      doc.roundedRect(left, cursor, width, panelHeight, 3).fillAndStroke(light, '#e2e8f0');
      const photoY = cursor + 11;
      doc.rect(x1, photoY, 58, 58).lineWidth(0.5).strokeColor(border).stroke();
      if (photo) doc.image(photo, x1 + 1, photoY + 1, { fit: [56,56], align: 'center', valign: 'center' });
      else text('No photo', x1 + 2, photoY + 25, 54, 7, false, gray, 'center');
      const group = (rows: string[], x: number, y: number, attendanceGroup = false) => {
        for (let i = 0; i < rows.length; i++) {
          const isDate = attendanceGroup && i === rows.length - 1 && rows.length > 1;
          const size = isDate ? 6.5 : 7.5;
          text(rows[i], x, y, colWidth, size, !isDate, isDate ? gray : ink);
          y += textHeight(rows[i], colWidth, size, !isDate) + 5;
        }
      };
      group(identity, x1, photoY + 68); group(stats, x2, photoY); group(attendance, x3, photoY, true);
      cursor += panelHeight + 15;

      // Subject results occupy the left side and the two skills tables the right,
      // as on the report sheet. Long result lists continue on additional pages.
      ensure(248); // Both skills tables must fit before drawing any of them.
      const gap = 12, resultWidth = Math.floor((width - gap) * 0.66), skillX = left + resultWidth + gap;
      const skillWidth = width - resultWidth - gap, tableStart = cursor;
      const rating = (name: string) => String(report.skills.find(s => s.name === name)?.rating ?? 'N/A');
      const skillTable = (title: string, skills: string[], y: number) => {
        const rowHeight = 17, split = Math.floor(skillWidth * 0.72);
        const rows = [title, ...skills];
        for (let i = 0; i < rows.length; i++) {
          const rowY = y + i * rowHeight;
          if (i === 0) doc.rect(skillX, rowY, skillWidth, rowHeight).fill('#f1f5f9');
          doc.rect(skillX, rowY, skillWidth, rowHeight).lineWidth(0.45).strokeColor(border).stroke();
          line(skillX + split, rowY, skillX + split, rowY + rowHeight);
          const label = i === 0 ? title : rows[i] === 'Swimming' ? 'Aerobics' : rows[i];
          text(label, skillX + 4, rowY + 4, split - 8, 7, i === 0);
          text(i === 0 ? 'Rating' : rating(rows[i]), skillX + split + 2, rowY + 4, skillWidth - split - 4, 7, i === 0, ink, 'center');
        }
        return y + rows.length * rowHeight;
      };
      const firstPage = doc.page;
      const skillEnd1 = skillTable('Physical Skills', physical, tableStart);
      const skillEnd = skillTable('Affective Skills', affective, skillEnd1 + 10);
      const cols = [76,28,28,33,31,31,44,41,48];
      const scale = resultWidth / cols.reduce((a, b) => a + b, 0), widths = cols.map(v => v * scale);
      const labels = ['Subjects','CA 1\n(20)','CA 2\n(20)','Exam\n(60)','Total','Grade','Class\nAverage','Position','Remark'];
      let resultY = tableStart;
      const drawRow = (cells: string[], header = false) => {
        doc.font(header ? 'ReportBold' : 'Report').fontSize(header ? 6 : 6.4);
        const rowHeight = Math.max(header ? 25 : 18, ...cells.map((value, i) => doc.heightOfString(value || ' ', { width: widths[i] - 4 }) + 8));
        if (rowHeight > bottom - 90) throw new Error('A report subject is too long to fit safely in the PDF.');
        if (resultY + rowHeight > bottom) {
          newPage(); text('SUBJECT RESULTS (continued)', left, cursor, resultWidth, 9, true, navy);
          resultY = cursor + 17;
          drawRow(labels, true);
        }
        if (header) doc.rect(left, resultY, resultWidth, rowHeight).fill('#f1f5f9');
        let x = left;
        cells.forEach((value, i) => {
          doc.rect(x, resultY, widths[i], rowHeight).lineWidth(0.45).strokeColor(border).stroke();
          text(value, x + 2, resultY + 4, widths[i] - 4, header ? 6 : 6.4, header || (!header && (i === 0 || i === 4 || i === 5)),
            !header && (i === 0 || i === 5) ? navy : ink, i === 0 || i === cells.length - 1 ? 'left' : 'center');
          x += widths[i];
        });
        resultY += rowHeight;
      };
      drawRow(labels, true);
      for (const g of report.gradeRows) drawRow([g.subject,safeNumber(g.ca1),safeNumber(g.ca2),safeNumber(g.exam),safeNumber(g.total),g.letter || '-',g.classAverage.toFixed(1),ordinal(g.position),remark(g.total || 0)]);
      if (!report.gradeRows.length) drawRow(['No graded subjects','','','','','','','','']);
      // If the results crossed a page boundary, skills are on the first page.
      cursor = Math.max(resultY, doc.page === firstPage ? skillEnd : resultY) + 15;

      ensure(68);
      const panelW = (width - 12) / 2, panelY = cursor;
      for (const x of [left, left + panelW + 12]) doc.roundedRect(x, panelY, panelW, 56, 3).fillAndStroke(light, '#e2e8f0');
      text('COGNITIVE RATING:', left + 9, panelY + 8, panelW - 18, 7.5, true);
      text('A = 75-100, B = 65-74, C = 55-64,\nD = 45-54, E = 40-44, F = 0-39', left + 9, panelY + 22, panelW - 18, 7);
      text('SCALE:', left + panelW + 21, panelY + 8, panelW - 18, 7.5, true);
      text('5 - Very High     4 - High     3 - Average\n2 - Below Average     1 - Low', left + panelW + 21, panelY + 22, panelW - 18, 7);
      cursor += 68;
      const comment = (label: string, value: string) => {
        const labelW = 132, bodyW = width - labelW;
        const h = Math.max(textHeight(label, labelW, 8, true), textHeight(value || ' ', bodyW, 8)) + 10;
        ensure(h);
        text(label, left, cursor, labelW, 8, true); text(value || '', left + labelW, cursor, bodyW, 8, false, '#475569'); cursor += h;
      };
      comment("Class Teacher's Comment:", report.teacherComment);
      comment("Head Teacher's Comment:", report.headComment);
      ensure(20); text(`Resumption Date: ${report.resumption}`, left, cursor + 2, width, 8, true);
      doc.end();
    } catch (err) { reject(err); doc.end(); }
  });
}
