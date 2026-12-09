import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { makeUser } from "./factory";

type Sent = { to: string | string[]; subject: string; html: string; text: string };
const sent: Sent[] = [];
vi.mock("@/lib/email", async (orig) => ({
  ...(await orig<typeof import("@/lib/email")>()),
  sendMailSafe: vi.fn(async (m: Sent) => {
    sent.push(m);
  }),
}));

const { layout, itemsTable, htmlT } = await import("@/lib/email-templates");
const { sendOrderReceivedToBuyer, sendOrderAlertToSupplier } = await import("@/lib/order-emails");
const { email } = await import("@/lib/auction-notify");
const { sendInvitationEmail } = await import("@/lib/org-emails");
const { orderEmails } = await import("@/lib/i18n/messages/emails");

const PERSIAN = /[؀-ۿ]/;

const order = {
  id: "order1",
  reference: "#ABCD1234",
  buyerName: "Sara Ahmadi",
  buyerEmail: "buyer@test.local",
  paymentMethod: "contact" as const,
  currency: "CAD" as const,
  items: [{ name: "MIG torch <350A>", quantity: 2, priceCents: 12_500, supplier: "Arc Supply" }],
  subtotalCents: 25_000,
  shippingCents: 1_500,
  taxCents: 3_445,
  totalCents: 29_945,
  ship: { name: "Sara", company: "Co", address: "1 King St", city: "Toronto", region: "ON", postal: "M5H", country: "CA", phone: "555" },
  notes: "",
};

beforeEach(() => {
  sent.length = 0;
});

describe("email layout", () => {
  it("is right-to-left Persian for fa", () => {
    const html = layout({ locale: "fa", preheader: "p", heading: "سلام", body: "<p>x</p>" });
    expect(html).toContain('<html lang="fa" dir="rtl">');
    expect(html).toMatch(/<table[^>]*dir="rtl"/);
    expect(html).toContain("text-align:right;");
    expect(html).toContain("Vazirmatn,Tahoma,Arial,sans-serif");
    expect(html).toContain("padding-left:10px");
    // No tracking or capitals on the Persian heading.
    expect(html).toMatch(/<h1 style="[^"]*font-weight:700;color/);
  });

  it("stays left-to-right English by default", () => {
    const html = layout({ preheader: "p", heading: "Hello", body: "" });
    expect(html).toContain('<html lang="en"><head>');
    expect(html).not.toContain('dir="rtl"');
    expect(html).toContain("padding-right:10px");
    expect(html).toContain("Certified Welding &amp; Fabrication Network");
  });

  it("translates the items table and aligns amounts to the start in Persian", () => {
    const html = itemsTable(order.items, order, "fa");
    expect(html).toContain("تعداد ۲");
    expect(html).toContain("جمع کل (CAD)");
    expect(html).toContain('align="left"');
    expect(html).toContain("<bdi>MIG torch &lt;350A&gt;</bdi>");
  });

  it("escapes variables in HTML copy", () => {
    const h = htmlT(orderEmails, "en");
    expect(h("buyerThanks", { name: "<b>Eve</b>" })).toBe("Thanks, &lt;b&gt;Eve&lt;/b&gt;. Your order is recorded and reserved.");
  });
});

describe("order emails", () => {
  it("writes to a Persian buyer in Persian", async () => {
    await sendOrderReceivedToBuyer({ ...order, buyerLocale: "fa" });
    expect(sent).toHaveLength(1);
    const m = sent[0];
    // The ref is wrapped in Unicode isolates so "#" stays on its side in RTL.
    expect(m.subject).toBe("سفارش \u2068#ABCD1234\u2069 در HubWeld ثبت شد");
    expect(m.html).toContain('lang="fa" dir="rtl"');
    expect(m.html).toContain("پرداخت با کارت موقتاً در دسترس نیست");
    expect(m.html).not.toContain("Thanks,");
    expect(m.text).toContain("سپاسگزاریم");
    expect(m.text).toContain("۲ × \u2068MIG torch <350A>\u2069:");
  });

  it("writes to an English buyer in English", async () => {
    await sendOrderReceivedToBuyer({ ...order, buyerLocale: "en" });
    const m = sent[0];
    expect(m.subject).toBe("HubWeld order #ABCD1234 received");
    expect(m.html).toContain('<html lang="en">');
    expect(m.html).not.toMatch(PERSIAN);
    expect(m.text).toContain("Thanks, Sara Ahmadi. Your order is recorded and reserved.");
    expect(m.text).toContain("  2 x MIG torch <350A> — ");
  });

  it("writes to each supplier in their own language", async () => {
    await sendOrderAlertToSupplier(order, { email: "s1@test.local", name: "Arc", items: order.items, locale: "fa" });
    await sendOrderAlertToSupplier(order, { email: "s2@test.local", name: "Arc", items: order.items });
    expect(sent[0].subject).toBe("HubWeld: سفارش تازهٔ \u2068#ABCD1234\u2069");
    expect(sent[1].subject).toBe("HubWeld: new order #ABCD1234");
  });
});

describe("invitation email", () => {
  it("follows the inviter's language and formats the date for it", async () => {
    await sendInvitationEmail({ to: "new@test.local", token: "t", organizationName: "Acme", inviterName: "Reza", expiresAt: new Date("2026-12-20T12:00:00Z"), locale: "fa" });
    expect(sent[0].subject).toContain("دعوت کرده است");
    expect(sent[0].text).toMatch(/[۰-۹]/);
  });
});

describe("auction notices", () => {
  it("groups recipients by locale and sends each their own email", async () => {
    const [a, b, c] = await Promise.all([makeUser(), makeUser(), makeUser()]);
    await prisma.user.updateMany({ where: { id: { in: [a.id, b.id] } }, data: { locale: "fa" } });

    await email([a.id, b.id, c.id], { kind: "closed", title: "Surplus wire", bids: 3, awardDeadline: new Date("2026-12-20T12:00:00Z") }, "/auctions/x");

    expect(sent).toHaveLength(3);
    expect(sent.every((m) => typeof m.to === "string")).toBe(true);
    const byTo = new Map(sent.map((m) => [m.to as string, m]));
    for (const u of [a, b]) {
      const m = byTo.get(u.email)!;
      expect(m.subject).toBe("مزایده بسته شد: \u2068Surplus wire\u2069");
      expect(m.html).toContain('dir="rtl"');
      expect(m.text).toContain("با ۳ پیشنهاد بسته شد");
    }
    // Same language, same rendering.
    expect(byTo.get(a.email)!.html).toBe(byTo.get(b.email)!.html);
    const en = byTo.get(c.email)!;
    expect(en.subject).toBe("Bidding closed: Surplus wire");
    expect(en.text).toContain('"Surplus wire" closed with 3 bids.');
    expect(en.html).not.toMatch(PERSIAN);
  });

  it("uses the singular in English for one bid", async () => {
    const u = await makeUser();
    await email([u.id], { kind: "closed", title: "Lot", bids: 1, awardDeadline: new Date() }, "/auctions/y");
    expect(sent[0].text).toContain('"Lot" closed with 1 bid.');
  });
});
