import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { isSuperAdmin } from '@/lib/permissions';
import { getResendMailConfig, isValidEmailAddress, sendResendBatch, sendResendEmail, type ResendEmail } from '@/lib/resend-mail';
import { ATTACHMENT_RECIPIENT_CHUNK, newsletterAudienceFingerprint, parseNewsletterAttachment, recipientIdempotencyKey } from '@/lib/newsletter-attachment';
import { acquireNewsletterSendLock, getActiveNewsletterLock, newsletterLockId, releaseNewsletterSendLock } from '@/lib/send-lock';

export const dynamic = 'force-dynamic';
const noStore = { 'Cache-Control': 'private, no-store, max-age=0' };
const BATCH_SIZE = 100;
const MAX_RECIPIENTS = 500;

type Audience = { emails: string[]; activeParentRecords: number; missingEmails: number; duplicateEmails: number };
async function getAudience(classIds: string[] = []): Promise<Audience> {
  const parents = await prisma.parent.findMany({
    where: { students: { some: { status: 'ACTIVE', ...(classIds.length ? { classId: { in: classIds } } : {}) } } },
    select: { email: true }
  });
  const unique = new Map<string, string>();
  let missingEmails = 0;
  for (const parent of parents) {
    const email = parent.email?.trim();
    if (!email || !isValidEmailAddress(email)) { missingEmails += 1; continue; }
    const key = email.toLowerCase();
    if (!unique.has(key)) unique.set(key, email);
  }
  return { emails: Array.from(unique.values()), activeParentRecords: parents.length,
    missingEmails, duplicateEmails: Math.max(0, parents.length - missingEmails - unique.size) };
}
function maskEmail(email: string) {
  const [local, domain] = email.split('@');
  return `${local.slice(0, 1)}***@${domain}`;
}
/** Empty list means the whole school; null means the input is unusable. */
function parseClassIds(value: unknown): string[] | null {
  if (value === undefined || value === null || value === '') return [];
  const list = Array.isArray(value) ? value : String(value).split(',');
  const ids = Array.from(new Set(list.map(item => typeof item === 'string' ? item.trim() : '').filter(Boolean)));
  return ids.length > 200 ? null : ids;
}
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char] || char));

export async function GET(req: Request) {
  try {
    if (!isSuperAdmin(await auth())) return NextResponse.json({ success: false, error: 'Super admin required' }, { status: 403, headers: noStore });
    const classIds = parseClassIds(new URL(req.url).searchParams.get('classIds'));
    if (!classIds) return NextResponse.json({ success: false, error: 'Too many classes selected' }, { status: 400, headers: noStore });
    const [audience, classes, lock] = await Promise.all([
      getAudience(classIds),
      prisma.class.findMany({ select: { id: true, name: true, level: true }, orderBy: [{ level: 'asc' }, { name: 'asc' }] }),
      getActiveNewsletterLock(newsletterLockId(classIds))
    ]);
    const audienceSecret = process.env.AUTH_SECRET?.trim() || null;
    return NextResponse.json({ success: true, data: {
      activeParentRecords: audience.activeParentRecords,
      uniqueRecipients: audience.emails.length,
      duplicateEmailRecords: audience.duplicateEmails,
      parentsWithoutEmail: audience.missingEmails,
      sampleMaskedRecipients: audience.emails.slice(0, 12).map(maskEmail),
      audienceFingerprint: audienceSecret ? newsletterAudienceFingerprint(audience.emails, audienceSecret) : null,
      scopeClassIds: classIds,
      classes,
      activeSendLock: lock ? { campaignId: lock.campaignId, startedAt: lock.startedAt } : null
    } }, { headers: noStore });
  } catch (error) {
    console.error('Newsletter audience preview failed:', error instanceof Error ? error.name : 'unknown');
    return NextResponse.json({ success: false, error: 'Could not preview newsletter recipients' }, { status: 500, headers: noStore });
  }
}

