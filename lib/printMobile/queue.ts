// Separate from lib/printJobs/queue.ts (the Windows-agent print_jobs
// table) on purpose: that table's claimNextPrintJob() has no source/target
// filter, so if a mobile test job landed there with status 'pending' the
// Windows agent could claim and print it on Twan's laptop printer instead
// of it ever reaching the phone. A dedicated table removes that race
// entirely — this is a one-device peek, not a multi-claimant queue.
import { query } from "../db";

export type MobilePrintJobKind = "invoice" | "label";

export interface MobilePrintJob {
  id: number;
  order_number: string;
  kind: MobilePrintJobKind;
  status: string;
  created_at: string;
}

export async function createMobilePrintTestJobs(orderNumber: string, invoice: Uint8Array, label: Uint8Array) {
  const rows = await query<{ id: number; kind: MobilePrintJobKind }>(
    `INSERT INTO mobile_print_jobs (order_number, pdf_data, kind)
     VALUES ($1, $2, 'invoice'), ($1, $3, 'label') RETURNING id, kind`,
    [orderNumber, Buffer.from(invoice), Buffer.from(label)]
  );
  return {
    invoiceJobId: rows.find(row => row.kind === "invoice")!.id,
    labelJobId: rows.find(row => row.kind === "label")!.id,
  };
}

/** Twan prints the invoice on a normal printer and the label on a label
 * printer — two distinct physical outputs, so this returns the latest job
 * of EACH kind rather than a single overall "latest" job. */
export async function getLatestMobilePrintJobs(sandboxOnly = false): Promise<{ invoice: MobilePrintJob | null; label: MobilePrintJob | null }> {
  const [invoiceRows, labelRows] = await Promise.all([
    query<MobilePrintJob>(`SELECT id, order_number, kind, status, created_at FROM mobile_print_jobs WHERE kind = 'invoice' AND (NOT $1::boolean OR order_number ~ '^MOBIEL-TEST-[0-9]+$') ORDER BY created_at DESC LIMIT 1`, [sandboxOnly]),
    query<MobilePrintJob>(`SELECT id, order_number, kind, status, created_at FROM mobile_print_jobs WHERE kind = 'label' AND (NOT $1::boolean OR order_number ~ '^MOBIEL-TEST-[0-9]+$') ORDER BY created_at DESC LIMIT 1`, [sandboxOnly]),
  ]);
  return { invoice: invoiceRows[0] ?? null, label: labelRows[0] ?? null };
}

export async function getMobilePrintJobPdfWithKind(id: number, sandboxOnly = false): Promise<{ pdf: Buffer; kind: MobilePrintJobKind } | null> {
  const rows = await query<{ pdf_data: Buffer; kind: MobilePrintJobKind }>(`SELECT pdf_data, kind FROM mobile_print_jobs WHERE id = $1 AND (NOT $2::boolean OR order_number ~ '^MOBIEL-TEST-[0-9]+$')`, [id, sandboxOnly]);
  if (!rows[0]) return null;
  return { pdf: rows[0].pdf_data, kind: rows[0].kind };
}
