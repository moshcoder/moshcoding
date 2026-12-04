import assert from "node:assert/strict";
import test from "node:test";
const { allowedBuildsOrigin, buildsCorsOrigin, configuredBuildsHosts } = await import("../lib/build-origins.ts");

test("default: a builds token goes only to the list's own site", () => {
  delete process.env.BUILDS_ORIGINS;
  assert.equal(allowedBuildsOrigin("https://comp.lang.pit.world", "comp.lang"), "https://comp.lang.pit.world");
  assert.equal(allowedBuildsOrigin("https://comp.lang", "comp.lang"), "https://comp.lang");
  assert.equal(allowedBuildsOrigin("https://COMP.LANG.pit.world", "comp.lang"), "https://comp.lang.pit.world");
  for (const bad of [
    "https://gateway.c0mpute.com",
    "https://rec.horror.pit.world",
    "https://x.comp.lang",
    "https://x.comp.lang.pit.world",
    "https://comp.lang.pit.world.evil.com",
    "https://evilcomp.lang.pit.world",
    "http://comp.lang.pit.world",
    "https://comp.lang.pit.world:8443",
    "https://comp.lang.pit.world/path",
    "https://comp.lang.pit.world/?q=1",
    "https://user@comp.lang.pit.world",
    "null",
    "*",
    "",
    null,
  ]) assert.equal(allowedBuildsOrigin(bad, "comp.lang"), null, String(bad));
  assert.equal(allowedBuildsOrigin("https://comp.lang.pit.world", null), null);
  assert.equal(allowedBuildsOrigin("https://gateway.c0mpute.com", "gateway.c0mpute.com"), null);
});

test("BUILDS_ORIGINS is an exact list: no wildcards, never the shared gateway", () => {
  process.env.BUILDS_ORIGINS = " comp.lang.pit.world, *.pit.world, .pit.world, gateway.c0mpute.com, https://rec.horror.pit.world, alt.test.pit.world ";
  assert.deepEqual(configuredBuildsHosts(), ["comp.lang.pit.world", "alt.test.pit.world"]);
  assert.equal(allowedBuildsOrigin("https://comp.lang.pit.world", "comp.lang"), "https://comp.lang.pit.world");
  assert.equal(allowedBuildsOrigin("https://rec.horror.pit.world", "rec.horror"), null, "not on the list");
  assert.equal(allowedBuildsOrigin("https://alt.test.pit.world", "comp.lang"), null, "listed, but not this list's site");
  assert.equal(allowedBuildsOrigin("https://gateway.c0mpute.com", "comp.lang"), null);
  assert.equal(buildsCorsOrigin("https://alt.test.pit.world"), "https://alt.test.pit.world");
  assert.equal(buildsCorsOrigin("https://rec.horror.pit.world"), null);
  assert.equal(buildsCorsOrigin("https://gateway.c0mpute.com"), null);
  delete process.env.BUILDS_ORIGINS;
});

test("CORS default: pit.world relay hosts only", () => {
  delete process.env.BUILDS_ORIGINS;
  assert.equal(buildsCorsOrigin("https://comp.lang.pit.world"), "https://comp.lang.pit.world");
  for (const bad of ["https://pit.world", "https://x.pit.world", "https://gateway.c0mpute.com", "https://evil.example", "http://comp.lang.pit.world", "https://comp.lang.pit.world.evil.com", "null", null]) {
    assert.equal(buildsCorsOrigin(bad), null, String(bad));
  }
});
