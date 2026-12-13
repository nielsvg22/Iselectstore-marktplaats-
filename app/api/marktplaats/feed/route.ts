import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// Keep the former import URL explicitly retired for existing Admarkt integrations.
export function GET() {
  return NextResponse.json(
    { error: "De Marktplaats Zakelijk XML-feed is uitgeschakeld." },
    { status: 410, headers: { "Cache-Control": "no-store" } }
  );
}
