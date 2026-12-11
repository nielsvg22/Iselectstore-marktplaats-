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
  return <PrintMobileClient />;
}
