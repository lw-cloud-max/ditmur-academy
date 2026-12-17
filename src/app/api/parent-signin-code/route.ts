import { NextResponse } from 'next/server';
import { getResendMailConfig, sendResendEmail } from '@/lib/resend-mail';
import { allowParentSigninCodeRequest, requestParentSigninCode } from '@/lib/parent-signin-code';
import { maskEmail } from '@/lib/normalize-email';

export const dynamic = 'force-dynamic';
const noStore = { 'Cache-Control': 'private, no-store, max-age=0' };
// Identical wording whether or not the address exists, so the endpoint cannot
// be used to enumerate parent emails.
const GENERIC_MESSAGE = 'If that email is registered to a parent account, a six-digit sign-in code is on its way. It expires in 10 minutes. Check the spam folder if it does not arrive.';

export async function POST(req: Request) {
  try {
    const origin = req.headers.get('origin');
    if (origin && new URL(origin).host !== new URL(req.url).host) {
      return NextResponse.json({ success: false, error: 'Request origin not allowed' }, { status: 403, headers: noStore });
    }
    const config = getResendMailConfig();
    if (!config.testEnabled || !config.from) {
      return NextResponse.json({ success: false, error: config.reason }, { status: 503, headers: noStore });
    }
    const raw: unknown = await req.json();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return NextResponse.json({ success: false, error: 'Invalid sign-in code request' }, { status: 400, headers: noStore });
    }
    const email = typeof (raw as Record<string, unknown>).email === 'string' ? (raw as Record<string, unknown>).email as string : '';
    const ip = (req.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim();
    if (!allowParentSigninCodeRequest(ip, email)) {
      return NextResponse.json({ success: false, error: 'Too many sign-in code requests. Wait a few minutes and try again.' }, { status: 429, headers: noStore });
    }
    const result = await requestParentSigninCode(email);
    if (result.sent && result.code && result.email) {
      const text = `Your Ditmur Academy parent sign-in code is: ${result.code}\n\nIt expires in 10 minutes and can be used once. If you did not request it, ignore this email; your account stays safe.\n\nDitmur Academy — Cultivating Excellence and Discipline.`;
      const send = await sendResendEmail({
        from: config.fromCodes || config.from!, to: [result.email], subject: 'Your Ditmur Academy sign-in code', text,
        ...(config.replyTo ? { reply_to: config.replyTo } : {})
        // Keyed to the 60s cooldown window so two serverless instances cannot
        // deliver the same code email twice.
      }, `ditmur-parent-code-${result.parentId}-${Math.floor(Date.now() / 60_000)}`);
      if (!send.success) console.error('Parent sign-in code email not accepted:', send.status, 'for', maskEmail(result.email));
    } else if (result.reason !== 'cooldown') {
      // The HTTP response stays generic by design so the endpoint cannot
      // enumerate parent emails; the masked log is the office's diagnostic.
      console.warn(`Parent sign-in code not sent (${result.reason}) for`, maskEmail(email));
    }
    return NextResponse.json({ success: true, message: GENERIC_MESSAGE }, { headers: noStore });
  } catch (error) {
    console.error('Parent sign-in code request failed:', error instanceof Error ? error.name : 'unknown');
    return NextResponse.json({ success: false, error: 'Could not process the sign-in code request. Try again in a minute.' }, { status: 500, headers: noStore });
  }
}
