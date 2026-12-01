"use client";

import { useEffect, useState } from "react";
import { FORM_TOKEN_URL, PRIVACY_URL, buildBookRequest, gateErrorMessage } from "@/lib/moshscript-book";

// The email gate for the moshscript book. Posts to c0mpute.com's book API (the
// one shared lead store), which emails a 7-day download link; opening it
// confirms the address. Mirrors c0mpute's components/book-signup.tsx.
export default function BookGate({ source }: { source: string }) {
  const [token, setToken] = useState("");
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [updates, setUpdates] = useState(false);
  const [trap, setTrap] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [msg, setMsg] = useState("");

  useEffect(() => {
    let live = true;
    fetch(FORM_TOKEN_URL, { cache: "no-store", mode: "cors", credentials: "omit" })
      .then((r) => r.json())
      .then((j) => live && setToken(String(j.token ?? "")))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!consent) {
      setState("error");
      setMsg("Tick the box so we can email you the link.");
      return;
    }
    setState("sending");
    try {
      const { url, init } = buildBookRequest({ email, consent, updates, source, formToken: token, trap });
      let r: Response;
      try {
        r = await fetch(url, init);
      } catch {
        // A network or CORS failure: the browser says only "Failed to fetch".
        throw new Error(gateErrorMessage(0));
      }
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(typeof j.error === "string" && j.error ? j.error : gateErrorMessage(r.status));
      setState("sent");
    } catch (err) {
      setState("error");
      setMsg(err instanceof Error ? err.message : gateErrorMessage(0));
    }
  }

  if (state === "sent")
    return (
      <p className="bk-sent" role="status">
        <b>Sent.</b> Check your inbox: the link works for 7 days and also confirms your address.
      </p>
    );

  return (
    <form className="bk-form" onSubmit={submit} aria-label="Get the free moshscript book by email">
      <div className="bk-row">
        <label className="sr-only" htmlFor={`bk-email-${source}`}>Email</label>
        <input
          id={`bk-email-${source}`}
          type="email"
          required
          autoComplete="email"
          placeholder="you@company.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <button type="submit" disabled={state === "sending"}>{state === "sending" ? "sending..." : "email me the book"}</button>
      </div>
      {/* Honeypot: people never see it; form-filling bots do. */}
      <input type="text" name="company_website" tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} className="bk-hp" aria-hidden="true" />
      <label className="bk-check">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>
          Email me the download link. c0mpute, which publishes this book, keeps this address and the page I signed up on, and nothing else (
          <a href={PRIVACY_URL} target="_blank" rel="noopener noreferrer">privacy</a>). Every email has an unsubscribe link.
        </span>
      </label>
      <label className="bk-check">
        <input type="checkbox" checked={updates} onChange={(e) => setUpdates(e.target.checked)} />
        <span>Also email me about new editions of the moshscript book (optional).</span>
      </label>
      {state === "error" && <p className="bk-err" role="alert">{msg}</p>}
      <p className="bk-note">Got it already? Invite your team from the download page (same company domain only).</p>
    </form>
  );
}
