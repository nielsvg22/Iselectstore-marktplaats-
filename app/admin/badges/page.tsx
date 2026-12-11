import { listBadgePresets } from "@/lib/badges/presetsService";
import { BadgesManager } from "./BadgesManager";

export const dynamic = "force-dynamic";

export default async function BadgesPage() {
  const presets = await listBadgePresets();
  const password = process.env.ADMIN_PANEL_PASSWORD || "";

  // <s-page> (rendered inside BadgesManager) provides its own heading,
  // back-link and surrounding chrome, so no extra <main>/<h1> wrapper here.
  return <BadgesManager initial={presets} password={password} />;
}
