import Link from "next/link";
import { listBadgePresets } from "@/lib/badges/presetsService";
import { BadgesManager } from "./BadgesManager";

export const dynamic = "force-dynamic";

export default async function BadgesPage() {
  const presets = await listBadgePresets();
  const password = process.env.ADMIN_PANEL_PASSWORD || "";

  return (
    <main style={{ maxWidth: 700, margin: "0 auto", padding: "32px 20px" }}>
      <Link href="/admin" style={{ color: "#6b7280", fontSize: 13 }}>
        ← Terug naar overzicht
      </Link>
      <h1 style={{ fontSize: 22, marginTop: 8 }}>Badges</h1>
      <p style={{ color: "#6b7280", marginTop: 0 }}>
        Beheer hier de vaste badge-teksten. Bij een product kun je er dan één aanklikken in plaats van steeds zelf te typen.
      </p>
      <BadgesManager initial={presets} password={password} />
    </main>
  );
}
