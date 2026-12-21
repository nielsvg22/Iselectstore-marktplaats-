import { query } from "@/lib/db";

export interface PurchaseDeclaration {
  id: number;
  voornaam: string;
  achternaam: string;
  email: string | null;
  adres: string;
  postcode: string;
  woonplaats: string;
  datumVerkoop: string;
  product: string;
  bedrag: number;
  /**
   * Legacy (pre-2026-12-21) three-declaration format — only ever populated
   * on rows signed before the four-declaration form replaced it. Never
   * written by new submissions; read-only, so an already-signed
   * declaration (and any PDF regenerated from it) keeps showing exactly
   * what the seller actually agreed to at the time.
   */
  verklaringEigenaar: boolean | null;
  verklaringAbonnement: boolean | null;
  verklaringThuiskopie: boolean | null;
  /** Current four-declaration format. Null on legacy rows. */
  verklaring1: boolean | null;
  verklaring2: boolean | null;
  verklaring3: boolean | null;
  verklaring4: boolean | null;
  handtekening: string;
  status: string;
  createdAt: string;
}

interface PurchaseDeclarationRow {
  id: number;
  voornaam: string;
  achternaam: string;
  email: string | null;
  adres: string;
  postcode: string;
  woonplaats: string;
  datum_verkoop: string;
  product: string;
  bedrag: string;
  verklaring_eigenaar: boolean | null;
  verklaring_abonnement: boolean | null;
  verklaring_thuiskopie: boolean | null;
  verklaring_1: boolean | null;
  verklaring_2: boolean | null;
  verklaring_3: boolean | null;
  verklaring_4: boolean | null;
  handtekening: string;
  status: string;
  created_at: string;
}

function fromRow(row: PurchaseDeclarationRow): PurchaseDeclaration {
  return {
    id: row.id,
    voornaam: row.voornaam,
    achternaam: row.achternaam,
    email: row.email,
    adres: row.adres,
    postcode: row.postcode,
    woonplaats: row.woonplaats,
    datumVerkoop: row.datum_verkoop,
    product: row.product,
    bedrag: Number(row.bedrag),
    verklaringEigenaar: row.verklaring_eigenaar,
    verklaringAbonnement: row.verklaring_abonnement,
    verklaringThuiskopie: row.verklaring_thuiskopie,
    verklaring1: row.verklaring_1,
    verklaring2: row.verklaring_2,
    verklaring3: row.verklaring_3,
    verklaring4: row.verklaring_4,
    handtekening: row.handtekening,
    status: row.status,
    createdAt: row.created_at,
  };
}

export interface CreatePurchaseDeclarationInput {
  voornaam: string;
  achternaam: string;
  email: string;
  adres: string;
  postcode: string;
  woonplaats: string;
  datumVerkoop: string;
  product: string;
  bedrag: number;
  verklaring1: boolean;
  verklaring2: boolean;
  verklaring3: boolean;
  verklaring4: boolean;
  handtekening: string;
}

export async function createPurchaseDeclaration(input: CreatePurchaseDeclarationInput): Promise<PurchaseDeclaration> {
  const rows = await query<PurchaseDeclarationRow>(
    `INSERT INTO purchase_declarations
       (voornaam, achternaam, email, adres, postcode, woonplaats, datum_verkoop, product, bedrag,
        verklaring_1, verklaring_2, verklaring_3, verklaring_4, handtekening)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
     RETURNING *`,
    [
      input.voornaam,
      input.achternaam,
      input.email || null,
      input.adres,
      input.postcode,
      input.woonplaats,
      input.datumVerkoop,
      input.product,
      input.bedrag,
      input.verklaring1,
      input.verklaring2,
      input.verklaring3,
      input.verklaring4,
      input.handtekening,
    ]
  );
  return fromRow(rows[0]);
}

export async function listPurchaseDeclarations(): Promise<PurchaseDeclaration[]> {
  const rows = await query<PurchaseDeclarationRow>(`SELECT * FROM purchase_declarations ORDER BY created_at DESC`);
  return rows.map(fromRow);
}

export async function getPurchaseDeclarationById(id: number): Promise<PurchaseDeclaration | null> {
  const rows = await query<PurchaseDeclarationRow>(`SELECT * FROM purchase_declarations WHERE id = $1`, [id]);
  return rows[0] ? fromRow(rows[0]) : null;
}
