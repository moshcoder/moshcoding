import { NextRequest, NextResponse } from "next/server";
import { verifySignup, getTenantConfig } from "@/lib/db";
import { configFor, safeDomain } from "@/lib/config";
import { appBaseUrl } from "@/lib/email";
import { memberReturnUrl, referralLink, statusUrl } from "@/lib/waitlist-referrals";
import { esc, pageShell, shareBlock } from "@/lib/waitlist-referrals-page";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";


// One-click confirmation target for the Resend verification email. Marks the
// signup verified, then bounces the visitor BACK to the domain they signed up
// on (e.g. moshcode.sh) — not moshcoding.com. The signup row carries its dn.
export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token") || "";
  let dn: string | null = null;
  let refCode: string | null = null;
  let siteHost: string | null = null;
  try {
    const result = await verifySignup(token);
    dn = result?.dn ? safeDomain(result.dn) : null;
    refCode = result?.refCode ?? null;
    siteHost = result?.siteHost ? safeDomain(result.siteHost) : null;
  } catch (err: any) {
    console.error("waitlist verify failed:", err?.message);
  }

  if (dn) {
    const tenantOverride = await getTenantConfig(dn).catch(() => null);
    const brand = configFor(dn, { tenantOverride }).brand;
    // moshcoding.com signups go to the tenant page; a launch page to the host it
    // was joined on (the pit.world relay for a Moshpit name), else the name itself.
    const host = siteHost || dn;
    // The link back to a launch page carries the member credential in its
    // fragment (this page is only reachable from the confirmation email), so
    // the page can prove a confirmed membership, e.g. to vote on builds.
    const dest = dn === "moshcoding.com" ? appBaseUrl() : refCode ? memberReturnUrl(host, dn, refCode) : `https://${host}`;
    // With a referral code, stay on this page so the link can be copied and shared.
    const share = refCode
      ? `<p>Move up the list: share your link. Each friend who joins and confirms moves you up.</p>
    ${shareBlock(referralLink(host, refCode), brand)}
    <p class="muted" style="margin-top:14px"><a href="${esc(statusUrl(appBaseUrl(), dn, refCode))}">See your place and referrals</a></p>`
      : "";
    const body = `<h1>You're in the ${esc(brand)} pit.</h1>
    <p>Email confirmed.${refCode ? "" : ` Taking you back to <b>${esc(host)}</b>…`}</p>
    ${share}
    <p style="margin-top:24px"><a class="btn" href="${esc(dest)}">Continue to ${esc(host)}</a></p>`;
    const html = pageShell(`You're in: ${brand}`, body).replace(
      "<title>",
      refCode ? "<title>" : `<meta http-equiv="refresh" content="1;url=${esc(dest)}"><title>`,
    );
    return new NextResponse(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
  }

  const home = appBaseUrl();
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Link expired or already used</title></head>
<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0b0b0c;color:#e7e7e7;font-family:ui-monospace,Menlo,Consolas,monospace">
  <main style="max-width:440px;padding:32px;text-align:center">
    <h1 style="font-size:24px;color:#ff5555;margin:0 0 12px">Link expired or already used</h1>
    <p style="line-height:1.6;color:#c9c9c9;margin:0 0 24px">This confirmation link is invalid, expired, or already used. Re-join the waitlist to get a fresh one.</p>
    <a href="${esc(home)}" style="display:inline-block;background:#9EF01A;color:#0b0b0c;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:8px">Back to moshcoding</a>
  </main>
</body></html>`;
  return new NextResponse(html, { status: 400, headers: { "content-type": "text/html; charset=utf-8" } });
}
