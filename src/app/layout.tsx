import type { Metadata } from "next";
import Link from "next/link";
import { Barlow, Barlow_Condensed, IBM_Plex_Mono, Vazirmatn } from "next/font/google";
import "./globals.css";
import { Providers } from "@/components/Providers";
import { Navbar } from "@/components/Navbar";
import { FooterStoreLinks } from "@/components/StoreBadges";
import { getAppLinks } from "@/lib/app-links";
import { getDisplayCurrency } from "@/lib/currency.server";
import { SITE_URL } from "@/lib/site";
import { getLocale, getT } from "@/lib/i18n/server";
import { dirOf } from "@/lib/i18n/config";
import { LocaleProvider } from "@/lib/i18n/client";
import { shell } from "@/lib/i18n/messages/common";

const fontBody = Barlow({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-body",
  display: "swap",
});
const fontDisplay = Barlow_Condensed({
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  variable: "--font-display",
  display: "swap",
});
// Persian text. Loaded on every page but only applied under lang="fa" (globals.css).
const fontFa = Vazirmatn({
  subsets: ["arabic", "latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-fa",
  display: "swap",
});
const fontMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "HubWeld | Industrial Welding Parts, Distribution & Fabrication Network",
    template: "%s | HubWeld",
  },
  description: "HubWeld is the industrial welding parts and fabrication network for distributors, brokers, dealers, and system integrators. Search millions of welding parts, post jobs, and connect with certified welders globally.",
  keywords: [
    "HubWeld", "hub weld", "hubweld platform", "hub weld network",
    "welding parts distributor", "industrial welding network", "welding parts search",
    "certified welders", "mobile welding", "welding contractors", "fabrication network",
    "industrial welding", "emergency welding repair", "welding parts RFQ",
    "obsolete welding parts", "surplus welding stock", "welding BOM",
  ],
  alternates: { canonical: "/" },
  openGraph: {
    title: "HubWeld | Industrial Welding Parts & Fabrication Network",
    description: "Search millions of welding parts, connect with distributors, brokers, and certified welders worldwide. HubWeld is the platform built for real-world welding deadlines.",
    url: `${SITE_URL}/`,
    siteName: "HubWeld",
    type: "website",
  },
  twitter: { card: "summary_large_image", site: "@hubweld" },
  robots: { index: true, follow: true },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const currency = await getDisplayCurrency();
  const locale = await getLocale();
  const t = await getT(shell, locale);
  const appLinks = getAppLinks();
  const orgLd = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "HubWeld",
    alternateName: ["Hub Weld", "HubWeld Platform", "HubWeld Network"],
    url: `${SITE_URL}/`,
    logo: `${SITE_URL}/logo.png`,
    description: "HubWeld is an industrial welding parts and fabrication network connecting distributors, brokers, dealers, and system integrators with suppliers worldwide.",
    foundingDate: "2024",
    areaServed: ["United States", "Canada", "United Kingdom", "Australia", "Germany", "Netherlands", "UAE"],
    serviceType: [
      "Industrial Welding Parts Distribution",
      "Mobile Welding",
      "Certified Welding Staffing",
      "Emergency Weld Repair",
      "Obsolete Parts Sourcing",
      "Welding BOM Management",
      "Fabrication Network",
    ],
    sameAs: [
      "https://www.linkedin.com/company/hubweld",
      "https://twitter.com/hubweld",
    ],
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "customer support",
      availableLanguage: "English",
    },
  };
  const footerCols: { title: string; links: { label: string; href: string }[] }[] = [
    {
      title: t("colPlatform"),
      links: [
        { label: t("partsShop"), href: "/shop" },
        { label: t("jobBoard"), href: "/jobs" },
        { label: t("welderDirectory"), href: "/directory" },
        { label: t("blog"), href: "/blog" },
        { label: t("mobileApp"), href: "/app" },
      ],
    },
    {
      title: t("colSolutions"),
      links: [
        { label: t("forDistributors"), href: "/solutions/distributors" },
        { label: t("forBrokers"), href: "/solutions/brokers" },
        { label: t("forIntegrators"), href: "/solutions/integrators" },
      ],
    },
    {
      title: t("colCompany"),
      links: [
        { label: t("aboutUs"), href: "/about" },
        { label: t("ourProduct"), href: "/about/product" },
        { label: t("team"), href: "/about/team" },
      ],
    },
    {
      title: t("colGetStarted"),
      links: [
        { label: t("postJob"), href: "/jobs/new" },
        { label: t("joinWelder"), href: "/register?role=WELDER" },
        { label: t("sellSupplier"), href: "/register?role=SUPPLIER" },
        { label: t("signIn"), href: "/login" },
      ],
    },
  ];

  return (
    <html lang={locale} dir={dirOf(locale)} className={`${fontBody.variable} ${fontDisplay.variable} ${fontMono.variable} ${fontFa.variable}`}>
      <body className="font-sans antialiased">
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(orgLd) }} />
        <Providers>
          <LocaleProvider locale={locale}>
          <Navbar currency={currency} />
          <main className="mx-auto w-[min(1180px,calc(100%-32px))]">{children}</main>
          <footer className="mt-24 bg-ink-800">
            <div className="seam-red seam" aria-hidden />
            <div className="mx-auto w-[min(1180px,calc(100%-32px))] py-14">
              <div className="grid gap-10 md:grid-cols-[1.4fr_repeat(4,1fr)]">
                <div>
                  <div className="flex items-center gap-2.5">
                    <svg width="30" height="30" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
                      <rect width="100" height="100" fill="#D42B2B" />
                      <path d="M62 16 L34 50 L47 50 L38 84 L66 50 L53 50 Z" fill="white" />
                    </svg>
                    <span className="font-display text-xl font-bold uppercase tracking-machine text-slate-900">HubWeld</span>
                  </div>
                  <p className="mt-4 max-w-[26ch] text-sm leading-relaxed text-slate-600">
                    {t("footerTagline")}
                  </p>
                  <div className="mt-6">
                    <h3 className="font-mono text-[11px] font-semibold uppercase tracking-machine text-slate-500">{t("getTheApp")}</h3>
                    <div className="mt-3">
                      <FooterStoreLinks links={appLinks} />
                    </div>
                  </div>
                </div>
                {footerCols.map((col) => (
                  <nav key={col.title} aria-label={col.title}>
                    <h3 className="font-mono text-[11px] font-semibold uppercase tracking-machine text-slate-500">{col.title}</h3>
                    <ul className="mt-4 space-y-2.5">
                      {col.links.map((l) => (
                        <li key={l.href}>
                          <Link href={l.href} className="text-sm text-slate-600 transition-colors hover:text-slate-900">
                            {l.label}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </nav>
                ))}
              </div>
            </div>
            <div className="border-t border-slate-200">
              <div className="mx-auto flex w-[min(1180px,calc(100%-32px))] flex-wrap items-center justify-between gap-2 py-5 font-mono text-[11px] uppercase tracking-wider text-slate-500">
                <span>{t("copyright", { year: String(new Date().getFullYear()) })}</span>
                <span className="flex gap-4">
                  <Link href="/privacy" className="hover:text-slate-900">{t("privacy")}</Link>
                  <Link href="/terms" className="hover:text-slate-900">{t("terms")}</Link>
                </span>
                <span className="hidden md:block">{t("serving")}</span>
              </div>
            </div>
          </footer>
          </LocaleProvider>
        </Providers>
      </body>
    </html>
  );
}
