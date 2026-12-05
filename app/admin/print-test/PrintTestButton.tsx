"use client";

import { useState } from "react";

export default function PrintTestButton({ password }: { password: string }) {
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [detail, setDetail] = useState<string>("");

  async function sendTestOrder() {
    setStatus("sending");
    try {
      const res = await fetch("/api/print/test", {
        method: "POST",
        headers: { "x-admin-password": password },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Onbekende fout");
      setStatus("sent");
      setDetail(`Testorder ${data.orderNumber} (job #${data.id}) staat klaar in de wachtrij.`);
    } catch (err) {
      setStatus("error");
      setDetail(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div style={{ marginTop: 24, display: "flex", flexDirection: "column", gap: 12 }}>
      <button
        onClick={sendTestOrder}
        disabled={status === "sending"}
        style={{
          padding: "14px 20px",
          borderRadius: 10,
          border: "none",
          background: status === "sending" ? "#d1d5db" : "#f9858b",
          color: "#1f3049",
          fontWeight: 700,
          fontSize: 15,
          cursor: status === "sending" ? "default" : "pointer",
        }}
      >
        {status === "sending" ? "Bezig..." : "Stuur testorder"}
      </button>

      {status === "sent" && (
        <div style={{ background: "#ecfdf3", color: "#15803d", padding: 12, borderRadius: 8, fontSize: 13.5 }}>
          {detail}
        </div>
      )}
      {status === "error" && (
        <div style={{ background: "#fef2f2", color: "#dc2626", padding: 12, borderRadius: 8, fontSize: 13.5 }}>
          Fout: {detail}
        </div>
      )}
    </div>
  );
}
