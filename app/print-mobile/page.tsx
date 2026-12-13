import { cookies } from "next/headers";
import { printSessionCookie, validPrintToken } from "@/lib/printMobile/access";
import { PrintMobileClient } from "./PrintMobileClient";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "PostNL-print (test)",
  manifest: "/print-mobile-manifest.json",
  other: {
    "apple-mobile-web-app-capable": "yes",
    "apple-mobile-web-app-status-bar-style": "black-translucent",
  },
};

export default function PrintMobilePage() {
  if (!validPrintToken(cookies().get(printSessionCookie)?.value, "session")) {
    return <main style={{ padding: 24 }}><h1>PostNL-print (test)</h1><p>Open je persoonlijke printlink om verder te gaan.</p></main>;
  }
  return <PrintMobileClient />;
}
