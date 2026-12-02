import assert from "node:assert/strict";
import test from "node:test";
const { allowedCommentOrigin } = await import("../lib/comment-origins.ts");

test("only our https origins get comment tokens", async () => {
  assert.equal(await allowedCommentOrigin("https://alt.atheism.pit.world"), "https://alt.atheism.pit.world");
  assert.equal(await allowedCommentOrigin("https://gateway.c0mpute.com"), "https://gateway.c0mpute.com");
  assert.equal(await allowedCommentOrigin("http://alt.atheism.pit.world"), null);
  assert.equal(await allowedCommentOrigin("https://pit.world.evil.com"), null);
  assert.equal(await allowedCommentOrigin("https://evilpit.world"), null);
  assert.equal(await allowedCommentOrigin("https://alt.atheism.pit.world/path"), null);
  assert.equal(await allowedCommentOrigin(null), null);
});
