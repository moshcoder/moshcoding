import assert from "node:assert/strict";
import test from "node:test";

process.env.TURSO_DATABASE_URL = "file::memory:";
delete process.env.DATABASE_URL;
// Every test file runs in one process and lib/session.ts and lib/oauth.ts read
// these once, when first imported: use the same values as the other tests.
process.env.SESSION_SECRET = "test-secret";
process.env.COINPAY_CLIENT_ID = "cp_test_client";
process.env.COINPAY_CLIENT_SECRET = "test-client-secret";
delete process.env.BUILDS_ORIGINS;

const { NextRequest } = await import("next/server");
const { signSession, SESSION_COOKIE } = await import("../lib/session.ts");
const { signCommentToken, readCommentToken } = await import("../lib/comment-token.ts");
const { signBuildsToken, readBuildsToken, buildClaim, fileHasClaim } = await import("../lib/build-token.ts");
const { resetGatewayCache, GATEWAY } = await import("../lib/builds-gateway.ts");
const { cleanAuthor, getBuild } = await import("../lib/builds.ts");
const { addSignup, verifySignup, ensureSchema, db } = await import("../lib/db.ts");
const { memberCredential, readMemberCredential, signStatus, statusUrl } = await import("../lib/waitlist-referrals.ts");
const authRoute = await import("../app/builds/auth/route.ts");
const buildsRoute = await import("../app/api/builds/route.ts");
const verifyRoute = await import("../app/api/builds/[id]/verify/route.ts");
const voteRoute = await import("../app/api/builds/[id]/vote/route.ts");
const reportRoute = await import("../app/api/builds/[id]/report/route.ts");
const adminRoute = await import("../app/api/builds/admin/route.ts");
const waitlistVerify = await import("../app/api/waitlist/verify/route.ts");
const statusRoute = await import("../app/api/waitlist/referrals/status/route.ts");

await ensureSchema();

const DN = "comp.lang";
const SITE = "https://comp.lang.pit.world";
const BASE = "https://moshcoding.com";
const ADMIN = "coinpay-admin-sub";
const ADMINS = ` ${ADMIN} , other-admin `;
// Set for the whole file, so no test depends on another having turned admin on.
process.env.BUILDS_ADMIN_SUBS = ADMINS;
const OWNER_KEY = "ab".repeat(32);
const MIB = 1024 * 1024;

// --- a fake gateway: sites by id, each with a pit-build.txt body, a seq and a size ---
const gw = { sites: new Map(), down: false, asked: [] };
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  // Only the gateway is faked: another test file's requests go through untouched.
  if (!u.startsWith(`${GATEWAY}/`)) return realFetch(url, init);
  gw.asked.push({ url: u, redirect: init.redirect });
  if (gw.down) throw new Error("gateway down");
  if (u === `${GATEWAY}/hosting/v1/sites`) {
    const sites = [...gw.sites].map(([site_id, s]) => ({ site_id, owner: s.owner ?? OWNER_KEY, seq: s.seq, size: s.size, name: "x", copies: 3, domains: [], path: `/s/${site_id}/` }));
    return new Response(JSON.stringify({ sites }), { status: 200, headers: { "content-type": "application/json" } });
  }
  const m = /^https:\/\/gateway\.c0mpute\.com\/s\/([0-9a-f]{20})\/\.well-known\/pit-build\.txt$/.exec(u);
  const s = m && gw.sites.get(m[1]);
  if (!s || s.file == null) return new Response("not found", { status: 404 });
  if (s.redirect) return new Response(null, { status: 302, headers: { location: s.redirect } });
  return new Response(s.file, { status: 200 });
};
test.after(() => { globalThis.fetch = realFetch; delete process.env.BUILDS_ADMIN_SUBS; });

const site = (n) => n.toString(16).padStart(20, "0");
const token = (sub, dn = DN, name = "Builder") => signBuildsToken(sub, name, dn).token;
const req = (path, { method = "GET", auth, body, headers = {}, origin = SITE, ip = "203.0.113.1" } = {}) =>
  new NextRequest(new URL(path, BASE), {
    method,
    headers: { ...(origin ? { origin } : {}), "x-forwarded-for": ip, ...(body !== undefined ? { "content-type": "application/json" } : {}), ...(auth ? { authorization: `Bearer ${auth}` } : {}), ...headers },
    ...(body !== undefined ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}),
  });
