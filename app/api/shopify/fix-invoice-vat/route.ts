import { NextRequest, NextResponse } from "next/server";
import { checkAdminPassword } from "@/lib/adminAuth";
import { query } from "@/lib/db";
import { getOrderForInvoice, getProductWarrantyMonths } from "@/lib/shopify/client";
import { buildMarginInvoice } from "@/lib/invoices/pdf";

export const dynamic = "force-dynamic";

/**
 * One-off manual correction for an order whose invoice was already sent with
 * the wrong invoice type/amount because Shopify's own computed totalTax was
 * stale or wrong at the time (e.g. a tax rate fixed in Shopify afterwards —
 * Shopify never recalculates an existing order's tax). Rebuilds the PDF with
 * a manually supplied VAT amount, using the exact same rendering code as the
 * normal flow. Only overwrites pdf_data/preview_png for an EXISTING invoice
 * row — never touches status/sent_at/delivery_authorized/invoice_number, so
 * this can never re-trigger an email send.
 */
export async function POST(req: NextRequest) {
  const authError = checkAdminPassword(req);
  if (authError) return authError;

  let body: { orderId?: string; vatAmountCents?: number };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Ongeldige JSON-body." }, { status: 400 });
  }
  const { orderId, vatAmountCents } = body;
  if (!orderId || !/^gid:\/\/shopify\/Order\/\d+$/.test(orderId) || typeof vatAmountCents !== "number" || vatAmountCents < 0) {
    return NextResponse.json({ error: "orderId (gid) en vatAmountCents (cents, >= 0) zijn verplicht." }, { status: 400 });
  }

  const shop = process.env.SHOPIFY_STORE_DOMAIN;
  if (!shop) return NextResponse.json({ error: "SHOPIFY_STORE_DOMAIN ontbreekt." }, { status: 500 });

  const [existing] = await query<{ invoice_number: string; order_name: string | null; buyer_name: string | null }>(
    "SELECT invoice_number, order_name, buyer_name FROM order_invoices WHERE shop_domain = $1 AND order_id = $2", [shop, orderId]
  );
  if (!existing) return NextResponse.json({ error: "Geen bestaande factuur voor deze order." }, { status: 404 });

  const order = await getOrderForInvoice(orderId);
  if (!order) return NextResponse.json({ error: "Order niet (meer) gevonden bij Shopify." }, { status: 404 });

  const seller = [process.env.INVOICE_SELLER_NAME, process.env.INVOICE_SELLER_ADDRESS,
    process.env.INVOICE_SELLER_POSTAL_CITY, process.env.INVOICE_SELLER_COUNTRY,
    process.env.INVOICE_SELLER_VAT_ID, process.env.INVOICE_SELLER_KVK];
  if (!seller.every(value => value?.trim())) return NextResponse.json({ error: "Verkopergegevens ontbreken." }, { status: 500 });

  const address = order.billingAddress;
  if (!address?.name || !address.address1 || !address.zip || !address.city || !address.country) {
    return NextResponse.json({ error: "Factuuradres ontbreekt op de order." }, { status: 422 });
  }

  const cents = (value: string) => Math.round(Number(value) * 100);
  const shipping = order.shippingLines.reduce((sum, line) => sum + cents(line.discountedPrice ?? line.price), 0);
  const subtotal = order.lineItems.reduce((sum, item) => sum + cents(item.price) * item.quantity, 0);
  const discount = subtotal + shipping - cents(order.totalPrice);

  const productIds = [...new Set(order.lineItems.map(item => String(item.productId ?? "")).filter(id => /^\d+$/.test(id)))];
  const warranties = await getProductWarrantyMonths(productIds);
  const items = order.lineItems.map(item => ({
    title: [item.title, item.variantTitle].filter(Boolean).join(" · "),
    quantity: item.quantity,
    total: (cents(item.price) * item.quantity / 100).toFixed(2),
    warrantyMonths: warranties.get(String(item.productId ?? "")),
  }));

  const issuedAt = new Date();
  const orderedAt = order.createdAt ? new Date(order.createdAt) : undefined;
  const { pdf, previewPng } = await buildMarginInvoice({
    number: existing.invoice_number,
    orderName: order.name,
    issuedAt,
    currency: order.currency,
    orderedAt: orderedAt && Number.isFinite(orderedAt.getTime()) ? orderedAt : undefined,
    paymentMethod: order.paymentGatewayNames?.join(", "),
    seller: seller as string[],
    buyer: [address.name, address.company, address.address1, address.address2,
      `${address.zip} ${address.city}`, address.country].filter((line): line is string => Boolean(line)),
    items, discount: (discount / 100).toFixed(2), shipping: (shipping / 100).toFixed(2), total: order.totalPrice,
    vatAmountCents,
  });

  await query(
    `UPDATE order_invoices SET pdf_data = $3, preview_png = $4 WHERE shop_domain = $1 AND order_id = $2`,
    [shop, orderId, Buffer.from(pdf), previewPng]
  );

  return NextResponse.json({ ok: true, invoiceNumber: existing.invoice_number, vatAmountCents });
}
