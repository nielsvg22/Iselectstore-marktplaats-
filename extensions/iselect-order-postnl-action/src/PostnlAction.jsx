import "@shopify/ui-extensions/preact";
import { render } from "preact";
import { PostnlDetails } from "./PostnlDetails.jsx";

export default async () => {
  render(
    <s-admin-action heading="Verzenden met PostNL">
      <PostnlDetails />
      <s-button slot="primary-action" onClick={() => globalThis.shopify?.close()}>Sluiten</s-button>
    </s-admin-action>,
    document.body
  );
};
