import { NextRequest, NextResponse } from "next/server";
import { printSessionCookie, validPrintToken } from "@/lib/printMobile/access";
import { checkAdminPassword } from "@/lib/adminAuth";
import { getLatestMobilePrintJobs, MobilePrintJob } from "@/lib/printMobile/queue";

export const dynamic = "force-dynamic";

function toJobView(job: MobilePrintJob | null) {
  if (!job) return null;
  return { id: job.id, orderNumber: job.order_number, createdAt: job.created_at, pdfUrl: `/api/print-mobile/${job.id}/pdf` };
}

export async function GET(req: NextRequest) {
  const authError = checkAdminPassword(req);
  if (authError && !validPrintToken(req.cookies.get(printSessionCookie)?.value, "session")) return authError;

  const { invoice, label } = await getLatestMobilePrintJobs(!!authError);
  return NextResponse.json({ invoice: toJobView(invoice), label: toJobView(label) });
}
