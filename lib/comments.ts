import crypto from "node:crypto";
import { db, ensureSchema } from "@/lib/db";

let ready: Promise<void> | undefined;
function ensureComments(): Promise<void> {
  if (!ready) ready = (async () => {
    await ensureSchema();
    const d = db();
    await d.execute(`CREATE TABLE IF NOT EXISTS page_comments (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      dn         TEXT NOT NULL,
      parent_id  INTEGER,
      root_id    INTEGER,
      depth      INTEGER NOT NULL DEFAULT 0,
      subject    TEXT NOT NULL,
      body       TEXT NOT NULL,
      author_sub TEXT NOT NULL,
      author     TEXT NOT NULL,
      hidden     INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    )`);
    await d.execute(`CREATE INDEX IF NOT EXISTS page_comments_dn ON page_comments (dn, id)`);
    // Per-item threads (a resource URL, "faq:2", ...). SQLite has no ADD COLUMN IF NOT EXISTS.
    try { await d.execute(`ALTER TABLE page_comments ADD COLUMN item TEXT`); } catch { /* already there */ }
    await d.execute(`CREATE TABLE IF NOT EXISTS page_shares (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      dn         TEXT NOT NULL,
      sub_hash   TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`);
    await d.execute(`CREATE UNIQUE INDEX IF NOT EXISTS page_shares_once ON page_shares (dn, sub_hash)`);
  })();
  return ready;
}

export type PublicPost = { id: number; parentId: number | null; rootId: number | null; depth: number; item: string | null; subject: string; body: string; author: string; createdAt: string };

/** An item key: an http(s) URL or a short token like "faq:2"; anything else is page-level (null). */
export function cleanItem(raw: unknown): string | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  if (s.length <= 500 && /^https?:\/\/[^\s<>"]+$/.test(s)) return s;
  if (/^[a-z]{1,16}:[a-z0-9_-]{1,64}$/i.test(s)) return s;
  return null;
}

const toPost = (r: any): PublicPost => ({
  id: Number(r.id), parentId: r.parent_id == null ? null : Number(r.parent_id), rootId: r.root_id == null ? null : Number(r.root_id),
  depth: Number(r.depth || 0), item: r.item == null ? null : String(r.item), subject: String(r.subject), body: String(r.body), author: String(r.author), createdAt: String(r.created_at),
});

export async function listPosts(dn: string): Promise<PublicPost[]> {
  await ensureComments();
  const res = await db().execute({ sql: `SELECT * FROM page_comments WHERE dn = ? AND hidden = 0 ORDER BY id DESC LIMIT 1000`, args: [dn] });
  return res.rows.map(toPost);
}

export async function getPost(dn: string, id: number): Promise<PublicPost | null> {
  await ensureComments();
  const res = await db().execute({ sql: `SELECT * FROM page_comments WHERE dn = ? AND id = ? AND hidden = 0`, args: [dn, id] });
  return res.rows[0] ? toPost(res.rows[0]) : null;
}

export async function addPost(p: { dn: string; parent: PublicPost | null; item?: string | null; subject: string; body: string; sub: string; author: string }): Promise<PublicPost> {
  await ensureComments();
  const now = new Date().toISOString();
  const res = await db().execute({
    sql: `INSERT INTO page_comments (dn, parent_id, root_id, depth, item, subject, body, author_sub, author, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
    // A reply always belongs to its parent's item.
    args: [p.dn, p.parent?.id ?? null, p.parent ? (p.parent.rootId ?? p.parent.id) : null, p.parent ? p.parent.depth + 1 : 0, p.parent ? p.parent.item : (p.item ?? null), p.subject, p.body, p.sub, p.author, now],
  });
  return toPost(res.rows[0]);
}

export async function shareCount(dn: string): Promise<number> {
  await ensureComments();
  const r = await db().execute({ sql: `SELECT count(*) AS n FROM page_shares WHERE dn = ?`, args: [dn] });
  return Number(r.rows[0]?.n ?? 0);
}

export async function recordShare(dn: string, sub: string): Promise<void> {
  await ensureComments();
  const subHash = crypto.createHash("sha256").update(sub).digest("hex");
  await db().execute({ sql: `INSERT INTO page_shares (dn, sub_hash, created_at) VALUES (?, ?, ?) ON CONFLICT (dn, sub_hash) DO NOTHING`, args: [dn, subHash, new Date().toISOString()] });
}

/** In-memory per-identity limit: 10 posts an hour, 3 a minute. */
const recent = new Map<string, number[]>();
export function postAllowed(sub: string, now = Date.now()): boolean {
  const list = (recent.get(sub) || []).filter((t) => now - t < 3_600_000);
  if (list.length >= 10 || list.filter((t) => now - t < 60_000).length >= 3) { recent.set(sub, list); return false; }
  list.push(now);
  recent.set(sub, list);
  return true;
}
