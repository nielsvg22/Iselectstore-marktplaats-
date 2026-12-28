"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const NAVY = "#1f3049";
const CORAL = "#e8603c";
const LIGHTPINK = "#fdeee9";
const SOFT = "#f5f6f8";
const LINE = "#e4e7ec";
const MUTED = "#6b7280";

interface Props {
  reference: string;
  orderName: string;
  amountCents: number;
  currencyCode: string;
  beneficiaryName: string;
  beneficiaryIban: string;
  initialStatus: string;
  expiresAt: string;
}

type PollStatus = {
  status: string;
  message: string;
  receivedAmountCents?: number | null;
};

const STATUS_LABELS: Record<string, { label: string; tone: "waiting" | "ok" | "warn" | "error" }> = {
  open: { label: "Wachten op betaling", tone: "waiting" },
  pending: { label: "Wachten op betaling", tone: "waiting" },
  paid: { label: "Betaling ontvangen", tone: "ok" },
  underpaid: { label: "Te laag bedrag ontvangen — contact met klantenservice", tone: "warn" },
  overpaid: { label: "Te hoog bedrag ontvangen — contact met klantenservice", tone: "warn" },
  failed: { label: "Betalingskenmerk kwam niet overeen — contact met klantenservice", tone: "error" },
  duplicate: { label: "Dubbele betaling gedetecteerd — contact met klantenservice", tone: "error" },
  cancelled: { label: "Bestelling geannuleerd", tone: "error" },
  expired: { label: "Betaalverzoek is verlopen", tone: "error" },
};

function formatEur(cents: number): string {
  return (cents / 100).toLocaleString("nl-NL", { style: "currency", currency: "EUR" });
}

// Bankkeuze is uitsluitend een UX-hulpmiddel (sectie 5 van de opdracht): het
// past de instructietekst aan per bank, maar opent NOOIT automatisch een
// bank-app en vult NOOIT gegevens automatisch in — dat is per bank niet
// betrouwbaar te verifiëren, dus wordt dat ook niet beloofd. Dit blijft in
// alle gevallen een gewone SEPA-overschrijving, nooit iDEAL.
const BANKS = [
  { id: "ing", name: "ING" },
  { id: "rabobank", name: "Rabobank" },
  { id: "abnamro", name: "ABN AMRO" },
  { id: "asn", name: "ASN Bank" },
  { id: "sns", name: "SNS" },
  { id: "bunq", name: "Bunq" },
  { id: "knab", name: "Knab" },
  { id: "triodos", name: "Triodos Bank" },
  { id: "overig", name: "Overige bank" },
] as const;

function bankInitials(name: string): string {
  return name
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 3)
    .toUpperCase();
}

