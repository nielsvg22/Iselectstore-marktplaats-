import { useEffect, useState } from "preact/hooks";
import { BACKEND_URL, callBackend, getIdToken } from "../../shared/api.js";

const STATUS_BADGE = {
  not_applicable: { tone: "neutral", label: "Niet van toepassing" },
  enabled: { tone: "info", label: "Ingeschakeld" },
  requested: { tone: "info", label: "Aangevraagd" },
  confirmed: { tone: "success", label: "Door PostNL bevestigd" },
  unconfirmed: { tone: "warning", label: "Niet bevestigd" },
  refused: { tone: "critical", label: "Geweigerd" },
  blocked: { tone: "critical", label: "Geblokkeerd" },
};

function StatusBadge({ status }) {
  const info = STATUS_BADGE[status] || STATUS_BADGE.not_applicable;
  return <s-badge tone={info.tone}>{info.label}</s-badge>;
}

const REGISTRATION_BADGE = {
  not_checked: { tone: "neutral", label: "Nog niet gecontroleerd" },
  preview_not_registered: { tone: "info", label: "Niet geregistreerd (verwacht in testmodus)" },
  verified: { tone: "success", label: "Geregistreerd bij PostNL" },
  mismatch: { tone: "critical", label: "Afwijking gevonden" },
  not_found: { tone: "critical", label: "Niet gevonden bij PostNL" },
  check_failed: { tone: "warning", label: "Controle mislukt" },
};

function RegistrationBadge({ status }) {
  const info = REGISTRATION_BADGE[status] || REGISTRATION_BADGE.not_checked;
  return <s-badge tone={info.tone}>{info.label}</s-badge>;
}

const RESULT_STATUS_TEXT = {
  preview: "Testzending aangemaakt (sandbox) — geen echte, betaalde PostNL-zending.",
  confirmed: "Zending aangemeld bij PostNL.",
  blocked: "Niet aangemeld bij PostNL.",
  pending: "Aanmelding is gestart. Controleer bij PostNL voordat je bij twijfel een tweede label maakt.",
  auto_queued: "Automatische aanmelding staat klaar.",
  auto_checking: "Bestelling wordt gecontroleerd voor automatische aanmelding…",
  submission_uncertain: "PostNL heeft de aanmelding nog niet bevestigd. Controleer de zending voordat je een nieuw label maakt.",
  error: "Er ging iets mis bij PostNL.",
};

function money(cents, currency = "EUR") {
  if (cents == null) return "—";
  return new Intl.NumberFormat("nl-NL", { style: "currency", currency }).format(cents / 100);
}

