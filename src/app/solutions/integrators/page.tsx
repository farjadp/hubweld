import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Zap, Search, Archive, FileSpreadsheet, MapPin } from "lucide-react";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "For System Integrators | HubWeld – Industrial Welding Parts & BOM Sourcing",
  description: "HubWeld helps system integrators source welding parts: search supplier stock, post one multi-line RFQ for your bill of materials, compare quotes with lead times, and buy surplus. Always have a Plan B.",
  keywords: [
    "system integrator welding parts", "welding BOM sourcing", "industrial welding components",
    "emergency welding parts replacement", "obsolete welding components", "surplus welding parts",
    "bill of materials welding", "multi-line RFQ welding parts", "welding parts RFQ system integrator",
    "international welding supplier", "welding parts USA", "welding parts Canada",
    "find local welding suppliers", "welding parts abroad", "industrial automation welding",
  ],
  alternates: { canonical: "/solutions/integrators" },
  openGraph: {
    title: "For System Integrators | HubWeld – Always Have a Plan B for Welding Parts",
    description: "Post your BOM as one request, get quotes with lead times from verified suppliers, and search supplier stock — one platform built for system integrators.",
    url: `${SITE_URL}/solutions/integrators`,
    siteName: "HubWeld",
    type: "website",
  },
  twitter: { card: "summary_large_image" },
};

const features = [
  {
    icon: Zap,
    tag: "Emergency",
    title: "Emergency replacements.",
    body: "Time is money, especially in a breakdown. Delivery from the manufacturer can take days or weeks. Search the stock that suppliers list on HubWeld by name or brand, and if the part isn't listed, post a request: suppliers quote with price and lead time, and you pick the fastest.",
    cta: { label: "Find Parts Fast", href: "/shop" },
    img: "https://images.unsplash.com/photo-1572981779307-38b8cabb2407?w=900&q=80",
    imgAlt: "Industrial welder performing emergency repair with bright arc flash",
    reverse: false,
  },
  {
    icon: Search,
    tag: "Obsolete Parts",
    title: "Obsolete part, discontinued production.",
    body: "A customer needs a part that is no longer made. Post a request with the brand and part number, say whether you accept a substitute, and let suppliers who still hold the part, or an equivalent, quote for it. Each quote shows what is offered, its condition and its lead time.",
    cta: { label: "Post a Request", href: "/requests/new" },
    img: "https://images.unsplash.com/photo-1565043589221-1a6fd9ae45c7?w=900&q=80",
    imgAlt: "Welding electrodes and industrial parts organized on workshop shelves",
    reverse: true,
  },
  {
    icon: Archive,
    tag: "Surplus Stock",
    title: "Surplus stock, leftover from previous projects.",
    body: "Some parts are only sold in bulk, even when you need one. Suppliers on HubWeld list surplus and leftover stock alongside their regular catalogue, so a single unit may be one search away. Got leftovers yourself? Apply as a supplier and list the parts you no longer need.",
    cta: { label: "Buy or Sell Surplus", href: "/shop" },
    img: "https://images.unsplash.com/photo-1553413077-190dd305871c?w=900&q=80",
    imgAlt: "Surplus welding wire spools and industrial components in warehouse",
    reverse: false,
  },
  {
    icon: FileSpreadsheet,
    tag: "Bill of Materials",
    title: "Bill of materials – managed from one place.",
    body: "The drawing is done and now you need the parts. Instead of emailing a dozen suppliers, put your bill of materials into one request: up to 50 lines, each with brand, part number, quantity and the conditions you accept. Approved suppliers quote line by line with price and lead time, and you award the best quote in one click.",
    cta: { label: "Post Your BOM", href: "/requests/new" },
    img: "https://images.unsplash.com/photo-1581094794329-c8112a89af12?w=900&q=80",
    imgAlt: "Welding engineer reviewing technical blueprints in industrial facility",
    reverse: true,
  },
  {
    icon: MapPin,
    tag: "Global Projects",
    title: "Doing a project abroad? Find the nearest suppliers.",
    body: "Working on a site in another country makes shipping parts from home slow. Browse the supplier directory, or post a request with the site's city and country and the Incoterm you need, so suppliers quote for delivery to where the work is.",
    cta: { label: "Find Local Suppliers", href: "/directory" },
    img: "https://images.unsplash.com/photo-1565193566173-7a0ee3dbe261?w=900&q=80",
    imgAlt: "Global welding distribution network and industrial logistics",
    reverse: false,
  },
];

