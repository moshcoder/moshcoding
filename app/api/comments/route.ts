import { NextRequest, NextResponse } from "next/server";
import { validatePost } from "@profullstack/comments/core";
import { safeDomain } from "@/lib/config";
import { WAITLIST_CORS } from "@/lib/waitlist-stats";
import { bearer, readCommentToken } from "@/lib/comment-token";
import { addPost, cleanItem, getPost, listPosts, postAllowed, shareCount } from "@/lib/comments";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const CORS = { ...WAITLIST_CORS, "Access-Control-Allow-Headers": "Content-Type, Authorization" };

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function GET(req: NextRequest) {
  const dn = safeDomain(req.nextUrl.searchParams.get("dn"));
  if (!dn) return NextResponse.json({ error: "dn is required" }, { status: 400, headers: CORS });
  const [posts, shares] = await Promise.all([listPosts(dn), shareCount(dn)]);
  return NextResponse.json({ posts, shares }, { headers: { ...CORS, "Cache-Control": "public, max-age=15" } });
}

export async function POST(req: NextRequest) {
  const who = readCommentToken(bearer(req.headers.get("authorization")));
  if (!who) return NextResponse.json({ error: "Sign in with CoinPay to post." }, { status: 401, headers: CORS });
  let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }
  const dn = safeDomain(body?.dn);
  if (!dn) return NextResponse.json({ error: "dn is required" }, { status: 400, headers: CORS });
  const parentId = body?.parentId == null ? null : Number(body.parentId);
  const parent = parentId ? await getPost(dn, parentId) : null;
  if (parentId && !parent) return NextResponse.json({ error: "That post is gone." }, { status: 404, headers: CORS });
  const v = validatePost(body, { parent });
  if (!v.ok) return NextResponse.json({ error: (v as { error: string }).error }, { status: 400, headers: CORS });
  const value = (v as { value: { subject: string; body: string } }).value;
  if (!postAllowed(who.sub)) return NextResponse.json({ error: "Slow down a little." }, { status: 429, headers: CORS });
  const post = await addPost({ dn, parent, item: cleanItem(body?.item), subject: value.subject, body: value.body, sub: who.sub, author: who.name });
  return NextResponse.json({ post }, { status: 201, headers: CORS });
}
