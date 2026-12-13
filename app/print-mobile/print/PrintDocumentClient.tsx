"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";

export function PrintDocumentClient() {
  const params = useSearchParams();
  const pdfUrl = params.get("pdfUrl");
  const title = params.get("title") || "Document";
  const isLabel = params.get("label") === "1";
  const [dimensions, setDimensions] = useState<{ width: number; height: number }>();
  const [imageFailed, setImageFailed] = useState(false);
  const autoPrintRequested = useRef(false);
  const imageRef = useRef<HTMLImageElement>(null);
  const imageUrl = pdfUrl && isLabel ? `${pdfUrl}${pdfUrl.includes("?") ? "&" : "?"}format=label-image` : null;
  function handleLabelImage(image: HTMLImageElement) {
    if (!image.complete) return;
    if (!image.naturalWidth) {
      setImageFailed(true);
      return;
    }
    setDimensions({
      width: Math.round(image.naturalWidth * 25.4 / 200),
      height: Math.round(image.naturalHeight * 25.4 / 200),
    });
  }

  const iframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    if (!pdfUrl || isLabel) return;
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
  }, [pdfUrl, isLabel]);

  useEffect(() => {
    if (imageRef.current) handleLabelImage(imageRef.current);
  }, [imageUrl]);

  useEffect(() => {
    if (!isLabel || !dimensions) return;

    function requestPrint() {
      if (document.visibilityState !== "visible" || autoPrintRequested.current) return;
      autoPrintRequested.current = true;
      window.print();
    }

    const frame = requestAnimationFrame(requestPrint);
    document.addEventListener("visibilitychange", requestPrint);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", requestPrint);
    };
  }, [isLabel, dimensions]);

  if (!pdfUrl) {
    return <main style={{ padding: 20, fontFamily: "sans-serif" }}>Geen document opgegeven.</main>;
  }

  return (
    <main style={{ display: "flex", flexDirection: "column", height: "100vh", fontFamily: "sans-serif" }}>
      <div className="print-controls" style={{ padding: "10px 16px", background: "#1f3049", color: "#fff", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span style={{ fontWeight: 600 }}>{title}</span>
        {isLabel && <a href="/print-mobile" style={{ color: "#fff" }}>Terug naar printwachtrij</a>}
        <button
          onClick={() => isLabel ? window.print() : iframeRef.current?.contentWindow?.print()}
          disabled={isLabel && !dimensions}
          style={{ padding: "8px 14px", borderRadius: 999, border: "none", background: "#f9858b", color: "#1f3049", fontWeight: 700 }}
        >
          Printen
        </button>
      </div>
      {imageUrl ? (
        <>
          {dimensions && <style>{`
            @page { size: ${dimensions.width}mm ${dimensions.height}mm; margin: 0; }
            @media print {
              html, body { margin: 0 !important; }
              main { display: block !important; height: auto !important; }
              .print-controls, .print-preview-error { display: none !important; }
              .print-label { width: ${dimensions.width}mm !important; height: ${dimensions.height}mm !important; max-width: 100% !important; max-height: none !important; }
            }
          `}</style>}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            ref={imageRef}
            className="print-label"
            src={imageUrl}
            alt={title}
            style={{ display: imageFailed ? "none" : "block", maxWidth: "100%", maxHeight: "90vh", alignSelf: "center", objectFit: "contain" }}
            onLoad={({ currentTarget }) => handleLabelImage(currentTarget)}
            onError={() => setImageFailed(true)}
          />
          {imageFailed && <p className="print-preview-error"><a href={pdfUrl}>Open label als PDF</a></p>}
        </>
      ) : <iframe ref={iframeRef} src={pdfUrl} title={title} style={{ flex: 1, border: "none" }} />}
    </main>
  );
}
