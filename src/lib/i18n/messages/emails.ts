import { defineMessages } from "../translate";

/**
 * Transactional email copy, sent in the recipient's User.locale. Emails to the
 * ops address stay English and do not use these. Strings are plain text: the
 * HTML renderer escapes them and fills placeholders with escaped values.
 */

/** Shared chrome: footer, items table, ship-to block. */
export const emailLayout = defineMessages({
  en: {
    tagline: "Certified Welding & Fabrication Network",
    shop: "Shop",
    jobs: "Jobs",
    welders: "Welders",
    items: "Items",
    qty: "Qty {n}",
    subtotal: "Subtotal",
    shipping: "Shipping",
    tax: "Tax",
    total: "Total",
    totalCad: "Total (CAD)",
    shipTo: "Ship to",
    itemLine: "{qty} x {name} — {amount}",
  },
  fa: {
    tagline: "شبکهٔ تأییدشدهٔ جوشکاری و ساخت",
    shop: "فروشگاه",
    jobs: "فرصت‌های شغلی",
    welders: "جوشکاران",
    items: "اقلام",
    qty: "تعداد {n}",
    subtotal: "جمع جزء",
    shipping: "هزینهٔ ارسال",
    tax: "مالیات",
    total: "جمع کل",
    totalCad: "جمع کل (CAD)",
    shipTo: "نشانی ارسال",
    itemLine: "{qty} × {name}: {amount}",
  },
});

