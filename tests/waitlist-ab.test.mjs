import assert from "node:assert/strict";
import test from "node:test";
import { assignArm } from "@profullstack/abtest";
import { cleanAb, WAITLIST_EXPERIMENTS } from "../lib/waitlist-ab.ts";

test("cleanAb only accepts known experiments and sane unit ids", () => {
  assert.equal(cleanAb({ experiment: "nope", unit: "abcdefgh12" }), null);
  assert.equal(cleanAb({ experiment: "waitlist-look-v1", unit: "x" }), null);
  assert.equal(cleanAb(null), null);
});

test("cleanAb recomputes the arm and ignores a client-claimed one", () => {
  const a = cleanAb({ experiment: "waitlist-look-v1", unit: "unit_123456", arm: "hacked" });
  assert.equal(a.arm, assignArm("waitlist-look-v1", "unit_123456", WAITLIST_EXPERIMENTS["waitlist-look-v1"].arms));
  assert.ok(WAITLIST_EXPERIMENTS["waitlist-look-v1"].arms.includes(a.arm));
});

test("the themed look is the control", () => {
  assert.equal(WAITLIST_EXPERIMENTS["waitlist-look-v1"].control, "themed");
});
