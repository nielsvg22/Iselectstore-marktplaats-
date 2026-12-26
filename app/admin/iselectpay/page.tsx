export const dynamic = "force-dynamic";

import { IselectPayAdminClient } from "./IselectPayAdminClient";

export default function IselectPayAdminPage() {
  return (
    <main style={{ maxWidth: 960, margin: "0 auto", padding: "32px 20px", fontFamily: "system-ui, sans-serif" }}>
      <h1 style={{ fontSize: 22, marginBottom: 4 }}>iSelectPay — beheer (TESTOMGEVING)</h1>
      <p style={{ color: "#6b7280", marginTop: 0, fontSize: 13.5 }}>
        Overzicht van betaalverzoeken, statussen, audit log en mock-bankscenario&apos;s. Werkt uitsluitend tegen de
        geïsoleerde testwinkel/testdatabase — zie <code>lib/iselectpay/guard.ts</code>.
      </p>
      <IselectPayAdminClient />
    </main>
  );
}