/** Order received (buyer) and new order (supplier). */
export const orderEmails = defineMessages({
  en: {
    buyerSubject: "HubWeld order {ref} received",
    buyerPreheader: "We have your order {ref}. Nothing has been charged — our team will contact you to arrange payment.",
    buyerHeading: "Order {ref} received",
    buyerThanks: "Thanks, {name}. Your order is recorded and reserved.",
    gatewayTitle: "Card payments are temporarily unavailable",
    gatewayBody:
      "Our payment gateway is being reconnected, so nothing has been charged and no card details were stored. A member of our team will contact you shortly to confirm the order and arrange payment — by invoice, transfer, or card over the phone, whichever suits you.",
    gatewayTitleText: "CARD PAYMENTS ARE TEMPORARILY UNAVAILABLE",
    gatewayText:
      "Our payment gateway is being reconnected, so nothing has been charged and no\ncard details were stored. A member of our team will contact you shortly to\nconfirm the order and arrange payment.",
    askedLabel: "You asked us to:",
    askedNet30: "invoice you on Net 30 terms (subject to account approval)",
    askedContact: "contact you to arrange payment",
    askedNet30Line: "You asked us to invoice you on Net 30 terms (subject to account approval).",
    askedContactLine: "You asked us to contact you to arrange payment.",
    notesLabel: "Your notes:",
    viewOrder: "View your order",
    viewOrderText: "View your order: {link}",
    replyHint: "Need to change something? Reply to this email and we will pick it up.",
    itemsText: "Items:",
    shipToText: "Ship to: {address}",

    supplierSubject: "HubWeld: new order {ref}",
    supplierPreheader: "Order {ref} includes {n} of your item(s).",
    supplierHeading: "New order {ref}",
    supplierLead: "{name} — an order has come in that includes your items.",
    doNotShipTitle: "Do not ship yet",
    doNotShipBody: "Payment is being arranged directly with the buyer while our gateway is reconnected. We will confirm before you dispatch.",
    doNotShipText: "DO NOT SHIP YET — payment is being arranged with the buyer directly.",
    openOrder: "Open order",
  },
  fa: {
    buyerSubject: "سفارش {ref} در HubWeld ثبت شد",
    buyerPreheader: "سفارش {ref} به دست ما رسید. مبلغی کسر نشده است و همکاران ما برای هماهنگی پرداخت با شما تماس می‌گیرند.",
    buyerHeading: "سفارش {ref} ثبت شد",
    buyerThanks: "{name}، سپاسگزاریم. سفارش شما ثبت و رزرو شد.",
    gatewayTitle: "پرداخت با کارت موقتاً در دسترس نیست",
    gatewayBody:
      "درگاه پرداخت در حال اتصال دوباره است، بنابراین مبلغی کسر نشده و هیچ اطلاعات کارتی ذخیره نشده است. یکی از همکاران ما به‌زودی با شما تماس می‌گیرد تا سفارش را تأیید و پرداخت را هماهنگ کند؛ با فاکتور، حواله یا پرداخت کارتی تلفنی، هر کدام که برایتان راحت‌تر است.",
    gatewayTitleText: "پرداخت با کارت موقتاً در دسترس نیست",
    gatewayText:
      "درگاه پرداخت در حال اتصال دوباره است، بنابراین مبلغی کسر نشده و هیچ اطلاعات کارتی ذخیره نشده است. یکی از همکاران ما به‌زودی برای تأیید سفارش و هماهنگی پرداخت با شما تماس می‌گیرد.",
    askedLabel: "درخواست شما:",
    askedNet30: "صدور فاکتور با مهلت پرداخت ۳۰ روزه (منوط به تأیید حساب)",
    askedContact: "تماس با شما برای هماهنگی پرداخت",
    askedNet30Line: "درخواست کرده‌اید فاکتور با مهلت پرداخت ۳۰ روزه صادر شود (منوط به تأیید حساب).",
    askedContactLine: "درخواست کرده‌اید برای هماهنگی پرداخت با شما تماس بگیریم.",
    notesLabel: "یادداشت شما:",
    viewOrder: "مشاهدهٔ سفارش",
    viewOrderText: "مشاهدهٔ سفارش: {link}",
    replyHint: "تغییری لازم است؟ به همین ایمیل پاسخ دهید تا پیگیری کنیم.",
    itemsText: "اقلام:",
    shipToText: "نشانی ارسال: {address}",

    supplierSubject: "HubWeld: سفارش تازهٔ {ref}",
    supplierPreheader: "سفارش {ref} شامل {n} قلم از کالاهای شماست.",
    supplierHeading: "سفارش تازهٔ {ref}",
    supplierLead: "{name}، سفارشی رسیده است که کالاهای شما را در بر دارد.",
    doNotShipTitle: "هنوز ارسال نکنید",
    doNotShipBody: "تا اتصال دوبارهٔ درگاه، پرداخت مستقیم با خریدار هماهنگ می‌شود. پیش از ارسال، تأیید ما را دریافت می‌کنید.",
    doNotShipText: "هنوز ارسال نکنید. پرداخت مستقیم با خریدار در حال هماهنگی است.",
    openOrder: "باز کردن سفارش",
  },
});