const stats = [
  { value: "Plan B", label: "Always Ready" },
  { value: "50 lines", label: "Per Request" },
  { value: "Global", label: "Supplier Network" },
  { value: "Verified", label: "Suppliers" },
];

const faqLd = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: [
    {
      "@type": "Question",
      name: "Can system integrators send a whole bill of materials (BOM) for quotes on HubWeld?",
      acceptedAnswer: { "@type": "Answer", text: "Yes. Post one request with up to 50 lines, each with brand, part number, quantity and accepted conditions. Approved suppliers quote line by line with price and lead time, and you award the quote you want." },
    },
    {
      "@type": "Question",
      name: "How does HubWeld help with emergency welding part replacements?",
      acceptedAnswer: { "@type": "Answer", text: "Search the stock suppliers list on HubWeld, or post a request and let suppliers quote with their lead time, so you can pick the one that ships soonest." },
    },
    {
      "@type": "Question",
      name: "Can I find welding suppliers near an international project site?",
      acceptedAnswer: { "@type": "Answer", text: "Yes. Post a request with the site's city and country and the Incoterm you need, and suppliers quote for delivery there. You can also browse the supplier directory." },
    },
    {
      "@type": "Question",
      name: "Can system integrators buy and sell surplus welding parts on HubWeld?",
      acceptedAnswer: { "@type": "Answer", text: "Yes. Suppliers list surplus stock in the shop alongside their catalogue, and a company with leftover parts can apply for a supplier account to list them." },
    },
    {
      "@type": "Question",
      name: "Can I source obsolete or discontinued welding components on HubWeld?",
      acceptedAnswer: { "@type": "Answer", text: "Post a request with the brand and part number and say whether you accept a substitute. Suppliers who hold the part or an equivalent can quote, and each quote states the condition and lead time." },
    },
  ],
};

const serviceAreaLd = {
  "@context": "https://schema.org",
  "@type": "Service",
  name: "HubWeld System Integrator Solutions",
  provider: { "@type": "Organization", name: "HubWeld", url: SITE_URL },
  description: "Industrial welding parts sourcing for system integrators: multi-line RFQs for a bill of materials, supplier quotes with lead times, surplus stock and a supplier directory.",
  areaServed: ["United States", "Canada", "United Kingdom", "Australia", "Germany", "Netherlands", "UAE"],
  serviceType: ["BOM Parts Sourcing", "Welding Parts RFQ", "Surplus Stock", "Obsolete Parts Sourcing", "Supplier Directory"],
};

