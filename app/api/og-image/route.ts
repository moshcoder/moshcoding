import { NextRequest } from "next/server";
import { safeDomain, parseStyles, configFor } from "@/lib/config";
import { imagesEnabled, imageKey, readCached, startImage } from "@/lib/genart";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const dn = safeDomain(req.nextUrl.searchParams.get("dn"));
  if (!dn) return new Response("invalid domain", { status: 400 });
  const styles = parseStyles(req.nextUrl.searchParams.get("style"));
  const key = imageKey(dn, styles);

  const serve = (buf: Buffer) =>
    new Response(new Uint8Array(buf), {
      headers: {
        "content-type": "image/png",
        "cache-control": "public, max-age=31536000, immutable",
      },
    });

  const cached = readCached(key);
  if (cached) return serve(cached);
  if (!imagesEnabled()) return new Response("image generation not configured", { status: 404 });

  // Drawing takes minutes: the page goes without the image until it is cached.
  startImage(configFor(dn).brand, dn, styles);
  return new Response("image is being drawn, try again later", {
    status: 404,
    headers: { "cache-control": "no-store", "retry-after": "600" },
  });
}
