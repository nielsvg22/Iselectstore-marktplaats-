import "@shopify/ui-extensions/preact";
import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { callBackend, getIdToken } from "../../shared/api.js";

export default async () => {
  render(<InvoiceBlock />, document.body);
};

function InvoiceBlock() {
  const orderId = shopify.data.selected?.[0]?.id;
  const [invoice, setInvoice] = useState(null);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("");

  async function request(method) {
    const token = await getIdToken();
    if (!token || !orderId) return { ok: false, error: "Open de bestelling opnieuw in Shopify." };
    return callBackend(`/api/shopify/invoice?id=${encodeURIComponent(orderId)}`, { method, token });
  }

  async function reload() {
    setBusy(true);
    setMessage("");
    const response = await request("GET");
    setBusy(false);
    if (response.ok) setInvoice(response.data.invoice);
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
    <s-admin-block heading="iSelectStore factuur">
      <s-stack direction="block" gap="base">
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
    </s-admin-block>
  );
}
