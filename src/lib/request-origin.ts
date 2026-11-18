/**
 * Browser Origin protection for write routes.
 *
 * Next.js can construct request.url using its internal listener hostname. Use
 * the actual Host header when present, never X-Forwarded-Host. Deploy behind a
 * server/proxy that validates Host and the forwarded protocol. As before, an
 * absent Origin is accepted for non-browser clients and unit tests; callers
 * must still enforce authentication, authorization, and input validation.
 */
export function isSameRequestOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true;

  try {
    const source = new URL(origin);
    const target = new URL(request.url);
    if (!['http:', 'https:'].includes(source.protocol) ||
        source.protocol !== target.protocol ||
        source.username || source.password || source.pathname !== '/' ||
        source.search || source.hash) return false;

    const host = request.headers.get('host');
    if (host === null) return source.host === target.host;
    if (!host || /[\s,\\/@?#]/.test(host)) return false;

    const authority = new URL(`${source.protocol}//${host}`);
    if (authority.username || authority.password || authority.pathname !== '/' ||
        authority.search || authority.hash) return false;
    return source.host === authority.host;
  } catch {
    return false;
  }
}
