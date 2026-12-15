import { NextRequest, NextResponse } from "next/server";
import { printSessionCookie, validPrintToken } from "@/lib/printMobile/access";
import { checkAdminPassword } from "@/lib/adminAuth";
import { getMobilePrintJobPdfWithKind } from "@/lib/printMobile/queue";
import { rotatePdfPages } from "@/lib/postnl/labelRotation";

import { rasterizeLabelPreview } from "@/lib/postnl/labelPreview";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const authError = checkAdminPassword(req);
  if (authError && !validPrintToken(req.cookies.get(printSessionCookie)?.value, "session")) return authError;

  const { id } = await params;
  const job = await getMobilePrintJobPdfWithKind(Number(id), !!authError);
  if (!job) {
    return NextResponse.json({ error: "Printjob niet gevonden." }, { status: 404 });
  }
  // De TD401-labelprinter heeft geen CUPS-orientatie-optie, dus de rotatie
  // wordt hier in de PDF zelf gezet in plaats van via een `lp -o`-vlag.
  const pdf = job.kind === "label" ? await rotatePdfPages(job.pdf, 90) : job.pdf;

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
