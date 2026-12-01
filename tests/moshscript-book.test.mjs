import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import { BOOK, CHAPTERS, buildBookRequest, isBookHost, wrapCodeBlocks } from "../lib/moshscript-book.ts";
import { blockAnchor } from "../lib/markdown.ts";

test("the book pages answer only on moshscript.com", () => {
  assert.equal(isBookHost("moshscript.com"), true);
  assert.equal(isBookHost("www.MoshScript.com:443"), true);
  assert.equal(isBookHost("moshcoding.com", "moshscript.com"), true);
  assert.equal(isBookHost("moshcoding.com", "https://moshscript.com/?ref=x"), true);
  assert.equal(isBookHost("moshcoding.com"), false);
  assert.equal(isBookHost("moshcoders.com"), false);
  assert.equal(isBookHost("moshscript.com.evil.com"), false);
  assert.equal(isBookHost("moshcoding.com", "evilmoshscript.com"), false);
  assert.equal(isBookHost(null, null), false);
});

test("the gate posts cross-origin to c0mpute.com's shared book store", () => {
  const { url, init } = buildBookRequest({ email: " me@acme.com ", consent: true, updates: false, source: "moshscript.com/book", formToken: "123.sig", trap: "" });
  assert.equal(url, "https://c0mpute.com/api/v1/books/moshscript/request");
  assert.equal(init.method, "POST");
  assert.equal(init.mode, "cors");
  assert.equal(init.credentials, "omit");
  assert.equal(init.headers["content-type"], "application/json");
  assert.deepEqual(JSON.parse(init.body), {
    email: "me@acme.com",
    consent: true,
    updates: false,
    source: "moshscript.com/book",
    form_token: "123.sig",
    company_website: "",
  });
});

test("consent is only ever the literal true", () => {
  const { init } = buildBookRequest({ email: "a@b.co", consent: "yes", updates: 1, source: "s", formToken: "", trap: "bot" });
  const body = JSON.parse(init.body);
  assert.equal(body.consent, false);
  assert.equal(body.updates, false);
  assert.equal(body.company_website, "bot");
});

test("sources fit c0mpute's recorded-source pattern once dots are allowed", () => {
  for (const s of ["moshscript.com/book", "moshscript.com/book/sample", "moshscript.com/book/end"]) assert.match(s, /^[a-z0-9./_:-]{1,48}$/);
});

test("14 chapters with stable anchors", () => {
  assert.equal(CHAPTERS.length, 14);
  assert.deepEqual(CHAPTERS.map((c) => c.n), [...Array(14)].map((_, i) => i + 1));
  assert.ok(CHAPTERS.some((c) => c.id === "network" && c.n === 5));
});

test("code blocks in a pandoc fragment get a copy wrapper", () => {
  const html = wrapCodeBlocks('<p>x</p><pre class="sourceCode js"><code>a</code></pre><pre><code>b</code></pre>');
  assert.equal(html.match(/<div class="code-wrap"><pre/g).length, 2);
});

test("block anchors: safe ids only", () => {
  assert.equal(blockAnchor("examples"), "examples");
  assert.equal(blockAnchor("ex-network"), "ex-network");
  assert.equal(blockAnchor("b_0_12"), undefined);
  assert.equal(blockAnchor('x" onmouseover="'), undefined);
});

test("moshscript.com config: book block, examples gallery, chapter links, no em dashes", () => {
  const cfg = JSON.parse(fs.readFileSync(new URL("../configs/moshscript.com.json", import.meta.url), "utf8"));
  const ids = cfg.blocks.map((b) => b.id);
  assert.ok(ids.includes("book"));
  assert.ok(ids.includes("examples"));
  const ex = cfg.blocks.filter((b) => b.id.startsWith("ex-"));
  assert.ok(ex.length >= 10 && ex.length <= 12, `gallery has ${ex.length}`);
  const anchors = new Set(CHAPTERS.map((c) => `ch-${c.id}`));
  for (const b of ex) {
    assert.match(b.content, /```js\n[\s\S]+```\n/);
    assert.match(b.content, /```text\n[\s\S]+```/);
    const link = b.content.match(/https:\/\/moshscript\.com\/book#(ch-[a-z]+)/);
    assert.ok(link && anchors.has(link[1]), `${b.id} links a real chapter`);
  }
  const all = JSON.stringify(cfg) + JSON.stringify(BOOK) + JSON.stringify(CHAPTERS);
  assert.doesNotMatch(all, /\u2014/);
});
