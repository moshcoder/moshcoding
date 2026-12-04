/**
 * Waitlist referrals: every signup gets a personal code and link, a confirmed
 * signup that arrived through someone's link credits them, each credit moves the
 * referrer up the list, and a public leaderboard shows the top referrers.
 *
 * Pure helpers only (node:crypto, no database), so the rules are testable on
 * their own. The queries live in lib/db.ts.
 *
 * Rules:
 *   - a code is 8 lowercase letters/digits, safe inside a holi.days ?ref= (which
 *     keeps only [a-z0-9.-]) and easy to read aloud;
 *   - no self-referral: the same normalized email (case, +tags, Gmail dots) never
 *     credits itself;
 *   - one credit per referred person per list (normalized email), and only once
 *     they confirm;
 *   - at most IP_DAILY_LIMIT credited signups per hashed IP per list per day; the
 *     IP is HMAC'd with a server-side key and never stored raw;
 *   - the leaderboard shows a chosen public handle, else a masked email.
 */
import crypto from "node:crypto";

/** No 0/o, 1/l/i: a code survives being read aloud or typed from a screenshot. */
export const CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
export const CODE_LENGTH = 8;
export const DEFAULT_BUMP = 3;
export const MAX_BUMP = 50;
export const IP_DAILY_LIMIT = 3;

/** A fresh referral code. `bytes` is injectable for tests. */
export function newRefCode(bytes: Uint8Array = crypto.randomBytes(CODE_LENGTH)): string {
  let out = "";
  for (let i = 0; i < CODE_LENGTH; i++) out += CODE_ALPHABET[bytes[i % bytes.length] % CODE_ALPHABET.length];
  return out;
}

/** A referral code as typed or linked, lowercased; null when it cannot be one of ours. */
export function cleanRefCode(raw: unknown): string | null {
  const s = String(raw ?? "").trim().toLowerCase();
  return /^[a-z0-9]{6,16}$/.test(s) ? s : null;
}

/**
 * One person, one key: lowercase, drop a +tag, and for Gmail drop dots and fold
 * googlemail.com into gmail.com. "A.B+x@GoogleMail.com" -> "ab@gmail.com".
 */
export function normalizeEmail(email: unknown): string {
  const e = String(email ?? "").trim().toLowerCase();
  const at = e.lastIndexOf("@");
  if (at < 1) return e;
  let local = e.slice(0, at).replace(/\+.*$/, "");
  let domain = e.slice(at + 1);
  if (domain === "googlemail.com") domain = "gmail.com";
  if (domain === "gmail.com") local = local.replace(/\./g, "");
  return `${local}@${domain}`;
}

export function isSelfReferral(referrerEmail: unknown, newEmail: unknown): boolean {
  return normalizeEmail(referrerEmail) === normalizeEmail(newEmail);
}

/** "anthony@profullstack.com" -> "a***@p***.com". Never more than the first letters and the TLD. */
export function maskEmail(email: unknown): string {
  const e = String(email ?? "").trim().toLowerCase();
  const at = e.lastIndexOf("@");
  if (at < 1) return "***";
  const local = e.slice(0, at);
  const labels = e.slice(at + 1).split(".");
  const tld = labels.length > 1 ? labels[labels.length - 1] : "";
  return `${local[0]}***@${(labels[0] || "")[0] || ""}***${tld ? `.${tld}` : ""}`;
}

/** A public handle someone opted into: 2-24 visible characters, no markup, no email addresses. */
export function cleanHandle(raw: unknown): string | null {
  const s = String(raw ?? "").replace(/[\u0000-\u001f\u007f<>"'`\\]/g, "").replace(/\s+/g, " ").trim().slice(0, 24).trim();
  if (s.length < 2 || s.includes("@") || /^https?:/i.test(s)) return null;
  return s;
}

/** Places one confirmed referral moves you up: per site, 0..MAX_BUMP, default DEFAULT_BUMP. */
export function clampBump(raw: unknown): number {
  if (raw === null || raw === undefined || raw === "") return DEFAULT_BUMP;
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n)) return DEFAULT_BUMP;
  return Math.min(Math.max(n, 0), MAX_BUMP);
}

