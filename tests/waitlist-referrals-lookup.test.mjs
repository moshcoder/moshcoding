import assert from "node:assert/strict";
import test from "node:test";

process.env.TURSO_DATABASE_URL = "file::memory:";
delete process.env.DATABASE_URL;
delete process.env.REFERRAL_LOOKUP_KEY;

const { NextRequest } = await import("next/server");
const route = await import("../app/api/waitlist/referrals/lookup/route.ts");
const { addSignup, verifySignup, db, ensureSchema, referralLookup } = await import("../lib/db.ts");
const { hostNamesList, bearerMatches } = await import("../lib/waitlist-referrals.ts");

await ensureSchema();

const KEY = "test-lookup-key-0123456789abcdef";
const DN = "comp.lang";
const SITE = "comp.lang.pit.world";

const post = (body, headers = { authorization: `Bearer ${KEY}` }) =>
  route.POST(new NextRequest(new URL("/api/waitlist/referrals/lookup", "https://moshcoding.com"), {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  }));
const ask = async (body) => {
  const r = await post(body);
  assert.equal(r.status, 200);
  return r.json();
};
const NONE = { exists: false, self: false };

// A confirmed owner (joined on the relay page), an unconfirmed one, and one on another list.
const owner = await addSignup({ email: "first.last@gmail.com", dn: DN, site: `https://${SITE}/` });
await verifySignup(owner.token);
const pending = await addSignup({ email: "pending@example.com", dn: DN, site: `https://${SITE}/` });
const other = await addSignup({ email: "other@example.com", dn: "rec.horror", site: "https://rec.horror.pit.world/" });
await verifySignup(other.token);

test("a host names a list: the name, its pit.world relay, a subdomain of the name", () => {
  assert.equal(hostNamesList("comp.lang", "comp.lang.pit.world"), true);
  assert.equal(hostNamesList("comp.lang", "comp.lang"), true);
  assert.equal(hostNamesList("comp.lang", "COMP.LANG.PIT.WORLD"), true);
  assert.equal(hostNamesList("example.com", "www.example.com"), true);
  assert.equal(hostNamesList("comp.lang", "rec.horror.pit.world"), false);
  assert.equal(hostNamesList("comp.lang", "comp.lang.evil.world"), false);
  assert.equal(hostNamesList("comp.lang", "xcomp.lang"), false);
  assert.equal(hostNamesList("comp.lang", "pit.world"), false);
  assert.equal(hostNamesList("comp.lang", ""), false);
});

test("bearerMatches needs the exact secret", () => {
  assert.equal(bearerMatches(`Bearer ${KEY}`, KEY), true);
  assert.equal(bearerMatches(`bearer ${KEY}`, KEY), true);
  assert.equal(bearerMatches(`Bearer ${KEY}x`, KEY), false);
  assert.equal(bearerMatches(`Bearer ${KEY.slice(0, -1)}`, KEY), false);
  assert.equal(bearerMatches(KEY, KEY), false);
  assert.equal(bearerMatches(null, KEY), false);
  assert.equal(bearerMatches("Bearer ", ""), false);
});

test("off (404) while REFERRAL_LOOKUP_KEY is unset, whatever is sent", async () => {
  delete process.env.REFERRAL_LOOKUP_KEY;
  assert.equal((await post({ code: owner.refCode, site: SITE })).status, 404);
  assert.equal((await post({ code: owner.refCode, site: SITE }, {})).status, 404);
  process.env.REFERRAL_LOOKUP_KEY = "";
  assert.equal((await post({ code: owner.refCode, site: SITE }, { authorization: "Bearer " })).status, 404);
});

test("401 for a missing or wrong bearer", async () => {
  process.env.REFERRAL_LOOKUP_KEY = KEY;
  for (const headers of [{}, { authorization: "Bearer wrong" }, { authorization: KEY }, { authorization: `Basic ${KEY}` }, { authorization: `Bearer ${KEY}x` }]) {
    const r = await post({ code: owner.refCode, site: SITE }, headers);
    assert.equal(r.status, 401);
    assert.deepEqual(await r.json(), { error: "unauthorized" });
  }
});

