import { createHash, randomInt } from 'crypto';
import { prisma } from '@/lib/prisma';
import { normalizeEmail } from '@/lib/normalize-email';

export const PARENT_SIGNIN_CODE_TTL_MS = 10 * 60 * 1000;
export const PARENT_SIGNIN_CODE_COOLDOWN_MS = 60 * 1000;
export const PARENT_SIGNIN_CODE_MAX_ATTEMPTS = 5;
export const PARENT_SIGNIN_CODE_MAX_ACTIVE = 3;

export type ParentSigninUser = {
  id: string;
  name: string;
  email: string;
  role: 'PARENT';
  mustChangePassword: boolean;
  sessionVersion: number;
};

export type ParentSigninCodeRequestResult = {
  sent: boolean;
  reason: 'no-match' | 'cooldown' | 'too-many-active' | 'sent';
  code?: string;
  parentId?: string;
  email?: string;
};

function codeHash(code: string): string {
  return createHash('sha256').update(`ditmur-parent-signin:${code}`).digest('hex');
}

export function generateParentSigninCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

// Process-local request throttling, mirroring the password-reset limiter. The
// database cooldown below is the cross-instance backstop; this only blunts
// burst abuse against one instance.
const EMAIL_WINDOW_MS = 15 * 60 * 1000;
const EMAIL_MAX_PER_WINDOW = 3;
const IP_WINDOW_MS = 10 * 60 * 1000;
const IP_MAX_PER_WINDOW = 5;
const buckets = new Map<string, { startsAt: number; count: number }>();

function consume(key: string, windowMs: number, limit: number, now: number): boolean {
  const startsAt = Math.floor(now / windowMs) * windowMs;
  const previous = buckets.get(key);
  if (!previous || previous.startsAt !== startsAt) {
    buckets.set(key, { startsAt, count: 1 });
    return true;
  }
  if (previous.count >= limit) return false;
  previous.count += 1;
  return true;
}

/** Best-effort process-local protection; the DB cooldown adds cross-instance limits. */
export function allowParentSigninCodeRequest(ip: string, email: unknown, now = Date.now()): boolean {
  const normalized = normalizeEmail(email);
  if (!normalized) return false;
  if (buckets.size > 2_000) {
    for (const [key, bucket] of buckets) {
      if (now - bucket.startsAt > Math.max(IP_WINDOW_MS, EMAIL_WINDOW_MS) * 2) buckets.delete(key);
    }
    while (buckets.size > 1_500) buckets.delete(buckets.keys().next().value!);
  }
  const emailKey = createHash('sha256').update(normalized).digest('hex');
  const safeIp = (ip || 'unknown').slice(0, 100);
  const emailAllowed = consume(`parent-code-email:${emailKey}`, EMAIL_WINDOW_MS, EMAIL_MAX_PER_WINDOW, now);
  const ipAllowed = consume(`parent-code-ip:${safeIp}`, IP_WINDOW_MS, IP_MAX_PER_WINDOW, now);
  return emailAllowed && ipAllowed;
}

/** Parent emails are not unique in the database; ambiguous matches must never be guessed. */
export async function findUniqueParentByEmail(value: unknown) {
  const email = normalizeEmail(value);
  if (!email) return null;
  const parents = await prisma.parent.findMany({
    where: { email: { equals: email, mode: 'insensitive' } },
    take: 2,
    select: { id: true, fullName: true, email: true, password: true, mustChangePassword: true, sessionVersion: true }
  });
  if (parents.length !== 1) return null;
  return parents[0];
}

export async function requestParentSigninCode(email: unknown, now = Date.now()): Promise<ParentSigninCodeRequestResult> {
  const parent = await findUniqueParentByEmail(email);
  if (!parent || !parent.email) return { sent: false, reason: 'no-match' };
  const active = await prisma.parentSigninCode.findMany({
    where: { parentId: parent.id, consumedAt: null, expiresAt: { gt: new Date(now) } },
    orderBy: { createdAt: 'desc' },
    take: PARENT_SIGNIN_CODE_MAX_ACTIVE
  });
  if (active.length >= PARENT_SIGNIN_CODE_MAX_ACTIVE) return { sent: false, reason: 'too-many-active' };
  if (active[0] && now - new Date(active[0].createdAt).getTime() < PARENT_SIGNIN_CODE_COOLDOWN_MS) {
    return { sent: false, reason: 'cooldown' };
  }
  const code = generateParentSigninCode();
  await prisma.parentSigninCode.create({
    data: { parentId: parent.id, codeHash: codeHash(code), expiresAt: new Date(now + PARENT_SIGNIN_CODE_TTL_MS), createdAt: new Date(now) }
  });
  return { sent: true, reason: 'sent', code, parentId: parent.id, email: parent.email };
}

/**
 * Verify and consume a six-digit code. Returns the parent session user on
 * success, null on any failure. Wrong guesses burn an attempt on the newest
 * live code; combined with the request limiter this keeps guessing budgets
 * tiny (at most a few codes per window, five guesses each) against a
 * million-value code space.
 */
export async function consumeParentSigninCode(email: unknown, code: unknown, now = Date.now()): Promise<ParentSigninUser | null> {
  const normalized = normalizeEmail(email);
  if (!normalized || typeof code !== 'string' || !/^\d{6}$/.test(code.trim())) return null;
  const parent = await findUniqueParentByEmail(normalized);
  if (!parent || !parent.email) return null;
  const live = await prisma.parentSigninCode.findMany({
    where: { parentId: parent.id, consumedAt: null, expiresAt: { gt: new Date(now) } },
    orderBy: { createdAt: 'desc' },
    take: 1
  });
  const newest = live[0];
  if (!newest || newest.attempts >= PARENT_SIGNIN_CODE_MAX_ATTEMPTS) return null;
  const matches = await prisma.parentSigninCode.findMany({
    where: { parentId: parent.id, codeHash: codeHash(code.trim()), consumedAt: null, expiresAt: { gt: new Date(now) } },
    orderBy: { createdAt: 'desc' },
    take: 1
  });
  const match = matches[0];
  if (!match) {
    await prisma.parentSigninCode.update({ where: { id: newest.id }, data: { attempts: newest.attempts + 1 } });
    return null;
  }
  await prisma.parentSigninCode.update({ where: { id: match.id }, data: { consumedAt: new Date(now) } });
  return {
    id: parent.id,
    name: parent.fullName,
    email: parent.email,
    role: 'PARENT',
    // A code proves email ownership only. Parents who still carry a temporary
    // password keep the normal change-password rule; password-less (Google)
    // households are not forced into a password they never set.
    mustChangePassword: parent.password ? parent.mustChangePassword : false,
    sessionVersion: parent.sessionVersion
  };
}
