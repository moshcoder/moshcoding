import { NextRequest, NextResponse } from "next/server";
import { domainSignupTimes } from "@/lib/db";
import { safeDomain } from "@/lib/config";
import { WAITLIST_CORS, waitlistStats } from "@/lib/waitlist-stats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: WAITLIST_CORS });
}

/** GET /api/waitlist/stats?dn=<domain>[&days=30] -> counts only, never emails. */
export async function GET(req: NextRequest) {
  const headers = { ...WAITLIST_CORS, "Cache-Control": "public, max-age=60" };
  const dn = safeDomain(req.nextUrl.searchParams.get("dn"));
  if (!dn) return NextResponse.json({ error: "dn is required" }, { status: 400, headers });
  const span = Math.min(Math.max(Number(req.nextUrl.searchParams.get("days")) || 30, 1), 365);
  try {
    const rows = await domainSignupTimes(dn);
    return NextResponse.json(waitlistStats(dn, rows, span), { headers });
  } catch (err: any) {
    console.error("waitlist stats failed:", err?.message);
    return NextResponse.json({ error: "stats unavailable" }, { status: 500, headers });
  }
}