test("unknown code, unconfirmed signup and wrong site are the same answer", async () => {
  process.env.REFERRAL_LOOKUP_KEY = KEY;
  assert.deepEqual(await ask({ code: "zzzzzzzz", site: SITE }), NONE);
  assert.deepEqual(await ask({ code: pending.refCode, site: SITE }), NONE);
  assert.deepEqual(await ask({ code: pending.refCode, site: SITE, email: "pending@example.com" }), NONE, "no self answer for a code that does not count");
  assert.deepEqual(await ask({ code: owner.refCode, site: "rec.horror.pit.world" }), NONE);
  assert.deepEqual(await ask({ code: owner.refCode, site: "rec.horror.pit.world", email: "first.last@gmail.com" }), NONE);
  assert.deepEqual(await ask({ code: other.refCode, site: SITE }), NONE);
  assert.deepEqual(await ask({ code: owner.refCode, site: "pit.world" }), NONE);
  // Malformed input is also just "no".
  assert.deepEqual(await ask({ code: "no", site: SITE }), NONE);
  assert.deepEqual(await ask({ code: owner.refCode }), NONE);
  assert.deepEqual(await ask({ code: owner.refCode, site: "https://comp.lang.pit.world/x" }), NONE);
  assert.deepEqual(await ask({ code: owner.refCode, site: 7 }), NONE);
  assert.deepEqual(await ask("not json"), NONE);
});

test("a confirmed code on its site's list exists; the answer is two booleans and nothing else", async () => {
  process.env.REFERRAL_LOOKUP_KEY = KEY;
  const r = await post({ code: owner.refCode, site: SITE });
  const text = await r.text();
  assert.deepEqual(JSON.parse(text), { exists: true, self: false });
  assert.equal(text.includes("gmail"), false);
  assert.match(r.headers.get("cache-control"), /no-store/);
  // The code as typed in capitals, and the list's bare name as the site.
  assert.deepEqual(await ask({ code: owner.refCode.toUpperCase(), site: SITE.toUpperCase() }), { exists: true, self: false });
  assert.deepEqual(await ask({ code: owner.refCode, site: DN }), { exists: true, self: false });
  // It starts to exist when the signup confirms.
  await verifySignup(pending.token);
  assert.deepEqual(await ask({ code: pending.refCode, site: SITE }), { exists: true, self: false });
});

test("self: the owner's email in any spelling (case, +tag, Gmail dots, googlemail)", async () => {
  process.env.REFERRAL_LOOKUP_KEY = KEY;
  for (const email of ["first.last@gmail.com", "First.Last@Gmail.com", "firstlast+door@gmail.com", "f.i.r.s.t.last@googlemail.com", "  FIRSTLAST@GMAIL.COM "]) {
    assert.deepEqual(await ask({ code: owner.refCode, site: SITE, email }), { exists: true, self: true }, email);
  }
});

test("not self: someone else, an empty or unusable email", async () => {
  process.env.REFERRAL_LOOKUP_KEY = KEY;
  for (const email of ["someone@example.com", "first.last@example.com", "", null, 42, "x".repeat(300)]) {
    assert.deepEqual(await ask({ code: owner.refCode, site: SITE, email }), { exists: true, self: false }, String(email).slice(0, 20));
  }
});

test("a row from before email_norm existed still answers self", async () => {
  await db().execute({ sql: "INSERT INTO signups (email, dn, ref_code, verified_at) VALUES (?, ?, ?, ?)", args: ["old.timer@gmail.com", DN, "oldcode22", "2026-01-01 00:00:00"] });
  assert.deepEqual(await referralLookup("oldcode22", SITE, "OldTimer+x@googlemail.com"), { exists: true, self: true });
  assert.deepEqual(await referralLookup("oldcode22", SITE, "new@example.com"), { exists: true, self: false });
});

test("429 once one address has spent its burst, before the key is checked", async () => {
  process.env.REFERRAL_LOOKUP_KEY = KEY;
  const from = { "x-forwarded-for": "203.0.113.9" };
  let limited = 0;
  for (let i = 0; i < 140; i++) if ((await post({ code: "zzzzzzzz", site: SITE }, { ...from, authorization: "Bearer guess" })).status === 429) limited++;
  assert.ok(limited > 0, "guessing is throttled");
  assert.equal((await post({ code: owner.refCode, site: SITE }, { ...from, authorization: `Bearer ${KEY}` })).status, 429);
  assert.equal((await post({ code: owner.refCode, site: SITE }, { "x-forwarded-for": "203.0.113.10", authorization: `Bearer ${KEY}` })).status, 200);
});
