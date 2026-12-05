import PrintTestButton from "./PrintTestButton";

export const dynamic = "force-dynamic";

interface PrintTestPageProps {
  searchParams: Promise<{ password?: string }> | { password?: string };
}

export default async function PrintTestPage({ searchParams }: PrintTestPageProps) {
  const params = await searchParams;
  const password = params.password;
  const authorized = Boolean(process.env.ADMIN_PANEL_PASSWORD) && password === process.env.ADMIN_PANEL_PASSWORD;

  return (
    <main style={{ maxWidth: 560, margin: "0 auto", padding: "32px 20px" }}>
      <h1 style={{ fontSize: 22 }}>Print-test (factuur + label)</h1>
      <p style={{ color: "#6b7280" }}>
        Stuurt een dummy bestelling naar de printwachtrij. Het Windows-programma op Twans laptop pikt &apos;m op, opent de
        gebundelde PDF (factuur + label) in de standaard PDF-viewer, en opent het printmenu — zonder zelf te printen.
      </p>

      {!authorized && (
        <form style={{ marginTop: 24 }}>
          <input
            type="password"
            name="password"
            placeholder="Admin wachtwoord"
            style={{ padding: "10px 14px", borderRadius: 8, border: "1px solid #e7e9ec", fontSize: 14, marginRight: 8 }}
          />
          <button
            type="submit"
            style={{ padding: "10px 16px", borderRadius: 8, border: "none", background: "#f9858b", color: "#fff", fontWeight: 600, cursor: "pointer" }}
          >
            Inloggen
          </button>
        </form>
      )}

      {authorized && <PrintTestButton password={password!} />}
    </main>
  );
}
