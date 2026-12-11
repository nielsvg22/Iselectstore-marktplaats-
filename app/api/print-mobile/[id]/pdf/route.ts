import { NextRequest, NextResponse } from "next/server";
import { checkAdminPassword } from "@/lib/adminAuth";
import { getMobilePrintJobPdf } from "@/lib/printMobile/queue";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const authError = checkAdminPassword(req);
  if (authError) return authError;

  const { id } = await params;
  const pdf = await getMobilePrintJobPdf(Number(id));
  if (!pdf) {
    return NextResponse.json({ error: "Printjob niet gevonden." }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="postnl-mobiel-${id}.pdf"`,
    },
  });
}
