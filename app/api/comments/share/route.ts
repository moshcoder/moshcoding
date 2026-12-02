import { NextRequest, NextResponse } from "next/server";
import { safeDomain } from "@/lib/config";
import { WAITLIST_CORS } from "@/lib/waitlist-stats";
import { bearer, readCommentToken } from "@/lib/comment-token";
import { recordShare } from "@/lib/comments";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const CORS = { ...WAITLIST_CORS, "Access-Control-Allow-Headers": "Content-Type, Authorization" };

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

/** One share per CoinPay identity per page. */
export async function POST(req: NextRequest) {
  const who = readCommentToken(bearer(req.headers.get("authorization")));
  if (!who) return NextResponse.json({ error: "Sign in with CoinPay to share." }, { status: 401, headers: CORS });
  let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }
  const dn = safeDomain(body?.dn);
  if (!dn) return NextResponse.json({ error: "dn is required" }, { status: 400, headers: CORS });
  await recordShare(dn, who.sub);
  return NextResponse.json({ ok: true }, { headers: CORS });
}
