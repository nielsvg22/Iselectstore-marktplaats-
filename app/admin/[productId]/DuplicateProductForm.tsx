"use client";

import { useState, type FormEvent } from "react";

export function DuplicateProductForm({ productId, title }: { productId: string; title: string }) {
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<{ adminUrl?: string; error?: string; warnings?: string[] }>({});

  async function duplicate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || result.adminUrl) return;
    const values = new FormData(event.currentTarget);
    setPending(true);
    setResult({});
    try {
      const response = await fetch("/api/shopify/duplicate-product", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-admin-password": String(values.get("adminPassword")) },
        body: JSON.stringify({ productId, title: values.get("title") }),
      });
      const data = await response.json();
      setResult(response.ok ? { adminUrl: data.adminUrl, warnings: data.warnings } : { error: data.error });
    } catch {
      setResult({ error: "De bevestiging kwam niet terug. Kijk eerst bij Producten of het concept al aangemaakt is." });
    } finally {
      setPending(false);
    }
  }

  return (
    <details style={{ margin: "16px 0", padding: 14, border: "1px solid #e7e9ec", borderRadius: 10 }}>
      <summary style={{ cursor: "pointer", fontWeight: 600 }}>Dupliceren als Shopify-concept</summary>
      <form onSubmit={duplicate} style={{ display: "grid", gap: 10, marginTop: 12, maxWidth: 480 }}>
        <label>Titel van de kopie <input name="title" defaultValue={`${title} (Kopie)`} maxLength={255} required style={{ display: "block", width: "100%" }} /></label>
        <label>Admin-wachtwoord <input name="adminPassword" type="password" autoComplete="current-password" required style={{ display: "block", width: "100%" }} /></label>
        <button type="submit" disabled={pending || Boolean(result.adminUrl)}>
          {pending ? "Kopie aanmaken…" : "Maak concept met foto’s"}
        </button>
        {result.error && <p role="alert">{result.error}</p>}
        {result.warnings?.map((warning) => <p role="status" key={warning}>{warning}</p>)}
        {result.adminUrl && <a href={result.adminUrl} target="_top">Open de kopie in Shopify</a>}
      </form>
    </details>
  );
}
