import { query } from "@/lib/db";
import { createEmailProvider } from "@/services/notifications/emailProviderFactory";
import { buildInvoiceEmail } from "./email";

import { FORMER_INVOICE_TEST_RECIPIENT, invoiceCustomerEmail } from "./recipients";

interface Delivery {
  shop_domain: string;
  order_id: string;
  invoice_number: string;
  email: string;
  pdf_data: Buffer;
  delivery_revision: number;
  order_name: string | null;
  buyer_name: string | null;
}

function logoUrl(): string {
  const base = (process.env.NEXT_PUBLIC_APP_URL || "").trim().replace(/\/+$/, "");
  return `${base}/invoice-logo.png`;
}

export async function sendNextInvoice(): Promise<boolean> {
  const provider = createEmailProvider();
  if (provider.name !== "smtp" && provider.name !== "resend") {
    throw new Error("Invoice mail requires SMTP or Resend.");
  }

  // Resend's idempotency keys expire after 24 hours. Unresolved deliveries
  // after 20 hours require review before attempting another send.
  await query(`UPDATE order_invoices SET status = 'review'
    WHERE status = 'pending' AND delivery_authorized AND first_attempt_at <= now() - interval '20 hours'`);
  const [invoice] = await query<Delivery>(`UPDATE order_invoices
    SET status = CASE WHEN $2 THEN 'review' ELSE 'pending' END,
        next_attempt_at = now() + interval '2 minutes',
        first_attempt_at = COALESCE(first_attempt_at, now())
    WHERE (shop_domain, order_id) = (
      SELECT shop_domain, order_id FROM order_invoices
      WHERE status = 'pending' AND delivery_authorized AND next_attempt_at <= now()
        AND lower(btrim(email)) <> $1 AND invoice_number NOT LIKE 'TEST-%'
      ORDER BY next_attempt_at FOR UPDATE SKIP LOCKED LIMIT 1
    )
    RETURNING shop_domain, order_id, invoice_number, email, pdf_data, delivery_revision, order_name, buyer_name`, [FORMER_INVOICE_TEST_RECIPIENT, provider.name === "smtp"]);
  if (!invoice) return false;
  const to = invoiceCustomerEmail(invoice.email);
  if (!to || invoice.invoice_number.startsWith("TEST-")) return false;
  const bcc = process.env.INVOICE_BCC_EMAIL?.trim();

  const { html, text } = buildInvoiceEmail({
    logoUrl: logoUrl(),
    invoiceNumber: invoice.invoice_number,
    orderName: invoice.order_name || invoice.invoice_number,
    customerName: invoice.buyer_name || undefined,
  });
  const result = await provider.send({
    to,
    bcc: bcc && bcc.toLowerCase() !== to.toLowerCase() ? bcc : undefined,
    subject: `Je iSelectStore-factuur ${invoice.invoice_number}`,
    html,
    text,
    attachments: [{ filename: `${invoice.invoice_number}.pdf`, content: invoice.pdf_data }],
    idempotencyKey: `invoice/${invoice.shop_domain}/${invoice.order_id}` + (invoice.delivery_revision ? `/${invoice.delivery_revision}` : ""),
  });
  if (!result.ok) throw new Error("De factuurmail is nog niet door de mailprovider geaccepteerd.");

  await query(`UPDATE order_invoices SET sent_at = now(), status = 'sent'
    WHERE shop_domain = $1 AND order_id = $2 AND delivery_revision = $3`, [invoice.shop_domain, invoice.order_id, invoice.delivery_revision]);
  return true;
}
