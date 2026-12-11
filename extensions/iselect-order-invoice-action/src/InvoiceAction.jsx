import "@shopify/ui-extensions/preact";
import { render } from "preact";
import { InvoiceDetails } from "../../iselect-order-invoice/src/InvoiceDetails.jsx";

export default async () => {
  render(
    <s-admin-action heading="iSelectStore factuur">
      <InvoiceDetails />
      <s-button slot="primary-action" onClick={() => globalThis.shopify?.close()}>Sluiten</s-button>
    </s-admin-action>,
    document.body
  );
};