/**
 * Positions on the list. Everyone starts at their signup order; each confirmed
 * referral moves them `bump` places up. A tie goes to the one with more
 * referrals (they passed the person they now tie with), then the earlier signup.
 * `rows` must be in signup order. Returns id -> 1-based position.
 */
export function rankPositions(rows: { id: number | string; refs: number }[], bump = DEFAULT_BUMP): Map<string, number> {
  const scored = rows.map((r, i) => ({ id: String(r.id), refs: r.refs || 0, i, score: i - bump * (r.refs || 0) }));
  scored.sort((a, b) => a.score - b.score || b.refs - a.refs || a.i - b.i);
  return new Map(scored.map((r, k) => [r.id, k + 1]));
}

export type LeaderRow = { email: string; handle?: string | null; referrals: number };
export type LeaderEntry = { rank: number; name: string; handle: boolean; referrals: number };

/** Public leaderboard entries: handle or masked email, never a full address. */
export function leaderboardEntries(rows: LeaderRow[], limit = 10): LeaderEntry[] {
  return rows
    .filter((r) => Number(r.referrals) > 0)
    .sort((a, b) => Number(b.referrals) - Number(a.referrals))
    .slice(0, Math.min(Math.max(limit, 1), 100))
    .map((r, i) => {
      const handle = cleanHandle(r.handle);
      return { rank: i + 1, name: handle || maskEmail(r.email), handle: Boolean(handle), referrals: Number(r.referrals) };
    });
}

/** The key behind status-link signatures and IP hashes, derived from SESSION_SECRET. */
export function referralKey(purpose: "status" | "ip" | "member" | "voter", secret = process.env.SESSION_SECRET || ""): Buffer {
  return crypto.createHmac("sha256", secret || "moshcoding-dev-only").update(`waitlist-referrals-${purpose}-v1`).digest();
}

/** Signature for a status link: proves the bearer got it in that signup's email. */
export function signStatus(dn: string, code: string, key: Buffer = referralKey("status")): string {
  return crypto.createHmac("sha256", key).update(`${dn}|${code}`).digest("base64url").slice(0, 22);
}

export function verifyStatus(dn: string, code: string, sig: unknown, key: Buffer = referralKey("status")): boolean {
  const want = Buffer.from(signStatus(dn, code, key));
  const got = Buffer.from(String(sig ?? ""));
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

/**
 * The member credential: `<code>.<sig>`, proof that the bearer controls the
 * email of the signup that owns `code` on list `dn`. It is only ever handed out
 * behind an email link (the "email confirmed" page and the signed status page),
 * in the URL fragment of the link back to the list's own site, so it never
 * reaches a server log. Signed with its own key: a status signature is not a
 * member credential and the other way round. It proves control of the email,
 * not that the signup is confirmed: callers still check the row.
 */
export function memberCredential(dn: string, code: string, key: Buffer = referralKey("member")): string {
  return `${code}.${crypto.createHmac("sha256", key).update(`${dn}|${code}`).digest("base64url").slice(0, 22)}`;
}

/** The referral code inside a valid member credential for `dn`, else null. */
export function readMemberCredential(dn: string, raw: unknown, key: Buffer = referralKey("member")): string | null {
  const m = /^([a-z0-9]{6,16})\.([A-Za-z0-9_-]{22})$/.exec(String(raw ?? ""));
  if (!m) return null;
  const want = Buffer.from(memberCredential(dn, m[1], key));
  const got = Buffer.from(m[0]);
  return got.length === want.length && crypto.timingSafeEqual(got, want) ? m[1] : null;
}

/** The link back to the list's site that carries the member credential in its fragment. */
export function memberReturnUrl(siteHost: string, dn: string, code: string, key?: Buffer): string {
  return `https://${siteHost}/#pf-member=${memberCredential(dn, code, key)}`;
}

/** One voter per person per list: a keyed hash of the normalized email, never the address. */
export function voterId(dn: string, emailNorm: string, key: Buffer = referralKey("voter")): string {
  return crypto.createHmac("sha256", key).update(`${dn}|${emailNorm}`).digest("base64url").slice(0, 32);
}

/** The salted hash we keep instead of an IP address. */
export function hashIp(ip: unknown, key: Buffer = referralKey("ip")): string | null {
  const s = String(ip ?? "").trim();
  if (!s) return null;
  return crypto.createHmac("sha256", key).update(s).digest("base64url").slice(0, 32);
}

/** The caller's IP from the proxy headers (first hop), or null. */
export function clientIp(headers: { get(name: string): string | null }): string | null {
  const xff = headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim() || null;
  return headers.get("x-real-ip") || headers.get("cf-connecting-ip") || null;
}

/**
 * The host people actually reach a list on. A Moshpit name (comp.lang) only
 * resolves through a Moshpit resolver, so its launch page lives on the
 * pit.world relay (comp.lang.pit.world). Accept the page's own origin when it
 * is the name itself, the relay, or a subdomain of the name; else the name.
 */
export function siteHostFor(dn: string, site: unknown): string {
  try {
    const raw = String(site ?? "").trim();
    if (!raw) return dn;
    const h = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).hostname.toLowerCase();
    if (h === dn || h === `${dn}.pit.world` || h.endsWith(`.${dn}`)) return h;
  } catch { /* not a URL */ }
  return dn;
}

