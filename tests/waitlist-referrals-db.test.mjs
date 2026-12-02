import assert from "node:assert/strict";
import test from "node:test";

process.env.TURSO_DATABASE_URL = "file::memory:";

const {
  addSignup,
  verifySignup,
  referralStatus,
  referralLeaderboard,
  setReferralHandle,
  ensureRefCode,
  db,
  ensureSchema,
} = await import("../lib/db.ts");

await ensureSchema();
const DN = "ref.test";

test("a signup gets a code; a confirmed referral credits the referrer and bumps them", async () => {
  // Five people ahead of the referrer.
  for (const n of [1, 2, 3, 4]) {
    const r = await addSignup({ email: `early${n}@example.com`, dn: DN });
    await verifySignup(r.token);
  }
  const alice = await addSignup({ email: "alice@example.com", dn: DN, site: "https://ref.test.pit.world/" });
  assert.match(alice.refCode, /^[a-z2-9]{8}$/);
  assert.equal(alice.siteHost, "ref.test.pit.world");
  await verifySignup(alice.token);

  let st = await referralStatus(DN, alice.refCode, 3);
  assert.equal(st.position, 5);
  assert.equal(st.referrals, 0);

  const bob = await addSignup({ email: "bob@example.com", dn: DN, ref: alice.refCode, ipHash: "ip-1" });
  assert.deepEqual(bob.referral, { credited: true });
  st = await referralStatus(DN, alice.refCode, 3);
  assert.equal(st.referrals, 0, "only confirmed referrals count");

  const v = await verifySignup(bob.token);
  assert.equal(v.refCode, bob.refCode);
  st = await referralStatus(DN, alice.refCode, 3);
  assert.equal(st.referrals, 1);
  assert.equal(st.position, 2, "moved up 3 places");
  assert.equal(st.total, 6);
});

test("self-referral is refused (case, +tag, Gmail dots)", async () => {
  const me = await addSignup({ email: "first.last@gmail.com", dn: DN });
  const again = await addSignup({ email: "FirstLast+2@googlemail.com", dn: DN, ref: me.refCode });
  assert.deepEqual(again.referral, { credited: false, reason: "self" });
});

test("one credit per referred email; unknown codes and other lists credit nobody", async () => {
  const a = await addSignup({ email: "carol@example.com", dn: DN });
  const b = await addSignup({ email: "dave@example.com", dn: DN });
  const first = await addSignup({ email: "erin@example.com", dn: DN, ref: a.refCode });
  assert.equal(first.referral.credited, true);
  // Same person under a +tag on the same list: no second credit.
  const twice = await addSignup({ email: "erin+x@example.com", dn: DN, ref: b.refCode });
  assert.deepEqual(twice.referral, { credited: false, reason: "duplicate" });
  // Repeat signup with another ref never overwrites the first touch.
  const repeat = await addSignup({ email: "erin@example.com", dn: DN, ref: b.refCode });
  assert.equal(repeat.already, true);
  assert.equal(repeat.referral, undefined);
  const unknown = await addSignup({ email: "frank@example.com", dn: DN, ref: "zzzzzzzz" });
  assert.deepEqual(unknown.referral, { credited: false, reason: "unknown" });
  const otherList = await addSignup({ email: "gina@example.com", dn: "other.test", ref: a.refCode });
  assert.deepEqual(otherList.referral, { credited: false, reason: "unknown" });
});

test("one hashed IP credits at most 3 referred signups per list per day", async () => {
  const host = await addSignup({ email: "host@example.com", dn: DN });
  const got = [];
  for (const n of [1, 2, 3, 4]) {
    const r = await addSignup({ email: `farm${n}@example.com`, dn: DN, ref: host.refCode, ipHash: "same-ip" });
    got.push(r.referral.reason || "ok");
  }
  assert.deepEqual(got, ["ok", "ok", "ok", "ip_limit"]);
  const fresh = await addSignup({ email: "farm5@example.com", dn: DN, ref: host.refCode, ipHash: "other-ip" });
  assert.equal(fresh.referral.credited, true);
  const raw = await db().execute({ sql: "SELECT ip_hash FROM signups WHERE email = ?", args: ["farm1@example.com"] });
  assert.equal(raw.rows[0].ip_hash, "same-ip", "only the hash the route passed is stored");
});

test("leaderboard: confirmed only, masked emails unless a handle was chosen", async () => {
  const lb = await addSignup({ email: "leader@example.com", dn: "lb.test" });
  const other = await addSignup({ email: "other@example.com", dn: "lb.test" });
  for (const n of [1, 2]) {
    const r = await addSignup({ email: `l${n}@example.com`, dn: "lb.test", ref: lb.refCode });
    await verifySignup(r.token);
  }
  const r3 = await addSignup({ email: "o1@example.com", dn: "lb.test", ref: other.refCode });
  await verifySignup(r3.token);
  await addSignup({ email: "pending@example.com", dn: "lb.test", ref: other.refCode }); // never confirms
  let board = await referralLeaderboard("lb.test", 10);
  assert.deepEqual(board, [
    { rank: 1, name: "l***@e***.com", handle: false, referrals: 2 },
    { rank: 2, name: "o***@e***.com", handle: false, referrals: 1 },
  ]);
  assert.ok(await setReferralHandle("lb.test", lb.refCode, "Leader"));
  board = await referralLeaderboard("lb.test", 1);
  assert.deepEqual(board, [{ rank: 1, name: "Leader", handle: true, referrals: 2 }]);
});

test("rows from before referrals get a code on demand", async () => {
  await db().execute({ sql: "INSERT INTO signups (email, dn) VALUES (?, ?)", args: ["legacy@example.com", "old.test"] });
  const code = await ensureRefCode("legacy@example.com", "old.test");
  assert.match(code, /^[a-z2-9]{8}$/);
  assert.equal(await ensureRefCode("legacy@example.com", "old.test"), code);
  const again = await addSignup({ email: "legacy@example.com", dn: "old.test" });
  assert.equal(again.refCode, code);
  assert.equal(await ensureRefCode("nobody@example.com", "old.test"), null);
});
