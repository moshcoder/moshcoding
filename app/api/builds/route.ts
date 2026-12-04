import { NextRequest, NextResponse } from "next/server";
import { safeDomain } from "@/lib/config";
import { bearer } from "@/lib/comment-token";
import { buildClaim, readBuildsToken } from "@/lib/build-token";
import { buildsCors } from "@/lib/build-origins";
import { submitLimiter } from "@/lib/build-limits";
import { gatewaySites, previewUrl } from "@/lib/builds-gateway";
import { cleanAuthor, cleanSummary, cleanTitle, liveBuild, publicBuilds, startBuild, type Build } from "@/lib/builds";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const cors = (req: NextRequest) => buildsCors(req.headers.get("origin"));

export function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: cors(req) });
}

/** What the owner of a build sees about it: where it stands and the claim to publish. */
function mine(b: Build) {
  return {
    id: b.id,
    dn: b.dn,
    title: b.title,
    summary: b.summary,
    author: b.author,
    status: b.status,
    verified: Boolean(b.verifiedAt),
    siteId: b.siteId,
    claim: buildClaim(b.dn, b.sub, b.id),
  };
}

/**
 * GET /api/builds?dn=<list>
 * Public: the listed builds (and the winner once picked). Never a pending or
 * hidden one, never a sub, an owner key or an email. `changed` is true when
 * the site on the gateway is no longer the version that was reviewed;
 * `gateway` says whether that could be checked ("ok" or "unavailable").
 * With a builds token for this list it also returns `mine`, uncached.
 */
export async function GET(req: NextRequest) {
  const dn = safeDomain(req.nextUrl.searchParams.get("dn"));
  if (!dn) return NextResponse.json({ error: "dn is required" }, { status: 400, headers: cors(req) });
  const who = readBuildsToken(bearer(req.headers.get("authorization")));
  const [rows, sites] = await Promise.all([publicBuilds(dn), gatewaySites().catch(() => null)]);
  const builds = rows.map((b) => {
    const live = b.siteId ? sites?.get(b.siteId) : undefined;
    return {
      id: b.id,
      title: b.title,
      author: b.author,
      summary: b.summary,
      previewUrl: previewUrl(b.siteId as string),
      votes: b.votes,
      verifiedSeq: b.verifiedSeq,
      changed: Boolean(sites) && (!live || live.seq !== b.verifiedSeq || live.owner !== b.ownerKey),
      winner: b.status === "winner",
    };
  });
  const body: Record<string, unknown> = { dn, builds, gateway: sites ? "ok" : "unavailable", updatedAt: new Date().toISOString() };
  if (who && who.dn === dn) {
    const b = await liveBuild(dn, who.sub);
    body.mine = b ? mine(b) : null;
    return NextResponse.json(body, { headers: { ...cors(req), "Cache-Control": "private, no-store" } });
  }
  return NextResponse.json(body, { headers: { ...cors(req), "Cache-Control": "public, max-age=30" } });
}

/**
 * POST /api/builds  { dn, title, summary?, author? }   Authorization: Bearer <builds token>
 * Start a build for a list (or update the one you have while it is pending).
 * Answers the build and its claim: the line to publish in
 * `.well-known/pit-build.txt` of your own c0mpute site before verifying.
 */
export async function POST(req: NextRequest) {
  const headers = { ...cors(req), "Cache-Control": "private, no-store" };
  const who = readBuildsToken(bearer(req.headers.get("authorization")));
  if (!who) return NextResponse.json({ error: "Sign in with CoinPay to start a build." }, { status: 401, headers });
  let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }
  const dn = safeDomain(body?.dn);
  if (!dn || dn !== who.dn) return NextResponse.json({ error: "Sign in on this list's page to build for it." }, { status: 403, headers });
  const title = cleanTitle(body?.title);
  if (!title) return NextResponse.json({ error: "Give the build a title of 3 to 80 characters." }, { status: 400, headers });
  const given = typeof body?.author === "string" && body.author.trim() ? body.author : null;
  if (given && given.includes("@")) return NextResponse.json({ error: "A display name cannot contain @. Pick a name, not an email address." }, { status: 400, headers });
  const author = cleanAuthor(given ?? who.name);
  if (!author) return NextResponse.json({ error: "Pick a display name of 2 to 40 characters, no @ and no links." }, { status: 400, headers });
  if (!submitLimiter.allow(who.sub)) return NextResponse.json({ error: "Too many submissions. Try again in an hour." }, { status: 429, headers: { ...headers, "Retry-After": "3600" } });
  const res = await startBuild({ dn, sub: who.sub, author, title, summary: cleanSummary(body?.summary) });
  if (res.locked) return NextResponse.json({ error: "Your build on this list is already approved and cannot be edited.", build: mine(res.build) }, { status: 409, headers });
  return NextResponse.json({ build: mine(res.build) }, { status: res.created ? 201 : 200, headers });
}
