"use client";

import { useState } from "react";

interface Settings {
  customerNumber: string | null;
  customerCode: string | null;
  locationCode: string | null;
  customerEmail: string | null;
  senderName: string | null;
  senderCompany: string | null;
  senderStreet: string | null;
  senderHousenr: string | null;
  senderHousenrExt: string | null;
  senderZipcode: string | null;
  senderCity: string | null;
  senderCountry: string;
  returnStreet: string | null;
  returnHousenr: string | null;
  returnZipcode: string | null;
  returnCity: string | null;
  returnCountry: string;
  labelFormat: string;
  labelDescriptionTemplate: string;
  insuranceEnabled: boolean;
  insuranceStepCents: number;
  insuranceMaxCents: number;
  deliveryCodeEnabled: boolean;
  deliveryCodeMinValueCents: number;
  productCodeInsured: string;
  productOptionCharacteristic: string;
  productOptionOption: string;
  productCodeBelgium: string | null;
  fulfillmentMode: string;
  notifyCustomer: boolean;
  testMode: boolean;
}

interface KeyStatus {
  sandboxKeyConfigured: boolean;
  productionKeyConfigured: boolean;
  productionRightsConfirmed: boolean;
}

function euros(cents: number) {
  return (cents / 100).toFixed(2);
}

