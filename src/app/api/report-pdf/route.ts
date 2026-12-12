import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { loadDeliveryReport, stillFamilyViewable, ReportDeliveryError } from '@/lib/report-email-data';
import { createReportPdf, ReportPdfError } from '@/lib/report-pdf';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const noStore = { 'Cache-Control': 'private, no-store, max-age=0' };
export async function GET(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) return NextResponse.json({ success: false, error: 'Sign in required.' }, { status: 401, headers: noStore });
    const query = new URL(req.url).searchParams;
    const user = { id: session.user.id, role: session.user.role };
    const report = await loadDeliveryReport(user, { studentId: query.get('studentId') || '', classId: query.get('classId') || '', term: query.get('term') || '' }, false);
    const pdf = await createReportPdf(report);
    if (!await stillFamilyViewable(user, report)) return NextResponse.json({ success: false, error: 'Report access changed. Please reload the report.' }, { status: 403, headers: noStore });
    return new NextResponse(new Uint8Array(pdf), { headers: { ...noStore, 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="report-sheet.pdf"', 'X-Content-Type-Options': 'nosniff' } });
  } catch (error) {
    if (error instanceof ReportDeliveryError) return NextResponse.json({ success: false, error: error.message }, { status: error.status, headers: noStore });
    if (error instanceof ReportPdfError) return NextResponse.json({ success: false, error: error.message, code: error.code }, { status: 502, headers: noStore });
    console.error('Report PDF failed:', error instanceof Error ? error.name : 'unknown');
    return NextResponse.json({ success: false, error: 'Could not prepare the report PDF. Please ask the school administrator to check the report service.' }, { status: 500, headers: noStore });
  }
}
