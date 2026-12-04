/**
 * Which pages may talk to the community builds API from a browser.
 *
 * The sign-in popup hands a builds token to its opener, so the opener must be
 * exactly the site of the list the token is for. With BUILDS_ORIGINS unset that
 * is `https://<dn>.pit.world` (the relay a Moshpit name's launch page lives on)
 * or `https://<dn>` itself: the same two hosts siteHostFor accepts, without its
 * "any subdomain of the name" rule. With BUILDS_ORIGINS set (comma separated
 * hosts) the host must also be on that list. There are no wildcards, and
 * gateway.c0mpute.com is refused even when listed: every site anyone publishes
 * there shares that one origin.
 */
const SHARED_HOSTS = new Set(["gateway.c0mpute.com"]);

// Read by a computed name: Next.js can compile a literal process.env.NAME that
// is absent at build time in as undefined.
const runtimeEnv = (name: string): string => process.env[String(name)] || "";

/** BUILDS_ORIGINS as exact lowercase hosts; entries that are not a plain host are dropped. */
export function configuredBuildsHosts(raw: string = runtimeEnv("BUILDS_ORIGINS")): string[] {
  return raw.split(",").map((s) => s.trim().toLowerCase()).filter((h) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(h) && !SHARED_HOSTS.has(h));
}

function httpsHost(origin: string | null | undefined): { origin: string; host: string } | null {
  if (!origin) return null;
  let u: URL;
  try { u = new URL(origin); } catch { return null; }
  if (u.protocol !== "https:" || u.pathname !== "/" || u.search || u.hash || u.username || u.password || u.port) return null;
  const host = u.hostname.toLowerCase();
  if (SHARED_HOSTS.has(host)) return null;
  return { origin: u.origin, host };
}

/** The opener origin a builds token for `dn` may be posted to, else null. */
export function allowedBuildsOrigin(origin: string | null | undefined, dn: string | null | undefined): string | null {
  const o = httpsHost(origin);
  if (!o || !dn) return null;
  if (o.host !== `${dn}.pit.world` && o.host !== dn) return null;
  const listed = configuredBuildsHosts();
  if (listed.length && !listed.includes(o.host)) return null;
  return o.origin;
}

/**
 * The Origin a builds API response may be read from, for CORS. The list is not
 * known at preflight, so this is by host shape: an exact BUILDS_ORIGINS entry
 * when that is set, else a pit.world relay host (`<name>.pit.world`). The
 * routes authorise by bearer credential, never by cookie, so this only decides
 * which pages can read the answer.
 */
export function buildsCorsOrigin(origin: string | null | undefined): string | null {
  const o = httpsHost(origin);
  if (!o) return null;
  const listed = configuredBuildsHosts();
  if (listed.length) return listed.includes(o.host) ? o.origin : null;
  return o.host.endsWith(".pit.world") && o.host.split(".").length >= 4 ? o.origin : null;
}

/** CORS headers for one request: the allowed Origin echoed back, or none at all. */
export function buildsCors(origin: string | null | undefined): Record<string, string> {
  const ok = buildsCorsOrigin(origin);
  return {
    Vary: "Origin",
    ...(ok
      ? {
          "Access-Control-Allow-Origin": ok,
          "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, Authorization",
          "Access-Control-Max-Age": "600",
        }
      : {}),
  };
}
