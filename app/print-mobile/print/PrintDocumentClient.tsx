"use client";

import { useEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";

export function PrintDocumentClient() {
  const params = useSearchParams();
  const pdfUrl = params.get("pdfUrl");
  const title = params.get("title") || "Document";
  const iframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    if (!pdfUrl) return;
    // Give the PDF a moment to actually render before triggering print —
    // calling it immediately on 'load' can race the PDF viewer's own
    // internal setup in some mobile browsers.
    const timeout = setTimeout(() => {
      try {
        iframeRef.current?.contentWindow?.print();
      } catch {
        // ignore — the manual button below always works
      }
    }, 1000);
    return () => clearTimeout(timeout);
  }, [pdfUrl]);

  if (!pdfUrl) {
    return <main style={{ padding: 20, fontFamily: "sans-serif" }}>Geen document opgegeven.</main>;
  }

  return (
    <main style={{ display: "flex", flexDirection: "column", height: "100vh", fontFamily: "sans-serif" }}>
      <div style={{ padding: "10px 16px", background: "#1f3049", color: "#fff", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span style={{ fontWeight: 600 }}>{title}</span>
        <button
          onClick={() => iframeRef.current?.contentWindow?.print()}
          style={{ padding: "8px 14px", borderRadius: 999, border: "none", background: "#f9858b", color: "#1f3049", fontWeight: 700 }}
        >
          Printen
        </button>
      </div>
      <iframe ref={iframeRef} src={pdfUrl} title={title} style={{ flex: 1, border: "none" }} />
    </main>
  );
}
