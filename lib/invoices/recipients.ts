export const FORMER_INVOICE_TEST_RECIPIENT = "nielsfifa448@gmail.com";

export function invoiceCustomerEmail(email: string): string | null {
  const normalized = email.trim();
  return normalized.toLowerCase() !== FORMER_INVOICE_TEST_RECIPIENT &&
    /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(normalized) ? normalized : null;
}
