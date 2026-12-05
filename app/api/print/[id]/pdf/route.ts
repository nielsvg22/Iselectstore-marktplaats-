import { NextRequest, NextResponse } from "next/server";
import { checkPrintAgentToken } from "@/lib/printJobs/agentAuth";
import { getPrintJobPdf } from "@/lib/printJobs/queue";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const authError = checkPrintAgentToken(req);
  if (authError) return authError;

  const { id } = await params;
  const pdf = await getPrintJobPdf(Number(id));
  if (!pdf) {
    return NextResponse.json({ error: "Printjob niet gevonden." }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="order-${id}.pdf"`,
    },
  });
}
