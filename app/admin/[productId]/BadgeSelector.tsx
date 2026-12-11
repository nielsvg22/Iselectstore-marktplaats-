"use client";

import { useEffect, useState } from "react";

interface Preset {
  id: number;
  label: string;
}

export function BadgeSelector({ productId, presets, password }: { productId: string; presets: Preset[]; password: string }) {
  const [current, setCurrent] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/badges/assign?productId=${encodeURIComponent(productId)}`, {
      headers: { "x-admin-password": password },
    })
      .then((res) => res.json())
      .then((data) => setCurrent(data.badgeText ?? ""))
      .catch(() => setCurrent(""));
  }, [productId, password]);

  async function assign(value: string) {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/badges/assign", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-admin-password": password },
        body: JSON.stringify({ productId, value }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Opslaan is mislukt.");
      setCurrent(value);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  if (current === null) return null;

  return (
    <div style={{ background: "#fff", border: "1px solid #e7e9ec", borderRadius: 12, padding: 16, marginTop: 16 }}>
      <div style={{ fontWeight: 600, marginBottom: 8 }}>Badge</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
        <button
          onClick={() => assign("")}
          disabled={saving}
          style={{
            padding: "3px 10px", borderRadius: 999, fontSize: 13, fontWeight: 500, border: "none",
            cursor: saving ? "default" : "pointer",
            background: current === "" ? "#AEE9D1" : "#E4E5E7",
            color: current === "" ? "#004B32" : "#202223",
          }}
        >
          Geen badge
        </button>
        {presets.map((preset) => (
          <button
            key={preset.id}
            onClick={() => assign(preset.label)}
            disabled={saving}
            style={{
              padding: "3px 10px", borderRadius: 999, fontSize: 13, fontWeight: 500, border: "none",
              cursor: saving ? "default" : "pointer",
              background: current === preset.label ? "#AEE9D1" : "#E4E5E7",
              color: current === preset.label ? "#004B32" : "#202223",
            }}
          >
            {preset.label}
          </button>
        ))}
      </div>
      {error && <div style={{ color: "#dc2626", fontSize: 13 }}>{error}</div>}
      <a href="/admin/badges" style={{ fontSize: 12.5, color: "#6b7280" }}>Badges beheren →</a>
    </div>
  );
}
