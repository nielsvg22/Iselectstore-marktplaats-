import { NextRequest, NextResponse } from "next/server";
import { createPrintToken, printSessionCookie, validPrintToken } from "@/lib/printMobile/access";

export const dynamic = "force-dynamic";

export function GET(req: NextRequest) {
  if (!validPrintToken(req.nextUrl.searchParams.get("key") ?? undefined, "link")) {
    return NextResponse.json({ error: "Deze printlink is ongeldig of verlopen." }, { status: 403 });
  }
  const maxAge = 12 * 60 * 60;
  const token = createPrintToken("session", Math.floor(Date.now() / 1000) + maxAge);
  const response = new NextResponse(null, {
    status: 303,
    headers: { Location: "/print-mobile", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
  if (token) response.cookies.set(printSessionCookie, token, {
    httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge,
  });
  return response;
}
