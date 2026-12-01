import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { headers } from "next/headers";
import { isBookHost, wrapCodeBlocks } from "./moshscript-book";

/** Whether this request is moshscript.com (its own Host, or ?dn= on the app host). */
export async function onBookHost(dn?: string): Promise<boolean> {
  const h = await headers();
  return isBookHost(h.get("x-forwarded-host")?.split(",")[0] || h.get("host"), dn);
}

/** A pandoc HTML fragment from content/moshscript-book/ (our own build output, not user input). */
export async function bookFragment(name: "intro" | "sample"): Promise<string> {
  try {
    return wrapCodeBlocks(await readFile(join(process.cwd(), "content/moshscript-book", `${name}.html`), "utf8"));
  } catch {
    return "";
  }
}
