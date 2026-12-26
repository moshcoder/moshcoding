import { afterAll, beforeAll, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "genart-"));
process.env.DATA_DIR = dir;
const { generateAndCache, imagesEnabled, imageKey, readCached } = await import("../lib/genart.ts");
const before = process.env.C0MPUTE_API_KEY;

beforeAll(() => {
  process.env.C0MPUTE_API_KEY = "ik_test";
});
afterAll(() => {
  if (before === undefined) delete process.env.C0MPUTE_API_KEY;
  else process.env.C0MPUTE_API_KEY = before;
  fs.rmSync(dir, { recursive: true, force: true });
});

test("starts a c0mpute job, polls it, and caches the image", async () => {
  const answers = [
    Response.json({ id: "job-1" }, { status: 202 }),
    Response.json({ status: "pending" }, { status: 202 }),
    new Response("png-bytes", { headers: { "content-type": "image/png" } }),
  ];
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(String(url));
    return answers.shift();
  };
  expect(imagesEnabled()).toBe(true);
  const buf = await generateAndCache("Acme", "acme.test", ["punk"], { fetchImpl, pollMs: 1 });
  expect(buf.toString()).toBe("png-bytes");
  expect(readCached(imageKey("acme.test", ["punk"])).toString()).toBe("png-bytes");
  expect(urls).toEqual([
    "https://infernetprotocol.com/api/chat/image",
    "https://infernetprotocol.com/api/chat/image/job-1",
    "https://infernetprotocol.com/api/chat/image/job-1",
  ]);
});

test("a refused job gives no image and caches nothing", async () => {
  const fetchImpl = async () => Response.json({ error: "no balance" }, { status: 402 });
  expect(await generateAndCache("Acme", "other.test", [], { fetchImpl, pollMs: 1 })).toBeNull();
  expect(readCached(imageKey("other.test", []))).toBeNull();
});