/** Team invitation and the admin's approval decision. */
export const teamEmails = defineMessages({
  en: {
    inviteSubject: "{inviter} invited you to {org} on HubWeld",
    invitePreheader: "Join {org} on HubWeld",
    inviteHeading: "You're invited",
    inviteLead: "{inviter} invited you to join {org} on HubWeld, to buy and sell for the company with your own sign-in.",
    inviteSignIn: "Sign in, or create an account, with {email}, then accept.",
    inviteAccept: "Accept invitation",
    inviteExpiry: "The link works until {date}. If you were not expecting this, ignore it.",
    inviteLeadText: "{inviter} invited you to join {org} on HubWeld.",
    inviteSignInText: "Sign in or create an account with {email}, then accept:",

    approvedSubjectBuy: "{org} is approved to buy on HubWeld",
    approvedSubjectSell: "{org} is approved to sell on HubWeld",
    refusedSubject: "About your HubWeld application for {org}",
    approvedHeading: "You're approved",
    refusedHeading: "Application not approved",
    approvedLeadBuy: "{name}, {org} can now check out, post part requests and award quotes.",
    approvedLeadSell: "{name}, {org} can now publish products and quote on part requests.",
    refusedLead: "{name}, we could not approve {org} on HubWeld yet.",
    approvedTextBuy: "{name}, {org} can now buy on HubWeld.",
    approvedTextSell: "{name}, {org} can now sell on HubWeld.",
    goShop: "Go to the shop",
    openSupplierDashboard: "Open the supplier dashboard",
    contactUs: "Contact us",
  },
  fa: {
    inviteSubject: "{inviter} شما را به {org} در HubWeld دعوت کرده است",
    invitePreheader: "به {org} در HubWeld بپیوندید",
    inviteHeading: "دعوت به عضویت",
    inviteLead: "{inviter} از شما دعوت کرده است به {org} در HubWeld بپیوندید تا با حساب کاربری خودتان برای این شرکت خرید و فروش کنید.",
    inviteSignIn: "با {email} وارد شوید یا ثبت‌نام کنید، سپس دعوت را بپذیرید.",
    inviteAccept: "پذیرش دعوت",
    inviteExpiry: "این پیوند تا {date} معتبر است. اگر انتظار این دعوت را نداشتید، آن را نادیده بگیرید.",
    inviteLeadText: "{inviter} از شما دعوت کرده است به {org} در HubWeld بپیوندید.",
    inviteSignInText: "با {email} وارد شوید یا ثبت‌نام کنید، سپس دعوت را بپذیرید:",

    approvedSubjectBuy: "خرید {org} در HubWeld تأیید شد",
    approvedSubjectSell: "فروش {org} در HubWeld تأیید شد",
    refusedSubject: "دربارهٔ درخواست {org} در HubWeld",
    approvedHeading: "درخواست شما تأیید شد",
    refusedHeading: "درخواست تأیید نشد",
    approvedLeadBuy: "{name}، {org} اکنون می‌تواند خرید را تکمیل کند، درخواست قطعه ثبت کند و پیشنهادها را واگذار کند.",
    approvedLeadSell: "{name}، {org} اکنون می‌تواند محصول منتشر کند و برای درخواست‌های قطعه پیشنهاد قیمت بدهد.",
    refusedLead: "{name}، هنوز نتوانسته‌ایم {org} را در HubWeld تأیید کنیم.",
    approvedTextBuy: "{name}، {org} اکنون می‌تواند در HubWeld خرید کند.",
    approvedTextSell: "{name}، {org} اکنون می‌تواند در HubWeld بفروشد.",
    goShop: "رفتن به فروشگاه",
    openSupplierDashboard: "باز کردن داشبورد تأمین‌کننده",
    contactUs: "تماس با ما",
  },
});