const params = (id) => ({ params: Promise.resolve({ id }) });
const start = (sub, body = {}, dn = DN) => buildsRoute.POST(req("/api/builds", { method: "POST", auth: token(sub, dn), body: { dn, title: "A build", ...body } }));
const verify = (id, sub, siteId, dn = DN) => verifyRoute.POST(req(`/api/builds/${id}/verify`, { method: "POST", auth: token(sub, dn), body: { site_id: siteId } }), params(id));
const list = async (dn = DN, opts = {}) => (await buildsRoute.GET(req(`/api/builds?dn=${dn}`, opts))).json();
const sessionCookie = (sub) => ({ cookie: `${SESSION_COOKIE}=${signSession({ sub, email: null, name: "Admin" })}` });
const adminPost = (body, sub = ADMIN, headers = {}) => adminRoute.POST(req("/api/builds/admin", { method: "POST", body, origin: null, headers: { ...sessionCookie(sub), ...headers } }));

/** Start, publish the claim on a fake site, verify. Returns the build id. */
async function verifiedBuild(sub, n, { dn = DN, title = `Build ${n}`, size = MIB, seq = 100 + n } = {}) {
  const r = await start(sub, { title }, dn);
  assert.ok(r.status === 201 || r.status === 200, `start ${r.status}`);
  const { build } = await r.json();
  gw.sites.set(site(n), { file: `${build.claim}\n`, seq, size });
  resetGatewayCache();
  const v = await verify(build.id, sub, site(n), dn);
  assert.equal(v.status, 200, JSON.stringify(await v.clone().json()));
  return build.id;
}

/** A confirmed waitlist member: their member credential, as the browser holds it. */
async function member(email, dn = DN, confirm = true) {
  const s = await addSignup({ email, dn, site: `https://${dn}.pit.world/` });
  if (confirm) await verifySignup(s.token);
  return memberCredential(dn, s.refCode);
}
const vote = (id, cred, ip = "203.0.113.1", method = "POST") => voteRoute[method](req(`/api/builds/${id}/vote`, { method, auth: cred, ip }), params(id));

test("the builds token is its own audience, scoped to one list", () => {
  const t = token("sub-1");
  assert.deepEqual({ ...readBuildsToken(t), exp: 0 }, { sub: "sub-1", name: "Builder", dn: DN, exp: 0 });
  assert.equal(readCommentToken(t), null, "a builds token is not a comments token");
  assert.equal(readBuildsToken(signCommentToken("sub-1", "Builder").token), null, "a comments token is not a builds token");
  assert.equal(readBuildsToken(t, Date.now() + 8 * 86_400_000), null, "expires after 7 days");
  assert.equal(readBuildsToken(`${t.slice(0, -2)}xx`), null);
  assert.equal(readBuildsToken(null), null);
});

test("the claim is bound to list, sub and build; the file must hold it on a line of its own", () => {
  const c = buildClaim(DN, "sub-1", "00112233445566ff");
  assert.match(c, /^pit-build-[0-9a-f]{40}$/);
  assert.notEqual(c, buildClaim("rec.horror", "sub-1", "00112233445566ff"));
  assert.notEqual(c, buildClaim(DN, "sub-2", "00112233445566ff"));
  assert.notEqual(c, buildClaim(DN, "sub-1", "00112233445566fe"));
  assert.equal(fileHasClaim(`${c}\n`, c), true);
  assert.equal(fileHasClaim(`# mine\r\n  ${c}  \r\n`, c), true);
  assert.equal(fileHasClaim(`x${c}`, c), false);
  assert.equal(fileHasClaim("", c), false);
});

