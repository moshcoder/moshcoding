import { NextRequest, NextResponse } from "next/server";
import { addSignup, verifySignup, getTenantConfig } from "@/lib/db";
import { safeDomain, configFor } from "@/lib/config";
import { isEmailConfigured, sendWaitlistVerification } from "@/lib/email";
import { fireDomainEvent } from "@/lib/webhooks";
import { WAITLIST_CORS } from "@/lib/waitlist-stats";
import { cleanAb, recordConversion } from "@/lib/waitlist-ab";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Referral code from ?ref=<code>: keep it URL-safe and bounded, or drop it. */
function cleanRef(raw: unknown): string | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  const safe = s.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
  return safe || null;
}

/** Preflight for launch pages on other origins (see WAITLIST_CORS). */
export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: WAITLIST_CORS });
}

export async function POST(req: NextRequest) {
  const res = await handle(req);
  for (const [k, v] of Object.entries(WAITLIST_CORS)) res.headers.set(k, v);
  return res;
}

async function handle(req: NextRequest): Promise<NextResponse> {
  let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }
  const email = String(body?.email || "").trim();
  if (!EMAIL_RE.test(email) || email.length > 254) {
    return NextResponse.json({ error: "That doesn't look like an email." }, { status: 400 });
  }
  const dn = body?.dn ? safeDomain(body.dn) : null;
  if (body?.dn && !dn) return NextResponse.json({ error: "invalid domain" }, { status: 400 });
  const domain = dn || "moshcoding.com";
  // Explicit ?ref in the request, else the first-touch mc_ref cookie (90 days).
  const ref = cleanRef(body?.ref) || cleanRef(req.cookies.get("mc_ref")?.value);
  // Brand the confirmation email with the tenant (from ?dn=), not "moshcoding".
  const tenantOverride = await getTenantConfig(domain).catch(() => null);
  const brand = configFor(domain, { tenantOverride }).brand;

  try {
    const result = await addSignup({ email, dn: domain, ua: req.headers.get("user-agent"), ref });
    if (!result.already) void fireDomainEvent(domain, "waitlist.signup", { email, dn: domain, ref: ref || null });
    const ab = cleanAb(body?.ab);
    if (ab && !result.already) {
      void recordConversion(ab, domain).catch((e) => console.error("waitlist ab conversion failed:", e?.message));
    }

    // Already confirmed — nothing to send.
    if (result.verified) {
      return NextResponse.json({ ok: true, already: true, verified: true, pending: false });
    }

    // Double opt-in: e-mail a confirmation link via Resend. If Resend isn't
    // configured (local dev / self-host), auto-confirm so the flow still works.
    if (result.token && isEmailConfigured()) {
      const sent = await sendWaitlistVerification({ email, token: result.token, brand, site: domain });
      if (!sent.ok) {
        // Never block a signup because email is misconfigured (bad key, unverified
        // domain, Resend down). Save them and auto-confirm; log loudly so the
        // real problem is visible in the deploy logs.
        console.error("waitlist verification email failed — auto-confirming instead:", sent.error);
        if (result.token) await verifySignup(result.token);
        return NextResponse.json({ ok: true, already: result.already, pending: false, emailFailed: true });
      }
      return NextResponse.json({ ok: true, already: result.already, pending: true });
    }

    if (result.token) await verifySignup(result.token);
    return NextResponse.json({ ok: true, already: result.already, pending: false });
  } catch (err: any) {
    console.error("waitlist insert failed:", err?.message);
    return NextResponse.json({ error: "Couldn't save that. Try again." }, { status: 500 });
  }
}