export default function IntegratorsPage() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(serviceAreaLd) }} />
      {/* ── HERO ── */}
      <section className="relative overflow-hidden rounded-2xl">
        <div className="relative h-[52vh] min-h-[380px] w-full">
          <Image
            src="https://images.unsplash.com/photo-1504328345606-18bbc8c9d7d1?w=1600&q=80"
            alt="Professional welder at work in industrial fabrication facility"
            fill
            priority
            className="object-cover object-center"
            unoptimized
          />
          <div className="absolute inset-0 bg-gradient-to-r from-ink-900/95 via-ink-900/70 to-ink-900/25" />
          <div className="absolute inset-0 bg-gradient-to-t from-ink-900 via-transparent to-transparent" />
          <div className="absolute inset-0 flex items-center px-10 md:px-16">
            <div className="max-w-2xl">
              <span className="section-label mb-4 block">Solutions</span>
              <h1 className="text-4xl font-black leading-tight tracking-tight text-slate-900 md:text-6xl">
                For <span className="text-brand">System Integrators</span>
              </h1>
              <p className="mt-4 max-w-lg text-lg text-slate-700">
                Always have plan B when searching for products. Concrete business solutions built around the way you work.
              </p>
              <div className="mt-7 flex flex-wrap gap-3">
                <Link href="/shop" className="btn-primary">
                  Search Parts <ArrowRight size={18} />
                </Link>
                <Link href="/register" className="btn-secondary">
                  Join the Network
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── INTRO BAND ── */}
      <section className="my-6 rounded-xl border border-slate-200 bg-white px-8 py-7 md:px-12">
        <p className="max-w-3xl text-base leading-relaxed text-slate-600">
          We built HubWeld around the way system integrators source parts: under time pressure, from many suppliers, often for a part that is hard to find. Here is how it helps day to day:
        </p>
      </section>

      {/* ── STATS BAR ── */}
      <section className="mb-6 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-slate-200 bg-slate-100 md:grid-cols-4">
        {stats.map(({ value, label }) => (
          <div key={label} className="flex flex-col items-center gap-1 bg-white px-6 py-5 text-center">
            <span className="text-2xl font-black text-brand">{value}</span>
            <span className="text-xs uppercase tracking-widest text-slate-500">{label}</span>
          </div>
        ))}
      </section>

      {/* ── FEATURES ── */}
      <div className="space-y-6">
        {features.map(({ icon: Icon, tag, title, body, cta, img, imgAlt, reverse }) => (
          <section
            key={tag}
            className={`group flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white md:flex-row ${reverse ? "md:flex-row-reverse" : ""}`}
          >
            {/* Image */}
            <div className="relative min-h-[260px] w-full shrink-0 md:w-[45%]">
              <Image
                src={img}
                alt={imgAlt}
                fill
                className="object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                unoptimized
              />
              <div className={`absolute inset-0 ${reverse ? "bg-gradient-to-l" : "bg-gradient-to-r"} from-transparent to-[#111315]/60`} />
            </div>

            {/* Content */}
            <div className="flex flex-col justify-center gap-4 px-8 py-10 md:px-12">
              <div className="inline-flex w-fit items-center gap-2 rounded border border-red-600/30 bg-red-600/10 px-3 py-1">
                <Icon size={13} className="text-brand" />
                <span className="text-xs font-black uppercase tracking-widest text-brand">{tag}</span>
              </div>
              <h2 className="text-2xl font-black leading-snug tracking-tight text-slate-900 md:text-3xl">{title}</h2>
              <p className="max-w-lg text-sm leading-relaxed text-slate-600">{body}</p>
              <Link
                href={cta.href}
                className="mt-2 inline-flex w-fit items-center gap-2 text-sm font-bold text-brand transition-colors hover:text-brand-light"
              >
                {cta.label} <ArrowRight size={15} />
              </Link>
            </div>
          </section>
        ))}
      </div>

      {/* ── CTA FOOTER ── */}
      <section className="relative my-8 overflow-hidden rounded-2xl">
        <div className="relative h-56 w-full">
          <Image
            src="https://images.unsplash.com/photo-1565043589221-1a6fd9ae45c7?w=1600&q=80"
            alt="Industrial welding and fabrication workshop"
            fill
            className="object-cover object-center"
            unoptimized
          />
          <div className="absolute inset-0 bg-ink-900/80" />
          <div className="absolute inset-0 flex items-center justify-center text-center">
            <div>
              <h2 className="text-2xl font-black text-slate-900 md:text-4xl">
                Always have a Plan B.
              </h2>
              <p className="mt-2 text-slate-600">
                Search supplier stock or send your whole BOM for quotes, and stop chasing parts by email.
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-3">
                <Link href="/register" className="btn-primary">Create Free Account <ArrowRight size={16} /></Link>
                <Link href="/shop" className="btn-secondary">Browse Parts</Link>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