test("sign-in popup: only the list's own site gets a token, and only for a CoinPay session", async () => {
  const get = (qs, headers = {}) => authRoute.GET(req(`/builds/auth?${qs}`, { origin: null, headers: { host: "moshcoding.com", "x-forwarded-proto": "https", ...headers } }));
  const o = encodeURIComponent(SITE);
  for (const bad of [
    `dn=${DN}&origin=${encodeURIComponent("https://gateway.c0mpute.com")}`,
    `dn=${DN}&origin=${encodeURIComponent("https://rec.horror.pit.world")}`,
    `dn=${DN}&origin=${encodeURIComponent("https://evil.comp.lang")}`,
    `dn=${DN}&origin=${encodeURIComponent("http://comp.lang.pit.world")}`,
    `dn=${DN}`,
    `origin=${o}`,
  ]) assert.equal((await get(bad)).status, 400, bad);

  const anon = await get(`dn=${DN}&origin=${o}`);
  assert.equal(anon.status, 307);
  assert.match(anon.headers.get("location"), /\/auth\/login\?next=%2Fbuilds%2Fauth%3Fdn%3Dcomp\.lang%26origin%3D/);
  const password = await get(`dn=${DN}&origin=${o}`, sessionCookie("acct:123"));
  assert.equal(password.status, 307, "password accounts go through CoinPay");

  const ok = await get(`dn=${DN}&origin=${o}`, { cookie: `${SESSION_COOKIE}=${signSession({ sub: "sub-pop", email: "someone@example.com", name: "someone@example.com" })}` });
  assert.equal(ok.status, 200);
  const html = await ok.text();
  assert.ok(html.includes(`,"${SITE}")`), "posted to the exact opener origin");
  assert.doesNotMatch(html, /"\*"/);
  assert.doesNotMatch(html, /someone@example\.com/, "an email is never the display name");
  const t = /"token":"([^"]+)"/.exec(html)[1];
  const who = readBuildsToken(t);
  assert.equal(who.sub, "sub-pop");
  assert.equal(who.dn, DN);
  assert.match(who.name, /^member-[0-9a-f]{6}$/);
});

test("starting a build: token required, list-scoped, no @ in the display name, one live build each", async () => {
  assert.equal((await buildsRoute.POST(req("/api/builds", { method: "POST", body: { dn: DN, title: "x y z" } }))).status, 401);
  assert.equal((await buildsRoute.POST(req("/api/builds", { method: "POST", auth: signCommentToken("s", "n").token, body: { dn: DN, title: "x y z" } }))).status, 401);
  const wrongList = await buildsRoute.POST(req("/api/builds", { method: "POST", auth: token("sub-a", "rec.horror"), body: { dn: DN, title: "x y z" } }));
  assert.equal(wrongList.status, 403);
  assert.equal((await start("sub-a", { title: "x" })).status, 400);

  for (const author of ["someone@example.com", "@handle", "me @ home"]) {
    const r = await start("sub-a", { author });
    assert.equal(r.status, 400, author);
    assert.match((await r.json()).error, /cannot contain @/);
  }
  assert.equal(cleanAuthor("a@b"), null);
  // A token whose name is an address (never issued by the popup) is refused too.
  assert.equal((await buildsRoute.POST(req("/api/builds", { method: "POST", auth: token("sub-a", DN, "x@example.com"), body: { dn: DN, title: "x y z" } }))).status, 400);

  const first = await start("sub-a", { title: "First <b>try</b>", summary: "Fast.", author: "Ada" });
  assert.equal(first.status, 201);
  const a = (await first.json()).build;
  assert.match(a.id, /^[0-9a-f]{16}$/);
  assert.equal(a.claim, buildClaim(DN, "sub-a", a.id));
  assert.deepEqual([a.status, a.verified, a.author, a.title], ["pending", false, "Ada", "First b try /b"]);

  const again = await start("sub-a", { title: "Second title" });
  assert.equal(again.status, 200, "same build, updated");
  const b = (await again.json()).build;
  assert.equal(b.id, a.id);
  assert.equal(b.title, "Second title");
  assert.equal(b.claim, a.claim);
  const rows = await db().execute({ sql: `SELECT count(*) AS n FROM builds WHERE dn = ? AND sub = ?`, args: [DN, "sub-a"] });
  assert.equal(Number(rows.rows[0].n), 1);

  const mine = await list(DN, { auth: token("sub-a") });
  assert.equal(mine.mine.id, a.id);
  assert.equal(mine.mine.claim, a.claim);
  assert.equal((await list(DN, { auth: token("sub-nobody") })).mine, null);
  assert.equal((await list(DN)).mine, undefined);
});

test("submit is limited to about 10 an hour per sub", async () => {
  const codes = [];
  for (let i = 0; i < 11; i++) codes.push((await start("sub-flood", { title: `Flood ${i}` })).status);
  assert.deepEqual(codes, [201, 200, 200, 200, 200, 200, 200, 200, 200, 200, 429]);
  assert.equal((await start("sub-other-flood", {}, "rate.test")).status, 201, "another sub is not affected");
});

