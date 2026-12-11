import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { isInvoiceTestRecipient } from "@/lib/invoices/testRecipient";
import { getProductWarrantyMonths } from "@/lib/shopify/client";
import { buildMarginInvoice } from "@/lib/invoices/pdf";
import { verifyShopifyWebhookHmac } from "@/lib/soldImage/webhookAuth";

export const dynamic = "force-dynamic";

interface Address {
  name?: string;
  company?: string;
  address1?: string;
  address2?: string;
  zip?: string;
  city?: string;
  country?: string;
}

interface PaidOrder {
  admin_graphql_api_id: string;
  financial_status: string;
  order_number: number;
  name: string;
  created_at?: string;
  payment_gateway_names?: string[];
  email?: string;
  contact_email?: string;
  currency: string;
  total_price: string;
  total_tax: string;
  billing_address?: Address;
  shipping_lines: { discounted_price?: string; price: string }[];
  line_items: { product_id?: number | string | null; title: string; variant_title?: string; quantity: number; price: string; gift_card?: boolean }[];
}

export async function POST(request: NextRequest) {
  const shop = process.env.SHOPIFY_STORE_DOMAIN;
  const secret = process.env.SHOPIFY_CLIENT_SECRET || process.env.SHOPIFY_APP_CLIENT_SECRET;
  const rawBody = await request.text();
  if (!shop || !secret || request.headers.get("x-shopify-shop-domain") !== shop ||
      request.headers.get("x-shopify-topic") !== "orders/paid" ||
      !verifyShopifyWebhookHmac(rawBody, request.headers.get("x-shopify-hmac-sha256"), secret)) {
    return NextResponse.json({ error: "Ongeldige Shopify-webhook." }, { status: 401 });
  }
  if (process.env.INVOICE_MODE !== "margin-only") return NextResponse.json({ enabled: false });

  const seller = [process.env.INVOICE_SELLER_NAME, process.env.INVOICE_SELLER_ADDRESS,
    process.env.INVOICE_SELLER_POSTAL_CITY, process.env.INVOICE_SELLER_COUNTRY,
    process.env.INVOICE_SELLER_VAT_ID, process.env.INVOICE_SELLER_KVK];
  if (!seller.every(value => value?.trim())) {
    return NextResponse.json({ error: "De factuurgegevens van de verkoper ontbreken." }, { status: 503 });
  }

  let order: PaidOrder;
  try {
    order = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Ongeldige ordergegevens." }, { status: 400 });
  }
  if (!/^gid:\/\/shopify\/Order\/\d+$/.test(order?.admin_graphql_api_id)) {
    return NextResponse.json({ error: "Ongeldige Shopify-order-ID." }, { status: 400 });
  }

  const address = order.billing_address;
  const email = order.email || order.contact_email;
  if (!email || !isInvoiceTestRecipient(email)) return NextResponse.json({ skipped: "test-recipient" });
  if (order.financial_status !== "paid" || order.currency !== "EUR" ||
      !/^0(?:\.0{1,2})?$/.test(order.total_tax) ||
      !Number.isSafeInteger(order.order_number) || !order.name ||
      !address?.name || !address.address1 || !address.zip || !address.city || !address.country ||
      !order.line_items?.length || order.line_items.some(item => item.gift_card)) {
    return NextResponse.json({ skipped: "Deze bestelling moet handmatig worden gecontroleerd." });
  }

  const decimal = /^\d+(?:\.\d{1,2})?$/;
  if (!decimal.test(order.total_price) || !Array.isArray(order.shipping_lines) ||
      order.shipping_lines.some(line => !decimal.test(line.discounted_price ?? line.price)) ||
      order.line_items.some(item => !decimal.test(item.price) || !Number.isSafeInteger(item.quantity) || item.quantity <= 0)) {
    return NextResponse.json({ skipped: "De bedragen moeten handmatig worden gecontroleerd." });
  }

  const cents = (value: string) => Math.round(Number(value) * 100);
  const shipping = order.shipping_lines.reduce((sum, line) => sum + cents(line.discounted_price ?? line.price), 0);
  const subtotal = order.line_items.reduce((sum, item) => sum + cents(item.price) * item.quantity, 0);
  const discount = subtotal + shipping - cents(order.total_price);
  if (!Number.isSafeInteger(discount) || discount < 0 || discount > subtotal) {
    return NextResponse.json({ skipped: "De factuurtotalen moeten handmatig worden gecontroleerd." });
  }

  const number = `TEST-IS-${order.order_number}`;
  const orderId = order.admin_graphql_api_id;
  const [existing] = await query(
    "SELECT 1 FROM order_invoices WHERE shop_domain = $1 AND order_id = $2", [shop, orderId]
  );
  if (existing) return NextResponse.json({ ok: true });

  const productIds = [...new Set(order.line_items.map(item => String(item.product_id ?? "")).filter(id => /^\d+$/.test(id)))];
  const warranties = await getProductWarrantyMonths(productIds);
  const items = order.line_items.map(item => ({
    title: [item.title, item.variant_title].filter(Boolean).join(" · "),
    quantity: item.quantity,
    total: (cents(item.price) * item.quantity / 100).toFixed(2),
    warrantyMonths: warranties.get(String(item.product_id ?? "")),
  }));
  const orderedAt = order.created_at ? new Date(order.created_at) : undefined;
  const pdf = await buildMarginInvoice({
    number, orderName: order.name, issuedAt: new Date(), currency: order.currency,
    orderedAt: orderedAt && Number.isFinite(orderedAt.getTime()) ? orderedAt : undefined,
    paymentMethod: order.payment_gateway_names?.join(", "),
    seller: seller as string[],
    buyer: [address.name, address.company, address.address1, address.address2,
      `${address.zip} ${address.city}`, address.country].filter((line): line is string => Boolean(line)),
    items, discount: (discount / 100).toFixed(2), shipping: (shipping / 100).toFixed(2), total: order.total_price,
  });
  await query(`INSERT INTO order_invoices (shop_domain, order_id, invoice_number, email, pdf_data)
    VALUES ($1, $2, $3, $4, $5) ON CONFLICT (shop_domain, order_id) DO NOTHING`,
  [shop, orderId, number, email, Buffer.from(pdf)]);
  return NextResponse.json({ ok: true });
}
