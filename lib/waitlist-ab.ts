/**
 * A/B tests for @profullstack/waitlist launch pages, recorded in CrawlProof
 * (@profullstack/abtest, crawlproof.com/dashboard/experiments). Pages pick their
 * arm locally with the same deterministic hash; this server holds the crp_ token,
 * so only experiments listed here can be written to.
 */
import { createClient, assignArm } from "@profullstack/abtest";

export type WaitlistExperiment = { name: string; description: string; arms: string[]; control: string; min_per_arm?: number };

/** Which look converts best on a waitlist page. "themed" = the page's own look for its name. */
export const WAITLIST_EXPERIMENTS: Record<string, WaitlistExperiment> = {
  "waitlist-look-v1": {
    name: "Waitlist page look",
    description: "@profullstack/waitlist pages on unbuilt Moshpit names: the name's themed look vs the high converting looks from @profullstack/css. Conversion = waitlist signup.",
    arms: ["themed", "clarity", "split", "midnight", "urgency"],
    control: "themed",
    min_per_arm: 200,
  },
};

const UNIT_RE = /^[A-Za-z0-9_-]{8,64}$/;

export function cleanAb(raw: unknown): { experiment: string; unit: string; arm: string } | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const experiment = String(r.experiment ?? "");
  const unit = String(r.unit ?? "");
  const def = WAITLIST_EXPERIMENTS[experiment];
  if (!def || !UNIT_RE.test(unit)) return null;
  // The arm is never trusted from the client: it is recomputed from (experiment, unit).
  return { experiment, unit, arm: assignArm(experiment, unit, def.arms) };
}

let client: ReturnType<typeof createClient> | null = null;
const ensured = new Set<string>();

function ab() {
  if (!client) client = createClient({ token: process.env.CRAWLPROOF_TOKEN, timeoutMs: 3000 });
  return client;
}

async function ensure(experiment: string) {
  if (ensured.has(experiment)) return;
  const def = WAITLIST_EXPERIMENTS[experiment];
  const r: any = await ab().experiment({ key: experiment, ...def });
  if (r?.ok !== false) ensured.add(experiment);
}

export async function recordExposure(a: { experiment: string; unit: string }, dn: string | null) {
  await ensure(a.experiment);
  await ab().assign(a.experiment, a.unit, WAITLIST_EXPERIMENTS[a.experiment].arms);
  return ab().exposure(a.experiment, a.unit, { id: `exp:${a.unit}:${new Date().toISOString().slice(0, 10)}`, properties: dn ? { dn } : undefined } as any);
}

export async function recordConversion(a: { experiment: string; unit: string }, dn: string | null) {
  await ensure(a.experiment);
  return ab().conversion(a.experiment, a.unit, { id: `conv:${a.unit}:${dn || ""}`, properties: dn ? { dn } : undefined } as any);
}

/** Status for pages: running, or stopped with a winner every page should now show. Cached 5 min. */
let statusCache: { at: number; value: Record<string, { status: string; winner: string | null }> } | null = null;
export async function experimentStatus(experiment: string): Promise<{ status: string; winner: string | null; arms: string[] } | null> {
  const def = WAITLIST_EXPERIMENTS[experiment];
  if (!def) return null;
  if (!statusCache || Date.now() - statusCache.at > 300_000) statusCache = { at: Date.now(), value: {} };
  if (!statusCache.value[experiment]) {
    const r: any = await ab().stats(experiment);
    const e = r?.experiment ?? r;
    statusCache.value[experiment] = { status: String(e?.status ?? "running"), winner: e?.winner ?? null };
  }
  return { ...statusCache.value[experiment], arms: def.arms };
}