test("verify: site_id shape, the claim file, the gateway listing and the size cap", async () => {
  const sub = "sub-v";
  const { build } = await (await start(sub, { title: "Verify me" })).json();
  const good = site(1);

  for (const bad of ["", "abc", good.toUpperCase().replace(/0/g, "A"), `${good}0`, good.slice(1), `${good.slice(0, 19)}g`, `../${good.slice(3)}`, `${good.slice(0, 10)}/${good.slice(11)}`, `https://evil.example/${good}`, 12345, null, [good]]) {
    gw.asked.length = 0;
    const r = await verifyRoute.POST(req(`/api/builds/${build.id}/verify`, { method: "POST", auth: token(sub), body: { site_id: bad } }), params(build.id));
    assert.equal(r.status, 400, `site_id ${JSON.stringify(bad)}`);
    assert.equal(gw.asked.length, 0, "nothing is fetched for a bad site_id");
  }

  // No such site / no claim file.
  assert.equal((await verify(build.id, sub, good)).status, 422);
  // A file with someone else's claim.
  gw.sites.set(good, { file: `${buildClaim(DN, "sub-else", build.id)}\n`, seq: 7, size: MIB });
  const mismatch = await verify(build.id, sub, good);
  assert.equal(mismatch.status, 422);
  assert.match((await mismatch.json()).error, /does not hold this build's claim/);
  // A redirect is never followed.
  gw.sites.set(good, { file: build.claim, redirect: "https://evil.example/pit-build.txt", seq: 7, size: MIB });
  gw.asked.length = 0;
  assert.equal((await verify(build.id, sub, good)).status, 422);
  assert.deepEqual(gw.asked, [{ url: `${GATEWAY}/s/${good}/.well-known/pit-build.txt`, redirect: "manual" }]);
  // A claim file larger than the cap.
  gw.sites.set(good, { file: `${"x".repeat(5000)}\n${build.claim}\n`, seq: 7, size: MIB });
  assert.equal((await verify(build.id, sub, good)).status, 422);
  // Over 25 MiB.
  gw.sites.set(good, { file: build.claim, seq: 7, size: 25 * MIB + 1 });
  const big = await verify(build.id, sub, good);
  assert.equal(big.status, 413);
  assert.match((await big.json()).error, /25 MiB/);
  assert.equal((await getBuild(build.id)).verifiedAt, null);

  // Someone else's token, and a token for another list: the build does not exist for them.
  gw.sites.set(good, { file: `${build.claim}\n`, seq: 7, size: 25 * MIB });
  assert.equal((await verify(build.id, "sub-else", good)).status, 404);
  assert.equal((await verify(build.id, sub, good, "rec.horror")).status, 404);
  assert.equal((await verifyRoute.POST(req(`/api/builds/${build.id}/verify`, { method: "POST", body: { site_id: good } }), params(build.id))).status, 401);

  // Exactly 25 MiB passes; owner key, sequence and size come from the gateway listing.
  const ok = await verify(build.id, sub, good);
  assert.equal(ok.status, 200);
  assert.deepEqual((await ok.json()).build, { id: build.id, status: "pending", verified: true, siteId: good, verifiedSeq: "7" });
  const row = await getBuild(build.id);
  assert.deepEqual([row.siteId, row.ownerKey, row.verifiedSeq, row.sizeBytes, row.status], [good, OWNER_KEY, "7", 25 * MIB, "pending"]);
  assert.ok(row.verifiedAt);

  // The same site cannot back a second build on the list.
  const two = (await (await start("sub-v2", { title: "Copycat" })).json()).build;
  gw.sites.set(good, { file: `${build.claim}\n${two.claim}\n`, seq: 7, size: MIB });
  assert.equal((await verify(two.id, "sub-v2", good)).status, 409);

  // Gateway listing down: nothing is recorded.
  const three = (await (await start("sub-v3", { title: "Unlucky" })).json()).build;
  gw.sites.set(site(3), { file: three.claim, seq: 1, size: MIB });
  const realSites = gw.sites;
  gw.sites = new Map([[site(3), { file: three.claim, seq: 1, size: MIB }]]);
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => (String(url).endsWith("/hosting/v1/sites") ? new Response("bad gateway", { status: 502 }) : origFetch(url, init));
  assert.equal((await verify(three.id, "sub-v3", site(3))).status, 503);
  globalThis.fetch = origFetch;
  gw.sites = realSites;
  assert.equal((await getBuild(three.id)).verifiedAt, null);
});

test("verify is limited to about 10 an hour per sub", async () => {
  const { build } = await (await start("sub-vflood", { title: "Verify flood" }, "rate.test")).json();
  const codes = [];
  for (let i = 0; i < 11; i++) codes.push((await verify(build.id, "sub-vflood", site(999), "rate.test")).status);
  assert.deepEqual(codes, [...Array(10).fill(422), 429]);
});

test("admin is off (404) until BUILDS_ADMIN_SUBS is set, then only listed CoinPay subs get in", async () => {
  const id = await verifiedBuild("sub-adm", 20, { dn: "admin.test" });
  delete process.env.BUILDS_ADMIN_SUBS;
  assert.equal((await adminRoute.GET(req("/api/builds/admin", { origin: null, headers: sessionCookie(ADMIN) }))).status, 404);
  assert.equal((await adminPost({ id, action: "approve" })).status, 404);
  assert.equal((await getBuild(id)).status, "pending");

  process.env.BUILDS_ADMIN_SUBS = "";
  assert.equal((await adminPost({ id, action: "approve" })).status, 404, "empty is unset");
  process.env.BUILDS_ADMIN_SUBS = ADMINS;
  assert.equal((await adminRoute.GET(req("/api/builds/admin", { origin: null }))).status, 401, "no session");
  assert.equal((await adminPost({ id, action: "approve" }, "someone-else")).status, 401);
  assert.equal((await adminPost({ id, action: "approve" }, `acct:${ADMIN}`)).status, 401, "a password account is not a CoinPay sub");
  // A builds token is not an admin credential.
  assert.equal((await adminRoute.POST(req("/api/builds/admin", { method: "POST", auth: token(ADMIN, "admin.test"), body: { id, action: "approve" } }))).status, 401);
  // JSON only: a form post never acts.
  const form = await adminRoute.POST(new NextRequest(new URL("/api/builds/admin", BASE), { method: "POST", headers: { ...sessionCookie(ADMIN), "content-type": "application/x-www-form-urlencoded" }, body: `id=${id}&action=approve` }));
  assert.equal(form.status, 415);
  assert.equal((await adminPost({ id, action: "delete" })).status, 400);
  assert.equal((await adminPost({ id: "0000000000000000", action: "hide" })).status, 404);
  assert.equal((await getBuild(id)).status, "pending");

  // An unverified build cannot be approved.
  const raw = (await (await start("sub-adm2", { title: "Not verified" }, "admin.test")).json()).build;
  assert.equal((await adminPost({ id: raw.id, action: "approve" })).status, 409);
  assert.equal((await adminPost({ id, action: "winner" })).status, 409, "only a listed build can win");

  const ok = await adminPost({ id, action: "approve" });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).build.status, "listed");
  const all = await (await adminRoute.GET(req("/api/builds/admin?dn=admin.test", { origin: null, headers: sessionCookie("other-admin") }))).json();
  assert.deepEqual(all.builds.map((b) => b.status).sort(), ["listed", "pending"]);
  assert.equal(adminRoute.OPTIONS, undefined, "no CORS on the admin API");
});

