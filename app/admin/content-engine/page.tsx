"use client";

import { Fragment, useState } from "react";

interface PlanRow {
  id: number;
  plan_date: string;
  title: string;
  status: string;
  draft_id: number | null;
  seo_title: string | null;
  draft_created_at: string | null;
  shopify_article_id: string | null;
  shopify_blog_id: string | null;
  published_at: string | null;
}

const STATUS_LABEL: Record<string, string> = {
  planned: "Nog te plaatsen",
  review: "Concept klaar",
  published: "Live",
};

const STATUS_COLOR: Record<string, string> = {
  planned: "#9ca3af",
  review: "#d97706",
  published: "#16a34a",
};

function monthLabel(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString("nl-NL", { month: "long", year: "numeric" });
}

function dayLabel(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString("nl-NL", { weekday: "short", day: "numeric", month: "short" });
}

export default function ContentEngineCalendarPage() {
  const [password, setPassword] = useState("");
  const [rows, setRows] = useState<PlanRow[] | null>(null);
  const [shopDomain, setShopDomain] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function load() {
    setError("");
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/content-engine/plan?password=${encodeURIComponent(password)}&limit=400`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Fout bij laden.");
        return;
      }
      setRows(data.plan);
      setShopDomain(data.shopDomain);
    } finally {
      setLoading(false);
    }
  }

  let currentMonth = "";

  return (
    <main style={{ maxWidth: 900, margin: "0 auto", padding: "32px 20px" }}>
      <h1 style={{ fontSize: 22, marginBottom: 4 }}>Content-kalender (GEO Kennisbank)</h1>
      <p style={{ color: "#6b7280", marginTop: 0 }}>
        Overzicht van de 365-dagen contentkalender: wat is al geplaatst, wat staat gepland, en wat gaat vandaag/morgen automatisch live. De scheduler draait
        elke dag om 06:00 en verwerkt het eerstvolgende geplande artikel vanzelf.
      </p>

      {!rows && (
        <div style={{ display: "flex", gap: 10, marginBottom: 24 }}>
          <input
            type="password"
            placeholder="Admin wachtwoord"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && load()}
            style={{ padding: "10px 14px", borderRadius: 8, border: "1px solid #e7e9ec", fontSize: 14 }}
          />
          <button
            onClick={load}
            disabled={loading}
            style={{ padding: "10px 16px", borderRadius: 8, border: "none", background: "#f9858b", color: "#fff", fontWeight: 600, cursor: "pointer" }}
          >
            {loading ? "Laden…" : "Laden"}
          </button>
        </div>
      )}

      {error && <div style={{ color: "#dc2626", marginBottom: 16 }}>{error}</div>}

      {rows && (
        <table style={{ width: "100%", borderCollapse: "collapse", background: "#fff", border: "1px solid #e7e9ec", borderRadius: 12, overflow: "hidden" }}>
          <thead>
            <tr style={{ background: "#f7f7f7", textAlign: "left" }}>
              <th style={{ padding: "12px 16px", fontSize: 13, color: "#6b7280", fontWeight: 600 }}>Datum</th>
              <th style={{ padding: "12px 16px", fontSize: 13, color: "#6b7280", fontWeight: 600 }}>Titel</th>
              <th style={{ padding: "12px 16px", fontSize: 13, color: "#6b7280", fontWeight: 600 }}>Status</th>
              <th style={{ padding: "12px 16px", fontSize: 13, color: "#6b7280", fontWeight: 600 }}>Shopify</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const month = monthLabel(row.plan_date);
              const showMonthHeader = month !== currentMonth;
              currentMonth = month;
              return (
                <Fragment key={row.id}>
                  {showMonthHeader && (
                    <tr key={`month-${row.id}`}>
                      <td colSpan={4} style={{ padding: "16px 16px 6px", fontSize: 13, fontWeight: 700, color: "#111827", textTransform: "capitalize" }}>
                        {month}
                      </td>
                    </tr>
                  )}
                  <tr key={row.id} style={{ borderTop: "1px solid #e7e9ec" }}>
                    <td style={{ padding: "10px 16px", fontSize: 14, whiteSpace: "nowrap" }}>{dayLabel(row.plan_date)}</td>
                    <td style={{ padding: "10px 16px", fontSize: 14 }}>{row.title}</td>
                    <td style={{ padding: "10px 16px", fontSize: 14 }}>
                      <span
                        style={{
                          display: "inline-block",
                          padding: "2px 10px",
                          borderRadius: 999,
                          fontSize: 12,
                          fontWeight: 600,
                          color: "#fff",
                          background: STATUS_COLOR[row.status] || "#9ca3af",
                        }}
                      >
                        {STATUS_LABEL[row.status] || row.status}
                      </span>
                    </td>
                    <td style={{ padding: "10px 16px", fontSize: 14 }}>
                      {row.shopify_article_id && shopDomain ? (
                        <a
                          href={`https://${shopDomain}/admin/blogs/${row.shopify_blog_id}/articles/${row.shopify_article_id}`}
                          target="_blank"
                          rel="noreferrer"
                          style={{ color: "#f9858b" }}
                        >
                          Bekijk in Shopify
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                </Fragment>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={4} style={{ padding: 24, textAlign: "center", color: "#6b7280" }}>
                  Geen contentkalender-items gevonden.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}
    </main>
  );
}
