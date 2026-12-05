import { query } from "@/lib/db";

export interface PrintJobRow {
  id: number;
  order_number: string;
  status: string;
  source: string;
  created_at: string;
}

export async function createPrintJob(orderNumber: string, pdfBytes: Uint8Array, source: string): Promise<number> {
  const rows = await query<{ id: number }>(
    `INSERT INTO print_jobs (order_number, pdf_data, source) VALUES ($1, $2, $3) RETURNING id`,
    [orderNumber, Buffer.from(pdfBytes), source]
  );
  return rows[0].id;
}

// Haalt de oudste wachtende printopdracht op en markeert 'm meteen als
// "claimed" (atomisch via UPDATE ... RETURNING) zodat twee gelijktijdige
// polls van het Windows-programma nooit dezelfde job dubbel oppakken.
export async function claimNextPrintJob(): Promise<PrintJobRow | null> {
  const rows = await query<PrintJobRow>(
    `UPDATE print_jobs
     SET status = 'claimed', claimed_at = now()
     WHERE id = (
       SELECT id FROM print_jobs WHERE status = 'pending' ORDER BY created_at ASC LIMIT 1 FOR UPDATE SKIP LOCKED
     )
     RETURNING id, order_number, status, source, created_at`
  );
  return rows[0] ?? null;
}

export async function getPrintJobPdf(id: number): Promise<Buffer | null> {
  const rows = await query<{ pdf_data: Buffer }>(`SELECT pdf_data FROM print_jobs WHERE id = $1`, [id]);
  return rows[0]?.pdf_data ?? null;
}

export async function markPrintJobOpened(id: number): Promise<void> {
  await query(`UPDATE print_jobs SET status = 'opened', opened_at = now() WHERE id = $1`, [id]);
}

export async function markPrintJobError(id: number, message: string): Promise<void> {
  await query(`UPDATE print_jobs SET status = 'error', error_message = $2 WHERE id = $1`, [id, message]);
}
