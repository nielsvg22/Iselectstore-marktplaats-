// @vitest-environment jsdom
import { render } from "preact";
import { act } from "preact/test-utils";
import { afterEach, expect, it, vi } from "vitest";
import openInvoiceAction from "../extensions/iselect-order-invoice-action/src/InvoiceAction.jsx";
import { callBackend } from "../extensions/shared/api.js";

vi.mock("@shopify/ui-extensions/preact", () => ({}));
vi.mock("../extensions/shared/api.js", () => ({
  callBackend: vi.fn(),
  getIdToken: vi.fn().mockResolvedValue("test-token"),
}));

afterEach(() => {
  render(null, document.body);
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("opens the Shopify modal and replaces loading with the invoice status", async () => {
  vi.stubGlobal("shopify", { data: { selected: [{ id: "gid://shopify/Order/2129" }] } });
  let finishRequest;
  callBackend.mockReturnValueOnce(new Promise(resolve => { finishRequest = resolve; }));

  await act(openInvoiceAction);
  expect(document.querySelector("s-admin-action")).not.toBeNull();
  expect(document.body.textContent).toContain("Factuurgegevens ophalen");
  await vi.waitFor(() => expect(callBackend).toHaveBeenCalled());
  await act(async () => finishRequest({ ok: true, data: { invoice: { invoice_number: "TEST-IS-2129", status: "sent" } } }));
  await vi.waitFor(() => expect(document.body.textContent).toContain("Factuur per e-mail verstuurd"));
  expect(document.body.textContent).not.toContain("Factuurgegevens ophalen");
});

it("opens the modal even if Shopify does not provide an order", async () => {
  await act(openInvoiceAction);
  expect(document.querySelector("s-admin-action")).not.toBeNull();
  await vi.waitFor(() => expect(document.body.textContent).toContain("Shopify heeft geen bestelling meegegeven"));
  expect(callBackend).not.toHaveBeenCalled();
});
