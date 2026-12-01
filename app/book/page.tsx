import type { Metadata } from "next";
import { notFound } from "next/navigation";
import BookGate from "@/components/BookGate";
import CodeCopy from "@/components/CodeCopy";
import { BOOK, BOOK_COVER, BOOK_URL, CHAPTERS, bookJsonLd } from "@/lib/moshscript-book";
import { bookFragment, onBookHost } from "@/lib/moshscript-book-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type SP = Promise<Record<string, string | undefined>>;

export async function generateMetadata({ searchParams }: { searchParams: SP }): Promise<Metadata> {
  if (!(await onBookHost((await searchParams)?.dn))) return {};
  const title = `${BOOK.title}: ${BOOK.subtitle} (free book)`;
  return {
    title,
    description: BOOK.pitch,
    alternates: { canonical: BOOK_URL },
    openGraph: { title, description: BOOK.pitch, url: BOOK_URL, type: "book", images: [{ url: `https://moshscript.com${BOOK_COVER}`, width: 1024, height: 1536 }] },
    twitter: { card: "summary_large_image", title, description: BOOK.pitch, images: [`https://moshscript.com${BOOK_COVER}`] },
  };
}

/** moshscript.com/book: the free book's landing page. Only on moshscript.com. */
export default async function BookPage({ searchParams }: { searchParams: SP }) {
  if (!(await onBookHost((await searchParams)?.dn))) notFound();
  const intro = await bookFragment("intro");
  return (
    <main className="bk">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(bookJsonLd()).replace(/</g, "\\u003c") }} />
      <nav className="bk-crumbs"><a href="/">moshscript.com</a> / book</nav>
      <section className="bk-hero">
        <img src={BOOK_COVER} alt={`Cover: ${BOOK.title}`} width={240} height={360} className="bk-cover" />
        <div>
          <p className="bk-kicker">free book · {BOOK.edition}</p>
          <h1 className="bk-title">{BOOK.title}</h1>
          <p className="bk-sub">{BOOK.subtitle}</p>
          <p className="bk-pitch">{BOOK.pitch}</p>
          <p className="bk-formats">{BOOK.formats} {BOOK.license}.</p>
          <div className="bk-panel">
            <BookGate source="moshscript.com/book" />
          </div>
          <p className="bk-links">
            <a href="/book/sample">Read chapter 5 free: $(cmd) on the c0mpute network</a> · <a href="/#examples">examples</a>
          </p>
        </div>
      </section>

      <section className="bk-toc" aria-labelledby="toc-h">
        <h2 id="toc-h">Contents</h2>
        <ol>
          {CHAPTERS.map((c) => (
            <li key={c.id} id={`ch-${c.id}`}>
              <b>{c.title}</b>
              {c.id === "network" && <> · <a href="/book/sample">read it free</a></>}
              <span>{c.summary}</span>
            </li>
          ))}
        </ol>
      </section>

      {intro && (
        <article className="bk-chapter" aria-label="Chapter 1">
          <div dangerouslySetInnerHTML={{ __html: intro }} />
          <CodeCopy />
        </article>
      )}

      <section className="bk-panel bk-end">
        <h2>Get the whole book</h2>
        <BookGate source="moshscript.com/book/end" />
      </section>

      <p className="bk-fine">
        Published by c0mpute (Profullstack, Inc.), which runs the network $(cmd) executes on and charges for it. We email you the download link; that is all
        you sign up for unless you tick the optional box.
      </p>
    </main>
  );
}
