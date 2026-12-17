export type ResendMailConfig = {
  configured: boolean;
  testEnabled: boolean;
  newsletterEnabled: boolean;
  from: string | null;
  fromCodes: string | null;
  replyTo: string;
  reason: string;
};

export type ResendEmail = {
  from: string;
  to: string[];
  subject: string;
  text: string;
  html?: string;
  reply_to?: string;
  attachments?: { filename: string; content: string }[];
};

export type ResendSendResult = {
  success: boolean;
  status: 'ACCEPTED' | 'FAILED' | 'UNKNOWN';
  id?: string;
  error?: string;
};

export function getResendMailConfig(): ResendMailConfig {
  const key = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim() || null;
  // Optional dedicated sender for transactional mail (sign-in codes) so codes
  // do not share reputation with bulk newsletter traffic. Falls back to EMAIL_FROM.
  const fromCodes = process.env.EMAIL_FROM_CODES?.trim() || from;
  const replyTo = process.env.EMAIL_REPLY_TO?.trim() || 'ditmuracademy@gmail.com';
  const configured = !!key && !!from;
  const testEnabled = configured && process.env.RESEND_EMAILS_ENABLED === 'true';
  const newsletterEnabled = testEnabled && process.env.RESEND_NEWSLETTER_ENABLED === 'true';
  const reason = !key ? 'RESEND_API_KEY is not configured.'
    : !from ? 'EMAIL_FROM is not configured.'
      : !testEnabled ? 'Email sending is off until RESEND_EMAILS_ENABLED=true is set in Vercel.'
        : !newsletterEnabled ? 'Test email is enabled. Parent newsletters remain off until RESEND_NEWSLETTER_ENABLED=true is set after the test.'
          : 'Resend email and newsletter sending are enabled.';
  return { configured, testEnabled, newsletterEnabled, from, fromCodes, replyTo, reason };
}

const RATE_LIMIT_RETRIES = 2;

async function sendRequest(path: string, payload: unknown, idempotencyKey?: string): Promise<ResendSendResult> {
  const key = process.env.RESEND_API_KEY?.trim();
  if (!key) return { success: false, status: 'FAILED', error: 'Resend is not configured.' };
  try {
    let response: Response | null = null;
    for (let attempt = 0; ; attempt += 1) {
      response = await fetch(`https://api.resend.com${path}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
          ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {})
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(20_000)
      });
      // Resend allows roughly two requests per second per key. A 429 means the
      // request was refused before any processing, so waiting and replaying is
      // safe: it cannot duplicate a delivery, with or without an idempotency key.
      if (response.status === 429 && attempt < RATE_LIMIT_RETRIES) {
        const retryAfter = Number(response.headers.get('retry-after'));
        const waitSeconds = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 10) : 2 * (attempt + 1);
        await new Promise(resolve => setTimeout(resolve, waitSeconds * 1000));
        continue;
      }
      break;
    }
    const data = await response.json().catch(() => null) as { id?: unknown; data?: unknown[]; message?: unknown } | null;
    if (!response.ok) {
      // A conflict for an idempotency key can mean an earlier request is still
      // processing or used the same key. Treat it as uncertain, never invite
      // an immediate retry that might deliver the same report twice.
      const uncertain = response.status >= 500 || (response.status === 409 && !!idempotencyKey);
      return {
        success: false,
        status: uncertain ? 'UNKNOWN' : 'FAILED',
        error: uncertain
          ? 'Resend’s response was uncertain. Check the Resend email logs before retrying.'
          : response.status === 429
            ? 'Resend rate-limited this send (HTTP 429) even after automatic waiting. Wait a minute, then retry the same campaign — accepted recipients will not be duplicated.'
            : `Resend rejected the request (HTTP ${response.status}). Check the sender/domain configuration.`
      };
    }
    if (path === '/emails/batch') {
      const ids = Array.isArray(data?.data) ? data.data.filter((item): item is { id: string } => !!item && typeof item === 'object' && typeof (item as {id?: unknown}).id === 'string') : [];
      if (!ids.length) return { success: false, status: 'UNKNOWN', error: 'Resend returned no batch IDs. Check the Resend logs before retrying.' };
      return { success: true, status: 'ACCEPTED', id: ids.map(item => item.id).join(',') };
    }
    if (typeof data?.id !== 'string' || !data.id) return { success: false, status: 'UNKNOWN', error: 'Resend returned an unexpected response. Check the email logs before retrying.' };
    return { success: true, status: 'ACCEPTED', id: data.id };
  } catch (error) {
    console.error('Resend request failed:', error instanceof Error ? error.name : 'unknown');
    return { success: false, status: 'UNKNOWN', error: 'Email outcome may be unknown. Check Resend logs before retrying.' };
  }
}

export function sendResendEmail(email: ResendEmail, idempotencyKey?: string) {
  return sendRequest('/emails', email, idempotencyKey);
}

export function sendResendBatch(emails: ResendEmail[], idempotencyKey: string) {
  return sendRequest('/emails/batch', emails, idempotencyKey);
}

export function isValidEmailAddress(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}
