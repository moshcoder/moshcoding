import { NextRequest, NextResponse } from "next/server";
import { rssFor } from "@profullstack/comments/core";
import { safeDomain } from "@/lib/config";
import { listPosts } from "@/lib/comments";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** RSS of a page's newest posts, for syndication. */
export async function GET(req: NextRequest) {
  const dn = safeDomain(req.nextUrl.searchParams.get("dn"));
  if (!dn) return new NextResponse("dn is required", { status: 400 });
  const host = dn.split(".").length === 2 && !dn.endsWith(".com") ? `${dn}.pit.world` : dn;
  const xml = rssFor({ title: `${dn}: discussion`, link: `https://${host}/`, description: `Posts on ${dn}`, posts: await listPosts(dn) });
  return new NextResponse(xml, { headers: { "content-type": "application/rss+xml; charset=utf-8", "cache-control": "public, max-age=300", "access-control-allow-origin": "*" } });
}
