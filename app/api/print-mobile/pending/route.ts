import { NextRequest, NextResponse } from "next/server";
import { checkAdminPassword } from "@/lib/adminAuth";
import { getLatestMobilePrintJob } from "@/lib/printMobile/queue";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const authError = checkAdminPassword(req);
  if (authError) return authError;

  const job = await getLatestMobilePrintJob();
  if (!job) return NextResponse.json({ job: null });

  return NextResponse.json({
    job: {
      id: job.id,
      orderNumber: job.order_number,
      createdAt: job.created_at,
      pdfUrl: `/api/print-mobile/${job.id}/pdf`,
    },
  });
}
