import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Shopify's CDN does content negotiation on the Accept header: a request
 * whose Accept includes image/webp gets served WebP back, even for a URL
 * ending in .jpg and even with &format=jpg/jpeg appended (verified live —
 * neither override stops the negotiation). Instagram's Graph API only
 * accepts JPEG for image_url, and its own media-fetcher's Accept header
 * apparently prefers webp — confirmed live: Instagram rejected every image
 * with "Only photo or video can be accepted as media type" /
 * error_subcode 2207052 ("media could not be fetched"), while curl (no
 * webp in its Accept header) fetched the exact same URL as a normal JPEG
 * without issue.
 *
 * This proxy re-fetches the Shopify CDN image itself with an explicit
 * Accept: image/jpeg (never negotiating into WebP) and re-serves those
 * exact bytes with Content-Type: image/jpeg and no Vary header, so
 * whatever Accept header Instagram's fetcher sends next is irrelevant.
 * Mirrors app/api/tiktok/image-proxy/route.ts (same Shopify-CDN-only
 * allowlist, different root cause — that one is about domain verification,
 * not format negotiation).
 */
const ALLOWED_HOST_SUFFIXES = [".myshopify.com", "cdn.shopify.com"];

function isAllowedHost(host: string): boolean {
  return ALLOWED_HOST_SUFFIXES.some((suffix) => host === suffix.replace(/^\./, "") || host.endsWith(suffix));
}

export async function GET(req: NextRequest) {
  const target = req.nextUrl.searchParams.get("url");
  if (!target) {
    return NextResponse.json({ error: "Ontbrekende url-parameter." }, { status: 400 });
  }

  let parsed: URL;
  try {
    parsed = new URL(target);
  } catch {
    return NextResponse.json({ error: "Ongeldige url." }, { status: 400 });
  }

  if (parsed.protocol !== "https:" || !isAllowedHost(parsed.hostname)) {
    return NextResponse.json({ error: "Host niet toegestaan." }, { status: 400 });
  }

  const upstream = await fetch(parsed.toString(), { headers: { Accept: "image/jpeg" } });
  if (!upstream.ok || !upstream.body) {
    return NextResponse.json({ error: `Upstream-fout (${upstream.status}).` }, { status: 502 });
  }

  return new NextResponse(upstream.body, {
    status: 200,
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "public, max-age=86400",
    },
  });
}
