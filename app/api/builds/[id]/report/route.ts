import { NextRequest, NextResponse } from "next/server";
import { buildsCors } from "@/lib/build-origins";
import { reportLimiter } from "@/lib/build-limits";
import { addReport, cleanReason, getBuild } from "@/lib/builds";
import { clientIp, hashIp } from "@/lib/waitlist-referrals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildsCors(req.headers.get("origin")) });
}

/**
 * POST /api/builds/<id>/report  { reason }
 * Anyone may report a public build, 5 an hour per address. The reporter is kept
 * only as a salted hash of the address.
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const headers = { ...buildsCors(req.headers.get("origin")), "Cache-Control": "private, no-store" };
  const ip = clientIp(req.headers);
  if (!reportLimiter.allow(ip || "unknown")) return NextResponse.json({ error: "Too many reports. Try again in an hour." }, { status: 429, headers: { ...headers, "Retry-After": "3600" } });
  const { id } = await ctx.params;
  const build = await getBuild(id);
  if (!build || (build.status !== "listed" && build.status !== "winner")) return NextResponse.json({ error: "No such build." }, { status: 404, headers });
  let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }
  const reason = cleanReason(body?.reason);
  if (!reason) return NextResponse.json({ error: "Say what is wrong in 3 to 500 characters." }, { status: 400, headers });
  await addReport(build.id, reason, hashIp(ip));
  return NextResponse.json({ ok: true }, { status: 201, headers });
}
