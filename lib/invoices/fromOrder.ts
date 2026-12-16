import { invoiceCustomerEmail } from "./recipients";
import { query } from "@/lib/db";
import { getProductWarrantyMonths } from "@/lib/shopify/client";
import { buildMarginInvoice } from "@/lib/invoices/pdf";

export interface InvoiceAddress {
  name?: string;
  company?: string;
  address1?: string;
  address2?: string;
  zip?: string;
  city?: string;
  country?: string;
}

export interface InvoiceSourceOrder {
  adminGraphqlApiId: string;
  financialStatus: string;
  orderNumber: number;
  name: string;
  createdAt?: string;
  paymentGatewayNames?: string[];
  email?: string;
  contactEmail?: string;
  currency: string;
  totalPrice: string;
  totalTax: string;
  billingAddress?: InvoiceAddress;
  shippingLines: { discountedPrice?: string; price: string }[];
  lineItems: { productId?: string | null; title: string; variantTitle?: string; quantity: number; price: string; giftCard?: boolean; taxable?: boolean }[];
}

export type CreateInvoiceResult = { created: true } | { created: false; reason: string };

/**
 * Validates an order and, if it qualifies, builds and stores its margin
 * invoice. Shared by the orders/paid webhook (new orders) and the on-demand
 * "Vernieuwen" path in the invoice extension (existing orders the webhook
 * never saw, or that predate this feature) — both must apply the exact same
 * safety checks, or an order could get an invoice through one path that the
 * other would have refused.
 *
 * Only a paid-order webhook authorizes automatic delivery. Opening an
 * existing order can prepare the PDF without queuing an email.
 */
