"use client";

import { useEffect, useState } from "react";

// Shopify's Polaris web components (loaded via polaris-1.js in
// app/admin/layout.tsx) — cast the same way app/admin/layout.tsx already
// casts <ui-nav-menu>, since they aren't part of React's JSX.IntrinsicElements.
type AnyProps = Record<string, unknown>;
const SSection = "s-section" as unknown as React.FC<AnyProps>;
const SStack = "s-stack" as unknown as React.FC<AnyProps>;
const SChip = "s-chip" as unknown as React.FC<AnyProps>;
const SClickableChip = "s-clickable-chip" as unknown as React.FC<AnyProps>;
const SBanner = "s-banner" as unknown as React.FC<AnyProps>;
const SLink = "s-link" as unknown as React.FC<AnyProps>;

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
    <SSection heading="Badge">
      <SStack direction="inline" gap="tight">
        {current === "" ? (
          <SChip>Geen badge</SChip>
        ) : (
          <SClickableChip onClick={() => assign("")} disabled={saving}>
            Geen badge
          </SClickableChip>
        )}
        {presets.map((preset) =>
          current === preset.label ? (
            <SChip key={preset.id}>{preset.label}</SChip>
          ) : (
            <SClickableChip key={preset.id} onClick={() => assign(preset.label)} disabled={saving}>
              {preset.label}
            </SClickableChip>
          )
        )}
      </SStack>
      {error && <SBanner tone="critical">{error}</SBanner>}
      <SLink href="/admin/badges">Badges beheren →</SLink>
    </SSection>
  );
}
