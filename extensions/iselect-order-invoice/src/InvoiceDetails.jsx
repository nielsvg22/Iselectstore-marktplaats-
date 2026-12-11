import { useEffect, useState } from "preact/hooks";
import { callBackend, getIdToken } from "../../shared/api.js";

export function InvoiceDetails() {
  const orderId = globalThis.shopify?.data?.selected?.[0]?.id;
  const [invoice, setInvoice] = useState(null);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("");

  async function request(method) {
    if (!orderId) return { ok: false, error: "Shopify heeft geen bestelling meegegeven. Open deze actie opnieuw vanuit de bestelling." };
    try {
      const token = await getIdToken();
      if (!token) return { ok: false, error: "Shopify kon de sessie niet bevestigen. Probeer opnieuw." };
      return await callBackend(`/api/shopify/invoice?id=${encodeURIComponent(orderId)}`, { method, token, timeoutMs: 10000 });
    } catch {
      return { ok: false, error: "De factuurstatus kon niet worden opgehaald. Probeer opnieuw." };
    }
  }

  async function reload() {
    setBusy(true);
    setMessage("");
    const response = await request("GET");
    setBusy(false);
    if (response.ok) setInvoice(response.data?.invoice ?? null);
    else setMessage(response.error);
  }

  async function print() {
    setBusy(true);
    setMessage("");
    const response = await request("POST");
    setBusy(false);
    setMessage(response.ok ? "Factuur staat in de wachtrij van de iSelectStore-printer." : response.error);
  }

  useEffect(() => { void reload(); }, [orderId]);

  return (
    <s-stack direction="block" gap="base">
      {busy && <s-text>Factuurgegevens ophalen…</s-text>}
      {invoice && <s-text>Factuur {invoice.invoice_number}</s-text>}
      {invoice?.status === "sent" && <s-text>Factuur per e-mail verstuurd.</s-text>}
      {invoice?.status === "pending" && <s-text>De factuur staat klaar voor verzending per e-mail.</s-text>}
      {invoice?.status === "test_blocked" && <s-text>Factuurmail overgeslagen. Verzenden staat in teststand.</s-text>}
      {invoice?.status === "review" && <s-text>Controleer de factuurmail voordat je die opnieuw verstuurt.</s-text>}
      {!invoice && !busy && !message && <s-text>Er is nog geen factuur beschikbaar.</s-text>}
      {message && <s-text>{message}</s-text>}
      <s-stack direction="inline" gap="base">
        {invoice && <s-button disabled={busy} onClick={print}>Print factuur</s-button>}
        <s-button variant="secondary" disabled={busy} onClick={reload}>Vernieuwen</s-button>
      </s-stack>
    </s-stack>
  );
}
