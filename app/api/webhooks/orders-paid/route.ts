import { NextRequest, NextResponse } from "next/server";
import { enqueuePaidPostnlOrder } from "@/lib/postnl/autoQueue";
import { automaticPostnlRates, isAutomaticPostnlEnabled } from "@/lib/postnl/autoEligibility";
import { markPrintstationInvoiceReady, productionPrintingEnabled, registerPrintstationOrder } from "@/lib/printMobile/production";
import { createInvoiceFromOrder } from "@/lib/invoices/fromOrder";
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
  test?: boolean;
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
  shipping_lines: { title?: string; discounted_price?: string; price: string }[];
  line_items: { product_id?: number | string | null; title: string; variant_title?: string; quantity: number; price: string; gift_card?: boolean; taxable?: boolean }[];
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
  let order: PaidOrder;
  try {
    order = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Ongeldige ordergegevens." }, { status: 400 });
  }
  if (!/^gid:\/\/shopify\/Order\/\d+$/.test(order?.admin_graphql_api_id)) {
    return NextResponse.json({ error: "Ongeldige Shopify-order-ID." }, { status: 400 });
  }

  const printOrder = productionPrintingEnabled() && order.test !== true && order.financial_status === "paid";
  if (printOrder) {
    const wantsLabel = isAutomaticPostnlEnabled() && Array.isArray(order.shipping_lines) &&
      order.shipping_lines.some(line => automaticPostnlRates().includes(line.title ?? ""));
    await registerPrintstationOrder(shop, order.admin_graphql_api_id, order.name, wantsLabel);
  }

  let postnlQueueFailed = false;
  if (order.test !== true && order.financial_status === "paid" && Array.isArray(order.shipping_lines)) {
    await enqueuePaidPostnlOrder(shop, order.admin_graphql_api_id, order.name,
      order.shipping_lines.map(line => line.title ?? "")).catch(() => {
        postnlQueueFailed = true;
        console.error("[postnl-auto] De betaalde bestelling kon niet in de wachtrij worden gezet.");
      });
  }
  const queueError = () => NextResponse.json({ error: "PostNL-wachtrij tijdelijk niet beschikbaar." }, { status: 503 });
  if (process.env.INVOICE_MODE !== "margin-only") {
    return postnlQueueFailed ? queueError() : NextResponse.json({ ok: true });
  }

  const seller = [process.env.INVOICE_SELLER_NAME, process.env.INVOICE_SELLER_ADDRESS,
    process.env.INVOICE_SELLER_POSTAL_CITY, process.env.INVOICE_SELLER_COUNTRY,
    process.env.INVOICE_SELLER_VAT_ID, process.env.INVOICE_SELLER_KVK];
  if (!seller.every(value => value?.trim())) {
    return NextResponse.json({ error: "De factuurgegevens van de verkoper ontbreken." }, { status: 503 });
  }

  const result = await createInvoiceFromOrder(shop, {
    adminGraphqlApiId: order.admin_graphql_api_id,
    financialStatus: order.financial_status,
    orderNumber: order.order_number,
    name: order.name,
    createdAt: order.created_at,
    paymentGatewayNames: order.payment_gateway_names,
    email: order.email,
    contactEmail: order.contact_email,
    currency: order.currency,
    totalPrice: order.total_price,
    totalTax: order.total_tax,
    billingAddress: order.billing_address,
    shippingLines: Array.isArray(order.shipping_lines)
      ? order.shipping_lines.map(line => ({ discountedPrice: line.discounted_price, price: line.price }))
      : (order.shipping_lines as unknown as { discountedPrice?: string; price: string }[]),
    lineItems: (order.line_items || []).map(item => ({
      productId: item.product_id != null ? String(item.product_id) : null,
      title: item.title,
      variantTitle: item.variant_title,
      quantity: item.quantity,
      price: item.price,
      giftCard: item.gift_card,
      taxable: item.taxable,
    })),
  }, order.test !== true);
  if (printOrder && result.created) await markPrintstationInvoiceReady(shop, order.admin_graphql_api_id);
  if (postnlQueueFailed) return queueError();
  if (!result.created) return NextResponse.json({ skipped: result.reason });
  return NextResponse.json({ ok: true });
}
