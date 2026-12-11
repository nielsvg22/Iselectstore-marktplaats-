"use client";

import { useEffect, useRef, useState } from "react";

// Shopify's Polaris web components (loaded via polaris-1.js in
// app/admin/layout.tsx) — not part of React's JSX.IntrinsicElements, so
// cast the same way app/admin/layout.tsx already casts <ui-nav-menu>.
type AnyProps = Record<string, unknown>;
const SPage = "s-page" as unknown as React.FC<AnyProps>;
const SSection = "s-section" as unknown as React.FC<AnyProps>;
const SStack = "s-stack" as unknown as React.FC<AnyProps>;
const SChip = "s-chip" as unknown as React.FC<AnyProps>;
const SClickableChip = "s-clickable-chip" as unknown as React.FC<AnyProps>;
const SButton = "s-button" as unknown as React.FC<AnyProps>;
const SBanner = "s-banner" as unknown as React.FC<AnyProps>;
const STextField = "s-text-field" as unknown as React.FC<AnyProps & { ref?: React.Ref<HTMLElement> }>;

interface Preset {
  id: number;
  label: string;
}

export function BadgesManager({ initial, password }: { initial: Preset[]; password: string }) {
  const [presets, setPresets] = useState<Preset[]>(initial);
  const [newLabel, setNewLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLElement & { value?: string }>(null);

  // s-text-field dispatches standard DOM "input" events — React's
  // onChange relies on its own synthetic event system, which doesn't
  // reliably attach to an unrecognized custom element, so this reads the
  // value directly via a native listener instead.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    const handler = () => setNewLabel(String((el as unknown as { value: string }).value ?? ""));
    el.addEventListener("input", handler);
    return () => el.removeEventListener("input", handler);
  }, []);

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
      if (inputRef.current) (inputRef.current as unknown as { value: string }).value = "";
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
    <SPage heading="Badges">
      <SSection heading="Nieuwe badge">
        <SStack direction="inline" gap="base">
          <STextField ref={inputRef} label="Badge-tekst" placeholder="bijv. Topdeal" disabled={busy} />
          <SButton variant="primary" onClick={addPreset} disabled={busy || !newLabel.trim()}>
            Toevoegen
          </SButton>
        </SStack>
      </SSection>

      {error && (
        <SSection>
          <SBanner tone="critical">{error}</SBanner>
        </SSection>
      )}

      <SSection heading="Bestaande badges">
        <SStack direction="inline" gap="tight">
          {presets.length === 0 && <span>Nog geen badges aangemaakt.</span>}
          {presets.map((preset) => (
            <SStack key={preset.id} direction="inline" gap="none">
              <SChip>{preset.label}</SChip>
              <SClickableChip onClick={() => removePreset(preset.id)} disabled={busy} accessibilityLabel={`${preset.label} verwijderen`}>
                ×
              </SClickableChip>
            </SStack>
          ))}
        </SStack>
      </SSection>
    </SPage>
  );
}
