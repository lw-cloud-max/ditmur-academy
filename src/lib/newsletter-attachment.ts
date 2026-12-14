import { createHash, createHmac } from 'node:crypto';

export const MAX_NEWSLETTER_ATTACHMENT_BYTES = 2 * 1024 * 1024;
export const ATTACHMENT_RECIPIENT_CHUNK = 5;
export type NewsletterAttachment = { filename: string; content: string };

// A keyed digest lets the super-admin reconfirm the exact audience without
// revealing email addresses in the API response or the browser state.
export function newsletterAudienceFingerprint(emails: string[], secret: string): string {
  return createHmac('sha256', secret).update('newsletter-audience-v1\0').update(JSON.stringify(emails.map(e => e.toLowerCase()).sort())).digest('hex');
}
export function recipientIdempotencyKey(campaign: string, email: string): string {
  return `newsletter-${campaign}-${createHash('sha256').update(email.toLowerCase()).digest('hex').slice(0, 32)}`;
}

export function parseNewsletterAttachment(value: unknown): NewsletterAttachment | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.filename !== 'string' || typeof raw.content !== 'string' ||
      !/^[A-Za-z0-9][A-Za-z0-9 _().-]{0,100}\.(pdf|png|jpe?g)$/i.test(raw.filename) ||
      raw.content.length === 0 || raw.content.length > Math.ceil(MAX_NEWSLETTER_ATTACHMENT_BYTES / 3) * 4 ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(raw.content)) return null;
  const bytes = Buffer.from(raw.content, 'base64');
  if (!bytes.length || bytes.length > MAX_NEWSLETTER_ATTACHMENT_BYTES || bytes.toString('base64') !== raw.content) return null;
  const ext = raw.filename.toLowerCase().split('.').pop();
  const isPdf = bytes.subarray(0, 5).equals(Buffer.from('%PDF-'));
  const isPng = bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (!((ext === 'pdf' && isPdf) || (ext === 'png' && isPng) || ((ext === 'jpg' || ext === 'jpeg') && isJpeg))) return null;
  return { filename: raw.filename, content: raw.content };
}
