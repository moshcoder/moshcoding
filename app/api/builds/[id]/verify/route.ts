import { NextRequest, NextResponse } from "next/server";
import { bearer } from "@/lib/comment-token";
import { buildClaim, fileHasClaim, readBuildsToken } from "@/lib/build-token";
import { buildsCors } from "@/lib/build-origins";
import { verifyLimiter } from "@/lib/build-limits";
import { fetchClaimFile, gatewaySites, MAX_SITE_BYTES, SITE_ID } from "@/lib/builds-gateway";
import { getBuild, recordVerified } from "@/lib/builds";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildsCors(req.headers.get("origin")) });
}

/**
 * POST /api/builds/<id>/verify  { site_id }   Authorization: Bearer <builds token>
 * The build's owner names their c0mpute site. We read
 * https://gateway.c0mpute.com/s/<site_id>/.well-known/pit-build.txt and it must
 * hold this build's claim; then the owner key, sequence and size the gateway
 * lists for the site are recorded and the build waits for approval.
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const headers = { ...buildsCors(req.headers.get("origin")), "Cache-Control": "private, no-store" };
  const fail = (status: number, error: string, extra: Record<string, string> = {}) => NextResponse.json({ error }, { status, headers: { ...headers, ...extra } });
  const who = readBuildsToken(bearer(req.headers.get("authorization")));
  if (!who) return fail(401, "Sign in with CoinPay to verify a build.");
  const { id } = await ctx.params;
  const build = await getBuild(id);
  // Someone else's build and no build are the same answer.
  if (!build || build.sub !== who.sub || build.dn !== who.dn) return fail(404, "No such build.");
  if (build.status !== "pending") return fail(409, "This build is already reviewed. Ask the owner to approve a new version.");
  let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }
  const siteId = typeof body?.site_id === "string" ? body.site_id : "";
  if (!SITE_ID.test(siteId)) return fail(400, "site_id is the 20 lowercase hex characters c0mpute printed when you published.");
  if (!verifyLimiter.allow(who.sub)) return fail(429, "Too many verify attempts. Try again in an hour.", { "Retry-After": "3600" });

  const file = await fetchClaimFile(siteId);
  if (file === null) return fail(422, "Could not read .well-known/pit-build.txt on that site. Publish it, wait a minute and try again.");
  if (!fileHasClaim(file, buildClaim(build.dn, build.sub, build.id))) return fail(422, "pit-build.txt on that site does not hold this build's claim.");

  const sites = await gatewaySites({ fresh: true });
  if (!sites) return fail(503, "The c0mpute gateway did not answer. Try again in a minute.", { "Retry-After": "60" });
  const site = sites.get(siteId);
  if (!site) return fail(422, "The gateway does not list that site yet. Try again in a minute.");
  if (site.size > MAX_SITE_BYTES) return fail(413, "That site is over 25 MiB. Community builds must be 25 MiB or less.");

  const saved = await recordVerified(build.id, { siteId, owner: site.owner, seq: site.seq, size: site.size });
  if (saved === "taken") return fail(409, "That site is already submitted for this list.");
  if (!saved) return fail(409, "This build is already reviewed.");
  return NextResponse.json({ build: { id: saved.id, status: saved.status, verified: true, siteId: saved.siteId, verifiedSeq: saved.verifiedSeq } }, { headers });
}
