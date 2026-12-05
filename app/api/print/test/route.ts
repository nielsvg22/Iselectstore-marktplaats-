// Admin-geknopte testtrigger: maakt een dummy bestelling + gebundelde
// factuur/label-PDF en zet die klaar in de wachtrij voor het Windows-
// printprogramma. Later vervangen/aangevuld door een echte Shopify
// orders/paid-webhook die dezelfde createPrintJob() aanroept.
import { NextRequest, NextResponse } from "next/server";
import { checkAdminPassword } from "@/lib/adminAuth";
import { buildCombinedPdf } from "@/lib/printJobs/buildPdf";
import { createPrintJob } from "@/lib/printJobs/queue";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const authError = checkAdminPassword(req);
  if (authError) return authError;

  const orderNumber = `TEST-${Date.now().toString().slice(-6)}`;
  const pdfBytes = await buildCombinedPdf({
    orderNumber,
    customerName: "Jan Testklant",
    customerAddress: "Teststraat 1, 1234 AB Voorbeeldstad",
    items: [
      { title: "iPhone 16 Pro Max 256GB Goud (test)", price: 739.0 },
      { title: "Screenprotector (test)", price: 14.95 },
    ],
    total: 753.95,
  });

  const id = await createPrintJob(orderNumber, pdfBytes, "test");

  return NextResponse.json({ ok: true, id, orderNumber });
}
