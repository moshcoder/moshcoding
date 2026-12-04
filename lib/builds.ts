/**
 * Community builds: the registry behind "build this site" on the waitlist pages.
 *
 * A contributor publishes a static site on c0mpute under their own key, proves
 * it is theirs with a claim file, and it becomes a candidate for a name once the
 * owner approves it. Confirmed waitlist members vote; the owner picks the winner.
 * Nothing a contributor publishes is ever served from one of our origins by this
 * code: a build is a row and a link to the gateway.
 *
 * Status: pending (started, then verified and awaiting approval: `verified_at`
 * tells the two apart), listed (public, votable), winner, hidden.
 */
import crypto from "node:crypto";
import { db, ensureSchema } from "@/lib/db";
import { sqlTime } from "@/lib/sql-time";
import { IP_DAILY_LIMIT, normalizeEmail, voterId } from "@/lib/waitlist-referrals";

export type BuildStatus = "pending" | "listed" | "hidden" | "winner";

export type Build = {
  id: string;
  dn: string;
  sub: string;
  author: string;
  title: string;
  summary: string;
  siteId: string | null;
  ownerKey: string | null;
  verifiedSeq: string | null;
  sizeBytes: number | null;
  status: BuildStatus;
  createdAt: string;
  updatedAt: string;
  verifiedAt: string | null;
};

let ready: Promise<void> | undefined;
export function ensureBuilds(): Promise<void> {
  if (!ready) ready = (async () => {
    await ensureSchema();
    const d = db();
    // live_key is "<dn>|<sub>" while the build is not hidden and NULL once it is:
    // a plain unique index on it is "one live build per person per list" on both
    // SQLite and Postgres (NULLs never clash), with no partial index.
    await d.execute(`CREATE TABLE IF NOT EXISTS builds (
      id           TEXT PRIMARY KEY,
      dn           TEXT NOT NULL,
      sub          TEXT NOT NULL,
      author       TEXT NOT NULL,
      title        TEXT NOT NULL,
      summary      TEXT NOT NULL DEFAULT '',
      site_id      TEXT,
      owner_key    TEXT,
      verified_seq TEXT,
      size_bytes   INTEGER,
      status       TEXT NOT NULL DEFAULT 'pending',
      live_key     TEXT,
      created_at   TEXT NOT NULL,
      updated_at   TEXT NOT NULL,
      verified_at  TEXT
    )`);
    await d.execute(`CREATE UNIQUE INDEX IF NOT EXISTS builds_dn_site ON builds (dn, site_id)`);
    await d.execute(`CREATE UNIQUE INDEX IF NOT EXISTS builds_live ON builds (live_key)`);
    await d.execute(`CREATE INDEX IF NOT EXISTS builds_dn_status ON builds (dn, status)`);
    await d.execute(`CREATE TABLE IF NOT EXISTS build_votes (
      dn         TEXT NOT NULL,
      voter      TEXT NOT NULL,
      build_id   TEXT NOT NULL,
      ip_hash    TEXT,
      created_at TEXT NOT NULL,
      PRIMARY KEY (dn, voter)
    )`);
    await d.execute(`CREATE INDEX IF NOT EXISTS build_votes_build ON build_votes (build_id)`);
    await d.execute(`CREATE INDEX IF NOT EXISTS build_votes_ip ON build_votes (dn, ip_hash, created_at)`);
    await d.execute(`CREATE TABLE IF NOT EXISTS build_reports (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      build_id   TEXT NOT NULL,
      reason     TEXT NOT NULL,
      reporter   TEXT,
      created_at TEXT NOT NULL
    )`);
    await d.execute(`CREATE INDEX IF NOT EXISTS build_reports_build ON build_reports (build_id, id)`);
  })();
  return ready;
}

const toBuild = (r: any): Build => ({
  id: String(r.id), dn: String(r.dn), sub: String(r.sub), author: String(r.author), title: String(r.title), summary: String(r.summary || ""),
  siteId: r.site_id ? String(r.site_id) : null, ownerKey: r.owner_key ? String(r.owner_key) : null,
  verifiedSeq: r.verified_seq == null ? null : String(r.verified_seq), sizeBytes: r.size_bytes == null ? null : Number(r.size_bytes),
  status: String(r.status) as BuildStatus, createdAt: String(r.created_at), updatedAt: String(r.updated_at), verifiedAt: r.verified_at ? String(r.verified_at) : null,
});

