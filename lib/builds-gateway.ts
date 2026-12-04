/**
 * The two things the builds registry reads from the c0mpute gateway, both on
 * one fixed host: a site's claim file and the gateway's site listing.
 *
 * Nothing here takes a URL from a caller. The site id is checked against
 * SITE_ID before it goes into a path, redirects are never followed, the wait
 * is short and the body is capped.
 */
export const GATEWAY = "https://gateway.c0mpute.com";
export const SITE_ID = /^[0-9a-f]{20}$/;
export const MAX_SITE_BYTES = 25 * 1024 * 1024;
const CLAIM_MAX_BYTES = 4096;
const LISTING_MAX_BYTES = 8 * 1024 * 1024;
const LISTING_TTL_MS = 60_000;

export const previewUrl = (siteId: string) => `${GATEWAY}/s/${siteId}/`;

/** The response body as text, or null when it is larger than `max` bytes. */
async function cappedText(res: Response, max: number): Promise<string | null> {
  if (Number(res.headers.get("content-length") || 0) > max) return null;
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { await reader.cancel().catch(() => {}); return null; }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * `.well-known/pit-build.txt` of one site, or null when it is missing, too
 * large, a redirect, or the gateway did not answer in time.
 */
export async function fetchClaimFile(siteId: string, timeoutMs = 5000): Promise<string | null> {
  if (!SITE_ID.test(siteId)) return null;
  try {
    const res = await fetch(`${GATEWAY}/s/${siteId}/.well-known/pit-build.txt`, {
      redirect: "manual",
      headers: { accept: "text/plain" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.status !== 200) return null;
    return await cappedText(res, CLAIM_MAX_BYTES);
  } catch {
    return null;
  }
}

export type GatewaySite = { siteId: string; owner: string; seq: string; size: number };

let listing: { at: number; sites: Map<string, GatewaySite> } | null = null;

/** Forget the cached listing (tests). */
export function resetGatewayCache(): void {
  listing = null;
}

/**
 * Every site the gateway lists, by site id, from GET /hosting/v1/sites
 * (`{ sites: [{ site_id, owner, seq, size, ... }] }`). Cached for a minute.
 * `fresh` skips the cache and never falls back to it (verify and approve).
 * Null when the gateway cannot be read and nothing is cached: callers treat
 * that as "unknown", never as "gone".
 */
export async function gatewaySites(opts: { fresh?: boolean; timeoutMs?: number } = {}): Promise<Map<string, GatewaySite> | null> {
  const now = Date.now();
  if (!opts.fresh && listing && now - listing.at < LISTING_TTL_MS) return listing.sites;
  try {
    const res = await fetch(`${GATEWAY}/hosting/v1/sites`, {
      redirect: "manual",
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(opts.timeoutMs ?? 5000),
    });
    if (res.status !== 200) throw new Error(`gateway ${res.status}`);
    const text = await cappedText(res, LISTING_MAX_BYTES);
    if (text === null) throw new Error("listing too large");
    const body = JSON.parse(text);
    const sites = new Map<string, GatewaySite>();
    for (const s of Array.isArray(body?.sites) ? body.sites : []) {
      const siteId = String(s?.site_id ?? "");
      const size = Number(s?.size);
      if (!SITE_ID.test(siteId) || !/^[0-9a-f]{64}$/.test(String(s?.owner ?? "")) || !Number.isFinite(size) || size < 0 || s?.seq == null) continue;
      sites.set(siteId, { siteId, owner: String(s.owner), seq: String(s.seq), size });
    }
    listing = { at: now, sites };
    return sites;
  } catch {
    // A stale listing beats none for the public list.
    return opts.fresh ? null : listing?.sites ?? null;
  }
}
