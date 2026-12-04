# #MOSHCODING

[![#moshcoding](https://img.shields.io/badge/%23moshcoding-code%20hard%2C%20mosh%20harder-9EF01A?style=for-the-badge&labelColor=0a0a0a)](https://moshcoding.com/badges)

**Code hard. Mosh harder.** A Spotify playlist — and a brand — for developers who ship to a wall of distortion.

> **moshcoding** is the brand. **Profullstack, Inc.** (an S-corp) remains the legal entity — `profullstack.com` stays registered; `moshcoding.com` is the face.

```
while (alive) {
  code();
  mosh();
  repeat();
}
// no bugs, only features
```

## Brand kit

Everything in `images/` and `videos/` is the visual identity. A curated pair of
brand reels is served at [`/videos`](https://moshcoding.com/videos) (from
`public/videos/`); page owners can also upload their own mp4 reels per parked
domain from the dashboard.

| Asset | File |
|-------|------|
| Square logo panel (mascot lockup) | `images/moshcoding_original_01_square_logo_panel.png` |
| Playlist cover (square) | `images/moshcoding_01_playlist_cover_panel_square.png` |
| Wide banner | `images/moshcoding_02_wide_banner_main.png` |
| Coder workstation card | `images/moshcoding_03_coder_workstation_card.png` |
| "Turn code into chaos" | `images/moshcoding_04_turn_code_into_chaos.png` |
| Terminal playlist card | `images/moshcoding_05_terminal_playlist_card.png` |
| Badge — Code Hard | `images/moshcoding_06_badge_code_hard.png` |
| Badge — No Bugs, Just Features | `images/moshcoding_07_badge_no_bugs.png` |
| Badge — Push Code, Start Pits | `images/moshcoding_08_badge_push_code_start_pits.png` |
| Bottom banner — Build / Break / Mosh | `images/moshcoding_09_bottom_banner_build_break_mosh.png` |
| Promo video 16×9 | `videos/Moshcoding Video 16x9.mp4` |
| Promo video 9×16 | `videos/Moshcoding Video 9x16.mp4` |

Square variants (`*_square.png`) are packaged for social avatars/tiles. Individual layered assets: `images/moshcoding_individual_assets.zip`.

## Identity

- **Mascot** — mohawked skeleton coder in headphones, bony hands on a laptop tagged `</>` and `SHIP IT`.
- **Palette** — pure black ground, **poison / acid green** accent, Spotify green for the playlist tie-in.
- **Type** — torn brush-stroke metal lettering; the wordmark is always `#MOSHCODING`.
- **Voice** — `code(); mosh(); repeat();` · Code Hard, Mosh Harder · Build. Break. Repeat. · No Bugs, Just Features · Push Code, Start Pits · Deadlines Are For The Weak.
- **Domain** — MOSHCODING.COM · always paired with the Spotify mark.

## The app

**Next.js (App Router) on Bun.** A killer `#MOSHCODING` landing page **plus** a one-liner
product: point any domain at moshcoding and it renders a blacked-out, poison-green
coming-soon page with a working email waitlist.

```
moshcoding.com/?dn=yourdomain.com
```

- **Tenant mode** — `?dn=<domain>` is server-rendered as a focused launch page for that
  domain. Copy/accent auto-derive from the domain name, or drop a
  `configs/<domain>.json` override (`brand`, `headline`, `tagline`, `sub`, `accent`, `cta`,
  plus `hashtag` and a linktree via `socials`/`links`). Every tenant page carries a
  **"© 2026 powered by moshcoding.com"** link.
- **Analytics & trackers** — each domain gets a **Head HTML**, **CSS** and **Body HTML**
  box in the dashboard (`headHtml` / `customCss` / `bodyHtml` in the tenant config).
  Whatever the owner pastes is injected verbatim, so a vendor snippet works unedited.
  It runs **only when the request arrives on the tenant's own hostname** — a page on
  its own origin can only affect its own site. On `moshcoding.com/?dn=<domain>`
  (preview + masked-iframe forwarding) the document is *our* origin and any account
  can park any domain name, so the code stays off there.
- **Waitlist** — `POST /api/waitlist { email, dn? }`, stored in **Postgres**
  (`signups` table, unique per email+domain) via `@profullstack/libsql-pg`. Domain owners
  can filter confirmed/pending signups and export the current view as CSV.
- **Waitlist referrals** (`lib/waitlist-referrals.ts`) — every signup gets a code; the
  signup answer carries `referral: {code, link, position, total, referrals}` (send
  `site` = the page origin and `bump` = places per referral, default 3). A `ref` credits
  its owner once the referred signup confirms: no self-referral (normalized email),
  one credit per person per list, at most 3 credited signups per salted IP hash per
  day. `GET /api/waitlist/referrals/leaderboard?dn=&limit=` is public (handle or
  `a***@d***.com`, never an email); `GET /api/waitlist/referrals/status?dn=&c=&s=` is
  the signed page linked from the confirmation email, where people opt into a public
  name. Keys derive from `SESSION_SECRET`.
  `POST /api/waitlist/referrals/lookup {code, site, email?}` is server to server
  (`Authorization: Bearer $REFERRAL_LOOKUP_KEY`; 404 while that is unset, 401 on a wrong
  key, 429 past 20 requests a second from one address). It answers `{exists, self}` and
  nothing else. `exists`: the code belongs to a confirmed signup on the list that `site`
  names (the name, its `<name>.pit.world` relay, or a subdomain of the name). `self`:
  `email`, normalized, is that signup's own. An unknown code, an unconfirmed signup and a
  wrong site are the same answer. holi.days uses it to refuse made-up codes and
  self-referral.
- **Community builds** (`lib/builds.ts`, `app/api/builds/*`): anyone may build the site
  behind a waitlist name. They publish a static site on c0mpute under their own key,
  and it becomes a candidate that confirmed waitlist members vote on. We store a row
  and a link to `https://gateway.c0mpute.com/s/<site_id>/`: nothing a contributor
  publishes is served from one of our origins.
  - Sign-in: `/builds/auth?dn=&origin=` is a popup that posts a 7 day token
    (`aud: "builds"`, CoinPay `sub`, one list) to its opener, only when the opener is
    exactly `https://<dn>.pit.world` or `https://<dn>`. `BUILDS_ORIGINS` (comma
    separated hosts) narrows that to an exact list and sets which origins get CORS;
    unset, CORS goes to `<name>.pit.world` hosts. `gateway.c0mpute.com` is never
    accepted (every hosted site shares that origin), and the comments popup no longer
    accepts it either.
  - `POST /api/builds {dn, title, summary?, author?}` (builds token) starts a build and
    answers its claim, an HMAC over list, sub and build id. One live build per person
    per list; a display name containing `@` is refused.
  - `POST /api/builds/<id>/verify {site_id}` (builds token, the build's owner) reads
    `.well-known/pit-build.txt` on that site (fixed host, 5 s, 4 KiB, no redirects),
    requires the claim on a line of its own, and records the owner key, sequence and
    size from the gateway's `GET /hosting/v1/sites`. Sites over 25 MiB are refused.
    The build then waits for approval. Start and verify: about 10 an hour per sub.
  - `GET /api/builds?dn=` is public: listed builds (and the winner) with title, author,
    summary, preview URL, votes, `verifiedSeq`, and `changed` when the gateway now
    shows another sequence or owner than the one reviewed. It answers even when the
    gateway is down (`gateway: "unavailable"`).
  - `POST` / `DELETE /api/builds/<id>/vote` needs `Authorization: Bearer <member
    credential>`. The credential is `<referral code>.<HMAC>` (`memberCredential` in
    `lib/waitlist-referrals.ts`, its own key). It is only handed out in the fragment of
    the "back to the site" link on two pages reached from the confirmation email: the
    "email confirmed" page and the signed status page. The server also requires the
    signup to be confirmed. One vote per normalized email per list, changeable; at most
    3 new votes per salted IP hash per list per day.
  - `POST /api/builds/<id>/report {reason}`: anyone, 5 an hour per address.
  - `GET` / `POST /api/builds/admin {id, action: approve|hide|winner}`: the moshcoding
    session cookie of a CoinPay `sub` listed in `BUILDS_ADMIN_SUBS` (comma separated);
    404 while that is unset.
- **Login** — "Log in with CoinPayPortal" (OAuth2 Auth Code + PKCE); email captured to a
  `users` table. Self-disables until the `COINPAY_*` + `SESSION_SECRET` env vars are set.
- **www → apex** redirect handled in `middleware.ts` (308 to `https://moshcoding.com`).

### Run it (Bun)

```bash
cp .env.example .env      # fill in DATABASE_URL + COINPAY + SESSION vars
bun install
bun run dev               # http://localhost:8080
# tenant demo:            http://localhost:8080/?dn=killer-startup.io
```

Env: `DATABASE_URL` (required; `postgres://...`, or `file:...` locally) · `COINPAY_ISSUER`,
`COINPAY_CLIENT_ID`, `COINPAY_CLIENT_SECRET`, `SESSION_SECRET`, `APP_BASE_URL` (for login) ·
`PORT` (default 8080) · `MOSHPIT_RESOLVE_MODE` (`clearnet` default — a real
extension outranks the pit; `moshpit` lets a registered name win anyway, see
[docs/moshpit-dns.md](docs/moshpit-dns.md)). Tables are created
automatically on first request.

### Outbound webhooks

Parked domains and projects send events through
[@profullstack/webhooks](https://github.com/profullstack/webhooks): CloudEvents
bodies, Standard Webhooks signatures (`webhook-id`, `webhook-timestamp`,
`webhook-signature`), a durable queue in the database with retries over about
three days, and a delivery log. Domain events: `waitlist.signup`, `bid.placed`,
`bid.won`, `bid.accepted`, `inbound.*` (whatever arrived at
`/api/webhooks/<domain>`, relayed). Manage targets in the dashboard
(Webhooks tab) or over HTTP with an API key:

    curl -H "Authorization: Bearer $KEY" "https://moshcoding.com/api/v1/webhooks?dn=example.com"
    curl -H "Authorization: Bearer $KEY" -H 'content-type: application/json' \
      -d '{"url":"https://example.com/hook","events":["bid.*"]}' \
      "https://moshcoding.com/api/v1/webhooks?dn=example.com"

Also `/:id` (GET/PATCH/DELETE), `/:id/secret`, `/:id/rotate`, `/:id/test`,
`/:id/deliveries`, `/deliveries`, `/deliveries/:id/retry`.

### Deploy (Railway)

Builds from the **Dockerfile** (`oven/bun` → `bun run build` → `bun run start`);
`railway.json` sets the start command + `/api/me` health check. Set the env vars above in
the service variables — no volume needed, Postgres is the database.

## Moshpit DNS

Public resolvers that answer `.moshpit`, `.eggs`, `.yeah` — and `.com` and the
rest of the internet — so the namespace works without the browser extension.
Point a laptop, phone or router at one and Moshpit names just resolve; clearnet
names are forwarded to 8.8.8.8 and 1.1.1.1 untouched.

```bash
bun run dns                                     # port 5354, no privileges needed
dig @127.0.0.1 -p 5354 +short anything.moshpit  # -> the gateway's address
dig @127.0.0.1 -p 5354 +short example.com       # -> the ordinary answer
```

Runs as its own process (DNS is UDP, which a web host will not give you), has
no dependencies and no database. Docs: **[docs/moshpit-dns.md](docs/moshpit-dns.md)**.

## moshcode CLI

The **#moshcoding agent** — a lean wrapper for agentic coding. It installs and drives
existing engines (opencode, Claude Code, codex) and adds a tiny scripting toolkit
(**moshscript**) on top.

```bash
npm install -g github:moshcoder/moshcode

moshcode install opencode        # or: claude / codex
moshcode engines                 # list installable engines
moshcode run examples/alive.mosh # run a moshscript
```

```
while (alive) {
  code();
  mosh();
  notify();   # -> moshcoding.com web notifications (+ optional webhook)
  repeat();
} // no bugs, only features
```

Repo: **https://github.com/moshcoder/moshcode**

## Badges

Grab brand badges & banners at **[moshcoding.com/badges](https://moshcoding.com/badges)**, or drop this one in your README:

```md
[![#moshcoding](https://img.shields.io/badge/%23moshcoding-code%20hard%2C%20mosh%20harder-9EF01A?style=for-the-badge&labelColor=0a0a0a)](https://moshcoding.com)
```

## Links

- 🎧 Spotify playlist — _TODO: add link_
- 🌐 moshcoding.com — landing page + `?dn=` waitlist (this repo)
- 𝕏 / TikTok — @moshcoding (fallback @moshcoder)

## License

Brand assets © 2026 Profullstack, Inc. (dba moshcoding), all rights reserved.
Code in this repo is MIT (see `LICENSE`).
