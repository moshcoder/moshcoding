import type { TenantConfig } from "@/lib/config";
import Script from "next/script";
import WaitlistForm from "./WaitlistForm";
import AffiliateJoin from "./AffiliateJoin";
import SharePost from "./SharePost";
import LinkIcon, { kindFromUrl } from "./LinkIcon";
import CrawlProofAd from "./CrawlProofAd";
import CodeCopy from "./CodeCopy";
import VideoPlayer from "./VideoPlayer";
import { heroReady } from "@/lib/genart";
import { blockAnchor, renderMarkdown } from "@/lib/markdown";

/**
 * The crawlproof.com project for the whole Moshpit network. Every parked page
 * reports to it as well as to moshcoding.com's own tag in the root layout, so
 * one project counts the pit's /n/<name> pages and the parked domains alike.
 */
export const MOSHPIT_STATS_SITE = "2cbffe9d-1b6e-43f0-85f3-3cadee132048";

export default function Tenant({ cfg }: { cfg: TenantConfig }) {
  const accentStyle = {
    ["--tenant-accent" as any]: cfg.accent,
    ...(cfg.bgAccent ? { ["--tenant-bg-accent" as any]: cfg.bgAccent } : {}),
  } as React.CSSProperties;
  return (
    <div className="tenant" style={accentStyle}>
      {/* Owner-supplied CSS + analytics/tracker tags. Server-rendered, so the
          browser's parser runs any <script> in the initial document exactly as
          it would in a hand-written page. Only reaches here on the tenant's own
          hostname — configFor nulls these out everywhere else. */}
      {cfg.customCss && <style dangerouslySetInnerHTML={{ __html: cfg.customCss }} />}
      {cfg.headHtml && <div className="t-inject" dangerouslySetInnerHTML={{ __html: cfg.headHtml }} />}
      {/* Its own id: next/script dedupes on id || src, and the layout already
          loads this src for moshcoding.com's project. */}
      <Script id="moshpit-network-stats" data-site={MOSHPIT_STATS_SITE} src="https://crawlproof.com/stats.js" strategy="afterInteractive" />
      <div className="tenant-wrap">
        <a className="powered" href="https://moshcoding.com" target="_blank" rel="noopener noreferrer">⚡ powered by <b>#moshcoding</b></a>
        {/* Drawing one takes minutes, so the page goes without it until it is there. */}
        {cfg.styles.length > 0 && heroReady(cfg.brand, cfg.dn, cfg.styles) && (
          <img
            className="t-hero"
            src={`/api/og-image?dn=${encodeURIComponent(cfg.dn)}&style=${encodeURIComponent(cfg.styles.join(","))}`}
            alt={`${cfg.brand} — ${cfg.styles.join(", ")}`}
            width={320}
            height={320}
            loading="eager"
          />
        )}
        <p className="t-domain">{cfg.dn}</p>
        <h1 className="t-headline">{cfg.brand} <em>{cfg.headline}</em></h1>
        <p className="t-tag">{cfg.tagline}</p>
        <p className="t-sub">{cfg.sub}</p>

        {/* The ad sits at the top of the content, under the heading block,
            never down by the footer. Always the low-profile text_link line,
            whatever format a saved ad_block names. */}
        {cfg.adSlot && <CrawlProofAd slot={cfg.adSlot} format="text_link" />}

        {(cfg.audioStream || cfg.videoStream) && (
          <div className="t-streams">
            {cfg.audioStream && (
              <a className="t-stream" href={cfg.audioStream} target="_blank" rel="noopener noreferrer">🎧 Listen</a>
            )}
            {cfg.videoStream && (
              <a className="t-stream" href={cfg.videoStream} target="_blank" rel="noopener noreferrer">📺 Watch</a>
            )}
          </div>
        )}

        <WaitlistForm dn={cfg.dn} cta={cfg.cta} big />

        {cfg.hashtags.length > 0 ? (
          <p className="t-hashtag">{cfg.hashtags.map((h) => `#${h}`).join(" ")}</p>
        ) : cfg.hashtag ? <p className="t-hashtag">{cfg.hashtag}</p> : null}

        {cfg.codeBlock ? <pre className="t-code">{cfg.codeBlock}</pre> : null}

        {cfg.blocks.length > 0 && (
          <div className="t-blocks">
            {cfg.blocks.map((b) => (
              <div key={b.id} id={blockAnchor(b.id)} className="t-block" dangerouslySetInnerHTML={{ __html: renderMarkdown(b.content) }} />
            ))}
            <CodeCopy />
          </div>
        )}

        <SharePost cfg={cfg} />
        {cfg.links.length > 0 && (
          <nav className="links" aria-label="Social links">
            {cfg.links.map((l, i) => {
              const kind = l.kind || kindFromUrl(l.url);
              return (
                <a key={i} className="lt" href={l.url} target="_blank" rel="noopener noreferrer">
                  <span className="lt-i" aria-hidden="true"><LinkIcon kind={kind} /></span>
                  <span className="lt-l">{l.label}</span>
                  <span className="lt-go" aria-hidden="true">↗</span>
                </a>
              );
            })}
          </nav>
        )}

        {cfg.sponsors.length > 0 && (
          <nav className="links sponsors" aria-label="Sponsors">
            <p className="sponsors-h">Sponsors</p>
            {cfg.sponsors.map((l, i) => (
              <a key={i} className="lt" href={l.url} target="_blank" rel="noopener noreferrer sponsored">
                <span className="lt-i" aria-hidden="true"><LinkIcon kind={l.kind || "sponsor"} /></span>
                <span className="lt-l">{l.label}</span>
                <span className="lt-go" aria-hidden="true">↗</span>
              </a>
            ))}
          </nav>
        )}

        {cfg.videos.length > 0 && (
          <div id="videos" className="t-videos" aria-label="Videos">
            {cfg.videos.map((v, i) => (
              <VideoPlayer key={i} className="t-video" src={v.url} poster={v.poster} />
            ))}
          </div>
        )}

        {cfg.assets.length > 0 && (
          <div className="t-assets" aria-label="Assets">
            {cfg.assets.map((a, i) =>
              a.kind === "video" ? (
                <div key={i} className="t-asset t-asset-av" title={a.label}>
                  <VideoPlayer src={a.url} />
                </div>
              ) : a.kind === "audio" ? (
                <div key={i} className="t-asset t-asset-audio" title={a.label}>
                  <VideoPlayer src={a.url} audio />
                </div>
              ) : (
                <a key={i} className="t-asset" href={a.url} target="_blank" rel="noopener noreferrer" title={a.label}>
                  <img src={a.url} alt={a.label} loading="lazy" />
                </a>
              ),
            )}
          </div>
        )}

        <AffiliateJoin dn={cfg.dn} />

        {/* Relative + same-origin: navigates to <origin>/?bid=<dn>. On a masked
            (iframed) domain the bid page renders IN the frame — the ?bid CSP rule
            (middleware) allows it — keeping the branded URL; on a direct domain
            it's just a same-origin nav. Either way the ?bid query survives, which
            a target=_top break-out to a masked domain would drop. */}
        <a className="t-bid" href={`/?bid=${encodeURIComponent(cfg.dn)}`}>💰 Bid on this domain</a>

        <footer className="t-foot">
          &copy; 2026 <a href="https://moshcoding.com" target="_blank" rel="noopener noreferrer">powered by moshcoding.com</a>
        </footer>
      </div>
      {cfg.bodyHtml && <div className="t-inject" dangerouslySetInnerHTML={{ __html: cfg.bodyHtml }} />}
    </div>
  );
}