export async function POST(req: Request) {
  try {
    const session = await auth();
    if (!isSuperAdmin(session)) return NextResponse.json({ success: false, error: 'Super admin required' }, { status: 403, headers: noStore });
    const origin = req.headers.get('origin');
    if (origin && new URL(origin).host !== new URL(req.url).host) return NextResponse.json({ success: false, error: 'Request origin not allowed' }, { status: 403, headers: noStore });
    const config = getResendMailConfig();
    if (!config.newsletterEnabled || !config.from) return NextResponse.json({ success: false, error: config.reason }, { status: 503, headers: noStore });
    const raw: unknown = await req.json();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return NextResponse.json({ success: false, error: 'Invalid newsletter request' }, { status: 400, headers: noStore });
    const body = raw as Record<string, unknown>;
    const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    const expectedCount = typeof body.expectedRecipientCount === 'number' ? body.expectedRecipientCount : -1;
    const campaignId = typeof body.campaignId === 'string' ? body.campaignId : '';
    if (!subject || subject.length > 150 || !text || text.length > 5000 || expectedCount < 1 ||
        !/^[A-Za-z0-9-]{12,80}$/.test(campaignId) || body.confirmed !== true || body.consent !== true) {
      return NextResponse.json({ success: false, error: 'Enter a subject/message, review the audience, and explicitly confirm the school-approved send.' }, { status: 400, headers: noStore });
    }

    const hasAttachment = body.attachment !== undefined && body.attachment !== null;
    const attachment = hasAttachment ? parseNewsletterAttachment(body.attachment) : null;
    if (hasAttachment && !attachment) {
      return NextResponse.json({ success: false, error: 'Attachment must be a PDF, PNG or JPG file of 2 MB or less.' }, { status: 400, headers: noStore });
    }
    const audienceSecret = process.env.AUTH_SECRET?.trim() || null;
    if (attachment && !audienceSecret) {
      return NextResponse.json({ success: false, error: 'Attachment sends need the audience check code (AUTH_SECRET) configured. Reload this page after it is set.' }, { status: 503, headers: noStore });
    }

    const classIds = parseClassIds(body.classIds);
    if (!classIds) {
      return NextResponse.json({ success: false, error: 'Too many classes selected' }, { status: 400, headers: noStore });
    }
    if (classIds.length) {
      const known = await prisma.class.findMany({ select: { id: true } });
      const knownIds = new Set(known.map(item => item.id));
      if (classIds.some(id => !knownIds.has(id))) {
        return NextResponse.json({ success: false, error: 'The class selection includes classes that no longer exist. Reload the audience and try again.' }, { status: 409, headers: noStore });
      }
    }
    const lockId = newsletterLockId(classIds);
    const locked = await acquireNewsletterSendLock(lockId, campaignId);
    if (!locked.acquired) {
      return NextResponse.json({ success: false,
        error: `A newsletter send for this audience is already in progress (started ${new Date(locked.lock.startedAt).toISOString()}). Wait for it to finish or check Resend logs before starting another.`,
        data: { lock: { campaignId: locked.lock.campaignId, startedAt: locked.lock.startedAt } } }, { status: 409, headers: noStore });
    }
    try {
    const audience = await getAudience(classIds);
    if (audience.emails.length !== expectedCount) {
      return NextResponse.json({ success: false, error: 'The active Parent email audience changed since preview. Review the new count before sending.',
        data: { uniqueRecipients: audience.emails.length, duplicateEmailRecords: audience.duplicateEmails, parentsWithoutEmail: audience.missingEmails } },
        { status: 409, headers: noStore });
    }
    if (!audience.emails.length || audience.emails.length > MAX_RECIPIENTS) {
      return NextResponse.json({ success: false, error: `Newsletter recipient count must be between 1 and ${MAX_RECIPIENTS}.` }, { status: 409, headers: noStore });
    }

    const footer = `\n\n—\nDitmur Academy\nCultivating Excellence and Discipline.\nFor replies or communication preferences: ${config.replyTo}`;
    const message = `${text}${footer}`;
    const htmlMessage = `<div style="font-family:Arial,sans-serif;line-height:1.6;white-space:normal">${escapeHtml(text).split(/\r?\n/).map(line => `<p>${line || '&nbsp;'}</p>`).join('')}<hr><p><strong>Ditmur Academy</strong><br>Cultivating Excellence and Discipline.<br>For replies or communication preferences: <a href="mailto:${escapeHtml(config.replyTo)}">${escapeHtml(config.replyTo)}</a></p></div>`;
    if (attachment && audienceSecret) {
      // Resend's batch endpoint does not accept attachments, so an attachment
      // campaign goes out one recipient at a time in small chunks, each with a
      // per-recipient idempotency key: retrying the same campaign after a
      // partial failure cannot deliver a second copy to anyone already sent.
      const fingerprint = newsletterAudienceFingerprint(audience.emails, audienceSecret);
      const expectedFingerprint = typeof body.expectedAudienceFingerprint === 'string' ? body.expectedAudienceFingerprint : '';
      if (expectedFingerprint !== fingerprint) {
        return NextResponse.json({ success: false, error: 'The recipient list changed since it was reviewed. Reload the audience, confirm the check code, and try again.',
          data: { uniqueRecipients: audience.emails.length, audienceFingerprint: fingerprint } }, { status: 409, headers: noStore });
      }
      let attachmentAccepted = 0;
      for (let start = 0; start < audience.emails.length; start += ATTACHMENT_RECIPIENT_CHUNK) {
        const chunk = audience.emails.slice(start, start + ATTACHMENT_RECIPIENT_CHUNK);
        const results = await Promise.all(chunk.map(to => sendResendEmail({
          from: config.from!, to: [to], subject, text: message, html: htmlMessage,
          ...(config.replyTo ? { reply_to: config.replyTo } : {}),
          attachments: [{ filename: attachment.filename, content: attachment.content }]
        }, recipientIdempotencyKey(campaignId, to))));
        let firstFailure: { index: number; result: (typeof results)[number] } | null = null;
        for (const [index, result] of results.entries()) {
          if (result.success) { attachmentAccepted += 1; continue; }
          if (!firstFailure) firstFailure = { index, result };
        }
        if (firstFailure) {
          return NextResponse.json({ success: false, status: firstFailure.result.status, partial: attachmentAccepted > 0,
            accepted: attachmentAccepted, total: audience.emails.length,
            error: `${firstFailure.result.error || 'Resend did not confirm an attachment email.'} The attachment send stopped at recipient ${start + firstFailure.index + 1} of ${audience.emails.length}. Per-recipient safety keys mean retrying this campaign will not duplicate accepted emails; check Resend logs first.` },
            { status: 502, headers: noStore });
        }
      }
      return NextResponse.json({ success: true, data: { accepted: attachmentAccepted, total: audience.emails.length, withAttachment: true, scopeClassIds: classIds },
        message: `Resend accepted ${attachmentAccepted} of ${audience.emails.length} attachment email(s). Acceptance is not proof of inbox delivery; check Resend logs.` }, { headers: noStore });
    }
    let accepted = 0;
    for (let start = 0, batchNumber = 0; start < audience.emails.length; start += BATCH_SIZE, batchNumber += 1) {
      const chunk = audience.emails.slice(start, start + BATCH_SIZE);
      const messages: ResendEmail[] = chunk.map(to => ({
        from: config.from!, to: [to], subject, text: message, html: htmlMessage,
        ...(config.replyTo ? { reply_to: config.replyTo } : {})
      }));
      const result = await sendResendBatch(messages, `ditmur-newsletter-${campaignId}-${batchNumber}`);
      if (!result.success) {
        return NextResponse.json({ success: false, status: result.status, partial: accepted > 0,
          accepted, total: audience.emails.length,
          error: `${result.error || 'Resend did not confirm this batch.'} Check Resend logs before retrying; earlier batches may already have been accepted.` },
          { status: 502, headers: noStore });
      }
      accepted += result.id ? result.id.split(',').filter(Boolean).length : chunk.length;
    }
    return NextResponse.json({ success: true, data: { accepted, total: audience.emails.length, scopeClassIds: classIds },
      message: `Resend accepted ${accepted} of ${audience.emails.length} email(s). This does not confirm inbox delivery; check Resend logs.` }, { headers: noStore });
    } finally {
      await releaseNewsletterSendLock(lockId, campaignId);
    }
  } catch (error) {
    console.error('Newsletter send failed:', error instanceof Error ? error.name : 'unknown');
    return NextResponse.json({ success: false, status: 'UNKNOWN', error: 'Newsletter outcome may be unknown. Check Resend logs before retrying.' }, { status: 500, headers: noStore });
  }
}
