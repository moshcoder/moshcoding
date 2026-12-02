import { NextRequest, NextResponse } from "next/server";
import { safeDomain } from "@/lib/config";
import { WAITLIST_CORS } from "@/lib/waitlist-stats";
import { cleanAb, experimentStatus, recordExposure } from "@/lib/waitlist-ab";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: WAITLIST_CORS });
}

/** GET ?experiment= -> { status, winner, arms } so pages can switch to a winner. */
export async function GET(req: NextRequest) {
  const s = await experimentStatus(String(req.nextUrl.searchParams.get("experiment") || "")).catch(() => null);
  if (!s) return NextResponse.json({ error: "unknown experiment" }, { status: 404, headers: WAITLIST_CORS });
  return NextResponse.json(s, { headers: { ...WAITLIST_CORS, "Cache-Control": "public, max-age=300" } });
}

/** POST { experiment, unit, dn } -> records an exposure (the unit saw its arm). */
export async function POST(req: NextRequest) {
  let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }
  const a = cleanAb(body);
  if (!a) return NextResponse.json({ error: "bad experiment or unit" }, { status: 400, headers: WAITLIST_CORS });
  const dn = body?.dn ? safeDomain(body.dn) : null;
  const r: any = await recordExposure(a, dn).catch((e) => ({ ok: false, error: e?.message }));
  if (r?.ok === false) console.error("waitlist ab exposure failed:", r.error);
  return NextResponse.json({ ok: true, arm: a.arm }, { headers: WAITLIST_CORS });
}