test("the public list shows listed builds only, never pending or hidden ones", async () => {
  const dn = "list.test";
  const pendingId = await verifiedBuild("sub-l1", 30, { dn, title: "Pending one" });
  const listedId = await verifiedBuild("sub-l2", 31, { dn, title: "Listed one", seq: 500 });
  const hiddenId = await verifiedBuild("sub-l3", 32, { dn, title: "Hidden one" });
  await start("sub-l4", { title: "Only started" }, dn);

  assert.deepEqual((await list(dn)).builds, [], "verified but not approved: not public");
  for (const id of [listedId, hiddenId]) assert.equal((await adminPost({ id, action: "approve" })).status, 200);
  assert.deepEqual((await list(dn)).builds.map((b) => b.title).sort(), ["Hidden one", "Listed one"]);
  assert.equal((await adminPost({ id: hiddenId, action: "hide" })).status, 200);

  const res = await buildsRoute.GET(req(`/api/builds?dn=${dn}`));
  assert.equal(res.headers.get("cache-control"), "public, max-age=30");
  const body = await res.json();
  assert.equal(body.gateway, "ok");
  assert.deepEqual(body.builds, [{ id: listedId, title: "Listed one", author: "Builder", summary: "", previewUrl: `https://gateway.c0mpute.com/s/${site(31)}/`, votes: 0, verifiedSeq: "500", changed: false, winner: false }]);
  assert.doesNotMatch(JSON.stringify(body), /sub-l|owner|@/, "no sub, owner key or address in the public list");
  assert.ok(!JSON.stringify(body).includes(pendingId));

  // The person whose build was hidden may start another; the listed one may not be edited.
  assert.equal((await start("sub-l3", { title: "Second go" }, dn)).status, 201);
  assert.equal((await start("sub-l2", { title: "Sneaky edit" }, dn)).status, 409);
  assert.equal((await getBuild(listedId)).title, "Listed one");
  // A reviewed build cannot be re-verified by its owner.
  assert.equal((await verify(listedId, "sub-l2", site(31), dn)).status, 409);
  // Hidden builds keep their site: it cannot come back under another build.
  const retry = (await (await start("sub-l3", { title: "Second go" }, dn)).json()).build;
  gw.sites.set(site(32), { file: retry.claim, seq: 1, size: MIB });
  assert.equal((await verify(retry.id, "sub-l3", site(32), dn)).status, 409);

  // A new version on the gateway flags the build until the owner approves it again.
  gw.sites.get(site(31)).seq = 501;
  resetGatewayCache();
  assert.equal((await list(dn)).builds[0].changed, true);
  assert.equal((await adminPost({ id: listedId, action: "approve" })).status, 200);
  const pinned = (await list(dn)).builds[0];
  assert.deepEqual([pinned.changed, pinned.verifiedSeq], [false, "501"]);
  // A site whose owner key changed is refused on approve.
  gw.sites.get(site(31)).owner = "cd".repeat(32);
  resetGatewayCache();
  assert.equal((await list(dn)).builds[0].changed, true);
  assert.equal((await adminPost({ id: listedId, action: "approve" })).status, 409);
  delete gw.sites.get(site(31)).owner;

  // Gateway down: the list still answers, from the last listing or without one.
  gw.down = true;
  resetGatewayCache();
  const down = await buildsRoute.GET(req(`/api/builds?dn=${dn}`));
  assert.equal(down.status, 200);
  const d = await down.json();
  assert.deepEqual([d.gateway, d.builds.length, d.builds[0].changed], ["unavailable", 1, false]);
  gw.down = false;
  resetGatewayCache();

  assert.equal((await buildsRoute.GET(req("/api/builds"))).status, 400);
});

