/**
 * Server-log-safe rendering of an address: keeps enough shape to recognise it
 * ("a***@domain.com") without exposing the full address in logs.
 */
export function maskEmail(value: unknown): string {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  const at = email.lastIndexOf('@');
  if (at < 1) return 'unknown';
  return `${email[0]}***@${email.slice(at + 1)}`;
}

export function normalizeEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  if (email.length < 3 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}
