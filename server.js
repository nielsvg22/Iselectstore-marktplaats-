#!/usr/bin/env node
/**
 * Custom production server.
 *
 * The ONLY reason this exists instead of plain `next start`: Next's own
 * server never listens for raw HTTP `upgrade` events, so it has no way to
 * forward the noVNC/websockify WebSocket traffic the live-browser viewer
 * needs (see app/api/marktplaats/browser-test/vnc-proxy/[...path]/route.ts
 * for the plain-HTTP half of this same proxy, and docker/entrypoint.sh for
 * where websockify itself is started — on 127.0.0.1:6080, in this same
 * container).
 *
 * Everything else behaves exactly like `next start`: this just wraps Next's
 * own request handler in a plain http.Server and adds one extra `upgrade`
 * listener next to it.
 *
 * Only used by the Coolify/Docker image (see Dockerfile and package.json's
 * "start" script). Vercel deploys from the same repo but runs its own
 * serverless infrastructure and never executes this file at all — nothing
 * here changes anything about the Vercel deployment.
 */
const { createServer } = require("node:http");
const { parse } = require("node:url");
const net = require("node:net");
const next = require("next");

const port = parseInt(process.env.PORT || "3000", 10);
const hostname = process.env.HOSTNAME || "0.0.0.0";
const dev = process.env.NODE_ENV !== "production";

// Must match the fixed path baked into the viewer page's inline script —
// see buildViewerHtml() in vnc-proxy/[...path]/route.ts. Keep both in sync.
const VNC_WEBSOCKET_PATH = "/api/marktplaats/browser-test/vnc-proxy/websockify";
const NOVNC_WS_HOST = "127.0.0.1";
const NOVNC_WS_PORT = parseInt(process.env.MARKTPLAATS_NOVNC_WS_PORT || "6080", 10);

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

/**
 * Starts the recurring BestBuyPhone.nl -> iSelectStore.nl sync
 * (lib/woocommerce/sync.ts) by self-calling its own already-admin-password-
 * protected API route (app/api/woocommerce/sync) on an interval.
 *
 * Deliberately NOT using Next's instrumentation.ts hook (tried first):
 * Next 14.2 compiles instrumentation.ts for BOTH the nodejs AND edge
 * runtimes regardless of a `NEXT_RUNTIME === "nodejs"` guard inside
 * register() (webpack still needs to resolve/bundle a dynamic import's
 * target for both compilation targets even if it's never executed on
 * edge) — pg's real Node dependencies (fs/path/stream/readline) don't
 * exist in the edge bundle, so the production build failed outright.
 * This file is never webpack-bundled at all (plain CommonJS run directly
 * by `node server.js`, see the header comment above), so a plain
 * self-fetch + setInterval here has no such problem, and this file is
 * already the established place for "stuff the Coolify/Docker deployment
 * specifically needs that Vercel's serverless functions can't do".
 */
function startWoocommerceScheduler(serverPort) {
  // Separate, explicit opt-in — deliberately NOT implied by merely having
  // credentials configured. Incident (2026-12-08): the scheduler auto-fired
  // 30s after boot the moment WOOCOMMERCE_CONSUMER_KEY/SECRET existed,
  // before the one-time reconciliation backfill (app/api/woocommerce/
  // reconcile/route.ts) had ever been run for real, creating 19 live
  // Shopify products of which 5 were exact duplicates of already-existing
  // ones. This flag must be set to exactly "true" by a human, after that
  // backfill has been confirmed complete, before the scheduler is allowed
  // to run automatically again.
  if (process.env.WOOCOMMERCE_SYNC_SCHEDULER_ENABLED !== "true") {
    console.log("[woocommerce] WOOCOMMERCE_SYNC_SCHEDULER_ENABLED is not \"true\" — sync scheduler not started (set it explicitly once the one-time reconciliation backfill is done).");
    return;
  }
  if (!process.env.WOOCOMMERCE_CONSUMER_KEY || !process.env.WOOCOMMERCE_CONSUMER_SECRET) {
    console.log("[woocommerce] WOOCOMMERCE_CONSUMER_KEY/SECRET not set — sync scheduler not started.");
    return;
  }
  if (!process.env.ADMIN_PANEL_PASSWORD) {
    console.log("[woocommerce] ADMIN_PANEL_PASSWORD not set — sync scheduler not started.");
    return;
  }
  const intervalMs = Number(process.env.WOOCOMMERCE_SYNC_INTERVAL_MINUTES || 30) * 60 * 1000;
  console.log(`[woocommerce] sync scheduler started — every ${intervalMs / 60000} min`);

  let running = false;
  const run = async () => {
    if (running) return; // a run overlapping its own next tick would double-process the same WooCommerce page
    running = true;
    try {
      const res = await fetch(`http://127.0.0.1:${serverPort}/api/woocommerce/sync`, {
        method: "POST",
        headers: { "x-admin-password": process.env.ADMIN_PANEL_PASSWORD },
      });
      const body = await res.json().catch(() => ({}));
      console.log("[woocommerce] sync run finished:", res.status, body);
    } catch (err) {
      console.error("[woocommerce] sync run failed:", err.message);
    } finally {
      running = false;
    }
  };

  // First run shortly after boot (not immediately — let Next finish
  // settling its own request handler), then on the regular interval.
  setTimeout(run, 30_000);
  setInterval(run, intervalMs);
}

