import { useEffect, useState } from "preact/hooks";
import { BACKEND_URL, callBackend, getIdToken } from "../../shared/api.js";

export function InvoiceDetails() {
  const orderId = globalThis.shopify?.data?.selected?.[0]?.id;
  const [invoice, setInvoice] = useState(null);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("");

  const REASON_TEXT = {
    "manual-review": "Deze bestelling moet eerst handmatig worden gecontroleerd (bedragen, adres, e-mailadres of een cadeaubon) voordat er een factuur komt.",
    "seller-config-missing": "De factuurgegevens van de verkoper ontbreken nog in de instellingen.",
    "order-not-found": "Deze bestelling kon niet bij Shopify worden opgehaald.",
    "generation-failed": "De factuur kon nu niet worden aangemaakt. Probeer het later opnieuw.",
  };

  async function request(method, action) {
    if (!orderId) return { ok: false, error: "Shopify heeft geen bestelling meegegeven. Open deze actie opnieuw vanuit de bestelling." };
    try {
      const token = await getIdToken();
      if (!token) return { ok: false, error: "Shopify kon de sessie niet bevestigen. Probeer opnieuw." };
      return await callBackend(`/api/shopify/invoice?id=${encodeURIComponent(orderId)}${action ? "&action=" + action : ""}`, { method, token, timeoutMs: 10000 });
    } catch {
      return { ok: false, error: "De factuurstatus kon niet worden opgehaald. Probeer opnieuw." };
    }
  }

  async function reload() {
    setBusy(true);
    setMessage("");
    const response = await request("GET");
    setBusy(false);
    if (response.ok) {
      setInvoice(response.data?.invoice ?? null);
      const reason = response.data?.reason;
      if (!response.data?.invoice && reason) setMessage(REASON_TEXT[reason] || "");
    } else {
      setMessage(response.error);
    }
  }

  async function resend() {
    setBusy(true);
    setMessage("");
    const response = await request("POST", "resend");
    setBusy(false);
    if (response.ok) setInvoice(current => current && { ...current, status: "pending" });
    setMessage(response.ok ? "De factuur is ingepland om opnieuw te versturen." : response.error);
  }

  useEffect(() => { void reload(); }, [orderId]);

  return (
    <s-stack direction="block" gap="base">
      <s-stack direction="inline" gap="base">
        {invoice?.pdf_path && <s-button href={BACKEND_URL + invoice.pdf_path} target="_blank">Print factuur</s-button>}
        {(invoice?.status === "sent" || invoice?.status === "review" || invoice?.status === "draft") &&
          <s-button disabled={busy} onClick={resend}>{invoice.status === "draft" ? "Factuur verzenden" : "Opnieuw verzenden"}</s-button>}
        <s-button variant="secondary" disabled={busy} onClick={reload}>Vernieuwen</s-button>
      </s-stack>
      {busy && <s-text>Factuurgegevens ophalen…</s-text>}
      {invoice && <s-text>Factuur {invoice.invoice_number}</s-text>}
      {invoice?.status === "sent" && <s-text>Factuur per e-mail verstuurd.</s-text>}
      {invoice?.status === "draft" && <s-text>De factuur is klaar om handmatig te mailen.</s-text>}
      {invoice?.status === "pending" && <s-text>De factuur staat klaar voor verzending per e-mail.</s-text>}
      {invoice?.status === "test_blocked" && <s-text>Factuurmail overgeslagen. Verzenden staat in teststand.</s-text>}
      {invoice?.status === "review" && <s-text>Controleer de factuurmail voordat je die opnieuw verstuurt.</s-text>}
      {!invoice && !busy && !message && <s-text>Er is nog geen factuur beschikbaar.</s-text>}
      {message && <s-text>{message}</s-text>}
      {invoice?.preview_path && (
        <s-image
          src={BACKEND_URL + invoice.preview_path}
          alt={`Voorbeeld van factuur ${invoice.invoice_number}`}
          aspectRatio="595 / 842"
          border="base"
          borderRadius="base"
        />
      )}
    </s-stack>
  );
}