/** Request Board: invitation to quote and the buyer's "request closed". */
export const sourcingEmails = defineMessages({
  en: {
    inviteSubject: "Invitation to quote: {label}",
    inviteHeading: "You're invited to quote",
    inviteLead: "A buyer asked your company to quote on {title} ({label}).",
    inviteCloses: "Quotes close {date}. If you can't help, decline with a reason so the buyer can move on.",
    inviteClosesShort: "Quotes close {date}.",
    openRequest: "Open the request",

    closedSubjectOne: "{n} quote for \"{title}\"",
    closedSubjectMany: "{n} quotes for \"{title}\"",
    closedPreheaderOne: "Your request has closed with {n} quote.",
    closedPreheaderMany: "Your request has closed with {n} quotes.",
    closedHeading: "Your request has closed",
    closedBodyOne: "{name}, suppliers sent {n} quote for {title}. Compare them side by side and award one within {days} days; after that the request is cancelled.",
    closedBodyMany: "{name}, suppliers sent {n} quotes for {title}. Compare them side by side and award one within {days} days; after that the request is cancelled.",
    closedTextOne: "Suppliers sent {n} quote for \"{title}\". Compare them and award one within {days} days: {link}",
    closedTextMany: "Suppliers sent {n} quotes for \"{title}\". Compare them and award one within {days} days: {link}",
    compareQuotes: "Compare quotes",
  },
  fa: {
    inviteSubject: "دعوت به ارائهٔ پیشنهاد قیمت: {label}",
    inviteHeading: "دعوت به ارائهٔ پیشنهاد قیمت",
    inviteLead: "خریداری از شرکت شما خواسته است برای {title} ({label}) پیشنهاد قیمت بدهید.",
    inviteCloses: "مهلت پیشنهادها {date} به پایان می‌رسد. اگر نمی‌توانید کمک کنید، با ذکر دلیل رد کنید تا خریدار سراغ گزینه‌های دیگر برود.",
    inviteClosesShort: "مهلت پیشنهادها {date} به پایان می‌رسد.",
    openRequest: "باز کردن درخواست",

    closedSubjectOne: "{n} پیشنهاد قیمت برای «{title}»",
    closedSubjectMany: "{n} پیشنهاد قیمت برای «{title}»",
    closedPreheaderOne: "درخواست شما با {n} پیشنهاد قیمت بسته شد.",
    closedPreheaderMany: "درخواست شما با {n} پیشنهاد قیمت بسته شد.",
    closedHeading: "درخواست شما بسته شد",
    closedBodyOne: "{name}، تأمین‌کنندگان {n} پیشنهاد قیمت برای {title} فرستاده‌اند. آن را بررسی کنید و ظرف {days} روز واگذار کنید؛ پس از آن درخواست لغو می‌شود.",
    closedBodyMany: "{name}، تأمین‌کنندگان {n} پیشنهاد قیمت برای {title} فرستاده‌اند. آن‌ها را کنار هم مقایسه کنید و ظرف {days} روز یکی را واگذار کنید؛ پس از آن درخواست لغو می‌شود.",
    closedTextOne: "تأمین‌کنندگان {n} پیشنهاد قیمت برای «{title}» فرستاده‌اند. ظرف {days} روز آن را بررسی و واگذار کنید: {link}",
    closedTextMany: "تأمین‌کنندگان {n} پیشنهاد قیمت برای «{title}» فرستاده‌اند. آن‌ها را مقایسه کنید و ظرف {days} روز یکی را واگذار کنید: {link}",
    compareQuotes: "مقایسهٔ پیشنهادها",
  },
});

/** Surplus auction notices sent by email. */
export const auctionEmails = defineMessages({
  en: {
    wonSubject: "You won: {title}",
    wonHeading: "Your bid won",
    wonLead: "The seller accepted your bid on \"{title}\".",
    wonNext: "Confirm the delivery details within 3 days so HubWeld can invoice the order.",
    wonCta: "Confirm delivery details",

    closedSubject: "Bidding closed: {title}",
    closedHeading: "Your lot has closed",
    closedLeadOne: "\"{title}\" closed with {n} bid.",
    closedLeadMany: "\"{title}\" closed with {n} bids.",
    closedChoose: "Choose a winner by {date}, or the lot ends unsold and reserved stock returns.",
    closedNoBids: "Nobody bid. You can list it again with a lower opening bid.",
    closedCta: "See the bids",
  },
  fa: {
    wonSubject: "برندهٔ مزایده شدید: {title}",
    wonHeading: "پیشنهاد شما برنده شد",
    wonLead: "فروشنده پیشنهاد شما را برای «{title}» پذیرفت.",
    wonNext: "جزئیات تحویل را ظرف ۳ روز تأیید کنید تا HubWeld فاکتور سفارش را صادر کند.",
    wonCta: "تأیید جزئیات تحویل",

    closedSubject: "مزایده بسته شد: {title}",
    closedHeading: "مزایدهٔ بستهٔ شما تمام شد",
    closedLeadOne: "مزایدهٔ «{title}» با {n} پیشنهاد بسته شد.",
    closedLeadMany: "مزایدهٔ «{title}» با {n} پیشنهاد بسته شد.",
    closedChoose: "تا {date} برنده را انتخاب کنید؛ وگرنه بسته بدون فروش پایان می‌یابد و موجودی رزروشده برمی‌گردد.",
    closedNoBids: "کسی پیشنهاد نداد. می‌توانید آن را با پیشنهاد شروع پایین‌تر دوباره عرضه کنید.",
    closedCta: "مشاهدهٔ پیشنهادها",
  },
});
