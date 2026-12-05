import { NextRequest, NextResponse } from "next/server";

// Apart token van ADMIN_PANEL_PASSWORD: dit token staat straks in een
// configbestand op Twans Windows-laptop, dus een ander geheim dan het
// wachtwoord dat mensen in het beheerpaneel gebruiken.
export function checkPrintAgentToken(req: NextRequest): NextResponse | null {
  const token = req.headers.get("x-print-agent-token");
  if (!process.env.PRINT_AGENT_TOKEN || token !== process.env.PRINT_AGENT_TOKEN) {
    return NextResponse.json({ error: "Ongeldig of ontbrekend agent-token." }, { status: 401 });
  }
  return null;
}
