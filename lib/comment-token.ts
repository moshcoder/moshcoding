import crypto from "node:crypto";

/**
 * A token that only lets a page post comments as this CoinPay identity. Separate
 * from the session cookie (which never leaves moshcoding.com): HMAC with a key
 * derived from SESSION_SECRET for this one purpose, 30 day expiry.
 */
const TTL = 60 * 60 * 24 * 30;
const key = () => crypto.createHmac("sha256", process.env.SESSION_SECRET || "").update("comments-token-v1").digest();
const b64 = (b: crypto.BinaryLike) => Buffer.from(b as any).toString("base64url");

export type CommentIdentity = { sub: string; name: string; exp: number };

export function signCommentToken(sub: string, name: string, now = Date.now()): { token: string; exp: number } {
  const exp = Math.floor(now / 1000) + TTL;
  const body = b64(JSON.stringify({ sub, name, exp, aud: "comments" }));
  return { token: `c1.${body}.${b64(crypto.createHmac("sha256", key()).update(body).digest())}`, exp };
}

export function readCommentToken(token: string | null | undefined, now = Date.now()): CommentIdentity | null {
  if (!process.env.SESSION_SECRET || !token) return null;
  const [v, body, sig] = token.split(".");
  if (v !== "c1" || !body || !sig) return null;
  const want = b64(crypto.createHmac("sha256", key()).update(body).digest());
  if (sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
  try {
    const d = JSON.parse(Buffer.from(body, "base64url").toString());
    if (d.aud !== "comments" || !d.sub || !(d.exp * 1000 > now)) return null;
    return { sub: String(d.sub), name: String(d.name || "member"), exp: d.exp };
  } catch {
    return null;
  }
}

export function bearer(h: string | null): string | null {
  const m = /^Bearer\s+(\S+)$/i.exec(h || "");
  return m ? m[1] : null;
}

/** A public display name: the CoinPay name, never the email; else a stable short handle. */
export function displayName(sub: string, name: string | null | undefined): string {
  const n = String(name || "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 60);
  if (n && !n.includes("@")) return n;
  return `member-${crypto.createHash("sha256").update(sub).digest("hex").slice(0, 6)}`;
}
