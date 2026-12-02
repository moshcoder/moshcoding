import assert from "node:assert/strict";
import test from "node:test";

process.env.SESSION_SECRET = "test-secret-for-comments";
const { signCommentToken, readCommentToken, bearer, displayName } = await import("../lib/comment-token.ts");
const { postAllowed } = await import("../lib/comments.ts");

test("comment tokens round-trip and reject tampering, expiry and session-shaped tokens", () => {
  const { token } = signCommentToken("cp_sub_1", "Ada");
  assert.deepEqual({ ...readCommentToken(token), exp: 0 }, { sub: "cp_sub_1", name: "Ada", exp: 0 });
  assert.equal(readCommentToken(token.slice(0, -2) + "xx"), null);
  assert.equal(readCommentToken(token, Date.now() + 31 * 86400_000), null);
  assert.equal(readCommentToken("abc.def"), null);
  assert.equal(bearer("Bearer x.y.z"), "x.y.z");
});

test("display names never expose an email", () => {
  assert.equal(displayName("s", "Ada"), "Ada");
  assert.match(displayName("s", "ada@example.com"), /^member-[0-9a-f]{6}$/);
  assert.match(displayName("s", null), /^member-/);
});

test("rate limit: 3 a minute, 10 an hour per identity", () => {
  const t0 = 1_000_000;
  for (let i = 0; i < 3; i++) assert.equal(postAllowed("u1", t0 + i), true);
  assert.equal(postAllowed("u1", t0 + 10), false);
  for (let i = 0; i < 7; i++) assert.equal(postAllowed("u1", t0 + 120_000 * (i + 1)), true);
  assert.equal(postAllowed("u1", t0 + 120_000 * 9), false);
});

test("item keys: URLs and short tokens only", async () => {
  const { cleanItem } = await import("../lib/comments.ts");
  assert.equal(cleanItem("https://en.wikipedia.org/wiki/Atheism"), "https://en.wikipedia.org/wiki/Atheism");
  assert.equal(cleanItem("faq:2"), "faq:2");
  assert.equal(cleanItem("javascript:alert(1)"), null);
  assert.equal(cleanItem('https://x.y/"><script>'), null);
  assert.equal(cleanItem(""), null);
  assert.equal(cleanItem("x".repeat(600)), null);
});
