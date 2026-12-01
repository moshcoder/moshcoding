import type { Metadata } from "next";
import { notFound } from "next/navigation";
import BookGate from "@/components/BookGate";
import CodeCopy from "@/components/CodeCopy";
import { BOOK, BOOK_COVER, SAMPLE_URL } from "@/lib/moshscript-book";
import { bookFragment, onBookHost } from "@/lib/moshscript-book-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type SP = Promise<Record<string, string | undefined>>;
const TITLE = "$(cmd) on the c0mpute network: a free chapter of the moshscript book";
const DESC = "Chapter 5 of moshscript, in full: $(cmd), the quoting template, $.run and net.exec, images, limits, stdin, env and timeouts, with real output.";

export async function generateMetadata({ searchParams }: { searchParams: SP }): Promise<Metadata> {
  if (!(await onBookHost((await searchParams)?.dn))) return {};
  return {
    title: TITLE,
    description: DESC,
    alternates: { canonical: SAMPLE_URL },
    openGraph: { title: TITLE, description: DESC, url: SAMPLE_URL, type: "article", images: [{ url: `https://moshscript.com${BOOK_COVER}` }] },
  };
}

/** moshscript.com/book/sample: chapter 5 in full, then the gate for the rest. */
export default async function SamplePage({ searchParams }: { searchParams: SP }) {
  if (!(await onBookHost((await searchParams)?.dn))) notFound();
  const html = await bookFragment("sample");
  return (
    <main className="bk">
      <nav className="bk-crumbs">
        <a href="/">moshscript.com</a> / <a href="/book">book</a> / sample chapter
      </nav>
      <p className="bk-kicker">free sample · chapter 5 of 14 · {BOOK.title}</p>
      <article className="bk-chapter">
        <div dangerouslySetInnerHTML={{ __html: html }} />
        <CodeCopy />
      </article>
      <section className="bk-panel bk-end">
        <h2>Get the whole book</h2>
        <p className="bk-formats">{BOOK.formats}</p>
        <BookGate source="moshscript.com/book/sample" />
      </section>
    </main>
  );
}