function startSoldImageScheduler(serverPort) {
  const secret = process.env.CRON_SECRET || process.env.ADMIN_PANEL_PASSWORD;
  if (!secret) return;
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const response = await fetch(`http://127.0.0.1:${serverPort}/api/cron/sold-images`, {
        headers: { authorization: `Bearer ${secret}` },
      });
      if (!response.ok) console.error("[sold-images] scheduler HTTP", response.status);
    } catch (error) {
      console.error("[sold-images] scheduler failed:", error.message);
    } finally {
      running = false;
    }
  };
  setTimeout(run, 10_000);
  setInterval(run, 60_000);
}

function startGoedgeplaatstReconcileScheduler(serverPort) {
  const secret = process.env.CRON_SECRET || process.env.ADMIN_PANEL_PASSWORD;
  if (!secret) return;
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const response = await fetch(`http://127.0.0.1:${serverPort}/api/cron/goedgeplaatst-reconcile`, {
        headers: { authorization: `Bearer ${secret}` },
      });
      if (!response.ok) console.error("[goedgeplaatst-reconcile] scheduler HTTP", response.status);
    } catch (error) {
      console.error("[goedgeplaatst-reconcile] scheduler failed:", error.message);
    } finally {
      running = false;
    }
  };
  setTimeout(run, 20_000);
  setInterval(run, 600_000);
}

function startInvoiceScheduler(serverPort) {
  const secret = process.env.CRON_SECRET;
  if (process.env.INVOICE_MODE !== "margin-only" || !secret) return;
  const { readFile } = require("node:fs/promises");
  const { Client } = require("pg");
  let schemaReady = false;
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      if (!schemaReady) {
        const migration = await readFile("scripts/setup-invoices.sql", "utf8");
        const client = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 10_000 });
        try {
          await client.connect();
          await client.query("BEGIN");
          await client.query("SELECT pg_advisory_xact_lock(61749012)");
          await client.query(migration);
          await client.query("COMMIT");
          schemaReady = true;
        } finally {
          await client.end();
        }
      }
      const response = await fetch(`http://127.0.0.1:${serverPort}/api/cron/invoices`, {
        method: "POST",
        headers: { authorization: `Bearer ${secret}` },
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) console.error("[invoices] scheduler HTTP", response.status);
    } catch (error) {
      console.error("[invoices] scheduler failed:", error.message);
    } finally {
      running = false;
    }
  };
  setTimeout(run, 10_000);
  setInterval(run, 15_000);
}

function startAutomaticPostnlScheduler(serverPort) {
  const secret = process.env.CRON_SECRET;
  if (process.env.POSTNL_AUTO_LABELS_ENABLED !== "true" || !secret) return;
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const response = await fetch(`http://127.0.0.1:${serverPort}/api/cron/postnl-labels`, {
        method: "POST",
        headers: { authorization: `Bearer ${secret}` },
        signal: AbortSignal.timeout(90_000),
      });
      if (!response.ok) console.error("[postnl-auto] scheduler HTTP", response.status);
    } catch (error) {
      console.error("[postnl-auto] scheduler failed:", error.message);
    } finally {
      running = false;
    }
  };
  setTimeout(run, 10_000);
  setInterval(run, 15_000);
}

app
  .prepare()
  .then(() => {
    const server = createServer((req, res) => {
      handle(req, res, parse(req.url, true));
    });

    server.on("upgrade", (req, socket, head) => {
      const { pathname } = parse(req.url || "");
      if (pathname !== VNC_WEBSOCKET_PATH) {
        socket.destroy();
        return;
      }
      proxyWebSocketUpgrade(req, socket, head);
    });

    server.listen(port, () => {
      // eslint-disable-next-line no-console
      console.log(`> Ready on http://${hostname}:${port}`);
      startWoocommerceScheduler(port);
      startSoldImageScheduler(port);
      startGoedgeplaatstReconcileScheduler(port);
      startInvoiceScheduler(port);
      startAutomaticPostnlScheduler(port);
    });
  })
  .catch((err) => {
    console.error("Failed to start custom server:", err);
    process.exit(1);
  });

/**
 * Raw TCP pass-through of one WebSocket upgrade to the local websockify
 * instance. Deliberately NOT using a library like `ws` or `http-proxy` —
 * websockify just wants to see the original HTTP Upgrade handshake
 * (method/headers) followed by the raw RFB-over-WebSocket byte stream in
 * both directions, which a plain `net.Socket` pipe gives us with no framing
 * or re-encoding at all.
 */
function proxyWebSocketUpgrade(req, socket, head) {
  const target = net.connect(NOVNC_WS_PORT, NOVNC_WS_HOST);

  target.on("error", (err) => {
    console.error("[vnc-ws-proxy] upstream connection failed:", err.message);
    socket.destroy();
  });
  socket.on("error", () => target.destroy());

  target.once("connect", () => {
    // Replay the original upgrade request line + headers, minus Host
    // (replaced with the local websockify address), so the handshake
    // websockify sees is equivalent to one a direct client would send.
    // websockify ignores the request path for its proxy target (it was
    // started with a fixed target — see docker/entrypoint.sh), so rewriting
    // the path to "/" here is safe.
    const lines = [`${req.method} / HTTP/1.1`];
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      const name = req.rawHeaders[i];
      if (name.toLowerCase() === "host") continue;
      lines.push(`${name}: ${req.rawHeaders[i + 1]}`);
    }
    lines.push(`Host: ${NOVNC_WS_HOST}:${NOVNC_WS_PORT}`);
    lines.push("", "");
    target.write(lines.join("\r\n"));
    if (head && head.length) target.write(head);
    socket.pipe(target);
    target.pipe(socket);
  });
}
