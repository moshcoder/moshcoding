import assert from "node:assert/strict";
import test from "node:test";

import {
  cleanHandle,
  cleanRefCode,
  clampBump,
  clientIp,
  hashIp,
  isSelfReferral,
  leaderboardEntries,
  maskEmail,
  newRefCode,
  normalizeEmail,
  rankPositions,
  referralKey,
  referralLink,
  shareLinks,
  signStatus,
  siteHostFor,
  statusUrl,
  verifyStatus,
} from "../lib/waitlist-referrals.ts";
import { leaderboardList, statusPageHtml } from "../lib/waitlist-referrals-page.ts";

test("codes are 8 readable lowercase characters and survive a holi.days ref", () => {
  const c = newRefCode();
  assert.match(c, /^[a-hj-km-np-z2-9]{8}$/);
  assert.equal(cleanRefCode(c.toUpperCase()), c);
  assert.equal(cleanRefCode("bad code!"), null);
  assert.equal(cleanRefCode(""), null);
  assert.equal(newRefCode(new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7])), "abcdefgh");
});

test("self-referral: case, +tags and Gmail dots are the same person", () => {
  assert.equal(normalizeEmail("A.B+promo@GoogleMail.com"), "ab@gmail.com");
  assert.equal(normalizeEmail("a.b+x@example.com"), "a.b@example.com");
  assert.ok(isSelfReferral("ab@gmail.com", "a.b+2@gmail.com"));
  assert.ok(isSelfReferral("Me@Example.com", "me+waitlist@example.com"));
  assert.ok(!isSelfReferral("me@example.com", "me@example.org"));
  assert.ok(!isSelfReferral("a.b@example.com", "ab@example.com"), "dots only fold on Gmail");
});

test("masking shows first letters and the TLD only", () => {
  assert.equal(maskEmail("anthony@profullstack.com"), "a***@p***.com");
  assert.equal(maskEmail("Z@sub.example.co.uk"), "z***@s***.uk");
  assert.equal(maskEmail("nope"), "***");
});

test("handles: 2-24 visible characters, never an email, link or markup", () => {
  assert.equal(cleanHandle("  riot <b>coder</b> "), "riot bcoder/b");
  assert.equal(cleanHandle("me@example.com"), null);
  assert.equal(cleanHandle("https://spam.example"), null);
  assert.equal(cleanHandle("x"), null);
  assert.equal(cleanHandle("a".repeat(40)).length, 24);
});

test("bump math: each confirmed referral moves you up N places", () => {
  const rows = ["a", "b", "c", "d", "e"].map((id) => ({ id, refs: 0 }));
  rows[4].refs = 1; // e was 5th
  let pos = rankPositions(rows, 3);
  assert.equal(pos.get("e"), 2);
  assert.equal(pos.get("a"), 1);
  assert.equal(pos.get("b"), 3);
  rows[4].refs = 2;
  pos = rankPositions(rows, 3);
  assert.equal(pos.get("e"), 1, "never above #1");
  pos = rankPositions(rows, 0);
  assert.equal(pos.get("e"), 5, "bump 0 keeps signup order");
  assert.equal(clampBump(undefined), 3);
  assert.equal(clampBump("7"), 7);
  assert.equal(clampBump(999), 50);
  assert.equal(clampBump(-2), 0);
  assert.equal(clampBump("x"), 3);
});

test("leaderboard: ranked, handle or masked email, never a full address", () => {
  const e = leaderboardEntries([
    { email: "one@example.com", handle: null, referrals: 2 },
    { email: "two@example.com", handle: "Two", referrals: 5 },
    { email: "zero@example.com", handle: null, referrals: 0 },
  ]);
  assert.deepEqual(e, [
    { rank: 1, name: "Two", handle: true, referrals: 5 },
    { rank: 2, name: "o***@e***.com", handle: false, referrals: 2 },
  ]);
  assert.ok(!JSON.stringify(e).includes("@example.com"));
  assert.match(leaderboardList(e), /o\*\*\*@e\*\*\*\.com: 2 referrals/);
  assert.match(leaderboardList([]), /No confirmed referrals yet/);
});

test("status links are signed per list and code", () => {
  const key = referralKey("status", "test-secret");
  const sig = signStatus("comp.lang", "abcdefgh", key);
  assert.ok(verifyStatus("comp.lang", "abcdefgh", sig, key));
  assert.ok(!verifyStatus("comp.lang", "abcdefgj", sig, key));
  assert.ok(!verifyStatus("other.list", "abcdefgh", sig, key));
  assert.ok(!verifyStatus("comp.lang", "abcdefgh", "", key));
  const url = new URL(statusUrl("https://moshcoding.com", "comp.lang", "abcdefgh", { bump: 5, key }));
  assert.equal(url.pathname, "/api/waitlist/referrals/status");
  assert.equal(url.searchParams.get("s"), sig);
  assert.equal(url.searchParams.get("b"), "5");
});

test("IPs are hashed with a key, never kept raw", () => {
  const key = referralKey("ip", "test-secret");
  const h = hashIp("203.0.113.9", key);
  assert.equal(h, hashIp("203.0.113.9", key));
  assert.notEqual(h, hashIp("203.0.113.9", referralKey("ip", "other-secret")));
  assert.ok(!h.includes("203"));
  assert.equal(hashIp("", key), null);
  const headers = new Headers({ "x-forwarded-for": "198.51.100.1, 10.0.0.1" });
  assert.equal(clientIp(headers), "198.51.100.1");
});

test("share link uses the page's own host for a Moshpit name; plain share links", () => {
  assert.equal(siteHostFor("comp.lang", "https://comp.lang.pit.world/"), "comp.lang.pit.world");
  assert.equal(siteHostFor("comp.lang", "https://evil.example/"), "comp.lang");
  assert.equal(siteHostFor("example.com", "https://www.example.com/x"), "www.example.com");
  assert.equal(siteHostFor("comp.lang", null), "comp.lang");
  assert.equal(referralLink("comp.lang.pit.world", "abcdefgh"), "https://comp.lang.pit.world/?ref=abcdefgh");
  const s = shareLinks("https://x.pit.world/?ref=abcdefgh", "Join me");
  assert.deepEqual(s.map((l) => l.name), ["X", "Bluesky", "LinkedIn", "Email"]);
  for (const l of s) assert.ok(l.href.includes(encodeURIComponent("https://x.pit.world/?ref=abcdefgh")) || l.href.includes("https%3A%2F%2Fx.pit.world"));
});

test("status page escapes and shows place, referrals and the handle form", () => {
  const html = statusPageHtml({
    brand: "<b>x</b>", dn: "comp.lang", siteHost: "comp.lang.pit.world", link: "https://comp.lang.pit.world/?ref=abcdefgh",
    position: 4, total: 20, referrals: 1, bump: 3, handle: null, verified: true,
    action: "/api/waitlist/referrals/status", hidden: { dn: "comp.lang", c: "abcdefgh", s: "sig" }, leaderboard: [],
  });
  assert.match(html, /You are #4 of 20, 1 person referred\./);
  assert.match(html, /&lt;b&gt;x&lt;\/b&gt;/);
  assert.match(html, /name="handle"/);
  assert.doesNotMatch(html, /\$\d|commission|earn/i, "no money promised");
});
