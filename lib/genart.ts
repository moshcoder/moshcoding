// AI hero-image generation for tenant pages (?style=metal,punk…), drawn on the
// c0mpute network. One image takes minutes, so the first request starts it in
// the background and later requests get it from the filesystem (DATA_DIR).

import fs from "node:fs";
import path from "node:path";

const POLL_MS = 10_000;
/** Queue plus drawing time on a busy network. */
const GIVE_UP_MS = 60 * 60_000;
/** After a failure, leave the network alone for a while. */
const COOL_DOWN_MS = 10 * 60_000;
const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), ".data");
const CACHE_DIR = path.join(DATA_DIR, "generated");

export function imagesEnabled(): boolean {
  return Boolean(process.env.C0MPUTE_API_KEY);
}

/** Stable cache key from domain + sorted genres. */
export function imageKey(dn: string, styles: string[]): string {
  const g = [...styles].sort().join("-") || "default";
  return `${dn}__${g}`.replace(/[^a-z0-9._-]/gi, "_").slice(0, 120);
}

export function cachedPath(key: string): string {
  return path.join(CACHE_DIR, `${key}.png`);
}

export function readCached(key: string): Buffer | null {
  const p = cachedPath(key);
  try {
    return fs.existsSync(p) ? fs.readFileSync(p) : null;
  } catch {
    return null;
  }
}

/** Is the hero drawn yet? If not, start it, so a later visit has it. */
export function heroReady(brand: string, dn: string, styles: string[]): boolean {
  if (fs.existsSync(cachedPath(imageKey(dn, styles)))) return true;
  if (imagesEnabled()) startImage(brand, dn, styles);
  return false;
}

function buildPrompt(brand: string, styles: string[]): string {
  const genres = styles.length ? styles.join(" / ") : "metal";
  // Brand palette is constant (poison lime green on near-black) regardless of genre.
  return [
    `Square album-cover / gig-poster artwork inspired by the name "${brand}".`,
    `Genre and mood: ${genres}.`,
    `Strict two-tone brand palette: near-black background (#0a0a0a) with poison acid-lime green (#9EF01A) as the only accent; small touches of desaturated bone white are OK.`,
    `Subject: a gritty ${genres} scene in the moshcoding house style — a mohawked skeleton hunched over a glowing laptop, code and sparks flying, torn distressed textures, halftone grit, high contrast.`,
    `No text, no letters. Screen-print / risograph feel. No real photos, no gradients-to-white, no other colors.`,
    `Centered composition, poster-like, 1:1.`,
  ].join(" ");
}

type Options = { fetchImpl?: typeof fetch; pollMs?: number };

/** Draws the image on c0mpute, writes it to the cache, and returns the PNG bytes. */
export async function generateAndCache(
  brand: string,
  dn: string,
  styles: string[],
  { fetchImpl = fetch, pollMs = POLL_MS }: Options = {},
): Promise<Buffer | null> {
  const key = process.env.C0MPUTE_API_KEY;
  if (!key) return null;
  const base = (process.env.C0MPUTE_URL || "https://infernetprotocol.com").replace(/\/+$/, "");
  const headers = { authorization: `Bearer ${key}`, "content-type": "application/json" };
  const failed = async (res: Response) => {
    console.error("c0mpute image failed:", res.status, (await res.text().catch(() => "")).slice(0, 200));
    return null;
  };

  const start = await fetchImpl(`${base}/api/chat/image`, {
    method: "POST",
    headers,
    body: JSON.stringify({ prompt: buildPrompt(brand, styles), size: "square" }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!start.ok) return failed(start);
  const { id } = (await start.json()) as { id?: string };
  if (!id) return null;

  const until = Date.now() + GIVE_UP_MS;
  while (Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, pollMs));
    const res = await fetchImpl(`${base}/api/chat/image/${encodeURIComponent(id)}`, {
      headers,
      signal: AbortSignal.timeout(30_000),
    });
    if (res.status === 202) continue;
    if (!res.ok) return failed(res);
    const buf = Buffer.from(await res.arrayBuffer());
    try {
      fs.mkdirSync(CACHE_DIR, { recursive: true });
      fs.writeFileSync(cachedPath(imageKey(dn, styles)), buf);
    } catch (err: any) {
      console.error("image cache write failed:", err?.message);
    }
    return buf;
  }
  console.error("c0mpute image timed out:", id);
  return null;
}

let drawing = false;
let restUntil = 0;

/**
 * Starts one image in the background. One at a time for the whole process:
 * anybody can ask for any name, and each image holds a network worker for
 * minutes. Returns whether this call started it.
 */
export function startImage(brand: string, dn: string, styles: string[], options?: Options): boolean {
  if (drawing || Date.now() < restUntil) return false;
  drawing = true;
  void generateAndCache(brand, dn, styles, options)
    .catch((err: any) => {
      console.error("c0mpute image failed:", err?.message);
      return null;
    })
    .then((buf) => {
      if (!buf) restUntil = Date.now() + COOL_DOWN_MS;
      drawing = false;
    });
  return true;
}
