import { NextRequest, NextResponse } from "next/server";
import { readSession, SESSION_COOKIE, coinpayConfigured } from "@/lib/session";
import { safeDomain } from "@/lib/config";
import { allowedBuildsOrigin } from "@/lib/build-origins";
import { requestHosts, resolveOrigin } from "@/lib/oauth-origin";
import { displayName } from "@/lib/comment-token";
import { signBuildsToken } from "@/lib/build-token";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Popup opened by <pf-builds> on a waitlist page: /builds/auth?dn=<list>&origin=<page origin>.
 * Needs a CoinPay sign-in, then posts a builds-only token for that one list to
 * the opener, only when the opener is exactly that list's site (see
 * lib/build-origins.ts), and closes. The token carries the CoinPay sub and a
 * display name, never an email.
 */
export async function GET(req: NextRequest) {
  const dn = safeDomain(req.nextUrl.searchParams.get("dn"));
  const origin = allowedBuildsOrigin(req.nextUrl.searchParams.get("origin"), dn);
  if (!dn || !origin) return new NextResponse("This page cannot sign in to community builds.", { status: 400 });
  if (!coinpayConfigured()) return new NextResponse("CoinPay sign-in is not configured.", { status: 503 });
  const s = readSession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!s || s.sub.startsWith("acct:")) {
    const back = `/builds/auth?dn=${encodeURIComponent(dn)}&origin=${encodeURIComponent(origin)}`;
    // The public host the user is on (req.url is the container's own address behind the proxy).
    const secure = (req.headers.get("x-forwarded-proto") || "").split(",")[0].trim() !== "http";
    const site = resolveOrigin(requestHosts(req.headers), secure);
    return NextResponse.redirect(`${site}/auth/login?next=${encodeURIComponent(back)}`);
  }
  const name = displayName(s.sub, s.name);
  const { token, exp } = signBuildsToken(s.sub, name, dn);
  const msg = JSON.stringify({ type: "pf-builds-token", token, name, dn, exp }).replace(/</g, "\\u003c");
  const html = `<!doctype html><meta charset="utf-8"><title>Signed in</title><body style="font:16px system-ui;padding:2rem">Signed in as ${name.replace(/[<>&]/g, "")}. You can close this window.<script>try{window.opener&&window.opener.postMessage(${msg},${JSON.stringify(origin)})}catch(e){}setTimeout(function(){window.close()},400)</script>`;
  return new NextResponse(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer" } });
}