const isUniqueClash = (err: any) => /unique|duplicate/i.test(String(err?.message));
const plain = (raw: unknown) => String(raw ?? "").replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim();

/** A build title: 3 to 80 visible characters, no markup. Null when it is not one. */
export function cleanTitle(raw: unknown): string | null {
  const s = plain(raw).slice(0, 80).trim();
  return s.length >= 3 ? s : null;
}

/** An optional one-paragraph summary, at most 280 characters, no markup. */
export function cleanSummary(raw: unknown): string {
  return plain(raw).slice(0, 280).trim();
}

/**
 * A public author name: 2 to 40 visible characters. Anything containing "@" is
 * refused outright (null), so an email address can never be shown as a name.
 */
export function cleanAuthor(raw: unknown): string | null {
  const s = plain(raw).replace(/["'`\\]/g, "").slice(0, 40).trim();
  if (s.length < 2 || s.includes("@") || /^https?:/i.test(s)) return null;
  return s;
}

export async function getBuild(id: string): Promise<Build | null> {
  if (!/^[0-9a-f]{16}$/.test(id)) return null;
  await ensureBuilds();
  const r = await db().execute({ sql: `SELECT * FROM builds WHERE id = ?`, args: [id] });
  return r.rows[0] ? toBuild(r.rows[0]) : null;
}

/** The caller's live (not hidden) build on one list, if any. */
export async function liveBuild(dn: string, sub: string): Promise<Build | null> {
  await ensureBuilds();
  const r = await db().execute({ sql: `SELECT * FROM builds WHERE live_key = ?`, args: [`${dn}|${sub}`] });
  return r.rows[0] ? toBuild(r.rows[0]) : null;
}

/**
 * Start a build, or return the one this person already has on the list. A
 * build still pending takes the new title, summary and author; one already
 * approved is returned untouched with `locked`.
 */
export async function startBuild(p: { dn: string; sub: string; author: string; title: string; summary: string }): Promise<{ build: Build; created: boolean; locked: boolean }> {
  await ensureBuilds();
  const now = sqlTime();
  try {
    const r = await db().execute({
      sql: `INSERT INTO builds (id, dn, sub, author, title, summary, status, live_key, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?) RETURNING *`,
      args: [crypto.randomBytes(8).toString("hex"), p.dn, p.sub, p.author, p.title, p.summary, `${p.dn}|${p.sub}`, now, now],
    });
    return { build: toBuild(r.rows[0]), created: true, locked: false };
  } catch (err) {
    if (!isUniqueClash(err)) throw err;
  }
  const cur = await liveBuild(p.dn, p.sub);
  if (!cur) throw new Error("build insert clashed but no live build was found");
  if (cur.status !== "pending") return { build: cur, created: false, locked: true };
  const r = await db().execute({
    sql: `UPDATE builds SET author = ?, title = ?, summary = ?, updated_at = ? WHERE id = ? AND status = 'pending' RETURNING *`,
    args: [p.author, p.title, p.summary, now, cur.id],
  });
  return { build: r.rows[0] ? toBuild(r.rows[0]) : cur, created: false, locked: !r.rows[0] };
}

/**
 * Record what verify proved: the site, its owner key, and the sequence and
 * size the gateway listed. Only a pending build can be (re)verified. "taken"
 * when another build on this list already uses the site.
 */
export async function recordVerified(id: string, v: { siteId: string; owner: string; seq: string; size: number }): Promise<Build | "taken" | null> {
  await ensureBuilds();
  const now = sqlTime();
  try {
    const r = await db().execute({
      sql: `UPDATE builds SET site_id = ?, owner_key = ?, verified_seq = ?, size_bytes = ?, verified_at = ?, updated_at = ?
             WHERE id = ? AND status = 'pending' RETURNING *`,
      args: [v.siteId, v.owner, v.seq, Math.floor(v.size), now, now, id],
    });
    return r.rows[0] ? toBuild(r.rows[0]) : null;
  } catch (err) {
    if (isUniqueClash(err)) return "taken";
    throw err;
  }
}

/** Builds anyone may see on one list (listed, and the winner once picked), with their vote counts. */
export async function publicBuilds(dn: string): Promise<(Build & { votes: number })[]> {
  await ensureBuilds();
  const [rows, votes] = await Promise.all([
    db().execute({ sql: `SELECT * FROM builds WHERE dn = ? AND status IN ('listed', 'winner') ORDER BY created_at, id LIMIT 200`, args: [dn] }),
    db().execute({ sql: `SELECT build_id, count(*) AS n FROM build_votes WHERE dn = ? GROUP BY build_id`, args: [dn] }),
  ]);
  const n = new Map(votes.rows.map((r: any) => [String(r.build_id), Number(r.n)]));
  return rows.rows
    .map((r: any) => ({ ...toBuild(r), votes: n.get(String(r.id)) || 0 }))
    .sort((a, b) => Number(b.status === "winner") - Number(a.status === "winner") || b.votes - a.votes);
}

/**
 * The voter behind a referral code on one list: a keyed hash of the signup's
 * normalized email, so one person has one vote whatever alias they joined
 * with. "unconfirmed" when the signup exists but never confirmed its email.
 */
export async function voterFor(dn: string, code: string): Promise<string | "unconfirmed" | null> {
  await ensureSchema();
  const r = await db().execute({ sql: `SELECT email, email_norm, verified_at FROM signups WHERE dn = ? AND ref_code = ?`, args: [dn, code] });
  const row = r.rows[0];
  if (!row) return null;
  if (!row.verified_at) return "unconfirmed";
  return voterId(dn, row.email_norm ? String(row.email_norm) : normalizeEmail(row.email));
}

export type VoteResult = "voted" | "changed" | "same" | "ip_limit";

/**
 * One vote per member per list. Voting again for another build moves the vote
 * (and is not a new vote). A new vote counts against the per-IP rule that
 * referral credits use: at most IP_DAILY_LIMIT new votes per hashed IP per list
 * per day.
 */
export async function castVote(p: { dn: string; buildId: string; voter: string; ipHash?: string | null; now?: Date }): Promise<VoteResult> {
  await ensureBuilds();
  const d = db();
  const cur = await d.execute({ sql: `SELECT build_id FROM build_votes WHERE dn = ? AND voter = ?`, args: [p.dn, p.voter] });
  if (cur.rows[0]) {
    if (String(cur.rows[0].build_id) === p.buildId) return "same";
    await d.execute({ sql: `UPDATE build_votes SET build_id = ? WHERE dn = ? AND voter = ?`, args: [p.buildId, p.dn, p.voter] });
    return "changed";
  }
  const now = p.now ?? new Date();
  if (p.ipHash) {
    const since = sqlTime(new Date(now.getTime() - 86_400_000));
    const n = await d.execute({ sql: `SELECT count(*) AS n FROM build_votes WHERE dn = ? AND ip_hash = ? AND created_at > ?`, args: [p.dn, p.ipHash, since] });
    if (Number(n.rows[0]?.n ?? 0) >= IP_DAILY_LIMIT) return "ip_limit";
  }
  await d.execute({
    sql: `INSERT INTO build_votes (dn, voter, build_id, ip_hash, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (dn, voter) DO NOTHING`,
    args: [p.dn, p.voter, p.buildId, p.ipHash || null, sqlTime(now)],
  });
  return "voted";
}

/** Take back a vote for this build. False when the member had no vote on it. */
export async function removeVote(dn: string, buildId: string, voter: string): Promise<boolean> {
  await ensureBuilds();
  const r = await db().execute({ sql: `DELETE FROM build_votes WHERE dn = ? AND voter = ? AND build_id = ?`, args: [dn, voter, buildId] });
  return r.rowsAffected > 0;
}

export async function voteCount(buildId: string): Promise<number> {
  await ensureBuilds();
  const r = await db().execute({ sql: `SELECT count(*) AS n FROM build_votes WHERE build_id = ?`, args: [buildId] });
  return Number(r.rows[0]?.n ?? 0);
}

const MAX_REPORTS_PER_BUILD = 200;

/** A report's reason: 3 to 500 visible characters, else null. */
export function cleanReason(raw: unknown): string | null {
  const s = plain(raw).slice(0, 500).trim();
  return s.length >= 3 ? s : null;
}

/** Store a report. Past MAX_REPORTS_PER_BUILD the build has been flagged enough: nothing more is kept. */
export async function addReport(buildId: string, reason: string, reporter: string | null): Promise<void> {
  await ensureBuilds();
  const n = await db().execute({ sql: `SELECT count(*) AS n FROM build_reports WHERE build_id = ?`, args: [buildId] });
  if (Number(n.rows[0]?.n ?? 0) >= MAX_REPORTS_PER_BUILD) return;
  await db().execute({ sql: `INSERT INTO build_reports (build_id, reason, reporter, created_at) VALUES (?, ?, ?, ?)`, args: [buildId, reason, reporter, sqlTime()] });
}

export type AdminBuild = Build & { votes: number; reports: { reason: string; createdAt: string }[] };

/** Every build (one list, or all), newest first, with votes and reports. Admin only. */
export async function adminBuilds(dn?: string | null): Promise<AdminBuild[]> {
  await ensureBuilds();
  const d = db();
  const rows = dn
    ? await d.execute({ sql: `SELECT * FROM builds WHERE dn = ? ORDER BY created_at DESC, id LIMIT 500`, args: [dn] })
    : await d.execute(`SELECT * FROM builds ORDER BY created_at DESC, id LIMIT 500`);
  const votes = await d.execute(`SELECT build_id, count(*) AS n FROM build_votes GROUP BY build_id`);
  const reports = await d.execute(`SELECT build_id, reason, created_at FROM build_reports ORDER BY id DESC LIMIT 5000`);
  const n = new Map(votes.rows.map((r: any) => [String(r.build_id), Number(r.n)]));
  const by = new Map<string, { reason: string; createdAt: string }[]>();
  for (const r of reports.rows as any[]) {
    const list = by.get(String(r.build_id)) || [];
    list.push({ reason: String(r.reason), createdAt: String(r.created_at) });
    by.set(String(r.build_id), list);
  }
  return rows.rows.map((r: any) => ({ ...toBuild(r), votes: n.get(String(r.id)) || 0, reports: by.get(String(r.id)) || [] }));
}

export type AdminAction = "approve" | "hide" | "winner";

/**
 * approve: a verified build becomes listed (also from hidden, and again on a
 *          listed build to accept a new version). `pin` records the sequence
 *          and size the gateway shows now as the reviewed ones.
 * hide:    off the public list; the person may start another.
 * winner:  a listed build becomes the winner; an earlier winner goes back to listed.
 * Returns the build, or a reason it could not be done.
 */
export async function adminSetStatus(id: string, action: AdminAction, pin?: { seq: string; size: number } | null): Promise<Build | "not_found" | "not_verified" | "not_listed" | "has_live_build"> {
  const b = await getBuild(id);
  if (!b) return "not_found";
  const d = db();
  const now = sqlTime();
  if (action === "hide") {
    await d.execute({ sql: `UPDATE builds SET status = 'hidden', live_key = NULL, updated_at = ? WHERE id = ?`, args: [now, id] });
  } else if (action === "approve") {
    if (!b.verifiedAt || !b.siteId) return "not_verified";
    try {
      await d.execute({
        sql: `UPDATE builds SET status = CASE WHEN status = 'winner' THEN 'winner' ELSE 'listed' END, live_key = ?, updated_at = ? WHERE id = ?`,
        args: [`${b.dn}|${b.sub}`, now, id],
      });
      if (pin) await d.execute({ sql: `UPDATE builds SET verified_seq = ?, size_bytes = ? WHERE id = ?`, args: [pin.seq, Math.floor(pin.size), id] });
    } catch (err) {
      if (isUniqueClash(err)) return "has_live_build";
      throw err;
    }
  } else {
    if (b.status !== "listed" && b.status !== "winner") return "not_listed";
    await d.execute({ sql: `UPDATE builds SET status = 'listed', updated_at = ? WHERE dn = ? AND status = 'winner' AND id <> ?`, args: [now, b.dn, id] });
    await d.execute({ sql: `UPDATE builds SET status = 'winner', updated_at = ? WHERE id = ?`, args: [now, id] });
  }
  return (await getBuild(id)) as Build;
}
