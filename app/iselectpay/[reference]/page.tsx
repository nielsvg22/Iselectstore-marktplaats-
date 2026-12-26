import { notFound } from "next/navigation";
import { getPaymentRequest } from "@/lib/iselectpay/paymentService";
import { PaymentScreenClient } from "./PaymentScreenClient";

export const dynamic = "force-dynamic";

export default async function IselectPayPaymentPage({ params }: { params: Promise<{ reference: string }> }) {
  const { reference } = await params;
  if (!/^ISP-[A-Z0-9-]{1,40}$/.test(reference)) {
    notFound();
  }

  const request = await getPaymentRequest(reference);
  if (!request) {
    notFound();
  }

  return (
    <PaymentScreenClient
      reference={request.payment_reference}
      orderName={request.order_name}
      amountCents={request.amount_cents}
      currencyCode={request.currency_code}
      beneficiaryName={request.beneficiary_name}
      beneficiaryIban={request.beneficiary_iban}
      initialStatus={request.status}
      expiresAt={request.expires_at}
    />
  );
}
