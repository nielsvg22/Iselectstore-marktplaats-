/**
 * iSelectPay TEST — GET /api/iselectpay/mock-label?reference=ISP-...
 * Geeft een volledig fictief labelbeeld terug (SVG) voor een betaalde
 * testorder. Bestaat uitsluitend in de testomgeving; roept nooit PostNL aan.
 */
import { NextRequest, NextResponse } from "next/server";
import { getPaymentRequest } from "@/lib/iselectpay/paymentService";
import { getMockShipment, generateMockLabelSvg } from "@/lib/iselectpay/printstationMock";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const reference = req.nextUrl.searchParams.get("reference");
  if (!reference || !/^ISP-[A-Z0-9-]{1,40}$/.test(reference)) {
    return NextResponse.json({ error: "Ongeldig of ontbrekend betalingskenmerk." }, { status: 400 });
  }

  const request = await getPaymentRequest(reference);
  if (!request) return NextResponse.json({ error: "Betaalverzoek niet gevonden." }, { status: 404 });
  if (request.status !== "paid") {
    return NextResponse.json({ error: "Er is nog geen (mock-)zending voor een onbetaalde order." }, { status: 400 });
  }

  const shipment = await getMockShipment(request.id);
  if (!shipment) return NextResponse.json({ error: "Nog geen mock-zending geregistreerd voor dit betaalverzoek." }, { status: 404 });

  const svg = generateMockLabelSvg({ orderName: request.order_name, trackingCode: shipment.mock_tracking_code, beneficiaryName: request.beneficiary_name });
  return new NextResponse(svg, { headers: { "Content-Type": "image/svg+xml", "Cache-Control": "private, no-store" } });
}
