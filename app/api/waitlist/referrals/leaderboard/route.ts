import { NextRequest, NextResponse } from "next/server";
import { referralLeaderboard } from "@/lib/db";
import { safeDomain } from "@/lib/config";
import { WAITLIST_CORS } from "@/lib/waitlist-stats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: WAITLIST_CORS });
}

/**
 * GET /api/waitlist/referrals/leaderboard?dn=<domain>[&limit=10]
 * Top referrers on one list by confirmed referrals. Public: a chosen handle or
 * a masked email (a***@d***.com) only, never a full address. Feeds the
 * <pf-referral-leaderboard> widget from @profullstack/marketing-widgets.
 */
export async function GET(req: NextRequest) {
  const headers = { ...WAITLIST_CORS, "Cache-Control": "public, max-age=60" };
  const dn = safeDomain(req.nextUrl.searchParams.get("dn"));
  if (!dn) return NextResponse.json({ error: "dn is required" }, { status: 400, headers });
  const limit = Math.min(Math.max(Number(req.nextUrl.searchParams.get("limit")) || 10, 1), 100);
  try {
    const entries = await referralLeaderboard(dn, limit);
    return NextResponse.json({ dn, updatedAt: new Date().toISOString(), entries }, { headers });
  } catch (err: any) {
    console.error("waitlist referral leaderboard failed:", err?.message);
    return NextResponse.json({ error: "leaderboard unavailable" }, { status: 500, headers });
  }
}
