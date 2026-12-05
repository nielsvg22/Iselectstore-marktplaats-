// Gepolld door het Windows-printprogramma (elke paar seconden). Geeft de
// oudste wachtende job terug en markeert 'm meteen als 'claimed', zodat een
// job nooit dubbel wordt opgepikt.
import { NextRequest, NextResponse } from "next/server";
import { checkPrintAgentToken } from "@/lib/printJobs/agentAuth";
import { claimNextPrintJob } from "@/lib/printJobs/queue";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const authError = checkPrintAgentToken(req);
  if (authError) return authError;

  const job = await claimNextPrintJob();
  if (!job) {
    return NextResponse.json({ job: null });
  }

  return NextResponse.json({
    job: {
      id: job.id,
      orderNumber: job.order_number,
      pdfUrl: `/api/print/${job.id}/pdf`,
    },
  });
}
