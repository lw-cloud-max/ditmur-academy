import { prisma } from '@/lib/prisma';

export const NEWSLETTER_SEND_LOCK_TTL_MS = 30 * 60 * 1000;

export type SendLock = { id: string; campaignId: string; startedAt: Date; expiresAt: Date };

/** One lock row per audience scope: the whole school, or a specific class selection. */
export function newsletterLockId(classIds: string[]): string {
  return classIds.length ? `newsletter:${[...classIds].sort().join(',')}` : 'newsletter:all';
}

/**
 * Cross-instance in-flight lock for newsletter sends. The previous lock lived
 * in one browser, so a second device could start a duplicate campaign. A
 * crashed or timed-out instance heals itself: the row expires via expiresAt.
 */
export async function acquireNewsletterSendLock(
  lockId: string,
  campaignId: string,
  now = Date.now(),
  ttlMs = NEWSLETTER_SEND_LOCK_TTL_MS
): Promise<{ acquired: true } | { acquired: false; lock: SendLock }> {
  const existing = await prisma.newsletterSendLock.findUnique({ where: { id: lockId } });
  if (existing && new Date(existing.expiresAt).getTime() > now) return { acquired: false, lock: existing };
  try {
    if (existing) await prisma.newsletterSendLock.delete({ where: { id: lockId } });
    await prisma.newsletterSendLock.create({
      data: { id: lockId, campaignId, startedAt: new Date(now), expiresAt: new Date(now + ttlMs) }
    });
    return { acquired: true };
  } catch (error) {
    if ((error as { code?: string })?.code === 'P2002') {
      const current = await prisma.newsletterSendLock.findUnique({ where: { id: lockId } });
      return { acquired: false, lock: current ?? existing ?? { id: lockId, campaignId: 'unknown', startedAt: new Date(now), expiresAt: new Date(now + ttlMs) } };
    }
    throw error;
  }
}

/** Release only our own campaign's lock: an expired lock may already belong to someone new. */
export async function releaseNewsletterSendLock(lockId: string, campaignId: string): Promise<void> {
  await prisma.newsletterSendLock.deleteMany({ where: { id: lockId, campaignId } });
}

export async function getActiveNewsletterLock(lockId: string, now = Date.now()): Promise<SendLock | null> {
  const existing = await prisma.newsletterSendLock.findUnique({ where: { id: lockId } });
  return existing && new Date(existing.expiresAt).getTime() > now ? existing : null;
}
