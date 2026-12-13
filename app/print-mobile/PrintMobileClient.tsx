"use client";

import { useEffect, useRef, useState } from "react";

interface Job {
  id: number;
  orderNumber: string;
  createdAt: string;
  pdfUrl: string;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  return Uint8Array.from([...rawData].map((c) => c.charCodeAt(0)));
}

function PrintableDocument({ title, job }: { title: string; job: Job }) {
  const iframeRef = useRef<HTMLIFrameElement>(null);

  return (
    <div style={{ background: "#fff", border: "1px solid #e7e9ec", borderRadius: 12, padding: 16, marginBottom: 16 }}>
      <div style={{ fontWeight: 600, marginBottom: 8 }}>{title}: {job.orderNumber}</div>
      <iframe
        ref={iframeRef}
        src={job.pdfUrl}
        style={{ width: "100%", height: 400, border: "1px solid #e5e7eb", borderRadius: 8 }}
        title={title}
      />
      <button
        onClick={() => iframeRef.current?.contentWindow?.print()}
        style={{ marginTop: 12, width: "100%", padding: "12px 16px", borderRadius: 10, border: "none", background: "#f9858b", color: "#1f3049", fontWeight: 700 }}
      >
        Printen
      </button>
    </div>
  );
}

function labelPrintUrl(job: Job) {
  const pdfUrl = job.pdfUrl;
  return `/print-mobile/print?${new URLSearchParams({ pdfUrl, title: "PostNL-label", label: "1" })}`;
}

