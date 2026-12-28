import '@shopify/ui-extensions/preact';
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';

// iSelectPay TEST — backend-URL van de testdeployment. Uitsluitend de
// testomgeving, nooit productie. Bijwerken als de testdeployment ooit een
// nette domeinnaam krijgt.
const ISELECTPAY_APP_URL = 'https://dmajpzexqoronzfk5rsb528z.85.190.105.138.sslip.io';

export default async () => {
  render(<Extension />, document.body);
};

function Extension() {
  const [state, setState] = useState({ phase: 'loading' });

  useEffect(() => {
    let cancelled = false;

    async function run() {
      try {
        const orderId = shopify.orderConfirmation?.value?.order?.id;
        const shopDomain = shopify.shop?.myshopifyDomain;
        if (!orderId || !shopDomain) {
          if (!cancelled) setState({ phase: 'hidden' });
          return;
        }

        const createRes = await fetch(`${ISELECTPAY_APP_URL}/api/iselectpay/create`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ shopDomain, orderId }),
        });
        const createData = await createRes.json();

        if (!createRes.ok) {
          // Geen iSelectPay-order (of order nog niet verwerkt) — toon niets,
          // dit is normaal voor elke andere betaalmethode.
          if (!cancelled) setState({ phase: 'hidden' });
          return;
        }

        if (createData.status === 'paid') {
          if (!cancelled) setState({ phase: 'already_paid' });
          return;
        }

        const mollieRes = await fetch(`${ISELECTPAY_APP_URL}/api/iselectpay/mollie/create`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reference: createData.paymentReference }),
        });
        const mollieData = await mollieRes.json();

        if (!mollieRes.ok || !mollieData.checkoutUrl) {
          if (!cancelled) setState({ phase: 'error' });
          return;
        }

        if (!cancelled) setState({ phase: 'ready', checkoutUrl: mollieData.checkoutUrl });
      } catch {
        if (!cancelled) setState({ phase: 'error' });
      }
    }

    run();
    return () => {
      cancelled = true;
    };
  }, []);

  if (state.phase === 'loading' || state.phase === 'hidden') return null;

  if (state.phase === 'already_paid') {
    return (
      <s-banner heading="Betaling ontvangen" tone="success">
        <s-text>Bedankt! Je betaling via iSelectPay is al verwerkt.</s-text>
      </s-banner>
    );
  }

  if (state.phase === 'error') {
    return (
      <s-banner heading="iSelectPay (TEST)" tone="warning">
        <s-text>Er ging iets mis bij het klaarzetten van de betaling. Neem contact op met de klantenservice.</s-text>
      </s-banner>
    );
  }

  return (
    <s-banner heading="Betaal je bestelling af" tone="info">
      <s-stack direction="block" gap="small-300">
        <s-text>
          Je hebt gekozen voor iSelectPay (bankoverschrijving via iDEAL — testmodus, geen echt geld). Rond je betaling
          af door hieronder je bank te kiezen.
        </s-text>
        <s-button href={state.checkoutUrl} target="_blank">
          Betaal nu via iDEAL
        </s-button>
      </s-stack>
    </s-banner>
  );
}
