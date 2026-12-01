// The moshscript book on moshscript.com: /book (landing, intro, table of
// contents) and /book/sample (chapter 5 in full). The full book and every
// download are gated by email on c0mpute.com, which publishes it and keeps the
// one shared book lead store (book_leads) for every site: this page's form
// posts cross-origin to c0mpute.com's book API, and the download link arrives
// by email. No lead is stored here.
//
// No "server-only" or next imports: the tests load this file directly.

export const BOOK_HOST = "moshscript.com";
export const BOOK_SLUG = "moshscript";
export const BOOK_API = "https://c0mpute.com/api/v1/books";
export const BOOK_URL = `https://${BOOK_HOST}/book`;
export const SAMPLE_URL = `${BOOK_URL}/sample`;
export const BOOK_COVER = "/moshscript-book-cover.jpg";
export const PRIVACY_URL = "https://c0mpute.com/privacy";
export const HONEYPOT_FIELD = "company_website";

export const BOOK = {
  title: "moshscript",
  subtitle: "The definitive guide to the first programming language with a built-in distributed AI engine",
  pitch:
    "moshscript is JavaScript with moshcode's command vocabulary built in. $(cmd) runs a shell command on a c0mpute node in a fresh, locked-down container and hands back its stdout; ai() asks the network's models. This book takes a developer or ops engineer from install to fan-out jobs, scrape-and-summarize pipelines, CI-style checks and agent herds, with every example run for real and its output printed as it came back.",
  formats: "Free, by email: PDF, EPUB, HTML, Markdown (single file and per chapter) and plain text.",
  author: "Profullstack, Inc.",
  publisher: "c0mpute",
  edition: "Edition 1.0, December 2026",
  license: "CC BY-SA 4.0",
};

export type Chapter = { id: string; n: number; title: string; summary: string };

export const CHAPTERS: Chapter[] = [
  { id: "intro", n: 1, title: "What moshscript is", summary: "A JavaScript runtime with shell verbs, a network exec and an AI call built in, and who it is for." },
  { id: "install", n: 2, title: "Install and your first script", summary: "npm or the install script, signing in to c0mpute, and a first .mosh file with a shebang." },
  { id: "language", n: 3, title: "The language: secretly all JavaScript", summary: "How a .mosh file runs, alive loops and --max, argv and env, and including other scripts." },
  { id: "globals", n: 4, title: "The command globals", summary: "say, ask, notify, shell, sleep, whoami, the herd and ssh verbs, and every CLI passthrough." },
  { id: "network", n: 5, title: "$(cmd) on the c0mpute network", summary: "$(), the quoting template, $.run, net.exec, images, limits, stdin, env and timeouts." },
  { id: "backends", n: 6, title: "Backends, dry runs and quoting", summary: "network, local, p2p and auto; --local, --exec and --dry-run; what the rewrite does and does not touch." },
  { id: "errors", n: 7, title: "Exit codes, stderr and errors", summary: "Which failures are values you check and which are exceptions you catch." },
  { id: "ai", n: 8, title: "ai(): the network's models", summary: "What ai() calls today, how to pick an engine, and how to fall back when a model is down." },
  { id: "pricing", n: 9, title: "Pricing and your balance", summary: "$0.001 a run plus $0.0001 a second, the per-command cap, the price API and previewing cost." },
  { id: "security", n: 10, title: "The security model", summary: "Containers, no network by default, quoting, keys, and what a node can and cannot see." },
  { id: "herds", n: 11, title: "Agent herds", summary: "Start, prompt, wait for and read coding agents from a script, locally or remote." },
  { id: "cookbook", n: 12, title: "Cookbook: real scripts", summary: "Fan-out jobs, scrape and summarize, CI-style checks, data pipelines and herds, each run for real." },
  { id: "troubleshooting", n: 13, title: "Troubleshooting", summary: "Every error message you are likely to see, what it means and the fix." },
  { id: "reference", n: 14, title: "Reference", summary: "Flags, environment variables, the result object, the price card and every verb." },
];

/** True when this request is for moshscript.com: its own Host, or ?dn=moshscript.com on the app host. */
export function isBookHost(host: string | null | undefined, dn?: string | null): boolean {
  const h = (host || "").toLowerCase().split(":")[0].replace(/^www\./, "");
  if (h === BOOK_HOST) return true;
  const d = (dn || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/?#&].*$/, "").replace(/^www\./, "");
  return d === BOOK_HOST;
}

export type BookRequestInput = { email: string; consent: boolean; updates: boolean; source: string; formToken: string; trap: string };

/** The cross-origin request the gate form sends to c0mpute.com. Pure, so its wire shape is tested. */
export function buildBookRequest(i: BookRequestInput) {
  return {
    url: `${BOOK_API}/${BOOK_SLUG}/request`,
    init: {
      method: "POST",
      mode: "cors" as const,
      credentials: "omit" as const,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: i.email.trim(),
        consent: i.consent === true,
        updates: i.updates === true,
        source: i.source,
        form_token: i.formToken,
        [HONEYPOT_FIELD]: i.trap,
      }),
    },
  };
}

export const FORM_TOKEN_URL = `${BOOK_API}/form-token`;

/** Wrap each <pre> of a pandoc fragment in .code-wrap, so CodeCopy gives it a Copy button. */
export function wrapCodeBlocks(html: string): string {
  return html.replace(/<pre\b[\s\S]*?<\/pre>/g, (pre) => `<div class="code-wrap">${pre}</div>`);
}

/** JSON-LD for the landing page. */
export function bookJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "Book",
    name: `${BOOK.title}: ${BOOK.subtitle}`,
    url: BOOK_URL,
    image: `https://${BOOK_HOST}${BOOK_COVER}`,
    author: { "@type": "Organization", name: BOOK.author },
    publisher: { "@type": "Organization", name: BOOK.publisher, url: "https://c0mpute.com" },
    inLanguage: "en",
    isAccessibleForFree: true,
    license: "https://creativecommons.org/licenses/by-sa/4.0/",
    bookFormat: "https://schema.org/EBook",
    description: BOOK.pitch,
    hasPart: CHAPTERS.map((c) => ({ "@type": "Chapter", position: c.n, name: c.title })),
  };
}

/** What the gate form says when the request fails without a message of its own. */
export function gateErrorMessage(status: number): string {
  if (status === 429) return "Too many requests from here. Please try again in an hour.";
  if (status >= 500 || status === 0)
    return "We could not reach the book server just now. Please try again in a minute, or email hello@c0mpute.com and we will send you the book.";
  return "Something went wrong sending the link. Please check the address and try again.";
}
