/**
 * HTML for the waitlist referral pages moshcoding serves itself: the signed
 * status page (linked from the confirmation email) and the share block on the
 * "email confirmed" page. Plain HTML, no tracking scripts; the one inline
 * script only copies the link, and the page works without it.
 */
import { shareLinks, type LeaderEntry } from "./waitlist-referrals";

export const esc = (s: unknown) =>
  String(s ?? "").replace(/[<>"'&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "&": "&amp;" })[c] as string);

const A = "#9EF01A";

export function pageShell(title: string, body: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(title)}</title>
<style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0b0b0c;color:#e7e7e7;font-family:ui-monospace,Menlo,Consolas,monospace}
main{max-width:520px;padding:32px;width:100%;box-sizing:border-box}
h1{font-size:24px;color:${A};margin:0 0 12px}h2{font-size:16px;margin:28px 0 8px}
p{line-height:1.6;color:#c9c9c9;margin:0 0 14px}a{color:${A}}
.big{font-size:20px;color:#e7e7e7}.muted{color:#8a8a8a;font-size:13px}
.link{display:flex;gap:8px}.link input{flex:1;min-width:0;background:#141416;color:#e7e7e7;border:1px solid #26262a;border-radius:8px;padding:10px;font:inherit}
.btn,button{display:inline-block;background:${A};color:#0b0b0c;text-decoration:none;font-weight:700;padding:10px 16px;border-radius:8px;border:0;font:inherit;cursor:pointer}
.share{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0 0;padding:0;list-style:none}.share a{display:inline-block;border:1px solid #26262a;border-radius:8px;padding:6px 10px;text-decoration:none}
ol{padding-left:1.4em;color:#c9c9c9}form.handle{display:flex;gap:8px;flex-wrap:wrap}form.handle input{flex:1;min-width:10em;background:#141416;color:#e7e7e7;border:1px solid #26262a;border-radius:8px;padding:10px;font:inherit}
</style></head>
<body><main>${body}</main></body></html>`;
}

/** The share link, a copy button and plain share links (X, Bluesky, LinkedIn, email). */
export function shareBlock(link: string, brand: string): string {
  const text = `I joined the ${brand} waitlist. Join with my link:`;
  return `<div class="link"><input readonly value="${esc(link)}" aria-label="Your referral link" onclick="this.select()"><button type="button" onclick="navigator.clipboard&&navigator.clipboard.writeText(${esc(JSON.stringify(link))}).then(()=>{this.textContent='Copied'})">Copy</button></div>
<ul class="share" role="list">${shareLinks(link, text).map((s) => `<li><a href="${esc(s.href)}" rel="noopener" target="_blank">${esc(s.name)}</a></li>`).join("")}</ul>`;
}

export function leaderboardList(entries: LeaderEntry[]): string {
  if (!entries.length) return `<p class="muted">No confirmed referrals yet. Yours could be the first.</p>`;
  return `<ol>${entries.map((e) => `<li>${esc(e.name)}: ${e.referrals} ${e.referrals === 1 ? "referral" : "referrals"}</li>`).join("")}</ol>`;
}

export function statusPageHtml(o: {
  brand: string;
  dn: string;
  siteHost: string;
  link: string;
  position: number;
  total: number;
  referrals: number;
  bump: number;
  handle: string | null;
  verified: boolean;
  action: string;
  hidden: Record<string, string>;
  leaderboard: LeaderEntry[];
  saved?: boolean;
  /** Link back to the site with the member credential in its fragment (confirmed members only). */
  memberUrl?: string | null;
}): string {
  const hidden = Object.entries(o.hidden).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join("");
  const body = `<h1>${esc(o.brand)} waitlist</h1>
<p class="big">You are #${o.position} of ${o.total}, ${o.referrals} ${o.referrals === 1 ? "person" : "people"} referred.</p>
${o.verified ? "" : `<p class="muted">Confirm your email (check your inbox) to keep your place.</p>`}
<p>Share your link. Each friend who joins and confirms moves you up ${o.bump} ${o.bump === 1 ? "place" : "places"}.</p>
${shareBlock(o.link, o.brand)}
<h2>Leaderboard</h2>
${leaderboardList(o.leaderboard)}
<h2>Your name on the leaderboard</h2>
<p class="muted">You show as a masked email (like a***@d***.com) unless you pick a public name. Leave it empty to stay masked.</p>
${o.saved ? `<p>Saved.</p>` : ""}
<form class="handle" method="post" action="${esc(o.action)}">${hidden}<input name="handle" maxlength="24" placeholder="Public name" value="${esc(o.handle || "")}" aria-label="Public name"><button type="submit">Save</button></form>
<p style="margin-top:24px"><a href="${esc(o.memberUrl || `https://${o.siteHost}/`)}">Back to ${esc(o.siteHost)}</a>${o.memberUrl ? ` <span class="muted">(signs this browser in as a confirmed member, so you can vote on community builds)</span>` : ""}</p>`;
  return pageShell(`Your place on the ${o.brand} waitlist`, body);
}
