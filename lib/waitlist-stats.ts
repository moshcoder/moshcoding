/**
 * Public, email-free waitlist numbers for one domain: how many people joined and
 * a day-by-day series for a chart. Pure so it can be tested without a database.
 */

export type StatsRow = { created_at: unknown; verified_at: unknown };
export type WaitlistStats = {
  dn: string;
  total: number;
  verified: number;
  days: { day: string; n: number }[];
};

/** "2026-12-02 10:11:12", a Date or an ISO string -> "2026-12-02" (UTC), or null. */
export function dayOf(v: unknown): string | null {
  if (v == null || v === "") return null;
  const d = v instanceof Date ? v : new Date(String(v).replace(" ", "T") + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(v)) ? "" : "Z"));
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

/** Totals plus a zero-filled series of signups per UTC day for the last `span` days. */
export function waitlistStats(dn: string, rows: StatsRow[], span = 30, now = new Date()): WaitlistStats {
  const counts = new Map<string, number>();
  let verified = 0;
  for (const r of rows) {
    if (r.verified_at) verified++;
    const day = dayOf(r.created_at);
    if (day) counts.set(day, (counts.get(day) || 0) + 1);
  }
  const days: { day: string; n: number }[] = [];
  const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  for (let i = span - 1; i >= 0; i--) {
    const day = new Date(end - i * 86_400_000).toISOString().slice(0, 10);
    days.push({ day, n: counts.get(day) || 0 });
  }
  return { dn, total: rows.length, verified, days };
}

/**
 * The waitlist API is called from static pages on other origins (c0mpute-hosted
 * launch pages built with @profullstack/waitlist). It reads no cookies for
 * authorization, so any origin may call it.
 */
export const WAITLIST_CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};