export async function createInvoiceFromOrder(shop: string, order: InvoiceSourceOrder, authorizeDelivery = false): Promise<CreateInvoiceResult> {
  const seller = [process.env.INVOICE_SELLER_NAME, process.env.INVOICE_SELLER_ADDRESS,
    process.env.INVOICE_SELLER_POSTAL_CITY, process.env.INVOICE_SELLER_COUNTRY,
    process.env.INVOICE_SELLER_VAT_ID, process.env.INVOICE_SELLER_KVK];
  if (!seller.every(value => value?.trim())) return { created: false, reason: "seller-config-missing" };

  if (!/^gid:\/\/shopify\/Order\/\d+$/.test(order.adminGraphqlApiId)) {
    return { created: false, reason: "invalid-order-id" };
  }

  // Accept any status that implies payment went through at some point — a
  // later refund/partial refund shouldn't freeze the invoice on its last
  // pre-refund line items; only a status that means payment never completed
  // (pending, authorized, voided, …) blocks it.
  const PAID_FINANCIAL_STATUSES = new Set(["paid", "partially_paid", "partially_refunded", "refunded"]);

  const address = order.billingAddress;
  const email = order.email || order.contactEmail;
  if (!email) return { created: false, reason: "manual-review" };
  if (!PAID_FINANCIAL_STATUSES.has(order.financialStatus) || order.currency !== "EUR" ||
      !Number.isSafeInteger(order.orderNumber) || !order.name ||
      !address?.name || !address.address1 || !address.zip || !address.city || !address.country ||
      !Array.isArray(order.shippingLines) ||
      !order.lineItems.length || order.lineItems.some(item => item.giftCard)) {
    return { created: false, reason: "manual-review" };
  }

  // Margeartikelen (98% van de catalogus) hebben geen btw op de factuur.
  // Een enkel btw-artikel (Shopify's eigen "Reken belasting over dit
  // product"-schakelaar per variant) mag wel automatisch een factuur
  // krijgen, mits ALLE regels op de bestelling hetzelfde belastingregime
  // hebben — een bestelling met een mix van marge- en btw-artikelen kan dit
  // niet correct op één factuur weergeven en gaat daarom naar handmatige
  // controle, net als elke andere uitzondering hierboven.
  const taxableCount = order.lineItems.filter(item => item.taxable).length;
  const isVatOrder = taxableCount > 0;
  if (isVatOrder && taxableCount !== order.lineItems.length) {
    return { created: false, reason: "manual-review" };
  }
  if (!isVatOrder && !/^0(?:\.0{1,2})?$/.test(order.totalTax)) {
    return { created: false, reason: "manual-review" };
  }

  const decimal = /^\d+(?:\.\d{1,2})?$/;
  if (!decimal.test(order.totalPrice) ||
      order.shippingLines.some(line => !decimal.test(line.discountedPrice ?? line.price)) ||
      order.lineItems.some(item => !decimal.test(item.price) || !Number.isSafeInteger(item.quantity) || item.quantity <= 0)) {
    return { created: false, reason: "manual-review" };
  }

  const cents = (value: string) => Math.round(Number(value) * 100);
  const shipping = order.shippingLines.reduce((sum, line) => sum + cents(line.discountedPrice ?? line.price), 0);
  const subtotal = order.lineItems.reduce((sum, item) => sum + cents(item.price) * item.quantity, 0);
  const discount = subtotal + shipping - cents(order.totalPrice);
  if (!Number.isSafeInteger(discount) || discount < 0 || discount > subtotal) {
    return { created: false, reason: "manual-review" };
  }

  const issuedAt = new Date();
  const number = `${issuedAt.getFullYear()}-${order.orderNumber}`;
  const orderId = order.adminGraphqlApiId;
  const [existing] = await query<{ status: string; sent_at: string | null }>(
    "SELECT status, sent_at FROM order_invoices WHERE shop_domain = $1 AND order_id = $2", [shop, orderId]
  );
  if (existing?.sent_at || existing?.status === "sent" || existing?.status === "review") return { created: true };

  const productIds = [...new Set(order.lineItems.map(item => String(item.productId ?? "")).filter(id => /^\d+$/.test(id)))];
  const warranties = await getProductWarrantyMonths(productIds);
  const items = order.lineItems.map(item => ({
    title: [item.title, item.variantTitle].filter(Boolean).join(" · "),
    quantity: item.quantity,
    total: (cents(item.price) * item.quantity / 100).toFixed(2),
    warrantyMonths: warranties.get(String(item.productId ?? "")),
  }));
  const orderedAt = order.createdAt ? new Date(order.createdAt) : undefined;
  const { pdf, previewPng } = await buildMarginInvoice({
    number, orderName: order.name, issuedAt, currency: order.currency,
    orderedAt: orderedAt && Number.isFinite(orderedAt.getTime()) ? orderedAt : undefined,
    paymentMethod: order.paymentGatewayNames?.join(", "),
    seller: seller as string[],
    buyer: [address.name, address.company, address.address1, address.address2,
      `${address.zip} ${address.city}`, address.country].filter((line): line is string => Boolean(line)),
    items, discount: (discount / 100).toFixed(2), shipping: (shipping / 100).toFixed(2), total: order.totalPrice,
    // Prijzen zijn winkelbreed inclusief btw (shop.taxes_included); Shopify
    // berekent het btw-bedrag daarom al correct terug, ongeacht het
    // toegepaste tarief — wij nemen dat bedrag letterlijk over in plaats
    // van zelf 21% aan te nemen.
    vatAmountCents: isVatOrder ? cents(order.totalTax) : undefined,
  });
  await query(`INSERT INTO order_invoices (shop_domain, order_id, invoice_number, email, pdf_data, preview_png, order_name, buyer_name, delivery_authorized)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
    ON CONFLICT (shop_domain, order_id) DO UPDATE SET
      invoice_number = EXCLUDED.invoice_number,
      email = EXCLUDED.email,
      pdf_data = EXCLUDED.pdf_data,
      preview_png = EXCLUDED.preview_png,
      order_name = EXCLUDED.order_name,
      buyer_name = EXCLUDED.buyer_name,
      delivery_authorized = order_invoices.delivery_authorized OR EXCLUDED.delivery_authorized
    WHERE order_invoices.status = 'pending' AND order_invoices.first_attempt_at IS NULL AND order_invoices.sent_at IS NULL`,
    [shop, orderId, number, email, Buffer.from(pdf), previewPng, order.name, address.name ?? null, authorizeDelivery && order.financialStatus === "paid" && Boolean(invoiceCustomerEmail(email))]);
  return { created: true };
}
