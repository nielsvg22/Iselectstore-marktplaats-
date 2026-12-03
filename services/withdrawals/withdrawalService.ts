import { query } from "@/lib/db";

export interface WithdrawalRequest {
  id: number;
  naam: string;
  email: string;
  bestelnummer: string;
  reden: string | null;
  status: string;
  createdAt: string;
}

interface WithdrawalRequestRow {
  id: number;
  naam: string;
  email: string;
  bestelnummer: string;
  reden: string | null;
  status: string;
  created_at: string;
}

function fromRow(row: WithdrawalRequestRow): WithdrawalRequest {
  return {
    id: row.id,
    naam: row.naam,
    email: row.email,
    bestelnummer: row.bestelnummer,
    reden: row.reden,
    status: row.status,
    createdAt: row.created_at,
  };
}

export interface CreateWithdrawalRequestInput {
  naam: string;
  email: string;
  bestelnummer: string;
  reden?: string;
}

export async function createWithdrawalRequest(input: CreateWithdrawalRequestInput): Promise<WithdrawalRequest> {
  const rows = await query<WithdrawalRequestRow>(
    `INSERT INTO withdrawal_requests (naam, email, bestelnummer, reden)
     VALUES ($1,$2,$3,$4)
     RETURNING *`,
    [input.naam, input.email, input.bestelnummer, input.reden || null]
  );
  return fromRow(rows[0]);
}

export async function listWithdrawalRequests(): Promise<WithdrawalRequest[]> {
  const rows = await query<WithdrawalRequestRow>(`SELECT * FROM withdrawal_requests ORDER BY created_at DESC`);
  return rows.map(fromRow);
}
