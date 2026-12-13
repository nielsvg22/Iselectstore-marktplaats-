import { NextRequest, NextResponse } from "next/server";
import { printSessionCookie, validPrintToken } from "@/lib/printMobile/access";
import { checkAdminPassword } from "@/lib/adminAuth";
import { getMobilePrintJobPdf } from "@/lib/printMobile/queue";

import { rasterizeLabelPreview } from "@/lib/postnl/labelPreview";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const authError = checkAdminPassword(req);
  if (authError && !validPrintToken(req.cookies.get(printSessionCookie)?.value, "session")) return authError;

  const { id } = await params;
  const pdf = await getMobilePrintJobPdf(Number(id), !!authError);
  if (!pdf) {
    return NextResponse.json({ error: "Printjob niet gevonden." }, { status: 404 });
  }

  if (req.nextUrl.searchParams.get("format") === "label-image") {
    const png = await rasterizeLabelPreview(pdf);
    if (!png) return NextResponse.json({ error: "Labelvoorbeeld kon niet worden gemaakt." }, { status: 500 });
    return new NextResponse(new Uint8Array(png), {
      headers: { "Content-Type": "image/png", "Cache-Control": "private, no-store" },
    });
  }

  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="postnl-mobiel-${id}.pdf"`,
    },
  });
}
