import { NextRequest, NextResponse } from "next/server";
import { referralLookup } from "@/lib/db";
import { safeDomain } from "@/lib/config";
import { createRateLimiter } from "@/lib/dns/ratelimit";
import { bearerMatches, cleanRefCode, clientIp } from "@/lib/waitlist-referrals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "private, no-store" };

// Read by a computed name: Next.js can compile a literal process.env.NAME that
// is absent at build time in as undefined, and the route would stay off forever.
const runtimeEnv = (name: string): string => process.env[String(name)] || "";

// Per caller address, before the key is looked at: bounds key guessing and load.
// One server (holi.days) is the only caller, and it caches what it asks.
const limiter = createRateLimiter({ qps: 20, burst: 100, maxClients: 10_000 });

/**
 * POST /api/waitlist/referrals/lookup  { code, site, email? }
 * Authorization: Bearer <REFERRAL_LOOKUP_KEY>
 *
 * Server to server, for a shop that pays on referral codes (holi.days): does
 * this code belong to a confirmed signup on the list this site host names, and
 * is `email` that signup's own address. Answers { exists, self } and nothing
 * else: never the owner's email, name or any other field, and an unknown code,
 * an unconfirmed signup and a wrong site are the same answer.
 *
 * Off (404) until REFERRAL_LOOKUP_KEY is set. No CORS: browsers have no use for it.
 */
export async function POST(req: NextRequest) {
  const key = runtimeEnv("REFERRAL_LOOKUP_KEY");
  if (!key) return NextResponse.json({ error: "not found" }, { status: 404, headers: HEADERS });
  if (!limiter.allow(clientIp(req.headers) || "unknown")) {
    return NextResponse.json({ error: "too many requests" }, { status: 429, headers: { ...HEADERS, "Retry-After": "5" } });
  }
  if (!bearerMatches(req.headers.get("authorization"), key)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: { ...HEADERS, "WWW-Authenticate": "Bearer" } });
  }
  let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }
  const code = cleanRefCode(body?.code);
  // A bare host only: safeDomain would otherwise trim a URL down to one.
  const site = typeof body?.site === "string" && /^[a-z0-9.-]+$/i.test(body.site.trim()) ? safeDomain(body.site) : null;
  const email = typeof body?.email === "string" && body.email.length <= 254 ? body.email : null;
  try {
    const { exists, self } = await referralLookup(code, site, email);
    return NextResponse.json({ exists, self }, { headers: HEADERS });
  } catch (err: any) {
    // A database error message can quote a row. Log that it failed, not what with.
    console.error("waitlist referral lookup failed:", err?.code || err?.name || "error");
    return NextResponse.json({ error: "lookup unavailable" }, { status: 500, headers: HEADERS });
  }
}
