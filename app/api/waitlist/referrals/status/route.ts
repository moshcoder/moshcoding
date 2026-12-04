import { NextRequest, NextResponse } from "next/server";
import { getTenantConfig, referralLeaderboard, referralStatus, setReferralHandle } from "@/lib/db";
import { configFor, safeDomain } from "@/lib/config";
import { WAITLIST_CORS } from "@/lib/waitlist-stats";
import { clampBump, cleanHandle, cleanRefCode, memberReturnUrl, referralLink, verifyStatus } from "@/lib/waitlist-referrals";
import { pageShell, statusPageHtml } from "@/lib/waitlist-referrals-page";
import { appBaseUrl } from "@/lib/email";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PRIVATE = { ...WAITLIST_CORS, "Cache-Control": "private, no-store" };

/** dn, code, signature and bump from a query string or a submitted form; null when the signature is wrong. */
function signed(get: (k: string) => string | null) {
  const dn = safeDomain(get("dn"));
  const code = cleanRefCode(get("c"));
  const sig = get("s") || "";
  if (!dn || !code || !verifyStatus(dn, code, sig)) return null;
  return { dn, code, sig, bump: clampBump(get("b")) };
}

const wantsHtml = (req: NextRequest) =>
  req.nextUrl.searchParams.get("format") !== "json" && (req.headers.get("accept") || "").includes("text/html");

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: WAITLIST_CORS });
}

/**
 * GET /api/waitlist/referrals/status?dn=&c=<code>&s=<sig>[&b=<bump>][&format=json]
 * The signed link from the confirmation email: your place, your confirmed
 * referrals, your share link and the leaderboard. HTML for a browser, JSON otherwise.
 */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const who = signed((k) => q.get(k));
  const html = wantsHtml(req);
  if (!who) {
    if (html) return new NextResponse(pageShell("Link not valid", `<h1>Link not valid</h1><p>This status link is incomplete or was changed. Use the link from your confirmation email.</p>`), { status: 403, headers: { "content-type": "text/html; charset=utf-8" } });
    return NextResponse.json({ error: "invalid or unsigned status link" }, { status: 403, headers: PRIVATE });
  }
  try {
    const st = await referralStatus(who.dn, who.code, who.bump);
    if (!st) return NextResponse.json({ error: "not found" }, { status: 404, headers: PRIVATE });
    const link = referralLink(st.siteHost, st.code);
    if (!html) return NextResponse.json({ ...st, link, bump: who.bump }, { headers: PRIVATE });
    const tenantOverride = await getTenantConfig(who.dn).catch(() => null);
    const brand = configFor(who.dn, { tenantOverride }).brand;
    const page = statusPageHtml({
      ...st,
      brand,
      link,
      bump: who.bump,
      action: "/api/waitlist/referrals/status",
      hidden: { dn: who.dn, c: who.code, s: who.sig, b: String(who.bump) },
      leaderboard: await referralLeaderboard(who.dn, 10),
      saved: q.get("saved") === "1",
      memberUrl: st.verified && who.dn !== "moshcoding.com" ? memberReturnUrl(st.siteHost, who.dn, st.code) : null,
    });
    return new NextResponse(page, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store" } });
  } catch (err: any) {
    console.error("waitlist referral status failed:", err?.message);
    return NextResponse.json({ error: "status unavailable" }, { status: 500, headers: PRIVATE });
  }
}

/**
 * POST the same signed fields plus `handle` (JSON or a form) to opt into a
 * public name on the leaderboard; an empty handle goes back to the masked email.
 */
export async function POST(req: NextRequest) {
  const type = req.headers.get("content-type") || "";
  const isForm = type.includes("form");
  let fields: Record<string, string> = {};
  try {
    if (isForm) {
      const f = await req.formData();
      for (const [k, v] of f.entries()) fields[k] = String(v);
    } else {
      fields = Object.fromEntries(Object.entries((await req.json()) || {}).map(([k, v]) => [k, String(v ?? "")]));
    }
  } catch { /* empty */ }
  const who = signed((k) => fields[k] ?? null);
  if (!who) return NextResponse.json({ error: "invalid or unsigned status link" }, { status: 403, headers: PRIVATE });
  const raw = (fields.handle || "").trim();
  const handle = raw ? cleanHandle(raw) : null;
  if (raw && !handle) return NextResponse.json({ error: "Pick 2 to 24 characters, no email address or link." }, { status: 400, headers: PRIVATE });
  await setReferralHandle(who.dn, who.code, handle);
  if (isForm) {
    const back = new URL("/api/waitlist/referrals/status", appBaseUrl()); // not req origin: localhost behind the proxy (#163)
    for (const [k, v] of Object.entries({ dn: who.dn, c: who.code, s: who.sig, b: String(who.bump), saved: "1" })) back.searchParams.set(k, v);
    return NextResponse.redirect(back, 303);
  }
  return NextResponse.json({ ok: true, handle }, { headers: PRIVATE });
}