test("CORS: only waitlist site origins may read the API from a browser", async () => {
  const h = (origin) => buildsRoute.OPTIONS(req("/api/builds", { method: "OPTIONS", origin })).headers.get("access-control-allow-origin");
  assert.equal(h(SITE), SITE);
  assert.equal(h("https://gateway.c0mpute.com"), null);
  assert.equal(h("https://evil.example"), null);
  assert.equal(h("https://pit.world"), null);
  assert.equal(h("http://comp.lang.pit.world"), null);
  const get = await buildsRoute.GET(req(`/api/builds?dn=${DN}`, { origin: "https://evil.example" }));
  assert.equal(get.headers.get("access-control-allow-origin"), null);
  assert.equal(get.headers.get("vary"), "Origin");
});

test("voting: confirmed members only, one vote per member per list, changeable", async () => {
  const dn = "vote.test";
  const a = await verifiedBuild("sub-va", 40, { dn, title: "Alpha" });
  const b = await verifiedBuild("sub-vb", 41, { dn, title: "Bravo" });
  const pending = await verifiedBuild("sub-vc", 42, { dn, title: "Charlie" });
  for (const id of [a, b]) await adminPost({ id, action: "approve" });
  const counts = async () => Object.fromEntries((await list(dn)).builds.map((x) => [x.title, x.votes]));

  const alice = await member("alice@example.com", dn);
  const unconfirmed = await member("pending@example.com", dn, false);
  const outsider = await member("outsider@example.com", "rec.horror");

  assert.equal((await vote(a, null)).status, 401, "no credential");
  assert.equal((await vote(a, "abcdefgh")).status, 401, "a bare referral code is public, not a credential");
  assert.equal((await vote(a, `${alice.slice(0, -1)}${alice.endsWith("A") ? "B" : "A"}`)).status, 401, "bad signature");
  assert.equal((await vote(a, outsider)).status, 401, "a member of another list");
  const aliceCode = alice.split(".")[0];
  assert.equal((await vote(a, `${aliceCode}.${signStatus(dn, aliceCode)}`)).status, 401, "a status-link signature is not a member credential");
  assert.equal((await vote(a, token("sub-va", dn))).status, 401, "a builds token is not a membership");
  const notYet = await vote(a, unconfirmed);
  assert.equal(notYet.status, 403);
  assert.match((await notYet.json()).error, /Confirm your email/);
  assert.equal((await vote(pending, alice)).status, 404, "a build that is not listed cannot be voted on");
  assert.deepEqual(await counts(), { Alpha: 0, Bravo: 0 });

  const first = await vote(a, alice);
  assert.deepEqual([first.status, await first.json()], [200, { ok: true, result: "voted", votes: 1 }]);
  assert.equal((await (await vote(a, alice)).json()).result, "same");
  assert.deepEqual(await counts(), { Alpha: 1, Bravo: 0 });

  const moved = await (await vote(b, alice)).json();
  assert.deepEqual(moved, { ok: true, result: "changed", votes: 1 });
  assert.deepEqual(await counts(), { Alpha: 0, Bravo: 1 }, "the vote moved, it was not added");

  // The same person under an alias is the same voter.
  const alias = await member("Alice+two@example.com", dn);
  assert.equal((await (await vote(a, alias, "198.51.100.9")).json()).result, "changed");
  assert.deepEqual(await counts(), { Alpha: 1, Bravo: 0 });

  const gone = await (await vote(b, alice, "203.0.113.1", "DELETE")).json();
  assert.deepEqual(gone, { ok: true, removed: false, votes: 0 }, "no vote on B to take back");
  assert.deepEqual(await (await vote(a, alice, "203.0.113.1", "DELETE")).json(), { ok: true, removed: true, votes: 0 });
  assert.deepEqual(await counts(), { Alpha: 0, Bravo: 0 });

  // The votes table holds no address.
  const stored = await db().execute(`SELECT * FROM build_votes`);
  assert.doesNotMatch(JSON.stringify(stored.rows), /@|203\.0\.113/);
});

