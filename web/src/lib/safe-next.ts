/**
 * Only allow in-app paths as post-login redirects (?next=). Anything that could
 * leave the site is refused: other hosts, other schemes, "//host", backslashes
 * (browsers read "\" as "/") and control characters (browsers drop tab and
 * newline, so "/\t/evil.com" would become "//evil.com"). What comes back is
 * rebuilt from the parsed URL, so it is always a path on this site.
 */
export function safeNext(next: string | null | undefined, origin?: string): string | null {
  if (!next || !next.startsWith("/")) return null;
  // eslint-disable-next-line no-control-regex -- matching control characters is the point
  if (/[\u0000-\u001f\u007f\\]/.test(next)) return null;
  const base = origin ?? (typeof window !== "undefined" ? window.location.origin : "");
  if (!base) return null;
  let url: URL;
  try {
    url = new URL(next, base);
  } catch {
    return null;
  }
  if (url.origin !== new URL(base).origin) return null;
  const path = url.pathname + url.search + url.hash;
  // "/.//evil.com" parses to the path "//evil.com", which a browser would read as another host.
  if (!path.startsWith("/") || path.startsWith("//")) return null;
  if (path.startsWith("/login")) return null;
  return path;
}
