import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { isSameRequestOrigin } from '@/lib/request-origin';
import { getResendMailConfig, sendResendEmail } from '@/lib/resend-mail';
import { loadDeliveryReport, stillSendable, validateReportParams, ReportDeliveryError } from '@/lib/report-email-data';
import { createReportPdf } from '@/lib/report-pdf';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const noStore = { 'Cache-Control': 'private, no-store, max-age=0' };
const fail = (error: string, status: number, state = 'FAILED') => NextResponse.json({ success: false, status: state, error }, { status, headers: noStore });
function reportSettings() {
  const mail = getResendMailConfig();
  if (!mail.testEnabled || !mail.from || process.env.REPORT_EMAILS_ENABLED !== 'true') throw new ReportDeliveryError(503, 'Report email is not enabled. Ask the school administrator to configure and test email.');
  const raw = process.env.REPORT_APP_URL?.trim();
  if (!raw) throw new ReportDeliveryError(503, 'The secure report link is not configured. Contact the school administrator.');
  let url: URL;
  try { url = new URL(raw); } catch { throw new ReportDeliveryError(503, 'The secure report link is not configured correctly.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash || !url.hostname.includes('.')) {
    throw new ReportDeliveryError(503, 'The report link must be the school’s HTTPS site origin.');
  }
  return { from: mail.from, replyTo: mail.replyTo, appOrigin: url.origin };
}
async function actor() {
  const session = await auth();
  if (!session?.user?.id || !['ADMIN','STAFF'].includes(session.user.role)) throw new ReportDeliveryError(403, 'Only assigned class teachers and admins can email reports.');
  return { id: session.user.id, role: session.user.role };
}
function parseParams(raw: Record<string, unknown>) {
  const params = { studentId: typeof raw.studentId === 'string' ? raw.studentId : '', classId: typeof raw.classId === 'string' ? raw.classId : '', term: typeof raw.term === 'string' ? raw.term : '' };
  validateReportParams(params); return params;
}
function errorResponse(error: unknown) {
  if (error instanceof ReportDeliveryError) return fail(error.message, error.status);
  console.error('Report email preparation failed:', error instanceof Error ? error.name : 'unknown');
  return fail('Could not prepare the email. No email was sent.', 500);
}
export async function GET(req: Request) {
  try {
    const user = await actor(); const settings = reportSettings();
    const query = new URL(req.url).searchParams;
    const params = parseParams({ studentId: query.get('studentId'), classId: query.get('classId'), term: query.get('term') });
    const report = await loadDeliveryReport(user, params, true);
    return NextResponse.json({ success: true, data: { recipient: report.recipient, studentName: report.name, className: report.className, term: report.term, from: settings.from } }, { headers: noStore });
  } catch (error) { return errorResponse(error); }
}
export async function POST(req: Request) {
  let sendAttempted = false;
  try {
    const user = await actor();
    if (!isSameRequestOrigin(req)) return fail('Invalid request origin.', 403);
    const settings = reportSettings();
    let raw: unknown; try { raw = await req.json(); } catch { return fail('Invalid send request.', 400); }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fail('Invalid send request.', 400);
    const body = raw as Record<string, unknown>; const params = parseParams(body);
    if (body.confirmed !== true || typeof body.expectedRecipient !== 'string' || body.expectedRecipient.length > 254 ||
        typeof body.requestId !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(body.requestId)) return fail('Review the parent email and confirm the send.', 400);
    const report = await loadDeliveryReport(user, params, true);
    if (report.recipient !== body.expectedRecipient) return fail('The registered parent email changed. Review it again before sending.', 409);
    const pdf = await createReportPdf(report);
    if (pdf.length > 8_000_000) return fail('The report PDF is too large to email.', 413);
    if (!await stillSendable(user, report)) return fail('Approval, assignment or parent details changed. Reload the report and review before sending.', 409);
    const link = new URL(`/reportsheet/${encodeURIComponent(params.studentId)}`, settings.appOrigin);
    link.searchParams.set('classId', params.classId); link.searchParams.set('term', params.term);
    sendAttempted = true;
    const result = await sendResendEmail({ from: settings.from, to: [report.recipient], subject: 'Ditmur Academy report sheet',
      text: `Dear Parent or Guardian,\n\nPlease find the approved report sheet attached. You may also view it in the parent portal:\n${link.toString()}\nIf asked to sign in, sign in to your parent account, then open the link again. Portal access is subject to the school’s current approval.\n\nIf you did not expect this message, please contact the school.\n\nDitmur Academy`,
      ...(settings.replyTo ? { reply_to: settings.replyTo } : {}), attachments: [{ filename: 'report-sheet.pdf', content: pdf.toString('base64') }]
    }, `report-${body.requestId}`);
    if (!result.success) return fail(result.error || 'Email could not be confirmed.', 502, result.status);
    return NextResponse.json({ success: true, data: { status: 'ACCEPTED' }, message: 'Accepted by the email service. This does not confirm inbox delivery.' }, { headers: noStore });
  } catch (error) {
    if (sendAttempted) return fail('Email outcome is uncertain. Check email service logs before retrying.', 502, 'UNKNOWN');
    return errorResponse(error);
  }
}
