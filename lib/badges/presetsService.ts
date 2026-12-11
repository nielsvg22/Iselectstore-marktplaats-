import { query } from "../db";
import { syncBadgeMetafieldChoices } from "./syncChoices";

export interface BadgePreset {
  id: number;
  label: string;
}

export async function listBadgePresets(): Promise<BadgePreset[]> {
  return query<BadgePreset>(`SELECT id, label FROM badge_presets ORDER BY label ASC`);
}

export async function createBadgePreset(label: string): Promise<BadgePreset> {
  const trimmed = label.trim();
  if (!trimmed) throw new Error("Badge-tekst mag niet leeg zijn.");
  const [row] = await query<BadgePreset>(
    `INSERT INTO badge_presets (label) VALUES ($1) ON CONFLICT (label) DO UPDATE SET label = EXCLUDED.label RETURNING id, label`,
    [trimmed]
  );
  await syncBadgeMetafieldChoices((await listBadgePresets()).map((p) => p.label));
  return row;
}

export async function deleteBadgePreset(id: number): Promise<void> {
  await query(`DELETE FROM badge_presets WHERE id = $1`, [id]);
  await syncBadgeMetafieldChoices((await listBadgePresets()).map((p) => p.label));
}
