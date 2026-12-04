import { isMoshpitName } from "@/lib/moshpit-tlds";

/**
 * Pages that may receive a comment token: *.pit.world relays, Moshpit names, plus COMMENTS_ORIGINS.
 * Never gateway.c0mpute.com, even when listed: every site anyone publishes there shares that one
 * origin, so any of them could open the popup and collect a visitor's token.
 */
export async function allowedCommentOrigin(origin: string | null): Promise<string | null> {
  if (!origin) return null;
  let u: URL;
  try { u = new URL(origin); } catch { return null; }
  if (u.protocol !== "https:" || u.pathname !== "/" || u.search || u.hash || u.username) return null;
  const host = u.hostname.toLowerCase();
  const extra = String(process.env.COMMENTS_ORIGINS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (host === "gateway.c0mpute.com") return null;
  const ok =
    (host.endsWith(".pit.world") && host.split(".").length >= 4) ||
    extra.includes(host) ||
    (host.split(".").length === 2 && (await isMoshpitName(host).catch(() => false)));
  return ok ? u.origin : null;
}
