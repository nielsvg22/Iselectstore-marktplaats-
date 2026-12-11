// Runs the SAME, already-tested PostNL sandbox-test flow used elsewhere
// (fictional receiver, always confirm=false, never touches a real order)
// and queues the resulting real sandbox label for the mobile print app,
// then pushes a notification to every subscribed phone.
import { NextRequest, NextResponse } from "next/server";
import { checkAdminPassword } from "@/lib/adminAuth";
import { runSandboxTest, getSandboxTestLabelPdf } from "@/lib/postnl/sandboxTest";
import { createMobilePrintJob } from "@/lib/printMobile/queue";
import { notifyAllSubscriptions } from "@/lib/printMobile/push";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const authError = checkAdminPassword(req);
  if (authError) return authError;

  const orderNumber = `MOBIEL-TEST-${Date.now().toString().slice(-6)}`;
  let result;
  try {
    // runSandboxTest() throws synchronously (before its own try/catch) when
    // PostNL isn't in test mode — surface that as a normal JSON error
    // instead of an unhandled 500 with an empty body.
    result = await runSandboxTest("print-mobile-test", orderNumber, orderNumber, 50000);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "PostNL-sandboxtest is mislukt." }, { status: 409 });
  }

  if (result.status !== "preview") {
    return NextResponse.json({ error: result.errorMessage || result.blockReason || "PostNL-sandboxtest is mislukt." }, { status: 502 });
  }

  const pdf = await getSandboxTestLabelPdf(result.id);
  if (!pdf) {
    return NextResponse.json({ error: "Geen label-PDF ontvangen van PostNL." }, { status: 502 });
  }

  const jobId = await createMobilePrintJob(orderNumber, pdf);

  await notifyAllSubscriptions({
    title: "Nieuw PostNL-label",
    body: `Testlabel ${orderNumber} staat klaar om te printen.`,
    url: "/print-mobile",
  }).catch(() => {});

  return NextResponse.json({ ok: true, jobId, orderNumber });
}
