import { NextRequest, NextResponse } from "next/server";
import { safeDomain } from "@/lib/config";
import { readSession, SESSION_COOKIE } from "@/lib/session";
import { gatewaySites, MAX_SITE_BYTES, previewUrl } from "@/lib/builds-gateway";
import { adminBuilds, adminSetStatus, getBuild, type AdminAction } from "@/lib/builds";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "private, no-store" };

// Read by a computed name: Next.js can compile a literal process.env.NAME that
// is absent at build time in as undefined, and the route would stay off forever.
const runtimeEnv = (name: string): string => process.env[String(name)] || "";

/**
 * The signed-in CoinPay sub when it is on BUILDS_ADMIN_SUBS (comma separated),
 * else the answer to send: 404 while the variable is unset (the admin API does
 * not exist), 401 otherwise. The check is the moshcoding.com session cookie and
 * the CoinPay sub only: never an email, and never a builds token (those live on
 * other sites). No CORS: only moshcoding.com pages can call this.
 */
function admin(req: NextRequest): string | NextResponse {
  const allowed = runtimeEnv("BUILDS_ADMIN_SUBS").split(",").map((s) => s.trim()).filter(Boolean);
  if (!allowed.length) return NextResponse.json({ error: "not found" }, { status: 404, headers: HEADERS });
  const s = readSession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!s || s.sub.startsWith("acct:") || !allowed.includes(s.sub)) return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: HEADERS });
  return s.sub;
}

/** GET /api/builds/admin[?dn=<list>]: every build, any status, with votes, reports and what the gateway shows now. */
export async function GET(req: NextRequest) {
  const who = admin(req);
  if (who instanceof NextResponse) return who;
  const dn = safeDomain(req.nextUrl.searchParams.get("dn"));
  const [rows, sites] = await Promise.all([adminBuilds(dn), gatewaySites().catch(() => null)]);
  const builds = rows.map((b) => {
    const live = b.siteId ? sites?.get(b.siteId) : undefined;
    return {
      ...b,
      verified: Boolean(b.verifiedAt),
      previewUrl: b.siteId ? previewUrl(b.siteId) : null,
      gateway: live ? { seq: live.seq, size: live.size, owner: live.owner } : null,
      changed: Boolean(b.siteId) && Boolean(sites) && (!live || live.seq !== b.verifiedSeq || live.owner !== b.ownerKey),
    };
  });
  return NextResponse.json({ builds, gateway: sites ? "ok" : "unavailable" }, { headers: HEADERS });
}

/**
 * POST /api/builds/admin  { id, action: "approve" | "hide" | "winner" }   (JSON only)
 * approve lists a verified build and records the version the gateway shows now
 * as the reviewed one; it refuses when the site changed hands or grew past the
 * size cap. hide takes a build off the list. winner marks a listed build.
 */
export async function POST(req: NextRequest) {
  const who = admin(req);
  if (who instanceof NextResponse) return who;
  // JSON only, so a cross-site form post can never reach this with the session cookie.
  if (!(req.headers.get("content-type") || "").toLowerCase().startsWith("application/json")) {
    return NextResponse.json({ error: "send JSON" }, { status: 415, headers: HEADERS });
  }
  let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }
  const id = String(body?.id || "");
  const action = String(body?.action || "") as AdminAction;
  if (!["approve", "hide", "winner"].includes(action)) return NextResponse.json({ error: "action must be approve, hide or winner" }, { status: 400, headers: HEADERS });

  let pin: { seq: string; size: number } | null = null;
  if (action === "approve") {
    const b = await getBuild(id);
    const sites = b?.siteId ? await gatewaySites({ fresh: true }) : null;
    const live = b?.siteId ? sites?.get(b.siteId) : undefined;
    if (b && sites && !live) return NextResponse.json({ error: "The gateway no longer lists that site." }, { status: 409, headers: HEADERS });
    if (b && live && live.owner !== b.ownerKey) return NextResponse.json({ error: "The site's owner key is not the one that was verified." }, { status: 409, headers: HEADERS });
    if (live && live.size > MAX_SITE_BYTES) return NextResponse.json({ error: "The site is now over 25 MiB." }, { status: 409, headers: HEADERS });
    if (live) pin = { seq: live.seq, size: live.size };
  }
  const res = await adminSetStatus(id, action, pin);
  if (res === "not_found") return NextResponse.json({ error: "No such build." }, { status: 404, headers: HEADERS });
  if (typeof res === "string") return NextResponse.json({ error: res }, { status: 409, headers: HEADERS });
  console.log(`builds admin: ${action} ${res.id} (${res.dn})`);
  return NextResponse.json({ build: { id: res.id, dn: res.dn, status: res.status, verifiedSeq: res.verifiedSeq }, pinned: Boolean(pin) }, { headers: HEADERS });
}