export function PostnlDetails() {
  const orderId = globalThis.shopify?.data?.selected?.[0]?.id;
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("");
  const [showPreview, setShowPreview] = useState(false);
  const [showTechnical, setShowTechnical] = useState(false);

  const [mode, setMode] = useState(null);
  const [modeBusy, setModeBusy] = useState(false);
  const [modeMessage, setModeMessage] = useState("");
  const [confirmingProduction, setConfirmingProduction] = useState(false);

  const [simulatedValue, setSimulatedValue] = useState("");
  const [simulatedPreview, setSimulatedPreview] = useState(null);
  const [sandboxTests, setSandboxTests] = useState([]);
  const [sandboxBusy, setSandboxBusy] = useState(false);
  const [sandboxMessage, setSandboxMessage] = useState("");
  const [openTestId, setOpenTestId] = useState(null);
  const [openTestTechnicalId, setOpenTestTechnicalId] = useState(null);

  async function request(path, method, timeoutMs = 20000) {
    if (!orderId) return { ok: false, error: "Shopify heeft geen bestelling meegegeven. Open deze actie opnieuw vanuit de bestelling." };
    try {
      const token = await getIdToken();
      if (!token) return { ok: false, error: "Shopify kon de sessie niet bevestigen. Probeer opnieuw." };
      return await callBackend(path, { method, token, timeoutMs });
    } catch {
      return { ok: false, error: "De PostNL-status kon niet worden opgehaald. Probeer opnieuw." };
    }
  }

  async function reload() {
    setBusy(true);
    setMessage("");
    const response = await request(`/api/shopify/postnl?id=${encodeURIComponent(orderId)}`, "GET");
    setBusy(false);
    if (response.ok) {
      setData(response.data);
      if (response.data?.testMode) void reloadSandboxTests();
    } else {
      setMessage(response.error);
    }
    void reloadMode();
  }

  async function reloadMode() {
    const response = await request("/api/shopify/postnl/mode", "GET");
    if (response.ok) setMode(response.data);
  }

  async function switchMode(testMode) {
    setModeBusy(true);
    setModeMessage("");
    const token = await getIdToken();
    const response = await callBackend("/api/shopify/postnl/mode", { method: "POST", token, timeoutMs: 15000, body: { testMode } });
    setModeBusy(false);
    setConfirmingProduction(false);
    if (response.ok) {
      setMode(response.data);
      void reload();
    } else {
      setModeMessage(response.error);
    }
  }

  async function submit() {
    setBusy(true);
    setMessage("");
    // Longer than the default 20s: a confirmed submission now retries its
    // own PostNL registration check for up to ~15s server-side (production
    // has a short indexing delay the sandbox doesn't), so the request
    // itself can legitimately take longer than a normal status fetch.
    const response = await request(`/api/shopify/postnl?id=${encodeURIComponent(orderId)}`, "POST", 35000);
    setBusy(false);
    if (response.ok) {
      setData(current => ({ ...current, shipment: response.data?.shipment ?? null }));
    } else {
      setMessage(response.error);
    }
  }

  async function verifyRegistration() {
    setBusy(true);
    setMessage("");
    const response = await request(`/api/shopify/postnl?id=${encodeURIComponent(orderId)}&action=verify`, "POST");
    setBusy(false);
    if (response.ok) {
      setData(current => ({ ...current, shipment: response.data?.shipment ?? null }));
    } else {
      setMessage(response.error);
    }
  }

  async function verifySandboxTest(testId) {
    setSandboxBusy(true);
    setSandboxMessage("");
    try {
      const token = await getIdToken();
      const response = await callBackend(`/api/shopify/postnl/sandbox-test?id=${encodeURIComponent(orderId)}&action=verify`, {
        method: "POST", token, timeoutMs: 20000, body: { testId },
      });
      if (response.ok) {
        setSandboxTests(current => current.map(t => t.id === testId ? response.data.test : t));
      } else {
        setSandboxMessage(response.error);
      }
    } finally {
      setSandboxBusy(false);
    }
  }

  async function reloadSandboxTests() {
    const response = await request(`/api/shopify/postnl/sandbox-test?id=${encodeURIComponent(orderId)}`, "GET");
    if (response.ok) setSandboxTests(response.data?.tests ?? []);
  }

  async function runSandboxTest() {
    const cents = Math.round(Number(simulatedValue) * 100);
    if (!Number.isFinite(cents) || cents <= 0) {
      setSandboxMessage("Vul een geldige gesimuleerde productwaarde in.");
      return;
    }
    setSandboxBusy(true);
    setSandboxMessage("");
    try {
      const token = await getIdToken();
      const response = await callBackend(`/api/shopify/postnl/sandbox-test?id=${encodeURIComponent(orderId)}`, {
        method: "POST", token, timeoutMs: 20000,
        body: { simulatedValueCents: cents, orderName: data?.order?.name },
      });
      if (response.ok) {
        setSandboxTests(current => [response.data.test, ...current]);
        setOpenTestId(response.data.test.id);
      } else {
        setSandboxMessage(response.error);
      }
    } finally {
      setSandboxBusy(false);
    }
  }

  // Recalculates the insured amount for the typed-in simulated value using
  // the exact same backend decideInsurance() the real shipment uses —
  // debounced so it doesn't hit the backend on every keystroke.
  useEffect(() => {
    const cents = Math.round(Number(simulatedValue) * 100);
    if (!orderId || !data?.testMode || !Number.isFinite(cents) || cents <= 0) {
      setSimulatedPreview(null);
      return;
    }
    const timer = setTimeout(async () => {
      const response = await request(`/api/shopify/postnl?id=${encodeURIComponent(orderId)}&simulatedValueCents=${cents}`, "GET");
      if (response.ok) setSimulatedPreview(response.data?.simulatedPreview ?? null);
    }, 400);
    return () => clearTimeout(timer);
  }, [simulatedValue, orderId, data?.testMode]);

  useEffect(() => { void reload(); }, [orderId]);

  // Prefill the sandbox field with the order's own real value once, purely
  // as a convenient starting point — it stays freely editable afterwards,
  // and nothing here ever writes back to the real order.
  useEffect(() => {
    if (data?.testMode && simulatedValue === "" && data.realOrderValueCents) {
      setSimulatedValue((data.realOrderValueCents / 100).toFixed(2));
    }
  }, [data?.testMode, data?.realOrderValueCents]);

  if (busy && !data) {
    return <s-stack direction="block" gap="base"><s-text>PostNL-gegevens ophalen…</s-text></s-stack>;
  }

  const shipment = data?.shipment;
  const order = data?.order;
  const preview = data?.preview;
  const hasResult = shipment && ["preview", "confirmed", "blocked", "error", "submission_uncertain"].includes(shipment.status);
  const currency = order?.currency || "EUR";

  const productValueCents = order?.lineItems?.reduce((sum, item) => sum + Math.round(Number(item.price) * 100) * item.quantity, 0) ?? null;

  return (
    <s-stack direction="block" gap="loose">
      <s-section heading="Modus">
        <s-stack direction="block" gap="tight">
          <s-stack direction="inline" gap="base" alignItems="center">
            <s-text fontWeight="bold">Huidige modus: {mode?.testMode === false ? "PRODUCTIE" : "Sandbox (test)"}</s-text>
          </s-stack>
          <s-paragraph tone="subdued">
            Dit is een instelling voor de hele winkel, niet alleen voor deze bestelling — wijzigen heeft invloed op
            elke volgende PostNL-aanmelding totdat je hem weer terugzet.
          </s-paragraph>
          {mode?.testMode !== false && (
            <s-stack direction="inline" gap="tight">
              <s-button
                variant="secondary"
                disabled={modeBusy || !mode?.productionKeyConfigured || !mode?.productionRightsConfirmed}
                onClick={() => setConfirmingProduction(true)}
              >
                Zet productiemodus aan
              </s-button>
              {!mode?.productionRightsConfirmed && <s-text tone="subdued">Productierechten nog niet vrijgegeven.</s-text>}
            </s-stack>
          )}
          {mode?.testMode === false && (
            <s-stack direction="inline" gap="tight">
              <s-button variant="secondary" disabled={modeBusy} onClick={() => switchMode(true)}>Terug naar sandbox</s-button>
            </s-stack>
          )}
          {confirmingProduction && (
            <s-banner tone="warning" heading="Weet je het zeker?">
              <s-paragraph>
                Je staat op het punt productiemodus te activeren. Een volgende klik op "Aanmelden bij PostNL" maakt
                dan een ECHTE, betaalde PostNL-zending aan — niet meer alleen een sandboxlabel. De ontvangstcode- en
                verzekeringsstatus blijven "Aangevraagd" totdat de Shipping Status API dit onafhankelijk bevestigt.
              </s-paragraph>
              <s-stack direction="inline" gap="tight">
                <s-button disabled={modeBusy} onClick={() => switchMode(false)}>Ja, zet productiemodus aan</s-button>
                <s-button variant="secondary" disabled={modeBusy} onClick={() => setConfirmingProduction(false)}>Annuleren</s-button>
              </s-stack>
            </s-banner>
          )}
          {modeMessage && <s-banner tone="critical" heading="Fout"><s-paragraph>{modeMessage}</s-paragraph></s-banner>}
        </s-stack>
      </s-section>

      {data?.testMode && (
        <s-banner tone="info" heading="Testmodus – er wordt geen echte zending aangemaakt.">
          <s-paragraph>Deze aanvraag gaat naar de PostNL-sandbox met een aparte sandbox-API-sleutel. Er wordt geen echte bestelling verzonden of gefactureerd.</s-paragraph>
        </s-banner>
      )}
      {data && data.testMode === false && (
        <s-banner tone="warning" heading="PRODUCTIE ACTIEF — dit maakt een echte, betaalde PostNL-zending aan.">
          <s-paragraph>Klikken op "Aanmelden bij PostNL" hieronder stuurt een definitieve (confirm=true) aanvraag naar PostNL's productieomgeving.</s-paragraph>
        </s-banner>
      )}
      {message && <s-banner tone="critical" heading="Fout"><s-paragraph>{message}</s-paragraph></s-banner>}

      {!hasResult && order && (
        <>
          <s-section heading={`Bestelling ${order.name}`}>
            <s-stack direction="block" gap="base">
              <s-text>Bestemmingsland: {order.shippingAddress?.country || "—"}</s-text>
              {order.lineItems.map((item, i) => (
                <s-stack key={i} direction="inline" gap="base" alignItems="center">
                  {item.imageUrl && <s-thumbnail src={item.imageUrl} alt={item.title} size="base" />}
                  <s-stack direction="block" gap="none">
                    <s-text fontWeight="bold">{item.title}</s-text>
                    <s-text tone="subdued">{item.quantity} ×</s-text>
                  </s-stack>
                  <s-text>{money(Math.round(Number(item.price) * 100) * item.quantity, currency)}</s-text>
                </s-stack>
              ))}
            </s-stack>
          </s-section>

          <s-section heading="Verzendgegevens">
            <s-stack direction="block" gap="tight">
              <s-text>Naam: {order.shippingAddress?.name || "—"}</s-text>
              <s-text>Adres: {[order.shippingAddress?.address1, order.shippingAddress?.address2].filter(Boolean).join(" ")}</s-text>
              <s-text>{[order.shippingAddress?.zip, order.shippingAddress?.city].filter(Boolean).join(" ")} {order.shippingAddress?.country}</s-text>
              <s-text>E-mail: {order.email || "—"}</s-text>
              <s-text>Telefoon: {order.shippingAddress?.phone || order.phone || "—"}</s-text>
            </s-stack>
          </s-section>

          <s-section heading="Verzekering en ontvangstcode">
            <s-stack direction="block" gap="tight">
              <s-text>Productwaarde: {money(productValueCents, currency)}</s-text>
              <s-text>Automatisch verzekerd bedrag: {preview?.insured ? money(Math.round(Number(preview.insuredValueEur) * 100), currency) : "Niet van toepassing"}</s-text>
              <s-stack direction="inline" gap="tight" alignItems="center">
                <s-text>Verhoogde aansprakelijkheid:</s-text>
                <StatusBadge status={preview?.insured ? "enabled" : "not_applicable"} />
              </s-stack>
              <s-stack direction="inline" gap="tight" alignItems="center">
                <s-text>Ontvangstcode:</s-text>
                <StatusBadge status={preview?.deliveryCodeRequired ? "enabled" : "not_applicable"} />
              </s-stack>
              <s-text>Labelformaat: {data.labelFormat}</s-text>
              {preview?.blocked && <s-banner tone="critical" heading="Kan niet worden aangemeld"><s-paragraph>{preview.blockReason}</s-paragraph></s-banner>}
            </s-stack>
          </s-section>

          <s-paragraph tone="subdued">Controleer de gegevens voordat je de zending aanmeldt.</s-paragraph>
        </>
      )}

      {hasResult && (
        <>
          <s-section heading={`Resultaat — ${shipment.orderName || order?.name || ""}`}>
            <s-stack direction="block" gap="tight">
              <s-text fontWeight="bold">{RESULT_STATUS_TEXT[shipment.status] || shipment.status}</s-text>
              <s-text>Bestemmingsland: {order?.shippingAddress?.country || "—"}</s-text>
              <s-text>Productwaarde: {money(shipment.productValueCents, currency)}</s-text>
              <s-text>Aangevraagd verzekerd bedrag: {money(shipment.insuredValueCents, currency)}</s-text>
              <s-stack direction="inline" gap="tight" alignItems="center">
                <s-text>Verhoogde aansprakelijkheid:</s-text>
                <StatusBadge status={shipment.insuranceStatus} />
              </s-stack>
              <s-stack direction="inline" gap="tight" alignItems="center">
                <s-text>Ontvangstcode:</s-text>
                <StatusBadge status={shipment.deliveryCodeStatus} />
              </s-stack>
              {shipment.barcode && <s-text>PostNL-barcode: {shipment.barcode}</s-text>}
              <s-text>API-responsestatus: HTTP {shipment.httpStatus ?? "—"}</s-text>
              <s-text>Labelformaat: {data.labelFormat}</s-text>
              {shipment.blockReason && <s-banner tone="critical" heading="Geblokkeerd"><s-paragraph>{shipment.blockReason}</s-paragraph></s-banner>}
              {shipment.errorMessage && <s-banner tone="critical" heading="Foutmelding"><s-paragraph>{shipment.errorMessage}</s-paragraph></s-banner>}
            </s-stack>
          </s-section>

          <s-section heading="Onafhankelijke verificatie (PostNL Shipping Status API)">
            <s-stack direction="block" gap="tight">
              <s-stack direction="inline" gap="tight" alignItems="center">
                <s-text>1. Aangevraagd bij PostNL:</s-text>
                <s-badge tone="info">Ja</s-badge>
              </s-stack>
              <s-stack direction="inline" gap="tight" alignItems="center">
                <s-text>2. Geregistreerd bij PostNL (onafhankelijk gecontroleerd):</s-text>
                <RegistrationBadge status={shipment.registrationStatus} />
              </s-stack>
              {shipment.verificationBlocked && (() => {
                // PostNL's PRODUCTION system has a short indexing delay after
                // a confirmed submission — "not found" within the first few
                // minutes is normal and temporary, not a real problem, so it
                // gets a calmer banner instead of a red alarm. A genuine
                // mismatch (wrong amount/option actually registered) always
                // stays critical, regardless of timing.
                const ageMs = shipment.createdAt ? Date.now() - new Date(shipment.createdAt).getTime() : Infinity;
                const likelyJustPropagation = shipment.registrationStatus === "not_found" && ageMs < 5 * 60 * 1000;
                return (
                  <s-banner tone={likelyJustPropagation ? "info" : "critical"} heading={likelyJustPropagation ? "Nog niet gevonden bij PostNL" : "Label geblokkeerd voor verzending"}>
                    {likelyJustPropagation ? (
                      <s-paragraph>
                        PostNL registreert een zojuist bevestigde zending niet altijd meteen — dit duurt soms een paar
                        minuten. Klik over een moment op "Status controleren" om het opnieuw te checken. Het
                        verzendlabel blijft tot die bevestiging voor de zekerheid nog even vastgehouden.
                      </s-paragraph>
                    ) : (
                      <s-paragraph>
                        PostNL's eigen Shipping Status API bevestigt het verzekerde bedrag en/of de ontvangstcode-optie
                        niet (of niet correct) voor deze zending. Het verzendlabel wordt daarom niet vrijgegeven totdat
                        dit is opgelost.
                      </s-paragraph>
                    )}
                    {(shipment.registrationDetails?.mismatches ?? []).map((m, i) => <s-paragraph key={i}>{m}</s-paragraph>)}
                    {shipment.registrationDetails?.error && <s-paragraph>{shipment.registrationDetails.error}</s-paragraph>}
                  </s-banner>
                );
              })()}
              {shipment.registrationCheckedAt && (
                <s-paragraph tone="subdued">Laatst gecontroleerd: {new Date(shipment.registrationCheckedAt).toLocaleString("nl-NL")}</s-paragraph>
              )}
              <s-button variant="secondary" disabled={busy || !shipment.barcode} onClick={verifyRegistration}>Status controleren</s-button>
            </s-stack>
          </s-section>

          {shipment.preview_path && showPreview && (
            <s-section heading="Verzendlabel (voorbeeld)">
              <s-image src={BACKEND_URL + shipment.preview_path} alt="PostNL-verzendlabel" aspectRatio="420 / 298" border="base" borderRadius="base" />
              {shipment.status === "preview" && <s-paragraph tone="subdued">Testlabel — sandbox, niet gebruiken voor een echte zending.</s-paragraph>}
            </s-section>
          )}

          {showTechnical && (
            <s-section heading="Technische verificatie">
              <s-stack direction="block" gap="tight">
                <s-text>API-versie: {shipment.apiVersion || "—"}</s-text>
                <s-text>Endpoint: {shipment.endpointUsed || "—"}</s-text>
                <s-text>
                  Ontvangstcodeparameter: {order?.shippingAddress?.countryCode === "BE"
                    ? "Niet van toepassing — PostNL biedt geen ontvangstcode voor België"
                    : "Characteristic 004 / Option 020 (bron: postnl/postnl-magento2, isCodeAtDoor())"}
                </s-text>
                <s-text>PostNL-waarschuwingen: {JSON.stringify(shipment.warnings ?? [])}</s-text>
                <s-text>PostNL-validatiefouten: {JSON.stringify(shipment.postnlErrors ?? [])}</s-text>
                <s-divider />
                <s-text fontWeight="bold">Verificatie via Shipping Status API</s-text>
                <s-text>{JSON.stringify(shipment.registrationDetails ?? {}, null, 2)}</s-text>
                <s-divider />
                <s-text fontWeight="bold">Geschoonde API-request</s-text>
                <s-text>{JSON.stringify(shipment.sanitizedRequest ?? {}, null, 2)}</s-text>
                <s-text fontWeight="bold">Geschoonde API-response</s-text>
                <s-text>{JSON.stringify(shipment.sanitizedResponse ?? {}, null, 2)}</s-text>
                <s-paragraph tone="subdued">E-mailadres, telefoonnummer en straatgegevens van de ontvanger zijn verwijderd. Deze gegevens kun je delen met de technische servicedesk van PostNL om te laten bevestigen dat ontvangstcode en verzekering correct zijn aangemeld.</s-paragraph>
              </s-stack>
            </s-section>
          )}
        </>
      )}

      {data?.testMode && (
        <s-section heading="Sandboxtest met gesimuleerde productwaarde">
          <s-stack direction="block" gap="base">
            <s-paragraph tone="subdued">
              Alleen zichtbaar in testmodus. Hiermee test je de verzekerings- en ontvangstcodelogica met een zelf
              gekozen productwaarde, zonder de echte bestelling te wijzigen — handig voor testbestellingen met een
              waarde van €0,00. Er wordt een fictieve ontvanger gebruikt en de aanvraag gaat uitsluitend naar de
              PostNL-sandbox.
            </s-paragraph>
            <s-stack direction="inline" gap="base" alignItems="center">
              <s-text>Werkelijke bestelwaarde: {money(data.realOrderValueCents, currency)}</s-text>
            </s-stack>
            <s-number-field
              label="Productwaarde voor sandboxtest (€)"
              value={simulatedValue}
              onInput={(event) => setSimulatedValue(event.currentTarget.value)}
            />
            {simulatedPreview && (
              <s-stack direction="block" gap="tight">
                <s-text>Automatisch verzekerd bedrag bij deze waarde: {simulatedPreview.insured ? money(Math.round(Number(simulatedPreview.insuredValueEur) * 100), currency) : "Niet van toepassing"}</s-text>
                <s-stack direction="inline" gap="tight" alignItems="center">
                  <s-text>Verhoogde aansprakelijkheid:</s-text>
                  <StatusBadge status={simulatedPreview.insured ? "enabled" : "not_applicable"} />
                </s-stack>
                <s-stack direction="inline" gap="tight" alignItems="center">
                  <s-text>Ontvangstcode:</s-text>
                  <StatusBadge status={simulatedPreview.deliveryCodeRequired ? "enabled" : "not_applicable"} />
                </s-stack>
                {simulatedPreview.blocked && <s-banner tone="critical" heading="Niet mogelijk"><s-paragraph>{simulatedPreview.blockReason}</s-paragraph></s-banner>}
              </s-stack>
            )}
            <s-stack direction="inline" gap="base">
              <s-button disabled={sandboxBusy || !simulatedPreview || simulatedPreview.blocked} onClick={runSandboxTest}>
                {sandboxBusy ? "Bezig…" : "Sandboxtest uitvoeren"}
              </s-button>
            </s-stack>
            {sandboxMessage && <s-banner tone="critical" heading="Fout"><s-paragraph>{sandboxMessage}</s-paragraph></s-banner>}

            {sandboxTests.length > 0 && (
              <s-stack direction="block" gap="base">
                <s-text fontWeight="bold">Eerdere sandboxtests op deze bestelling</s-text>
                {sandboxTests.map((test) => (
                  <s-box key={test.id} padding="base" border="base" borderRadius="base">
                    <s-stack direction="block" gap="tight">
                      <s-stack direction="inline" gap="base" alignItems="center">
                        <s-text fontWeight="bold">Gesimuleerde waarde: {money(test.simulatedValueCents, currency)}</s-text>
                        <StatusBadge status={test.status === "preview" ? "requested" : test.status === "blocked" ? "blocked" : "refused"} />
                      </s-stack>
                      <s-text>Verzekerd bedrag: {money(test.insuredValueCents, currency)}</s-text>
                      <s-stack direction="inline" gap="tight" alignItems="center">
                        <s-text>Verhoogde aansprakelijkheid:</s-text>
                        <StatusBadge status={test.insuranceStatus} />
                      </s-stack>
                      <s-stack direction="inline" gap="tight" alignItems="center">
                        <s-text>Ontvangstcode:</s-text>
                        <StatusBadge status={test.deliveryCodeStatus} />
                      </s-stack>
                      {test.barcode && <s-text>Barcode: {test.barcode}</s-text>}
                      <s-text>API-responsestatus: HTTP {test.httpStatus ?? "—"}</s-text>
                      {test.blockReason && <s-paragraph tone="subdued">{test.blockReason}</s-paragraph>}
                      {test.errorMessage && <s-paragraph tone="subdued">{test.errorMessage}</s-paragraph>}
                      <s-stack direction="inline" gap="tight" alignItems="center">
                        <s-text>Geregistreerd bij PostNL:</s-text>
                        <RegistrationBadge status={test.registrationStatus} />
                      </s-stack>
                      {test.verificationBlocked && (
                        <s-banner tone="critical" heading="Label geblokkeerd">
                          {(test.registrationDetails?.mismatches ?? []).map((m, i) => <s-paragraph key={i}>{m}</s-paragraph>)}
                        </s-banner>
                      )}
                      <s-stack direction="inline" gap="tight">
                        {test.label_path && (
                          <>
                            <s-button onClick={() => setOpenTestId(current => current === test.id ? null : test.id)}>
                              {openTestId === test.id ? "Label verbergen" : "Verzendlabel bekijken"}
                            </s-button>
                            <s-button href={BACKEND_URL + test.label_path} target="_blank">Downloaden als PDF</s-button>
                            <s-button href={BACKEND_URL + test.label_path} target="_blank">Printen</s-button>
                          </>
                        )}
                        <s-button variant="secondary" disabled={sandboxBusy || !test.barcode} onClick={() => verifySandboxTest(test.id)}>Status controleren</s-button>
                        <s-button variant="secondary" onClick={() => setOpenTestTechnicalId(current => current === test.id ? null : test.id)}>
                          {openTestTechnicalId === test.id ? "Technische details verbergen" : "Technische testdetails bekijken"}
                        </s-button>
                      </s-stack>
                      {test.preview_path && openTestId === test.id && (
                        <s-image src={BACKEND_URL + test.preview_path} alt="PostNL-testlabel" aspectRatio="420 / 298" border="base" borderRadius="base" />
                      )}
                      {openTestTechnicalId === test.id && (
                        <s-stack direction="block" gap="tight">
                          <s-divider />
                          <s-text>API-versie: {test.apiVersion || "—"}</s-text>
                          <s-text>Endpoint: {test.endpointUsed || "—"}</s-text>
                          <s-text>Ontvangstcodeparameter: Characteristic 004 / Option 020</s-text>
                          <s-text>PostNL-waarschuwingen: {JSON.stringify(test.warnings ?? [])}</s-text>
                          <s-text>PostNL-validatiefouten: {JSON.stringify(test.postnlErrors ?? [])}</s-text>
                          <s-text fontWeight="bold">Verificatie via Shipping Status API</s-text>
                          <s-text>{JSON.stringify(test.registrationDetails ?? {}, null, 2)}</s-text>
                          <s-text fontWeight="bold">Geschoonde API-request</s-text>
                          <s-text>{JSON.stringify(test.sanitizedRequest ?? {}, null, 2)}</s-text>
                          <s-text fontWeight="bold">Geschoonde API-response</s-text>
                          <s-text>{JSON.stringify(test.sanitizedResponse ?? {}, null, 2)}</s-text>
                        </s-stack>
                      )}
                    </s-stack>
                  </s-box>
                ))}
              </s-stack>
            )}
          </s-stack>
        </s-section>
      )}

      {["pending", "auto_queued", "auto_checking"].includes(shipment?.status) &&
        <s-paragraph>{RESULT_STATUS_TEXT[shipment.status]}</s-paragraph>}
      <s-stack direction="inline" gap="base">
        {!hasResult && (
          <s-button variant="primary" disabled={busy || !order || preview?.blocked || ["pending", "auto_queued", "auto_checking"].includes(shipment?.status)} onClick={submit}>
            {data?.testMode === false ? "Aanmelden bij PostNL (PRODUCTIE — echte zending)" : "Aanmelden bij PostNL"}
          </s-button>
        )}
        {hasResult && shipment.label_path && (
          <>
            <s-button onClick={() => setShowPreview(v => !v)}>{showPreview ? "Label verbergen" : "Verzendlabel bekijken"}</s-button>
            <s-button href={BACKEND_URL + shipment.label_path} target="_blank">Downloaden als PDF</s-button>
            <s-button href={BACKEND_URL + shipment.label_path} target="_blank">Printen</s-button>
          </>
        )}
        {hasResult && <s-button variant="secondary" onClick={() => setShowTechnical(v => !v)}>{showTechnical ? "Technische details verbergen" : "Technische testdetails bekijken"}</s-button>}
        {["blocked", "error"].includes(shipment?.status) && <s-button onClick={submit} disabled={busy}>Opnieuw proberen</s-button>}
        <s-button variant="secondary" disabled={busy} onClick={reload}>Vernieuwen</s-button>
      </s-stack>
    </s-stack>
  );
}
