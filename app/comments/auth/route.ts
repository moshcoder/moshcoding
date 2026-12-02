import { NextRequest, NextResponse } from "next/server";
import { readSession, SESSION_COOKIE, coinpayConfigured } from "@/lib/session";
import { allowedCommentOrigin } from "@/lib/comment-origins";
import { requestHosts, resolveOrigin } from "@/lib/oauth-origin";
import { signCommentToken, displayName } from "@/lib/comment-token";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Popup opened by <comments-board>. Needs a CoinPay sign-in (password accounts are
 * sent through CoinPay too); then posts a comments-only token to the opener page,
 * only if that page's origin is one of ours, and closes.
 */
export async function GET(req: NextRequest) {
  const origin = await allowedCommentOrigin(req.nextUrl.searchParams.get("origin"));
  if (!origin) return new NextResponse("This page cannot sign in to comments.", { status: 400 });
  if (!coinpayConfigured()) return new NextResponse("CoinPay sign-in is not configured.", { status: 503 });
  const s = readSession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!s || s.sub.startsWith("acct:")) {
    const back = `/comments/auth?origin=${encodeURIComponent(origin)}`;
    // The public host the user is on (req.url is the container's own address behind the proxy).
    const secure = (req.headers.get("x-forwarded-proto") || "").split(",")[0].trim() !== "http";
    const site = resolveOrigin(requestHosts(req.headers), secure);
    return NextResponse.redirect(`${site}/auth/login?next=${encodeURIComponent(back)}`);
  }
  const name = displayName(s.sub, s.name);
  const { token, exp } = signCommentToken(s.sub, name);
  const msg = JSON.stringify({ type: "pf-comments-token", token, name, exp }).replace(/</g, "\\u003c");
  const html = `<!doctype html><meta charset="utf-8"><title>Signed in</title><body style="font:16px system-ui;padding:2rem">Signed in as ${name.replace(/[<>&]/g, "")}. You can close this window.<script>try{window.opener&&window.opener.postMessage(${msg},${JSON.stringify(origin)})}catch(e){}setTimeout(function(){window.close()},400)</script>`;
  return new NextResponse(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer" } });
}