test("at most 3 new votes per IP per list per day; changing a vote is not a new vote", async () => {
  const dn = "ipcap.test";
  const a = await verifiedBuild("sub-ia", 50, { dn, title: "Alpha" });
  const b = await verifiedBuild("sub-ib", 51, { dn, title: "Bravo" });
  for (const id of [a, b]) await adminPost({ id, action: "approve" });
  const ip = "198.51.100.77";
  const creds = [];
  for (let i = 0; i < 5; i++) creds.push(await member(`voter${i}@example.com`, dn));

  const codes = [];
  for (const c of creds.slice(0, 4)) codes.push((await vote(a, c, ip)).status);
  assert.deepEqual(codes, [200, 200, 200, 429]);
  assert.equal((await list(dn)).builds.find((x) => x.title === "Alpha").votes, 3);
  assert.equal((await (await vote(b, creds[0], ip)).json()).result, "changed", "a counted member can still move their vote");
  assert.equal((await vote(a, creds[3], "198.51.100.78")).status, 200, "another address is not capped");

  // Another list from the same address has its own allowance.
  const other = await verifiedBuild("sub-ic", 52, { dn: "ipcap2.test", title: "Zulu" });
  await adminPost({ id: other, action: "approve" });
  assert.equal((await vote(other, await member("voter0@example.com", "ipcap2.test"), ip)).status, 200);

  // Votes older than a day no longer count.
  await db().execute({ sql: `UPDATE build_votes SET created_at = '2020-01-01 00:00:00' WHERE dn = ? AND ip_hash IS NOT NULL`, args: [dn] });
  assert.equal((await vote(a, creds[4], ip)).status, 200);
});

test("winner: one per list, shown first; it can no longer be voted on", async () => {
  const dn = "win.test";
  const a = await verifiedBuild("sub-wa", 60, { dn, title: "Alpha" });
  const b = await verifiedBuild("sub-wb", 61, { dn, title: "Bravo" });
  for (const id of [a, b]) await adminPost({ id, action: "approve" });
  assert.equal((await adminPost({ id: b, action: "winner" })).status, 200);
  assert.deepEqual((await list(dn)).builds.map((x) => [x.title, x.winner]), [["Bravo", true], ["Alpha", false]]);
  assert.equal((await adminPost({ id: a, action: "winner" })).status, 200);
  assert.deepEqual((await list(dn)).builds.map((x) => [x.title, x.winner]), [["Alpha", true], ["Bravo", false]]);
  assert.equal((await vote(a, await member("fan@example.com", dn))).status, 404);
});

