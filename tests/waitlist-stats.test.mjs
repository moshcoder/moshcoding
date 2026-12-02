import assert from "node:assert/strict";
import test from "node:test";

import { dayOf, waitlistStats, WAITLIST_CORS } from "../lib/waitlist-stats.ts";

test("dayOf reads sqlite text, ISO strings and Dates as UTC days", () => {
  assert.equal(dayOf("2026-12-02 23:59:59"), "2026-12-02");
  assert.equal(dayOf("2026-12-02T10:00:00Z"), "2026-12-02");
  assert.equal(dayOf("2026-12-02T01:00:00+05:00"), "2026-12-01");
  assert.equal(dayOf(new Date("2026-11-30T12:00:00Z")), "2026-11-30");
  assert.equal(dayOf(null), null);
  assert.equal(dayOf("nope"), null);
});

test("waitlistStats zero-fills the window and counts verified", () => {
  const now = new Date("2026-12-02T12:00:00Z");
  const s = waitlistStats("alt.atheism", [
    { created_at: "2026-12-02 09:00:00", verified_at: "2026-12-02 09:05:00" },
    { created_at: "2026-12-02 10:00:00", verified_at: null },
    { created_at: "2026-11-30 10:00:00", verified_at: "2026-11-30 11:00:00" },
    { created_at: "2025-01-01 00:00:00", verified_at: null },
  ], 3, now);
  assert.equal(s.total, 4);
  assert.equal(s.verified, 2);
  assert.deepEqual(s.days, [
    { day: "2026-11-30", n: 1 },
    { day: "2026-12-01", n: 0 },
    { day: "2026-12-02", n: 2 },
  ]);
});

test("CORS allows any origin to post and read", () => {
  assert.equal(WAITLIST_CORS["Access-Control-Allow-Origin"], "*");
  assert.match(WAITLIST_CORS["Access-Control-Allow-Methods"], /POST/);
  assert.match(WAITLIST_CORS["Access-Control-Allow-Headers"], /Content-Type/);
});