/**
 * Whether `host` is a host the list `dn` is reached on: the inverse of
 * siteHostFor. True for the name itself, its pit.world relay
 * (comp.lang.pit.world for comp.lang) and a subdomain of the name. This is how
 * the site half of a holi.days ref (`<code>.<site>`) names a list.
 */
export function hostNamesList(dn: string, host: unknown): boolean {
  const h = String(host ?? "").trim().toLowerCase();
  return Boolean(dn) && Boolean(h) && siteHostFor(dn, h) === h;
}

/** Constant-time check of an `Authorization: Bearer <secret>` header against the configured secret. */
export function bearerMatches(header: unknown, secret: string): boolean {
  const m = /^Bearer\s+(\S+)$/i.exec(String(header ?? ""));
  if (!m || !secret) return false;
  // Hash both sides so the comparison is the same length whatever was sent.
  const a = crypto.createHash("sha256").update(m[1]).digest();
  const b = crypto.createHash("sha256").update(secret).digest();
  return crypto.timingSafeEqual(a, b);
}

/** https://<site>/?ref=<code> */
export function referralLink(siteHost: string, code: string): string {
  return `https://${siteHost}/?ref=${encodeURIComponent(code)}`;
}

/** The signed status page link that goes in the confirmation email. */
export function statusUrl(base: string, dn: string, code: string, opts: { bump?: number; key?: Buffer } = {}): string {
  const u = new URL("/api/waitlist/referrals/status", base);
  u.searchParams.set("dn", dn);
  u.searchParams.set("c", code);
  u.searchParams.set("s", signStatus(dn, code, opts.key));
  if (opts.bump !== undefined && opts.bump !== DEFAULT_BUMP) u.searchParams.set("b", String(opts.bump));
  return u.toString();
}

/** Plain share links: no tracking scripts, nothing loads until someone clicks. */
export function shareLinks(link: string, text: string): { name: string; href: string }[] {
  const t = encodeURIComponent(text);
  const u = encodeURIComponent(link);
  return [
    { name: "X", href: `https://x.com/intent/post?text=${t}&url=${u}` },
    { name: "Bluesky", href: `https://bsky.app/intent/compose?text=${encodeURIComponent(`${text} ${link}`)}` },
    { name: "LinkedIn", href: `https://www.linkedin.com/sharing/share-offsite/?url=${u}` },
    { name: "Email", href: `mailto:?subject=${t}&body=${encodeURIComponent(`${text}\n\n${link}`)}` },
  ];
}