test("reports: anyone, rate limited, only on public builds; the admin list shows them", async () => {
  const dn = "report.test";
  const id = await verifiedBuild("sub-ra", 70, { dn, title: "Reported" });
  const report = (bid, reason, ip = "192.0.2.10") => reportRoute.POST(req(`/api/builds/${bid}/report`, { method: "POST", body: { reason }, ip }), params(bid));
  assert.equal((await report(id, "spam", "192.0.2.50")).status, 404, "pending builds are not public");
  await adminPost({ id, action: "approve" });
  assert.equal((await report(id, "", "192.0.2.51")).status, 400);
  assert.equal((await report("0000000000000000", "spam", "192.0.2.52")).status, 404);

  const codes = [];
  for (let i = 0; i < 6; i++) codes.push((await report(id, `Bad content <script>${i}</script>`)).status);
  assert.deepEqual(codes, [201, 201, 201, 201, 201, 429]);
  assert.equal((await report(id, "also from me", "192.0.2.11")).status, 201, "another address is not limited");

  const all = await (await adminRoute.GET(req(`/api/builds/admin?dn=${dn}`, { origin: null, headers: sessionCookie(ADMIN) }))).json();
  assert.equal(all.builds.length, 1);
  assert.equal(all.builds[0].reports.length, 6);
  assert.doesNotMatch(JSON.stringify(all.builds[0].reports), /<script>|192\.0\.2/);
  const stored = await db().execute(`SELECT reporter FROM build_reports LIMIT 1`);
  assert.match(String(stored.rows[0].reporter), /^[A-Za-z0-9_-]{32}$/, "the reporter is a salted hash");
});

test("the member credential only leaves through links reached from the confirmation email", async () => {
  const dn = "member.test";
  const s = await addSignup({ email: "new@example.com", dn, site: `https://${dn}.pit.world/` });
  const cred = memberCredential(dn, s.refCode);
  assert.equal(readMemberCredential(dn, cred), s.refCode);
  assert.equal(readMemberCredential("other.test", cred), null);
  assert.equal(readMemberCredential(dn, s.refCode), null);
  assert.equal(readMemberCredential(dn, null), null);

  // The "email confirmed" page links back to the site with the credential in the fragment.
  const page = await waitlistVerify.GET(new NextRequest(new URL(`/api/waitlist/verify?token=${s.token}`, BASE)));
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.ok(html.includes(`href="https://${dn}.pit.world/#pf-member=${cred}"`));

  // So does the signed status page, once confirmed; a wrong signature gets nothing.
  const status = await statusRoute.GET(new NextRequest(statusUrl(BASE, dn, s.refCode), { headers: { accept: "text/html" } }));
  assert.ok((await status.text()).includes(`#pf-member=${cred}`));
  const forged = new URL(statusUrl(BASE, dn, s.refCode));
  forged.searchParams.set("s", "A".repeat(22));
  const refused = await statusRoute.GET(new NextRequest(forged, { headers: { accept: "text/html" } }));
  assert.equal(refused.status, 403);
  assert.doesNotMatch(await refused.text(), /pf-member/);

  // Unconfirmed: the status page does not hand it out.
  const u = await addSignup({ email: "unconfirmed@example.com", dn, site: `https://${dn}.pit.world/` });
  const early = await statusRoute.GET(new NextRequest(statusUrl(BASE, dn, u.refCode), { headers: { accept: "text/html" } }));
  assert.doesNotMatch(await early.text(), /pf-member/);
  // The public signup answer never carries it.
  assert.doesNotMatch(JSON.stringify(s), new RegExp(cred.split(".")[1]));
});

test("after sign-in only our own popups are a landing path", async () => {
  const { allowedNext } = await import("../lib/oauth.ts");
  assert.equal(allowedNext("/builds/auth?dn=comp.lang&origin=https%3A%2F%2Fcomp.lang.pit.world"), true);
  assert.equal(allowedNext("/comments/auth?origin=https%3A%2F%2Fcomp.lang.pit.world"), true);
  for (const bad of ["", "/", "/builds/authx?", "/builds/admin", "//evil.example/builds/auth?", "https://evil.example/builds/auth?x=1", "/api/builds/admin?x=/builds/auth?"]) assert.equal(allowedNext(bad), false, bad);
});
