// Simulates a full paid-order print flow without touching a real order:
// a real margin-invoice PDF (same builder/design as production, fictional
// buyer/items) + a real PostNL sandbox label (fictional receiver,
// confirm=false — see lib/postnl/sandboxTest.ts), each queued as its own
// mobile print job so the phone shows them as two separate documents —
// matching Twan's real setup of a normal printer for the invoice and a
// label printer for the shipping label.
import { NextRequest, NextResponse } from "next/server";
import { checkAdminPassword } from "@/lib/adminAuth";
import { runSandboxTest, getSandboxTestLabelPdf } from "@/lib/postnl/sandboxTest";
import { buildMarginInvoice } from "@/lib/invoices/pdf";
import { createMobilePrintJob } from "@/lib/printMobile/queue";
import { notifyAllSubscriptions } from "@/lib/printMobile/push";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const authError = checkAdminPassword(req);
  if (authError) return authError;

  const orderNumber = `MOBIEL-TEST-${Date.now().toString().slice(-6)}`;

  const seller = [process.env.INVOICE_SELLER_NAME, process.env.INVOICE_SELLER_ADDRESS,
    process.env.INVOICE_SELLER_POSTAL_CITY, process.env.INVOICE_SELLER_COUNTRY,
    process.env.INVOICE_SELLER_VAT_ID, process.env.INVOICE_SELLER_KVK];
  if (!seller.every((value) => value?.trim())) {
    return NextResponse.json({ error: "Factuurgegevens van de verkoper (INVOICE_SELLER_*) ontbreken." }, { status: 409 });
  }

  let labelResult;
  try {
    // skipTestModeGuard: this test page never uses confirm=true or the
    // production key regardless — it shouldn't be blocked by whatever the
    // shop-wide sandbox/production switch happens to be set to right now.
    labelResult = await runSandboxTest("print-mobile-test", orderNumber, orderNumber, 50000, { skipTestModeGuard: true });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "PostNL-sandboxtest is mislukt." }, { status: 409 });
  }

  if (labelResult.status !== "preview") {
    return NextResponse.json({ error: labelResult.errorMessage || labelResult.blockReason || "PostNL-sandboxtest is mislukt." }, { status: 502 });
  }

  const labelPdf = await getSandboxTestLabelPdf(labelResult.id);
  if (!labelPdf) {
    return NextResponse.json({ error: "Geen label-PDF ontvangen van PostNL." }, { status: 502 });
  }

  const { pdf: invoicePdf } = await buildMarginInvoice({
    number: `TEST-${orderNumber}`,
    orderName: orderNumber,
    issuedAt: new Date(),
    currency: "EUR",
    seller: seller as string[],
    buyer: ["Jan Jansen", "Hoofdstraat 12", "6685AS Haalderen", "Nederland"],
    items: [{ title: "Testartikel (mobiele printtest)", quantity: 1, total: "500.00" }],
    discount: "0.00",
    shipping: "0.00",
    total: "500.00",
  });

  const [invoiceJobId, labelJobId] = await Promise.all([
    createMobilePrintJob(orderNumber, invoicePdf, "invoice"),
    createMobilePrintJob(orderNumber, labelPdf, "label"),
  ]);

  // The admin password here comes straight from the server's own env var —
  // this request already authenticated as an admin, it's just building the
  // links the response/push notification will open (see
  // app/print-mobile/print), not accepting a password from anyone.
  const adminPassword = process.env.ADMIN_PANEL_PASSWORD || "";
  // req.nextUrl.origin reflects the container's own hostname behind Coolify's
  // proxy (e.g. "https://<container-id>:3000"), not the public domain the
  // phone actually reached — use the forwarded host/proto the proxy sets.
  const forwardedHost = req.headers.get("x-forwarded-host") || req.headers.get("host");
  const forwardedProto = req.headers.get("x-forwarded-proto") || "https";
  const origin = forwardedHost ? `${forwardedProto}://${forwardedHost}` : req.nextUrl.origin;
  const buildPrintUrl = (jobId: number, docTitle: string, label = false) => {
    const pdfUrl = `${origin}/api/print-mobile/${jobId}/pdf?password=${encodeURIComponent(adminPassword)}`;
    return `${origin}/print-mobile/print?pdfUrl=${encodeURIComponent(pdfUrl)}&title=${encodeURIComponent(docTitle)}${label ? "&label=1" : ""}`;
  };
  const invoiceUrl = buildPrintUrl(invoiceJobId, "Factuur");
  const labelUrl = buildPrintUrl(labelJobId, "PostNL-label", true);

  await notifyAllSubscriptions({
    title: "Nieuwe testbestelling",
    body: `${orderNumber}: factuur + PostNL-label staan klaar om te printen.`,
    invoiceUrl,
    labelUrl,
  }).catch(() => {});

  return NextResponse.json({ ok: true, orderNumber, invoiceJobId, labelJobId, invoiceUrl, labelUrl });
}
