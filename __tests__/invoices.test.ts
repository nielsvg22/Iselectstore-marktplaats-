import { PDFDocument } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";
import { invoicePdfPath, isValidInvoicePdfLink } from "@/lib/invoices/pdfLink";
import { buildMarginInvoice } from "@/lib/invoices/pdf";
import { FORMER_INVOICE_TEST_RECIPIENT } from "@/lib/invoices/recipients";
import { sendNextInvoice } from "@/lib/invoices/queue";
import { query } from "@/lib/db";
import { ResendEmailProvider } from "@/services/notifications/providers/resendProvider";

vi.mock("@/lib/db", () => ({ query: vi.fn() }));

describe("Shopify invoices", () => {
  it("limits the PDF link to the signed order, shop and expiry", () => {
    const shop = "example.myshopify.com";
    const order = "gid://shopify/Order/123";
    const original = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(original);
    try {
      const url = new URL(invoicePdfPath(shop, order, "secret"), "https://example.test");
      const expiry = url.searchParams.get("expiry")!;
      const signature = url.searchParams.get("signature")!;
      expect(isValidInvoicePdfLink(shop, order, expiry, signature, "secret")).toBe(true);
      expect(isValidInvoicePdfLink(shop, "gid://shopify/Order/124", expiry, signature, "secret")).toBe(false);
      expect(isValidInvoicePdfLink("another.myshopify.com", order, expiry, signature, "secret")).toBe(false);
      clock.mockReturnValue(original + 601_000);
      expect(isValidInvoicePdfLink(shop, order, expiry, signature, "secret")).toBe(false);
    } finally {
      clock.mockRestore();
    }
  });

  it("generates a printable multipage invoice with long line-item lists", async () => {
    const { pdf: bytes, previewPng } = await buildMarginInvoice({
      number: "IS-1234", orderName: "#1234", issuedAt: new Date("2026-12-11"), currency: "EUR",
      seller: ["iSelectStore", "Nederland"], buyer: ["Łukasz", "Voorbeeldstraat 10"],
      items: Array.from({ length: 60 }, () => ({ title: "iPhone – voorbeeld", quantity: 1, total: "15.00" })),
      discount: "19.00", shipping: "0.00", total: "881.00",
    });
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBeGreaterThan(1);
    expect(pdf.getPage(0).getWidth()).toBe(595);
    expect(previewPng.length).toBeGreaterThan(0);
  });

  it("builds a single-page invoice for a btw-artikel with a VAT amount", async () => {
    const vat = await buildMarginInvoice({
      number: "IS-1236", orderName: "#1236", issuedAt: new Date("2026-12-16"), currency: "EUR",
      seller: ["iSelectStore", "Nederland"], buyer: ["Jan", "Voorbeeldstraat 1"],
      items: [{ title: "Accessoire", quantity: 1, total: "121.00" }],
      discount: "0.00", shipping: "0.00", total: "121.00", vatAmountCents: 2100,
    });
    const vatPdf = await PDFDocument.load(vat.pdf);
    expect(vatPdf.getPageCount()).toBe(1);
    expect(vat.previewPng.length).toBeGreaterThan(0);
  });

  it("retry uses the original PDF and provider idempotency key", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "resend");
    vi.stubEnv("RESEND_API_KEY", "test");
    vi.stubEnv("INVOICE_BCC_EMAIL", FORMER_INVOICE_TEST_RECIPIENT);
    vi.stubEnv("RESEND_FROM", "facturen@example.test");
    const pdf = Buffer.from("original pdf");
    const invoice = { shop_domain: "example.myshopify.com", order_id: "gid://shopify/Order/123",
      invoice_number: "IS-123", email: "customer@example.test", pdf_data: pdf };
    const db = vi.mocked(query);
    const send = vi.spyOn(ResendEmailProvider.prototype, "send")
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce({ ok: true, provider: "resend" });
    try {
      db.mockResolvedValueOnce([]).mockResolvedValueOnce([invoice])
        .mockResolvedValueOnce([]).mockResolvedValueOnce([invoice]).mockResolvedValueOnce([]);
      db.mockResolvedValueOnce([]).mockResolvedValueOnce([{ ...invoice, email: FORMER_INVOICE_TEST_RECIPIENT }]);
      await expect(sendNextInvoice()).rejects.toThrow("network");
      await expect(sendNextInvoice()).resolves.toBe(true);
      expect(send.mock.calls[0][0]).toEqual(send.mock.calls[1][0]);
      expect(send.mock.calls[1][0].attachments?.[0].content).toEqual(pdf);
      expect(db.mock.calls.at(-1)?.[0]).toContain("status = 'sent'");
      await expect(sendNextInvoice()).resolves.toBe(false);
      expect(send).toHaveBeenCalledTimes(2);
      expect(send.mock.calls[1][0].to).toBe("customer@example.test");
      expect(send.mock.calls[1][0].bcc).toBe(FORMER_INVOICE_TEST_RECIPIENT);
    } finally {
      send.mockRestore();
      db.mockReset();
      vi.unstubAllEnvs();
    }
  });
});
