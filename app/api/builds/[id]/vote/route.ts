import { NextRequest, NextResponse } from "next/server";
import { bearer } from "@/lib/comment-token";
import { buildsCors } from "@/lib/build-origins";
import { voteLimiter } from "@/lib/build-limits";
import { castVote, getBuild, removeVote, voteCount, voterFor, type Build } from "@/lib/builds";
import { clientIp, hashIp, readMemberCredential } from "@/lib/waitlist-referrals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildsCors(req.headers.get("origin")) });
}

type Ready = { build: Build; voter: string; headers: Record<string, string> };

/**
 * The listed build and the confirmed member behind the request, or the answer
 * to send instead. The member proves membership with the credential from their
 * confirmation email's link back to the site (`Authorization: Bearer
 * <code>.<sig>`, see memberCredential): it must be signed for this build's
 * list, and the signup it names must have confirmed its email.
 */
async function ready(req: NextRequest, ctx: { params: Promise<{ id: string }> }): Promise<Ready | NextResponse> {
  const headers = { ...buildsCors(req.headers.get("origin")), "Cache-Control": "private, no-store" };
  const fail = (status: number, error: string) => NextResponse.json({ error }, { status, headers });
  // Without the secret the member key is the dev fallback: nothing signed with it counts.
  if (!process.env[String("SESSION_SECRET")]) return fail(503, "Voting is not configured.");
  if (!voteLimiter.allow(clientIp(req.headers) || "unknown")) return fail(429, "Too many requests. Try again later.");
  const { id } = await ctx.params;
  const build = await getBuild(id);
  if (!build || build.status !== "listed") return fail(404, "No such build to vote on.");
  const code = readMemberCredential(build.dn, bearer(req.headers.get("authorization")));
  if (!code) return fail(401, "Join the waitlist and confirm your email to vote.");
  const voter = await voterFor(build.dn, code);
  if (!voter) return fail(401, "Join the waitlist and confirm your email to vote.");
  if (voter === "unconfirmed") return fail(403, "Confirm your email to vote.");
  return { build, voter, headers };
}

/** POST /api/builds/<id>/vote: vote for this build, or move your vote to it. One vote per member per list. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const r = await ready(req, ctx);
  if (r instanceof NextResponse) return r;
  const result = await castVote({ dn: r.build.dn, buildId: r.build.id, voter: r.voter, ipHash: hashIp(clientIp(req.headers)) });
  if (result === "ip_limit") return NextResponse.json({ error: "Too many new votes from this network today. Try again tomorrow." }, { status: 429, headers: r.headers });
  return NextResponse.json({ ok: true, result, votes: await voteCount(r.build.id) }, { headers: r.headers });
}

/** DELETE /api/builds/<id>/vote: take your vote back. */
export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const r = await ready(req, ctx);
  if (r instanceof NextResponse) return r;
  const removed = await removeVote(r.build.dn, r.build.id, r.voter);
  return NextResponse.json({ ok: true, removed, votes: await voteCount(r.build.id) }, { headers: r.headers });
}
