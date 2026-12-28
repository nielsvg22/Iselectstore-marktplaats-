"use client";

import { useEffect, useState } from "react";

const NAVY = "#1f3049";
const CORAL = "#e8603c";
const SOFT = "#f5f6f8";

/**
 * Waar Mollie de klant op terugstuurt na het afronden (gelukt of niet) van
 * de iDEAL-betaling. Mollie's eigen redirect gebeurt soms nog vóórdat de
 * webhook is verwerkt, dus deze pagina pollt zelf nog even door totdat de
 * status definitief is (of het betaalverzoek verloopt).
 */
export function MollieReturnClient({ reference }: { reference: string }) {
  const [status, setStatus] = useState<string>("pending");
  const [tries, setTries] = useState(0);

  useEffect(() => {
    if (!reference) return;
    if (["paid", "failed", "duplicate", "cancelled", "expired"].includes(status)) return;
    if (tries > 20) return; // ~1 minuut — daarna stoppen we met pollen, status blijft zichtbaar

    const timeout = setTimeout(async () => {
      try {
        const res = await fetch(`/api/iselectpay/status?reference=${encodeURIComponent(reference)}`, { cache: "no-store" });
        const data = await res.json();
        if (res.ok) setStatus(data.status);
      } catch {
        // netwerkfout tijdens pollen — gewoon opnieuw proberen bij de volgende tick
      }
      setTries((t) => t + 1);
    }, 3000);
    return () => clearTimeout(timeout);
  }, [reference, status, tries]);

  const isPaid = status === "paid";
  const isFailure = ["failed", "duplicate", "cancelled", "expired"].includes(status);

  return (
    <div style={{ minHeight: "100vh", background: SOFT, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "system-ui, sans-serif", padding: 24 }}>
      <div style={{ maxWidth: 420, textAlign: "center", background: "#fff", borderRadius: 20, padding: "40px 32px", boxShadow: "0 20px 40px -24px rgba(31,48,73,.18)" }}>
        <div style={{ fontSize: 20, fontWeight: 800, color: NAVY, marginBottom: 16 }}>
          <span style={{ color: CORAL }}>i</span>SelectPay — TESTOMGEVING
        </div>
        {isPaid ? (
          <>
            <div style={{ fontSize: 40, marginBottom: 8 }}>✅</div>
            <p style={{ color: NAVY, fontWeight: 600 }}>Betaling via iDEAL (Mollie-testmodus) gelukt!</p>
            <p style={{ fontSize: 13, color: "#6b7280" }}>Je bestelling wordt verwerkt. Je kunt dit venster sluiten.</p>
          </>
        ) : isFailure ? (
          <>
            <div style={{ fontSize: 40, marginBottom: 8 }}>⚠️</div>
            <p style={{ color: NAVY, fontWeight: 600 }}>De betaling is niet gelukt of geannuleerd.</p>
            <p style={{ fontSize: 13, color: "#6b7280" }}>Neem contact op met de klantenservice onder vermelding van je betaalkenmerk ({reference}).</p>
          </>
        ) : (
          <>
            <div style={{ fontSize: 40, marginBottom: 8 }}>⏳</div>
            <p style={{ color: NAVY, fontWeight: 600 }}>Betaling wordt geverifieerd…</p>
            <p style={{ fontSize: 13, color: "#6b7280" }}>Dit duurt meestal maar een paar seconden.</p>
          </>
        )}
      </div>
    </div>
  );
}
