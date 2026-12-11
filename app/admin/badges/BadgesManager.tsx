"use client";

import { useState } from "react";

interface Preset {
  id: number;
  label: string;
}

export function BadgesManager({ initial, password }: { initial: Preset[]; password: string }) {
  const [presets, setPresets] = useState<Preset[]>(initial);
  const [newLabel, setNewLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function addPreset() {
    const label = newLabel.trim();
    if (!label) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/badges", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-admin-password": password },
        body: JSON.stringify({ label }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Opslaan is mislukt.");
      setPresets((p) => [...p.filter((x) => x.label !== data.preset.label), data.preset].sort((a, b) => a.label.localeCompare(b.label)));
      setNewLabel("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function removePreset(id: number) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/badges/${id}`, {
        method: "DELETE",
        headers: { "x-admin-password": password },
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Verwijderen is mislukt.");
      }
      setPresets((p) => p.filter((x) => x.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, marginTop: 20 }}>
      <div style={{ display: "flex", gap: 8 }}>
        <input
          type="text"
          value={newLabel}
          onChange={(e) => setNewLabel(e.target.value)}
          placeholder="Nieuwe badge-tekst, bijv. Topdeal"
          style={{ flex: 1, padding: "10px 12px", borderRadius: 8, border: "1px solid #d1d5db" }}
          onKeyDown={(e) => { if (e.key === "Enter") addPreset(); }}
        />
        <button
          onClick={addPreset}
          disabled={busy || !newLabel.trim()}
          style={{ padding: "10px 16px", borderRadius: 8, border: "none", background: "#f9858b", color: "#1f3049", fontWeight: 700, cursor: busy ? "default" : "pointer" }}
        >
          Toevoegen
        </button>
      </div>

      {error && <div style={{ background: "#fef2f2", color: "#dc2626", padding: 10, borderRadius: 8, fontSize: 13.5 }}>{error}</div>}

      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {presets.length === 0 && <p style={{ color: "#6b7280", fontSize: 14 }}>Nog geen badges aangemaakt.</p>}
        {presets.map((preset) => (
          <span
            key={preset.id}
            style={{
              display: "inline-flex", alignItems: "center", gap: 6,
              background: "#E4E5E7", color: "#202223",
              borderRadius: 999, padding: "3px 6px 3px 12px",
              fontSize: 13, fontWeight: 500, lineHeight: "20px",
            }}
          >
            {preset.label}
            <button
              onClick={() => removePreset(preset.id)}
              disabled={busy}
              aria-label={`${preset.label} verwijderen`}
              title="Verwijderen"
              style={{
                background: "#C9CCCF", border: "none", color: "#202223",
                width: 18, height: 18, borderRadius: "50%", lineHeight: "18px",
                fontSize: 12, cursor: busy ? "default" : "pointer", padding: 0,
              }}
            >
              ×
            </button>
          </span>
        ))}
      </div>
    </div>
  );
}
