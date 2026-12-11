// Keep invoice emails restricted until production sending is explicitly enabled.
export const INVOICE_TEST_RECIPIENT = "nielsfifa448@gmail.com";

export function isInvoiceTestRecipient(email: string): boolean {
  return email.trim().toLowerCase() === INVOICE_TEST_RECIPIENT;
}