export function PrintMobileClient() {
  const [pushStatus, setPushStatus] = useState<"idle" | "enabling" | "enabled" | "error">("idle");
  const [invoiceJob, setInvoiceJob] = useState<Job | null>(null);
  const [labelJob, setLabelJob] = useState<Job | null>(null);
  const [testStatus, setTestStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [testError, setTestError] = useState<string | null>(null);
  const lastInvoiceId = useRef<number | null>(null);
  const lastLabelId = useRef<number | null>(null);
  const hasLoadedQueue = useRef(false);
  const openingLabel = useRef(false);

  async function refresh() {
    try {
      const res = await fetch("/api/print-mobile/pending");
      if (!res.ok) return;
      const data = await res.json();
      if (data.invoice && data.invoice.id !== lastInvoiceId.current) {
        lastInvoiceId.current = data.invoice.id;
        setInvoiceJob(data.invoice);
      }
      if (data.label && (lastLabelId.current === null || data.label.id > lastLabelId.current)) {
        setLabelJob(data.label);
        const shouldOpen = hasLoadedQueue.current && !openingLabel.current;
        if (!shouldOpen || document.visibilityState === "visible") {
          lastLabelId.current = data.label.id;
        }
        if (shouldOpen && document.visibilityState === "visible") {
          openingLabel.current = true;
          window.location.assign(labelPrintUrl(data.label));
        }
      }
      hasLoadedQueue.current = true;
    } catch {
      // ignore, retry on next tick
    }
  }

  // Polling fallback (works while this tab is open) — the service worker's
  // push notification is what wakes this up when closed/locked.
  useEffect(() => {
    let cancelled = false;
    const tick = () => { if (!cancelled) refresh(); };
    tick();
    const interval = setInterval(tick, 5000);
    const onVisible = () => { if (document.visibilityState === "visible") tick(); };
    document.addEventListener("visibilitychange", onVisible);
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        openingLabel.current = false;
        onVisible();
      }
    };
    window.addEventListener("pageshow", onPageShow);
    return () => {
      cancelled = true;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, []);

  // Service worker registration + "label-ready" message (fired when the
  // user taps the push notification) — re-check immediately instead of
  // waiting for the next poll tick.
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/print-mobile-sw.js").catch(() => {});
    function onMessage(event: MessageEvent) {
      if (event.data?.type === "label-ready") refresh();
    }
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, []);

  async function enablePush() {
    setPushStatus("enabling");
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
        throw new Error("Pushmeldingen worden niet ondersteund in deze browser.");
      }
      const permission = await Notification.requestPermission();
      if (permission !== "granted") throw new Error("Toestemming voor meldingen is niet gegeven.");

      const registration = await navigator.serviceWorker.register("/print-mobile-sw.js");
      await navigator.serviceWorker.ready;

      const keyRes = await fetch("/api/print-mobile/subscribe");
      const { publicKey } = await keyRes.json();
      if (!publicKey) throw new Error("VAPID-sleutel ontbreekt server-side.");

      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });

      await fetch("/api/print-mobile/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(subscription.toJSON()),
      });

      setPushStatus("enabled");
    } catch (err) {
      setPushStatus("error");
      console.error(err);
    }
  }

  async function sendTest() {
    setTestStatus("sending");
    setTestError(null);
    try {
      const res = await fetch("/api/print-mobile/trigger-sandbox-test", {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Onbekende fout.");
      setTestStatus("sent");
      await refresh();
      if (!openingLabel.current && data.labelUrl) {
        openingLabel.current = true;
        window.location.assign(data.labelUrl);
      }
    } catch (err) {
      setTestStatus("error");
      setTestError(err instanceof Error ? err.message : String(err));
    }
  }


  return (
    <main style={{ maxWidth: 480, margin: "0 auto", padding: "24px 20px", fontFamily: "sans-serif" }}>
      <h1 style={{ fontSize: 20 }}>PostNL-print (test)</h1>
      <p style={{ color: "#6b7280", fontSize: 13.5, marginTop: -8 }}>
        Voeg deze pagina toe aan je beginscherm (deelknop → Zet op beginscherm) om pushmeldingen te kunnen gebruiken.
      </p>

      <div style={{ background: "#fff", border: "1px solid #e7e9ec", borderRadius: 12, padding: 16, marginBottom: 16 }}>
        <div style={{ fontWeight: 600, marginBottom: 8 }}>Meldingen</div>
        <button
          onClick={enablePush}
          disabled={pushStatus === "enabling" || pushStatus === "enabled"}
          style={{ padding: "10px 16px", borderRadius: 999, border: "none", background: pushStatus === "enabled" ? "#AEE9D1" : "#eef2f6", color: pushStatus === "enabled" ? "#004B32" : "#1f3049", fontWeight: 600 }}
        >
          {pushStatus === "enabled" ? "Meldingen aan" : pushStatus === "enabling" ? "Bezig..." : "Meldingen inschakelen"}
        </button>
        {pushStatus === "error" && <p style={{ color: "#dc2626", fontSize: 13 }}>Dit lukte niet — check of de pagina als app is toegevoegd aan je beginscherm.</p>}
      </div>

      <div style={{ background: "#fff", border: "1px solid #e7e9ec", borderRadius: 12, padding: 16, marginBottom: 16 }}>
        <div style={{ fontWeight: 600, marginBottom: 8 }}>Testbestelling</div>
        <p style={{ color: "#6b7280", fontSize: 13, marginTop: 0 }}>Maakt een echte factuur-PDF en een echt PostNL-sandboxlabel aan, los van elkaar — net als bij een echte betaalde bestelling.</p>
        <button
          onClick={sendTest}
          disabled={testStatus === "sending"}
          style={{ padding: "10px 16px", borderRadius: 999, border: "none", background: "#1f3049", color: "#fff", fontWeight: 600 }}
        >
          {testStatus === "sending" ? "Bezig..." : "Stuur testbestelling"}
        </button>
        {testStatus === "sent" && (
          <div style={{ background: "#ecfdf3", color: "#15803d", padding: 10, borderRadius: 8, fontSize: 13.5, marginTop: 8 }}>
            Verstuurd — factuur en label verschijnen hieronder, en er zou nu een pushmelding moeten komen.
          </div>
        )}
        {testStatus === "error" && <p style={{ color: "#dc2626", fontSize: 13 }}>{testError}</p>}
      </div>

      {invoiceJob && <PrintableDocument title="Factuur (normale printer)" job={invoiceJob} />}
      {labelJob && (
        <p>PostNL-label: {labelJob.orderNumber} · <a href={labelPrintUrl(labelJob)}>Open afdrukscherm</a></p>
      )}
    </main>
  );
}