export function PostnlSettingsForm({ initial, keyStatus }: { initial: Settings; keyStatus: KeyStatus }) {
  const [settings, setSettings] = useState<Settings>(initial);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const res = await fetch("/api/postnl/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      const data = await res.json();
      if (res.ok) {
        setSettings(data.settings);
        setSaved(true);
      } else {
        setError(data.error || "Opslaan is mislukt.");
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <div style={cardStyle()}>
        <h3 style={{ marginTop: 0 }}>API-sleutels &amp; modus</h3>
        <p style={{ fontSize: 13, color: "#6b7280" }}>
          De API-sleutels zelf worden hier nooit getoond of bewerkt — alleen hun status. Ze staan als{" "}
          <code>POSTNL_SANDBOX_API_KEY</code> en <code>POSTNL_API_KEY</code> server-side in Coolify.
        </p>
        <div style={rowStyle()}>
          <span>Sandbox-sleutel</span>
          <StatusPill ok={keyStatus.sandboxKeyConfigured} okText="ingesteld" notOkText="niet ingesteld" />
        </div>
        <div style={rowStyle()}>
          <span>Productie-sleutel</span>
          <StatusPill ok={keyStatus.productionKeyConfigured} okText="ingesteld" notOkText="niet ingesteld" />
        </div>
        <div style={rowStyle()}>
          <span>Productierechten (ontvangstcode + verzekering) bevestigd</span>
          <StatusPill ok={keyStatus.productionRightsConfirmed} okText="bevestigd" notOkText="nog niet bevestigd — productieaanmeldingen geblokkeerd" />
        </div>

        <label style={radioRow()}>
          <input type="checkbox" checked={settings.testMode} onChange={(e) => setSettings((s) => ({ ...s, testMode: e.target.checked }))} />
          Testmodus (sandbox) — uitzetten activeert productie-aanmeldingen zodra de rechten hierboven bevestigd zijn
        </label>
      </div>

      <div style={cardStyle()}>
        <h3 style={{ marginTop: 0 }}>PostNL-account</h3>
        <label style={labelStyle()}>Klantnummer</label>
        <input type="text" value={settings.customerNumber ?? ""} onChange={(e) => setSettings((s) => ({ ...s, customerNumber: e.target.value }))} style={inputStyle()} />
        <label style={labelStyle()}>Klantcode</label>
        <input type="text" value={settings.customerCode ?? ""} onChange={(e) => setSettings((s) => ({ ...s, customerCode: e.target.value }))} style={inputStyle()} />
        <label style={labelStyle()}>Locatiecode (BLS)</label>
        <input type="text" value={settings.locationCode ?? ""} onChange={(e) => setSettings((s) => ({ ...s, locationCode: e.target.value }))} style={inputStyle()} />
        <label style={labelStyle()}>E-mailadres (voor het verzendbewijs bij de PostNL-balie)</label>
        <input type="email" value={settings.customerEmail ?? ""} onChange={(e) => setSettings((s) => ({ ...s, customerEmail: e.target.value }))} style={inputStyle()} />
        <p style={{ fontSize: 13, color: "#6b7280", marginTop: 4 }}>
          Wordt meegestuurd als PostNL&apos;s <code>Customer.Email</code>-veld, zodat de balie dit niet meer handmatig vraagt — zoals voorheen bij zendingen via je eigen PostNL-account.
        </p>
      </div>

      <div style={cardStyle()}>
        <h3 style={{ marginTop: 0 }}>Afzendergegevens</h3>
        <label style={labelStyle()}>Naam (afzendernaam op het label)</label>
        <input type="text" value={settings.senderName ?? ""} onChange={(e) => setSettings((s) => ({ ...s, senderName: e.target.value }))} style={inputStyle()} />
        <label style={labelStyle()}>Bedrijfsnaam</label>
        <input type="text" value={settings.senderCompany ?? ""} onChange={(e) => setSettings((s) => ({ ...s, senderCompany: e.target.value }))} style={inputStyle()} />
        <div style={{ display: "flex", gap: 12 }}>
          <div style={{ flex: 2 }}>
            <label style={labelStyle()}>Straat</label>
            <input type="text" value={settings.senderStreet ?? ""} onChange={(e) => setSettings((s) => ({ ...s, senderStreet: e.target.value }))} style={inputStyle()} />
          </div>
          <div style={{ flex: 1 }}>
            <label style={labelStyle()}>Huisnummer</label>
            <input type="text" value={settings.senderHousenr ?? ""} onChange={(e) => setSettings((s) => ({ ...s, senderHousenr: e.target.value }))} style={inputStyle()} />
          </div>
          <div style={{ flex: 1 }}>
            <label style={labelStyle()}>Toevoeging</label>
            <input type="text" value={settings.senderHousenrExt ?? ""} onChange={(e) => setSettings((s) => ({ ...s, senderHousenrExt: e.target.value }))} style={inputStyle()} />
          </div>
        </div>
        <div style={{ display: "flex", gap: 12 }}>
          <div style={{ flex: 1 }}>
            <label style={labelStyle()}>Postcode</label>
            <input type="text" value={settings.senderZipcode ?? ""} onChange={(e) => setSettings((s) => ({ ...s, senderZipcode: e.target.value }))} style={inputStyle()} />
          </div>
          <div style={{ flex: 2 }}>
            <label style={labelStyle()}>Plaats</label>
            <input type="text" value={settings.senderCity ?? ""} onChange={(e) => setSettings((s) => ({ ...s, senderCity: e.target.value }))} style={inputStyle()} />
          </div>
          <div style={{ flex: 1 }}>
            <label style={labelStyle()}>Land</label>
            <input type="text" value={settings.senderCountry} onChange={(e) => setSettings((s) => ({ ...s, senderCountry: e.target.value }))} style={inputStyle()} />
          </div>
        </div>
      </div>

      <div style={cardStyle()}>
        <h3 style={{ marginTop: 0 }}>Retouradres</h3>
        <div style={{ display: "flex", gap: 12 }}>
          <div style={{ flex: 2 }}>
            <label style={labelStyle()}>Straat</label>
            <input type="text" value={settings.returnStreet ?? ""} onChange={(e) => setSettings((s) => ({ ...s, returnStreet: e.target.value }))} style={inputStyle()} />
          </div>
          <div style={{ flex: 1 }}>
            <label style={labelStyle()}>Huisnummer</label>
            <input type="text" value={settings.returnHousenr ?? ""} onChange={(e) => setSettings((s) => ({ ...s, returnHousenr: e.target.value }))} style={inputStyle()} />
          </div>
        </div>
        <div style={{ display: "flex", gap: 12 }}>
          <div style={{ flex: 1 }}>
            <label style={labelStyle()}>Postcode</label>
            <input type="text" value={settings.returnZipcode ?? ""} onChange={(e) => setSettings((s) => ({ ...s, returnZipcode: e.target.value }))} style={inputStyle()} />
          </div>
          <div style={{ flex: 2 }}>
            <label style={labelStyle()}>Plaats</label>
            <input type="text" value={settings.returnCity ?? ""} onChange={(e) => setSettings((s) => ({ ...s, returnCity: e.target.value }))} style={inputStyle()} />
          </div>
          <div style={{ flex: 1 }}>
            <label style={labelStyle()}>Land</label>
            <input type="text" value={settings.returnCountry} onChange={(e) => setSettings((s) => ({ ...s, returnCountry: e.target.value }))} style={inputStyle()} />
          </div>
        </div>
      </div>

      <div style={cardStyle()}>
        <h3 style={{ marginTop: 0 }}>Label</h3>
        <label style={labelStyle()}>Labelformaat</label>
        <select value={settings.labelFormat} onChange={(e) => setSettings((s) => ({ ...s, labelFormat: e.target.value }))} style={inputStyle()}>
          <option value="A6">A6</option>
          <option value="A5">A5</option>
          <option value="A4">A4</option>
        </select>
        <label style={labelStyle()}>Labelomschrijving (gebruik {"{order_number}"} als plaatshouder)</label>
        <input type="text" value={settings.labelDescriptionTemplate} onChange={(e) => setSettings((s) => ({ ...s, labelDescriptionTemplate: e.target.value }))} style={inputStyle()} />
        <label style={labelStyle()}>Fulfilmentmodus</label>
        <input
          type="text"
          value={
            settings.fulfillmentMode === "manual"
              ? "Handmatig (kan hier niet gewijzigd worden)"
              : settings.fulfillmentMode === "automatic"
                ? "Automatisch — na verificatie direct op Afgehandeld (kan hier niet gewijzigd worden)"
                : settings.fulfillmentMode
          }
          disabled
          style={{ ...inputStyle(), background: "#f3f4f6", color: "#6b7280" }}
        />
      </div>

      <div style={cardStyle()}>
        <h3 style={{ marginTop: 0 }}>Verzekering en ontvangstcode</h3>
        <label style={radioRow()}>
          <input type="checkbox" checked={settings.insuranceEnabled} onChange={(e) => setSettings((s) => ({ ...s, insuranceEnabled: e.target.checked }))} />
          Automatische verhoogde aansprakelijkheid inschakelen
        </label>
        <label style={labelStyle()}>Staffelstap (€)</label>
        <input type="number" min={1} step={1} value={euros(settings.insuranceStepCents)} onChange={(e) => setSettings((s) => ({ ...s, insuranceStepCents: Math.round(Number(e.target.value) * 100) }))} style={inputStyle()} />
        <label style={labelStyle()}>Maximaal verzekerbaar bedrag (€)</label>
        <input type="number" min={1} step={1} value={euros(settings.insuranceMaxCents)} onChange={(e) => setSettings((s) => ({ ...s, insuranceMaxCents: Math.round(Number(e.target.value) * 100) }))} style={inputStyle()} />

        <label style={radioRow()}>
          <input
            type="checkbox"
            checked={settings.deliveryCodeEnabled}
            disabled={settings.deliveryCodeMinValueCents <= 0}
            onChange={(e) => setSettings((s) => ({ ...s, deliveryCodeEnabled: e.target.checked }))}
          />
          Ontvangstcode verplicht stellen vanaf onderstaande drempel
          {settings.deliveryCodeMinValueCents <= 0 && " (verplicht voor elke zending — kan niet uitgeschakeld worden)"}
        </label>
        <label style={labelStyle()}>Drempelwaarde voor verplichte ontvangstcode (€, 0 = altijd verplicht)</label>
        <input type="number" min={0} step={1} value={euros(settings.deliveryCodeMinValueCents)} onChange={(e) => setSettings((s) => ({ ...s, deliveryCodeMinValueCents: Math.round(Number(e.target.value) * 100) }))} style={inputStyle()} />

        <div style={{ background: "#fef3cd", border: "1px solid #f5d87a", borderRadius: 8, padding: 12, marginTop: 12, fontSize: 13 }}>
          <strong>Nog niet bevestigd door PostNL:</strong> de combinatie hieronder (Characteristic/Option) is overgenomen
          uit PostNL&apos;s eigen officiële Magento-plugin (<code>postnl/postnl-magento2</code>, <code>isCodeAtDoor()</code>),
          maar een geslaagde sandboxaanvraag bevestigt niet dat de ontvangstcode daadwerkelijk wordt toegepast — alleen
          PostNL zelf kan dat bevestigen. Wijzig dit alleen na bevestiging door PostNL.
        </div>
        <label style={labelStyle()}>Productcode (verzekerd)</label>
        <input type="text" value={settings.productCodeInsured} onChange={(e) => setSettings((s) => ({ ...s, productCodeInsured: e.target.value }))} style={inputStyle()} />
        <div style={{ display: "flex", gap: 12 }}>
          <div style={{ flex: 1 }}>
            <label style={labelStyle()}>ProductOption — Characteristic</label>
            <input type="text" value={settings.productOptionCharacteristic} onChange={(e) => setSettings((s) => ({ ...s, productOptionCharacteristic: e.target.value }))} style={inputStyle()} />
          </div>
          <div style={{ flex: 1 }}>
            <label style={labelStyle()}>ProductOption — Option</label>
            <input type="text" value={settings.productOptionOption} onChange={(e) => setSettings((s) => ({ ...s, productOptionOption: e.target.value }))} style={inputStyle()} />
          </div>
        </div>

        <label style={radioRow()}>
          <input type="checkbox" checked={settings.notifyCustomer} onChange={(e) => setSettings((s) => ({ ...s, notifyCustomer: e.target.checked }))} />
          Klant via Shopify laten notificeren bij fulfilment (uit = geen dubbele notificatie naast PostNL&apos;s eigen ontvangstcode-bericht)
        </label>
      </div>

      <div style={cardStyle()}>
        <h3 style={{ marginTop: 0 }}>België</h3>
        <div style={{ background: "#eef6ff", border: "1px solid #bcdcff", borderRadius: 8, padding: 12, marginBottom: 12, fontSize: 13 }}>
          Productcode <strong>4946</strong> (&quot;standaard&quot;) is bevestigd tegen PostNL&apos;s eigen sandbox-API: geaccepteerd
          zonder validatiefout voor een Belgisch afleveradres, inclusief verzekering (Amounts/AmountType 02). De
          oude, generieke EU-code (4944) wordt door PostNL expliciet geweigerd voor België. Verzekerde Belgische
          bestellingen worden daarom net als in Nederland automatisch verzekerd verzonden. Sinds PostNL de
          ontvangstcode-service heeft uitgebreid naar NL → BE (bevestigd via PostNL&apos;s eigen changelog en een
          hernieuwde sandboxtest) geldt voor de ontvangstcode dezelfde drempelwaarde-instelling als hierboven voor
          Nederland. Zolang het productcode-veld hieronder leeg is, wordt elke Belgische bestelling geblokkeerd in
          plaats van een gok te wagen.
        </div>
        <label style={labelStyle()}>PostNL-productcode voor Nederland → België</label>
        <input
          type="text"
          placeholder="Nog niet ingesteld — Belgische bestellingen worden geblokkeerd"
          value={settings.productCodeBelgium ?? ""}
          onChange={(e) => setSettings((s) => ({ ...s, productCodeBelgium: e.target.value || null }))}
          style={inputStyle()}
        />
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <button onClick={save} disabled={saving} style={btnStyle(true)}>
          {saving ? "Opslaan…" : "Instellingen opslaan"}
        </button>
        {saved && <span style={{ color: "#16a34a", fontSize: 14 }}>✅ Opgeslagen</span>}
        {error && <span style={{ color: "#dc2626", fontSize: 14 }}>❌ {error}</span>}
      </div>
    </div>
  );
}

function StatusPill({ ok, okText, notOkText }: { ok: boolean; okText: string; notOkText: string }) {
  return (
    <span style={{ fontSize: 12, fontWeight: 600, padding: "2px 10px", borderRadius: 999, background: ok ? "#dcfce7" : "#fee2e2", color: ok ? "#15803d" : "#b91c1c" }}>
      {ok ? okText : notOkText}
    </span>
  );
}

function rowStyle(): React.CSSProperties {
  return { display: "flex", justifyContent: "space-between", alignItems: "center", padding: "6px 0", fontSize: 14 };
}
function labelStyle(): React.CSSProperties {
  return { display: "block", fontSize: 13, color: "#6b7280", marginTop: 10, marginBottom: 4 };
}
function radioRow(): React.CSSProperties {
  return { display: "flex", alignItems: "center", gap: 8, marginBottom: 6, marginTop: 10, fontSize: 14 };
}
function inputStyle(): React.CSSProperties {
  return { width: "100%", padding: "8px 10px", borderRadius: 8, border: "1px solid #d1d5db", fontSize: 14 };
}
function btnStyle(primary = false): React.CSSProperties {
  return {
    padding: "10px 16px",
    borderRadius: 8,
    border: primary ? "none" : "1px solid #d1d5db",
    background: primary ? "#1f3049" : "#fff",
    color: primary ? "#fff" : "#1f3049",
    fontWeight: 600,
    cursor: "pointer",
  };
}
function cardStyle(): React.CSSProperties {
  return { background: "#fff", border: "1px solid #e7e9ec", borderRadius: 12, padding: 16 };
}
