import "@shopify/ui-extensions/preact";
import { render } from "preact";
import { InvoiceDetails } from "./InvoiceDetails.jsx";

export default async () => {
  render(
    <s-admin-block heading="iSelectStore factuur">
      <InvoiceDetails />
    </s-admin-block>,
    document.body
  );
};
