import Link from "next/link";
import { getPostnlSettings } from "@/lib/postnl/settingsService";
import { PostnlSettingsForm } from "./PostnlSettingsForm";

export const dynamic = "force-dynamic";

export default async function PostnlSettingsPage() {
  const settings = await getPostnlSettings();
  const keyStatus = {
    sandboxKeyConfigured: Boolean(process.env.POSTNL_SANDBOX_API_KEY),
    productionKeyConfigured: Boolean(process.env.POSTNL_API_KEY),
    productionRightsConfirmed: process.env.POSTNL_PRODUCTION_RIGHTS_CONFIRMED === "true",
  };

  return (
    <main style={{ maxWidth: 760, margin: "0 auto", padding: "32px 20px" }}>
      <Link href="/admin" style={{ color: "#6b7280", fontSize: 13 }}>
        ← Terug naar overzicht
      </Link>
      <h1 style={{ fontSize: 22, marginTop: 8 }}>PostNL-verzending instellingen</h1>
      <p style={{ color: "#6b7280", marginTop: 0 }}>
        Configuratie voor de eigen PostNL-integratie (verzekering, ontvangstcode, labelformaat). De API-sleutels zelf
        staan nooit hier, maar uitsluitend als server-side environment variables in Coolify.
      </p>
      <PostnlSettingsForm initial={settings} keyStatus={keyStatus} />
    </main>
  );
}
