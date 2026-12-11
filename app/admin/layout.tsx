import Script from "next/script";

export const metadata = {
  other: {
    "shopify-api-key": "db247c0b3b7c65f9b5d8d798ae30b925",
  },
};

// App Bridge's actual working mechanism for sidebar nav registration —
// picked up by app-bridge.js and moved into Shopify's real sidebar, never
// rendered visibly itself. (The newer <s-app-nav>/<s-link> web components
// rendered as plain unstyled inline text instead of being recognized —
// swapped out for this.) Not part of React's JSX.IntrinsicElements — cast
// rather than add a global .d.ts, since this is the only place it's used.
const UiNavMenu = "ui-nav-menu" as unknown as React.FC<React.PropsWithChildren<Record<string, unknown>>>;

const NAV_LINKS: { href: string; label: string }[] = [
  { href: "/admin", label: "Marktplaats" },
  { href: "/admin/inventory", label: "Voorraadmeldingen" },
  { href: "/admin/inkoopverklaringen", label: "Inkoopverklaringen" },
  { href: "/admin/quick-create", label: "Nieuw product" },
  { href: "/admin/goedgeplaatst", label: "GoedGeplaatst" },
  { href: "/admin/lifecycle", label: "28-dagen cleanup" },
  { href: "/admin/content-engine", label: "Content-kalender" },
  { href: "/admin/postnl", label: "PostNL verzenden" },
  { href: "/admin/badges", label: "Badges" },
];

/**
 * Registers this app's own entries in the Shopify Admin sidebar (nested
 * under its own row in the "Apps" section — Shopify does not allow apps to
 * add top-level sections like Producten/Klanten). Only takes effect when the
 * app is actually loaded embedded inside /admin/apps/... — opening these
 * routes directly (e.g. straight to this domain, outside Shopify) simply
 * renders the page without a nav, app-bridge.js no-ops outside an iframe.
 *
 * app-bridge.js does NOT reliably pick this up everywhere — confirmed on
 * the mobile Shopify Admin web view, where opening "Beheer" shows no sidebar
 * or tabs for it at all. So <UiNavMenu> stays (for the desktop case where
 * app-bridge DOES lift it into the real sidebar) but is paired with an
 * always-visible, styled tab bar using the same links, so navigation never
 * depends on app-bridge actually having picked it up.
 */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Script src="https://cdn.shopify.com/shopifycloud/app-bridge.js" strategy="afterInteractive" />
      {/* Shopify's own native-looking widgets (s-page/s-section/s-chip/s-badge/s-button/…) — the current, maintained replacement for the now-deprecated @shopify/polaris React package. Used by the Badges screen. */}
      <Script src="https://cdn.shopify.com/shopifycloud/polaris-1.js" strategy="afterInteractive" />
      <UiNavMenu style={{ display: "none" }}>
        {NAV_LINKS.map((link) => (
          <a key={link.href} href={link.href} rel={link.href === "/admin" ? "home" : undefined}>
            {link.label}
          </a>
        ))}
      </UiNavMenu>
      <nav
        style={{
          display: "flex", flexWrap: "wrap", gap: 8, padding: "12px 20px",
          background: "#fff", borderBottom: "1px solid #e7e9ec",
        }}
      >
        {NAV_LINKS.map((link) => (
          <a
            key={link.href}
            href={link.href}
            style={{
              padding: "6px 14px", borderRadius: 999, fontSize: 13.5, fontWeight: 600,
              color: "#1f3049", background: "#eef2f6", textDecoration: "none", whiteSpace: "nowrap",
            }}
          >
            {link.label}
          </a>
        ))}
      </nav>
      {children}
    </>
  );
}
