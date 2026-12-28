import { MollieReturnClient } from "./MollieReturnClient";

export const dynamic = "force-dynamic";

export default async function MollieReturnPage({ searchParams }: { searchParams: Promise<{ reference?: string }> }) {
  const { reference } = await searchParams;
  return <MollieReturnClient reference={reference ?? ""} />;
}
