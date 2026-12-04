import crypto from "node:crypto";

/**
 * Community builds: the token a waitlist page holds to submit a build as one
 * CoinPay identity, and the claim string that ties a c0mpute site to a build.
 *
 * The token is separate from the session cookie and from the comments token
 * (own key, `aud: "builds"`), is scoped to one list (`dn`), and lasts 7 days.
 * The identity is the CoinPay `sub`. CoinPay email is never read here.
 */
const TTL = 60 * 60 * 24 * 7;
const key = (purpose: string) => crypto.createHmac("sha256", process.env.SESSION_SECRET || "").update(purpose).digest();
const b64 = (b: crypto.BinaryLike) => Buffer.from(b as any).toString("base64url");

export type BuildsIdentity = { sub: string; name: string; dn: string; exp: number };

export function signBuildsToken(sub: string, name: string, dn: string, now = Date.now()): { token: string; exp: number } {
  const exp = Math.floor(now / 1000) + TTL;
  const body = b64(JSON.stringify({ sub, name, dn, exp, aud: "builds" }));
  return { token: `b1.${body}.${b64(crypto.createHmac("sha256", key("builds-token-v1")).update(body).digest())}`, exp };
}

export function readBuildsToken(token: string | null | undefined, now = Date.now()): BuildsIdentity | null {
  if (!process.env.SESSION_SECRET || !token) return null;
  const [v, body, sig] = token.split(".");
  if (v !== "b1" || !body || !sig) return null;
  const want = b64(crypto.createHmac("sha256", key("builds-token-v1")).update(body).digest());
  if (sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
  try {
    const d = JSON.parse(Buffer.from(body, "base64url").toString());
    if (d.aud !== "builds" || !d.sub || !d.dn || !(d.exp * 1000 > now)) return null;
    return { sub: String(d.sub), name: String(d.name || "member"), dn: String(d.dn), exp: d.exp };
  } catch {
    return null;
  }
}

/**
 * The line a contributor puts in `.well-known/pit-build.txt` of their own
 * c0mpute site: an HMAC over the list, their CoinPay sub and the build id.
 * Only the server can make it, and it is worthless for any other build.
 */
export function buildClaim(dn: string, sub: string, buildId: string): string {
  if (!process.env.SESSION_SECRET) throw new Error("SESSION_SECRET is not set");
  return `pit-build-${crypto.createHmac("sha256", key("builds-claim-v1")).update(`${dn}|${sub}|${buildId}`).digest("hex").slice(0, 40)}`;
}

/** True when some line of the fetched file is exactly the claim. */
export function fileHasClaim(text: string, claim: string): boolean {
  const want = Buffer.from(claim);
  return String(text).split(/\r?\n/).some((line) => {
    const got = Buffer.from(line.trim());
    return got.length === want.length && crypto.timingSafeEqual(got, want);
  });
}
