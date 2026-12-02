import { isMoshpitName } from "@/lib/moshpit-tlds";

/** Pages that may receive a comment token: our c0mpute gateway, *.pit.world relays, Moshpit names, plus COMMENTS_ORIGINS. */
export async function allowedCommentOrigin(origin: string | null): Promise<string | null> {
  if (!origin) return null;
  let u: URL;
  try { u = new URL(origin); } catch { return null; }
  if (u.protocol !== "https:" || u.pathname !== "/" || u.search || u.hash || u.username) return null;
  const host = u.hostname.toLowerCase();
  const extra = String(process.env.COMMENTS_ORIGINS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  const ok =
    host === "gateway.c0mpute.com" ||
    (host.endsWith(".pit.world") && host.split(".").length >= 4) ||
    extra.includes(host) ||
    (host.split(".").length === 2 && (await isMoshpitName(host).catch(() => false)));
  return ok ? u.origin : null;
}
