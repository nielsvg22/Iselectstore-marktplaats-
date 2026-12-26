"use client";

import { useCallback, useEffect, useState } from "react";

interface PaymentRequestRow {
  id: string;
  shop_domain: string;
  order_id: string;
  order_name: string;
  amount_cents: number;
  currency_code: string;
  payment_reference: string;
  status: string;
  received_amount_cents: number | null;
  mock_scenario: string | null;
  expires_at: string;
  created_at: string;
  paid_at: string | null;
}

interface AuditRow {
  id: number;
  payment_request_id: string | null;
  action: string;
  result: string;
  message: string | null;
  created_at: string;
}

const SCENARIOS = ["none", "success", "underpaid", "overpaid", "wrong_reference", "duplicate", "delayed", "cancelled", "expired"];

function euro(cents: number | null | undefined): string {
  if (cents == null) return "—";
  return (cents / 100).toLocaleString("nl-NL", { style: "currency", currency: "EUR" });
}

export function IselectPayAdminClient() {
  const [password, setPassword] = useState<string>("");
  const [authed, setAuthed] = useState(false);
  const [requests, setRequests] = useState<PaymentRequestRow[]>([]);
  const [auditLog, setAuditLog] = useState<AuditRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async (pwd: string) => {
    setError(null);
    const res = await fetch(`/api/iselectpay/admin/requests`, { headers: { "x-admin-password": pwd } });
    if (!res.ok) {
      setError("Onjuist wachtwoord of serverfout.");
      setAuthed(false);
      return;
    }
    const data = await res.json();
    setRequests(data.requests);
    setAuditLog(data.auditLog);
    setAuthed(true);
  }, []);

  useEffect(() => {
    const stored = typeof window !== "undefined" ? sessionStorage.getItem("iselectpay_admin_pwd") : null;
    if (stored) {
      setPassword(stored);
      load(stored);
    }
  }, [load]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    sessionStorage.setItem("iselectpay_admin_pwd", password);
    await load(password);
  }

  async function setScenario(reference: string, scenario: string) {
    setBusy(reference);
    await fetch("/api/iselectpay/mock-scenario", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-admin-password": password },
      body: JSON.stringify({ paymentReference: reference, scenario }),
    });
    await load(password);
    setBusy(null);
  }

  if (!authed) {
    return (
      <form onSubmit={handleLogin} style={{ marginTop: 24, display: "flex", gap: 8 }}>
        <input
          type="password"
          placeholder="Admin-wachtwoord"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          style={{ padding: "8px 12px", border: "1px solid #d1d5db", borderRadius: 8, flex: 1 }}
        />
        <button type="submit" style={{ padding: "8px 16px", borderRadius: 8, background: "#1f3049", color: "#fff", border: "none" }}>
          Inloggen
        </button>
        {error && <span style={{ color: "#b91c1c", alignSelf: "center", fontSize: 13 }}>{error}</span>}
      </form>
    );
  }

  return (
    <div style={{ marginTop: 24 }}>
      <h2 style={{ fontSize: 16 }}>Betaalverzoeken ({requests.length})</h2>
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead>
            <tr style={{ textAlign: "left", borderBottom: "1px solid #e5e7eb" }}>
              <th style={{ padding: 6 }}>Order</th>
              <th style={{ padding: 6 }}>Kenmerk</th>
              <th style={{ padding: 6 }}>Bedrag</th>
              <th style={{ padding: 6 }}>Ontvangen</th>
              <th style={{ padding: 6 }}>Status</th>
              <th style={{ padding: 6 }}>Mock-scenario (kiezen om te testen)</th>
              <th style={{ padding: 6 }}>Aangemaakt</th>
            </tr>
          </thead>
          <tbody>
            {requests.map((r) => (
              <tr key={r.id} style={{ borderBottom: "1px solid #f3f4f6" }}>
                <td style={{ padding: 6 }}>{r.order_name}</td>
                <td style={{ padding: 6, fontFamily: "monospace" }}>{r.payment_reference}</td>
                <td style={{ padding: 6 }}>{euro(r.amount_cents)}</td>
                <td style={{ padding: 6 }}>{euro(r.received_amount_cents)}</td>
                <td style={{ padding: 6, fontWeight: 600 }}>{r.status}</td>
                <td style={{ padding: 6 }}>
                  <select
                    defaultValue={r.mock_scenario ?? "none"}
                    disabled={busy === r.payment_reference || !["open", "pending"].includes(r.status)}
                    onChange={(e) => setScenario(r.payment_reference, e.target.value)}
                  >
                    {SCENARIOS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </td>
                <td style={{ padding: 6 }}>{new Date(r.created_at).toLocaleString("nl-NL")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 style={{ fontSize: 16, marginTop: 32 }}>Audit log (laatste 200)</h2>
      <div style={{ maxHeight: 400, overflowY: "auto", border: "1px solid #e5e7eb", borderRadius: 8, padding: 8 }}>
        {auditLog.map((a) => (
          <div key={a.id} style={{ fontSize: 12.5, padding: "4px 0", borderBottom: "1px solid #f3f4f6", color: a.result === "error" ? "#b91c1c" : "#374151" }}>
            <strong>{new Date(a.created_at).toLocaleTimeString("nl-NL")}</strong> · {a.action} ({a.result}) — {a.message}
          </div>
        ))}
      </div>
    </div>
  );
}