export function PaymentScreenClient(props: Props) {
  const [poll, setPoll] = useState<PollStatus>({ status: props.initialStatus, message: "" });
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [selectedBank, setSelectedBank] = useState<(typeof BANKS)[number] | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(Math.max(0, Math.floor((new Date(props.expiresAt).getTime() - Date.now()) / 1000)));
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const isTerminal = ["paid", "failed", "duplicate", "cancelled", "expired"].includes(poll.status);

  const pollOnce = useCallback(async () => {
    try {
      const res = await fetch(`/api/iselectpay/status?reference=${encodeURIComponent(props.reference)}`, { cache: "no-store" });
      const data = await res.json();
      if (res.ok) {
        setPoll({ status: data.status, message: data.message, receivedAmountCents: data.receivedAmountCents });
      }
    } catch {
      // Netwerkfout tijdens pollen is geen reden om de pagina te breken — gewoon opnieuw proberen bij de volgende tick.
    }
  }, [props.reference]);

  useEffect(() => {
    if (isTerminal) return;
    pollOnce();
    const interval = setInterval(pollOnce, 3000);
    return () => clearInterval(interval);
  }, [pollOnce, isTerminal]);

  useEffect(() => {
    if (isTerminal) return;
    timerRef.current = setInterval(() => {
      setSecondsLeft((s) => Math.max(0, s - 1));
    }, 1000);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isTerminal]);

  async function copyAll() {
    const text = [
      `Begunstigde: ${props.beneficiaryName}`,
      `IBAN: ${props.beneficiaryIban}`,
      `Bedrag: ${formatEur(props.amountCents)}`,
      `Omschrijving/kenmerk: ${props.reference}`,
    ].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopyFeedback("Betaalgegevens gekopieerd!");
    } catch {
      setCopyFeedback("Kopiëren niet gelukt — selecteer en kopieer de gegevens hieronder handmatig.");
    }
    setTimeout(() => setCopyFeedback(null), 3000);
  }

  const statusInfo = STATUS_LABELS[poll.status] ?? { label: poll.status, tone: "waiting" as const };
  const minutes = Math.floor(secondsLeft / 60);
  const seconds = secondsLeft % 60;

  return (
    <div style={{ minHeight: "100vh", background: SOFT, fontFamily: "system-ui, -apple-system, sans-serif", padding: "24px 16px" }}>
      <div style={{ maxWidth: 480, margin: "0 auto" }}>
        <div style={{ textAlign: "center", marginBottom: 20 }}>
          <div style={{ fontSize: 22, fontWeight: 800, color: NAVY, letterSpacing: "-0.02em" }}>
            <span style={{ color: CORAL }}>i</span>SelectPay
          </div>
          <div style={{ fontSize: 13, color: MUTED, marginTop: 2 }}>Betalen via bankoverschrijving — TESTOMGEVING</div>
        </div>

        <div style={{ background: "#fff", borderRadius: 20, border: `1px solid ${LINE}`, overflow: "hidden", boxShadow: "0 20px 40px -24px rgba(31,48,73,.18)" }}>
          <div style={{ padding: "20px 24px", borderBottom: `1px solid ${LINE}` }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
              <span style={{ fontSize: 13, color: MUTED }}>Bestelling</span>
              <span style={{ fontSize: 14, fontWeight: 700, color: NAVY }}>{props.orderName}</span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginTop: 8 }}>
              <span style={{ fontSize: 13, color: MUTED }}>Te betalen</span>
              <span style={{ fontSize: 28, fontWeight: 800, color: NAVY }}>{formatEur(props.amountCents)}</span>
            </div>
          </div>

          <div
            style={{
              padding: "12px 24px",
              background: statusInfo.tone === "ok" ? "#eafaf1" : statusInfo.tone === "error" ? "#fdeded" : statusInfo.tone === "warn" ? "#fff8e6" : LIGHTPINK,
              borderBottom: `1px solid ${LINE}`,
              display: "flex",
              alignItems: "center",
              gap: 8,
            }}
          >
            {!isTerminal && (
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 999,
                  background: CORAL,
                  display: "inline-block",
                  animation: "isp-pulse 1.4s ease-in-out infinite",
                }}
              />
            )}
            <span style={{ fontSize: 13.5, fontWeight: 600, color: NAVY }}>{statusInfo.label}</span>
            {!isTerminal && secondsLeft > 0 && (
              <span style={{ marginLeft: "auto", fontSize: 12.5, color: MUTED }}>
                Verloopt over {minutes}:{String(seconds).padStart(2, "0")}
              </span>
            )}
          </div>

          {!isTerminal && (
            <>
              <div style={{ padding: "24px", display: "flex", flexDirection: "column", alignItems: "center", gap: 14 }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/iselectpay/qr?reference=${encodeURIComponent(props.reference)}`}
                  alt="SEPA-QR-code om te betalen met je bankapp"
                  width={220}
                  height={220}
                  style={{ borderRadius: 12, border: `1px solid ${LINE}` }}
                />
                <div style={{ fontSize: 13, color: MUTED, textAlign: "center" }}>
                  Scan deze QR-code met je bank-app om direct te betalen.
                </div>

                <button
                  onClick={copyAll}
                  style={{
                    width: "100%",
                    padding: "14px 20px",
                    borderRadius: 100,
                    border: "none",
                    background: CORAL,
                    color: "#fff",
                    fontSize: 15,
                    fontWeight: 700,
                    cursor: "pointer",
                    marginTop: 4,
                  }}
                >
                  Betaalgegevens kopiëren
                </button>
                {copyFeedback && <div style={{ fontSize: 13, color: NAVY, textAlign: "center" }}>{copyFeedback}</div>}
                <div style={{ fontSize: 12.5, color: MUTED, textAlign: "center" }}>
                  Kun je niet scannen (bijv. op je telefoon)? Kopieer de gegevens en open zelf je bank-app.
                </div>
              </div>

              <div style={{ padding: "0 24px 24px", display: "flex", flexDirection: "column", gap: 10 }}>
                <PaymentField label="Begunstigde" value={props.beneficiaryName} />
                <PaymentField label="IBAN" value={props.beneficiaryIban} mono />
                <PaymentField label="Betaalkenmerk" value={props.reference} mono highlight />
              </div>
            </>
          )}

          <div style={{ padding: "16px 24px", background: SOFT, fontSize: 12, color: MUTED, lineHeight: 1.5 }}>
            {isTerminal ? (
              poll.status === "paid" ? (
                <>Bedankt! Je betaling is ontvangen en je bestelling wordt verwerkt. Je ontvangt een bevestiging per e-mail.</>
              ) : (
                <>Er is iets met deze betaling waarvoor we je even moeten spreken — neem contact op met de klantenservice onder vermelding van je bestelnummer ({props.orderName}) en betaalkenmerk ({props.reference}).</>
              )
            ) : (
              <>
                Let op: vermeld altijd exact het betaalkenmerk hierboven bij je overschrijving, anders kan je betaling niet automatisch
                worden gekoppeld. Dit is een testomgeving — er wordt geen echt geld verwerkt.
              </>
            )}
          </div>
        </div>
      </div>

      <style>{`
        @keyframes isp-pulse {
          0%, 100% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.4; transform: scale(1.4); }
        }
      `}</style>
    </div>
  );
}

function PaymentField({ label, value, mono, highlight }: { label: string; value: string; mono?: boolean; highlight?: boolean }) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        padding: "10px 14px",
        borderRadius: 10,
        background: highlight ? LIGHTPINK : SOFT,
        border: `1px solid ${highlight ? "#f6cdbe" : LINE}`,
      }}
    >
      <span style={{ fontSize: 12.5, color: MUTED }}>{label}</span>
      <span style={{ fontSize: 13.5, fontWeight: 700, color: NAVY, fontFamily: mono ? "monospace" : "inherit" }}>{value}</span>
    </div>
  );
}
