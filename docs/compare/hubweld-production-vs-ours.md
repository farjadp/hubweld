# مقایسهٔ HubWeld ما با HubWeld Production

تاریخ: ۸ دسامبر ۲۰۲۶ · نوع: فقط تحلیل؛ هیچ کد اپی تغییر نکرده است

## راهنمای مسیرها

- **ما:** مسیرها نسبت به ریشهٔ ریپوی `farjadp/hubweld` روی `origin/main` در کامیت `830b2dd` (v0.2.1) هستند.
- **آن‌ها:** مسیرها نسبت به ریشهٔ zip (`HubWeld Production.zip`) هستند:
  - `FL/` یعنی `HubWeld Production/HubWeld-Production-feat-landing/`، نسخهٔ جدیدتر و مبنای اصلی این گزارش.
  - `DP/` یعنی `HubWeld Production/HubWeld-Production-deploy/`.
- zip فقط خوانده شده است: هیچ چیزی از آن اجرا نشد، هیچ dependencyای نصب نشد و `manage.py` اجرا نشد. `node_modules`، `venv` و `dist` باز نشدند.
- هرجا جمله‌ای «قابل تعیین نیست» آمده، یعنی کد شاهدی برای آن ندارد.

---

## خلاصه در یک نگاه

| | ما | آن‌ها |
|---|---|---|
| استک | Next.js 14 App Router + Prisma + NextAuth، اپ Expo در `mobile/` | Django 5.1.3 + DRF با JWT در کوکی، فرانت Vue 3 روی قالب خریداری‌شدهٔ «Reback» (`FL/frontend/package.json`: `"name": "reback-vue"`)، لندینگ Django روی قالب Minia |
| صاحب حساب | **کاربر** (`User.role`) | **شرکت** (`Company`؛ کاربر عضو تیم یک شرکت است) |
| بازار | تجهیزات جوشکاری با قیمت ثابت، به‌علاوهٔ بازار کار جوشکاران | فقط B2B: موجودی قطعه با part number، و RFQ ← پیش‌فاکتور (Quote) ← سفارش |
| پول | CAD، فاکتور و ثبت پرداخت دستی (صرافی)، کمیسیون و تسویه با تأمین‌کننده | هیچ؛ نه درگاه، نه فاکتور، نه ثبت پرداخت. فقط «شرایط پرداخت» (پیش‌پرداخت یا pay-by-invoice با N روز) |
| تست | ۴ فایل vitest با ۴۴ تست | ۲ تست (فقط ساخت user و superuser) |
| استقرار | Docker روی Railway با `prisma migrate deploy` | `runserver` پشت Traefik (فایل‌های آرشیوی)، بدون gunicorn |

---

## الف) مدل کسب‌وکار و جریان‌های اصلی

### آن‌ها
**موقعیت‌یابی:** «B2B Platform for Industrial Welding Trade» (`FL/landing/templates/front/partials/content.html`). صفحه‌های لندینگ برای distributors، brokers and dealers، system integrators و industrial automation manufacturers (`FL/landing/frontpage/urls.py`).

**جریان ۱، خرید از موجودی (RFQ ← Quote ← Order):**
1. خریدار در موجودی همهٔ شرکت‌ها با part number، alternative PN، SKU یا GTIN جست‌وجو می‌کند (`FL/backend/product/apis.py:13-18`).
2. قطعه‌ها را به «سبد RFQ» شرکتش اضافه می‌کند (`RFQCart`، `FL/backend/user/models.py:70`). سبد مال شرکت است، نه مال کاربر.
3. با «Send inquiry» به ازای هر شرکت فروشنده یک `RFQ` و یک `Deal` ساخته می‌شود. `assigned_to` روی «main sales contact» فروشنده می‌نشیند (`FL/backend/deal/serializers.py:921-964`، `SendInquiryFromCartSerializer` در خط 20).
4. فروشنده Quote می‌سازد. آیتم‌ها خودکار از قیمت کاتالوگ پر می‌شوند و انقضای Quote ۶۰ روز است (`deal/serializers.py:355-383`؛ وضعیت Deal ← `draft`). بعد فروشنده تخفیف، مالیات، هزینه‌های اضافه و شرایط پرداخت را ویرایش می‌کند (`QuoteEditSerializer`، خط 408؛ وضعیت ← `quote_in_progress`).
5. خریدار Order می‌سازد (`DealCreateOrderSerializer`، خط 698؛ Deal ← `quote_accepted`، Order ← `waiting`). لغو سفارش Deal را `order_cancelled` می‌کند (خط 864).
- وضعیت‌های Deal: `new, draft, rfq_declined, quote_in_progress, quote_declined, quote_accepted, order_complete, order_cancelled, quote_expired` (`FL/backend/deal/enums.py:11`). وضعیت‌های Order: `waiting, cancel, complete`.
- **«Proforma» در کد آن‌ها مدل جداگانه‌ای ندارد.** نقش پیش‌فاکتور را همان `Quote` بازی می‌کند (`FL/backend/deal/models.py:69`).
- موجودی انبار موقع سفارش کم نمی‌شود: در `DealCreateOrderSerializer` هیچ تغییری روی `stock_quantity` نیست.

**جریان ۲، Request Board (درخواست خریدار):** `RequestProduct` با چند آیتم، قیمت هدف، ارز، شرایط کالا، incoterm، تاریخ تحویل و پذیرش جایگزین (`FL/backend/product/models.py:98`). شرکت‌های دیگر `RequestQuote` می‌دهند: قیمت هر آیتم، lead time، کشور سازنده و هزینهٔ اضافه (خط 157). **پذیرفتن پیشنهاد به Deal یا Order تبدیل نمی‌شود.** در `product/serializers.py` هیچ ارجاعی به Deal یا Order نیست و فقط `status` عوض می‌شود (خط 482).

**جریان ۳، حراج مازاد (فقط FL):** `Auction` با قیمت شروع، قیمت رزرو، آیتم‌ها و فایل موجودی. `AuctionBid` شامل `buyer_premium` است و `AuctionOffer` پذیرش را ثبت می‌کند (`FL/backend/auction/models.py`). این‌جا هم **پذیرش به Order نمی‌رسد** (`FL/backend/auction/serializers.py:159-172`).

**ثبت‌نام:** ثبت‌نام چندمرحله‌ای شرکت (`RegisterFlow` با مراحل ۱ تا ۶ و COMPLETE در `FL/backend/user/enums.py`، و `FL/frontend/src/views/company/register/`). تأیید ایمیل اجباری است (`ACCOUNT_EMAIL_VERIFICATION = 'mandatory'` در `FL/backend/hubweld/settings.py`).

### ما
**موقعیت‌یابی:** پلتفرم دوگانهٔ جوشکاری: فروشگاه B2B تجهیزات و بازار خدمات جوشکاری (`memory.md` §1). صفحه‌های solutions برای brokers، distributors و integrators هم داریم (`src/app/solutions/*`). همان سه بخش بازار آن‌ها.

**جریان ۱، فروشگاه:** سبد (کاربر) ← checkout ← `Order` با وضعیت PENDING و `paymentMethod` برابر `contact` یا `net30`. موجودی موقع checkout رزرو می‌شود. ایمیل به خریدار، عملیات و تأمین‌کننده‌ها می‌رود. عملیات `Invoice` صادر می‌کند و `Payment`ها، معمولاً حوالهٔ صرافی، را ثبت می‌کند. فاکتورِ پرداخت‌شده Order را PAID می‌کند (`prisma/schema.prisma:192-281`، `src/lib/invoices.ts`، `memory.md` §6).

**جریان ۲، Request Board (v0.2.0):** `Request` ← `Quote` با چند خط ← award ← **Order با source = REQUEST** (`prisma/schema.prisma:483-560`، `src/app/api/requests/[id]/award/route.ts`). نام تأمین‌کننده تا لحظهٔ award مخفی است (`src/lib/requests.ts:50`). بسته‌شدن خودکار با cron انجام می‌شود (`src/app/api/cron/close-requests`).

**جریان ۳، کمیسیون و تسویه:** نرخ‌ها لحظهٔ ساخت Order روی خود Order ثابت می‌شوند. `SupplierPayout` با وضعیت‌های ON_HOLD ← DUE ← PAID پیش می‌رود و cron ساعتی پشتیبانش است (`prisma/schema.prisma:222-225,302-327`، `src/lib/payouts.ts`، `.github/workflows/hourly-cron.yml`).

**جریان ۴، کارهای جوشکاری:** `Job` ← `Bid` ← accept ← پیام ← `Review` (`prisma/schema.prisma:70-124`، `src/app/api/jobs/[id]/*`).

---

## ب) ماتریس قابلیت‌ها

علامت‌ها: ✅ دارد · 🟡 ناقص یا فقط ظاهر · ❌ ندارد

| قابلیت | ما | آن‌ها (FL) | یادداشت |
|---|---|---|---|
| حساب شرکتی + تیم | ❌ کاربر تک‌نفره + `SupplierProfile` (`prisma/schema.prisma:10,128`) | ✅ `Company` + `CustomUser.company` (`FL/backend/user/models.py:22`)، افزودن و ویرایش عضو تیم (`FL/backend/user/urls.py:22-26`) | بزرگ‌ترین تفاوت معماری؛ بخش ه |
| نقش‌ها و مجوزها | ✅ `CUSTOMER/WELDER/SUPPLIER/ADMIN` با گارد هر route (`src/lib/admin-guard.ts`) | 🟡 فیلدهای `role` و `is_admin` تعریف شده‌اند ولی در هیچ API چک نمی‌شوند (grep روی `FL/backend/*/apis.py`) | نقش آن‌ها فقط تزئینی است |
| کاتالوگ محصول | ✅ دستهٔ درختی، slug، specs، وضعیت، featured (`prisma/schema.prisma:140-171`) | ✅ part number، PN جایگزین، ۱۲ وضعیت کالا، وزن، datasheet، ships-in، گارانتی، SKU، GTIN (`FL/backend/product/models.py:26`) | فیلدهای قطعه‌ای آن‌ها برای بازار قطعات صنعتی بهترند |
| ورود موجودی با Excel | ❌ | ✅ آپلود xlsx با pandas، گزارش موفق/ناموفق هر ردیف و تاریخچه (`FL/backend/company/apis.py:276-430`، `InventoryFile` در `company/models.py:216`) | صفحهٔ integrators ما «CSV BOM upload» را وعده می‌دهد (`src/app/solutions/integrators/page.tsx:63`) ولی وجود ندارد |
| جست‌وجوی BOM | ❌ | 🟡 فقط UI بدون API (`FL/frontend/src/views/product/bom.vue`، هیچ فراخوانی http ندارد) | |
| Watchlist | ❌ | 🟡 فقط UI (`FL/frontend/src/views/product/watchlist/index.vue`) | |
| سبد و خرید با قیمت ثابت | ✅ (`src/app/api/cart`، `src/app/api/checkout`) | ❌ سبد آن‌ها «سبد RFQ» است، نه خرید | |
| RFQ از روی موجودی ← Quote ← Order | ❌ | ✅ (`FL/backend/deal/*`) | ارزش اصلی آن‌ها |
| Request Board | ✅ وب، award ← Order (`src/lib/requests.ts`) | 🟡 بدون تبدیل به سفارش (`FL/backend/product/serializers.py:482`) | ما جلوتریم؛ موبایل ما هنوز ندارد (spec §10) |
| حراج مازاد | ❌ فقط spec (`docs/specs/surplus-auction.md`)؛ `Order.source` مقدار `AUCTION` را از قبل دارد | 🟡 ثبت و پیشنهاد هست، قانون و تبدیل به سفارش نیست (`FL/backend/auction/*`) | |
| فاکتور | ✅ `Invoice` با شماره، VOID و due (`prisma/schema.prisma:239`) | ❌ «pay by invoice» فقط تعداد روز شرایط پرداخت است (`FL/backend/company/models.py:87`). `FL/frontend/src/views/invoice` صفحهٔ دموی قالب است و API ندارد | ادعای «فاکتور برای هر شرکت» در بررسی قبلی نادرست بود |
| ثبت پرداخت | ✅ `Payment` با جزئیات صرافی (`prisma/schema.prisma:260`) | ❌ | |
| درگاه پرداخت | ❌ عمداً وصل نیست (`memory.md` §6) | ❌ | |
| کمیسیون و buyer's premium و تسویه | ✅ (`src/lib/commission.ts`، `src/lib/payouts.ts`) | 🟡 فقط یک فیلد `buyer_premium` روی پیشنهاد حراج (`FL/backend/auction/models.py:65`) | |
| چندارزی | 🟡 تسویه CAD، نمایش USD/EUR (`src/lib/currency.ts`) | 🟡 EUR/GBP/PLN/USD روی شرکت، Quote و Request، بدون تبدیل نرخ (`FL/backend/company/enums.py:25`) | |
| مالیات | ✅ تخمین بر اساس استان مقصد (`src/lib/totals.ts`) | 🟡 نرخ دستی روی Quote و کد VAT اتحادیهٔ اروپا (`FL/backend/company/models.py:108,123`) | |
| تنظیمات فروش شرکت | ❌ | 🟡 تخفیف کلی، نمایش قیمت، ساعت cutoff، pickup، dropshipping، مرخصی (time away)، دیده‌شدن موجودی برای کشور یا شرکت (`FL/backend/company/models.py:106-199`). **ذخیره می‌شوند ولی هیچ‌جا اعمال نمی‌شوند**: `ProductListApi` همهٔ محصولات را برمی‌گرداند (`FL/backend/product/apis.py:16`) | |
| چند آدرس ارسال و حساب بانکی شرکت | ❌ آدرس روی Order ذخیره می‌شود | ✅ (`FL/backend/company/models.py:96,132`) | |
| پروفایل شرکت و دایرکتوری | 🟡 `/directory` و `SupplierProfile` | ✅ برندها، بازارها، نوع شرکت، گردش مالی، ISO 9001، شبکه‌های اجتماعی (`FL/backend/company/models.py:32-84`) | |
| داشبورد فروش | 🟡 داشبورد تأمین‌کننده (`src/app/dashboard/supplier`) | ✅ فروش ماهانهٔ ۱۲ ماه (`FL/backend/company/serializers.py:408`) | |
| بازار کار جوشکاران | ✅ | ❌ | |
| اپ موبایل | ✅ Expo (`mobile/src/app/*`: shop، jobs، sales، cart، checkout، orders، chat) | ❌ | |
| پوش‌نوتیفیکیشن | ✅ (`src/lib/push.ts`، `MobileSession.pushToken`) | ❌ | |
| ایمیل تراکنشی | ✅ Resend (`src/lib/email.ts`، `src/lib/order-emails.ts`) | 🟡 فقط تأیید ایمیل و reset رمز از طریق allauth. در FL بک‌اند ایمیل روی فایل است (`EMAIL_BACKEND = ...filebased`) | |
| بلاگ با AI | ✅ (`src/app/api/cron/generate-article`) | ❌ | |
| پنل ادمین | ✅ سفارش، فاکتور، تسویه، گزارش، کاربر، محصول (`src/app/admin/*`) | 🟡 فقط Django admin پیش‌فرض (`FL/backend/*/admin.py`) | |
| گزارش تخلف و بلاک | ✅ (`Report`، `UserBlock`) | ❌ | |
| Rate limit | ✅ در دیتابیس (`RateLimit`، `src/lib/rate-limit.ts`) | ❌ | |
| لندینگ و سئو | ✅ داخل همان اپ Next | ✅ اپ جدای Django (`FL/landing`) | |
| i18n و RTL | ❌ `lang="en"` (`src/app/layout.tsx:128`) | ❌ `LANGUAGE_CODE='en-us'`؛ قالب فایل `app-rtl.min.css` دارد ولی استفاده نشده | هیچ‌کدام فارسی ندارند |
| تست خودکار | 🟡 ۴۴ تست vitest (`tests/*.test.ts`)، ولی CI برای تست نیست (`.github/workflows` فقط cron دارد) | ❌ ۲ تست (`FL/backend/user/tests.py`) | |

---

## ج) چیزهایی که آن‌ها دارند و ما نداریم

اندازه‌ها: S = چند روز، M = یک تا دو هفته، L = بیش از دو هفته. همه برای کد ما تخمین زده شده‌اند، نه برای پورت کد آن‌ها.

| # | قابلیت | ارزش تجاری | اندازه | وابستگی | در `docs/specs/`؟ |
|---|---|---|---|---|---|
| 1 | **حساب شرکتی + تیم** (چند کاربر برای یک خریدار یا فروشنده، main sales contact، دعوت عضو) | بالا برای B2B: خرید سازمانی چندنفره است و فروشنده‌ها تیم فروش دارند | L | تصمیم معماری (بخش ه)؛ روی Order، Request، Quote، Payout و موبایل اثر دارد | ❌ |
| 2 | **ورود موجودی با Excel/CSV** با گزارش خطای هر ردیف و تاریخچه | بالا: تأمین‌کنندهٔ واقعی صدها SKU دارد و فرم تک‌محصولی مانع جذب است. صفحهٔ integrators ما همین الان آن را وعده می‌دهد | M | فیلدهای قطعه‌ای (#3) | ❌ |
| 3 | **فیلدهای قطعه‌ای محصول**: part number، PN جایگزین، وضعیت کالا (new/refurbished/used…)، lead time یا ships-in، گارانتی، datasheet، GTIN | بالا برای بازار قطعه و مازاد؛ جست‌وجو با part number استاندارد این بازار است | S–M | migration روی `Product`؛ `RequestItem` و `QuoteLine` ما از قبل `partNumber` و `condition` دارند | 🟡 فقط در request-board برای آیتم درخواست |
| 4 | **RFQ از روی موجودی** («Request quote» روی محصول یا سبد ← Quote فروشنده ← سفارش) | متوسط تا بالا: برای حجم بالا یا قیمت مذاکره‌ای. سفارش ثابت ما برای خریدهای کوچک کافی است | M | Request Board ما (یک RFQ می‌تواند Request خصوصی با یک تأمین‌کننده باشد)؛ commission | 🟡 Request Board ما الگوی مشابه را دارد، ولی RFQ مستقیم روی یک محصول را پوشش نمی‌دهد |
| 5 | **حراج مازاد** | متوسط: کانال فروش مازاد | M | Request Board (§6)، commission (buyer's premium) | ✅ `surplus-auction.md` |
| 6 | **تنظیمات فروش شرکت** (تخفیف کلی، شرایط پرداخت net-N، مخفی‌کردن قیمت، مرخصی، cutoff) | متوسط | M | #1 | ❌ |
| 7 | **چند آدرس ارسال ذخیره‌شده + اطلاعات صورت‌حساب شرکت** (نام قانونی، شمارهٔ مالیاتی/VAT) | متوسط: برای فاکتور رسمی B2B لازم است | S–M | #1 (یا روی User اگر #1 را نسازیم) | ❌ |
| 8 | **پروفایل غنی شرکت** (برندها، صنایع، ISO، اندازه) | کم تا متوسط: اعتمادسازی در دایرکتوری | S | #1 | ❌ |
| 9 | **دیده‌شدن موجودی بر اساس کشور یا شرکت** | کم: آن‌ها هم اعمالش نکرده‌اند | M | #1 | ❌ |
| 10 | **Incoterm و چندارزی در Quote** | متوسط برای خریداران خارج از کانادا | S | ما incoterm را روی Request داریم (`prisma/schema.prisma:496`) | 🟡 |

**چیزهایی که نباید برداریم:** UI بی‌پشتوانهٔ BOM و watchlist، صفحه‌های دموی قالب (`FL/frontend/src/views/{ecommerce,apps,invoice,dashboards}` و بقیه)، `Deal` همه‌کاره با status آزاد، و هر خطی از کد امنیتی آن‌ها (بخش و).

---

## د) چیزهایی که ما داریم و آن‌ها ندارند

| قابلیت | شاهد در ریپوی ما |
|---|---|
| خرید فوری با قیمت ثابت + رزرو موجودی | `src/app/api/checkout`، `src/lib/orders.ts` (`restoreStockFor`) |
| فاکتور، ثبت پرداخت صرافی و تسویهٔ خودکار سفارش | `src/lib/invoices.ts`، `prisma/schema.prisma:239-281` |
| کمیسیون، buyer's premium و تسویه با تأمین‌کننده | `src/lib/commission.ts`، `src/lib/payouts.ts`، `src/app/admin/payouts` |
| Request Board کامل تا سفارش | `src/lib/requests.ts`، `src/app/api/requests/[id]/award` |
| بازار کار جوشکاران (Job/Bid/Review/Message) | `prisma/schema.prisma:70-124` |
| اپ موبایل Expo + پوش | `mobile/src/app/*`، `src/lib/push.ts`، `src/app/api/mobile/*` |
| ایمیل تراکنشی | `src/lib/email.ts`، `src/lib/order-emails.ts` |
| بلاگ با AI + سئو | `src/app/api/cron/generate-article`، `src/lib/sanitize.ts` |
| پنل ادمین کامل | `src/app/admin/*` |
| گزارش تخلف، بلاک و حساب‌های بازبینی اپ‌استور | `Report`، `UserBlock`، `src/app/api/admin/review-accounts` |
| Rate limit و جلوگیری از IDOR در route‌ها | `src/lib/rate-limit.ts`؛ مثلاً `src/app/api/orders/[id]/route.ts:16-18` (برای سفارش دیگران 404) |
| تست‌های منطق پول و Request | `tests/commission.test.ts`، `tests/payouts.test.ts`، `tests/requests.test.ts`، `tests/stock-and-limits.test.ts` |

---

## ه) تفاوت مدل داده: شرکت یا کاربر به‌عنوان صاحب حساب

**آن‌ها:** همه‌چیز مال `Company` است: موجودی (`CompanyInventory`)، سبد RFQ، Deal (`customer` و `supplier` هر دو Company هستند)، Request، Auction و Bid. کاربر فقط عضو تیم است و `requested_by` و `assigned_to` روی Deal فقط برای ردیابی‌اند (`FL/backend/deal/models.py:11-15`). هر کاربر فقط عضو **یک** شرکت می‌شود (`ForeignKey`، خط 22 در `user/models.py`). یک شرکت هم خریدار است هم فروشنده؛ نقش جداگانه‌ای وجود ندارد.

**ما:** همه‌چیز مال `User` است: `Product.supplierId`، `Order.buyerId`، `Request.buyerId`، `Quote.supplierId` و `SupplierPayout.supplierId`. «شرکت» فقط `SupplierProfile.businessName` و `Order.shipCompany` است. نقش‌ها جدا هستند: خریدار `CUSTOMER` است و فروشنده `SUPPLIER`.

**پیامدها:**
- بدون شرکت، یک تأمین‌کننده با سه فروشنده باید یک رمز مشترک داشته باشد، و خریدار سازمانی نمی‌تواند سفارش‌ها را بین همکاران ببیند. این مانع اصلی فروش به شرکت‌های متوسط است.
- مهاجرت به شرکت در کد ما سنگین است: تمام کلیدهای مالکیت (Product، Order، Request، Quote، Payout، Cart)، گاردهای مجوز در route‌ها، `getCurrentUser()`، DTOهای موبایل و `api-types.ts` درگیر می‌شوند.

**گزینه‌ها:**

| گزینه | شرح | هزینه | ریسک |
|---|---|---|---|
| A. وضع فعلی | کاربر تک‌نفره | ۰ | فروش به شرکت‌های چندنفره سخت می‌ماند |
| **B. Organization روی User (پیشنهاد)** | مدل `Organization` + `Membership(role: OWNER/ADMIN/MEMBER)`. منابع جدید `organizationId` می‌گیرند و `supplierId`/`buyerId` می‌ماند تا «چه کسی» را نگه دارد. دسترسی: «من یا عضو سازمان من». هر کاربر فعلی یک سازمان تک‌عضوی می‌گیرد (backfill) | L، ولی مرحله‌ای | متوسط؛ migration داده و تست مجوز لازم دارد |
| C. بازنویسی کامل مثل آن‌ها | Company صاحب همه‌چیز | L+ | بالا؛ بازار کار جوشکاران ذاتاً فردی است و با این مدل جور نیست |

گزینهٔ B بازار جوشکاران (فردی) را دست‌نخورده نگه می‌دارد و B2B را چندنفره می‌کند. ترتیب پیشنهادی: اول تأمین‌کننده (محصول، سفارش‌های دریافتی، تسویه)، بعد خریدار (سفارش، Request).

**تفاوت‌های کوچک‌تر مدل داده:**
- **پول:** ما همه‌جا cents و Int داریم با یک ارز تسویه (CAD). آن‌ها `Decimal(10,2)` دارند با ارز آزاد روی هر رکورد و بدون نرخ تبدیل. مدل ما برای حسابداری امن‌تر است.
- **شناسه:** ما `cuid` داریم و آن‌ها UUID به‌علاوهٔ شناسهٔ خوانا (`deal_id`، `quote_id`، `order_id` در `FL/backend/utils/helper.py`). شمارهٔ خوانای ما فقط روی Invoice است (`INV-2026-0001`). شمارهٔ خوانا برای Order و Request ارزان و مفید است.
- **حذف:** آن‌ها soft-delete روی همهٔ مدل‌ها دارند (`is_deleted` در `FL/backend/utils/models.py:12`) ولی فقط محصول آن را فیلتر می‌کند. ما hard-delete داریم، به‌جز رکوردهای مالی که `Restrict` هستند.
- **لیست‌ها:** آن‌ها لیست را به شکل CSV در `TextField` ذخیره می‌کنند (`company_type`، `product_conditions`). ما هم همین الگو را در `skills` و `conditions` داریم، چون SQLite و Postgres را با هم پشتیبانی می‌کنیم.

---

## و) کیفیت و عملیات

| موضوع | ما | آن‌ها |
|---|---|---|
| تست | ۴۴ تست vitest روی پول، تسویه، Request و موجودی (`tests/`) | ۲ تست (`FL/backend/user/tests.py`)؛ بقیهٔ `tests.py`ها خالی‌اند (۳ خط) |
| CI | فقط cron در GitHub Actions؛ **تست در CI اجرا نمی‌شود** (`.github/workflows/blog-cron.yml`، `hourly-cron.yml`) | ندارد |
| استقرار | Dockerfile + `docker-entrypoint.sh` با `prisma migrate deploy` روی Railway، volume برای آپلود (`memory.md` §4) | `docker-compose.local.yaml` با `runserver` فقط برای لوکال؛ prod آرشیوی با `runserver` پشت Traefik (`FL/landing/archive/docker-compose.prod.yml:9`). gunicorn در `requirements.txt` بک‌اند نیست. Makefile با دستورهای Windows (`py .\manage.py`) |
| دیتابیس | `schema.prisma` روی main هنوز `sqlite` است و prod روی Postgres (`prisma/schema.prod.prisma`). کار یکی‌کردن روی شاخهٔ db-deploy است | Postgres 16 (compose)؛ لندینگ SQLite |
| مجوزدهی | گارد هر route و 404 برای منابع دیگران | **IDOR گسترده:** endpointهایی که `queryset = X.objects.all()` دارند و صاحب را چک نمی‌کنند: تغییر status هر Deal (`FL/backend/deal/apis.py:39-42`)، ویرایش هر Quote (50-53)، ویرایش و لغو هر Order (98-107)، حذف هزینهٔ اضافه (70-72)، خواندن، ویرایش و حذف حساب بانکی، آدرس، pay-by-invoice و time-away هر شرکت (`FL/backend/company/apis.py:128-190`)، پذیرش هر پیشنهاد حراج (`FL/backend/auction/apis.py:78`، `serializers.py:159`)، افزودن تصویر به حراج یا Request دیگران و حذف تصویر دیگران |
| احراز هویت | NextAuth و rate limit در دیتابیس؛ روی main رمز فقط حداقل ۶ کاراکتر است (`src/app/api/auth/register/route.ts:9`). سخت‌سازی (حداقل ۱۰، Next 15، CSP) روی شاخهٔ امنیتی است و هنوز merge نشده | JWT در کوکی با `JWT_AUTH_HTTPONLY: False` (توکن برای JS خواناست)، اعتبار access token برابر **۳۰ روز** و refresh برابر ۱۸۰ روز (`FL/backend/hubweld/settings.py`، بخش `REST_AUTH` و `SIMPLE_JWT`) |
| تنظیمات امنیتی | روی main هدر CSP نیست (`next.config.mjs`)؛ روی شاخهٔ امنیتی هست | `ALLOWED_HOSTS = ['*']` در FL؛ CORS و CSRF در DP روی `http://` و نه https (`DP/backend/hubweld/settings.py:32-48`) |
| رازها | از env | `SECRET_KEY` و رمز ایمیل و دیتابیس از env (`config(...)`) خوانده می‌شوند و در کد مقدار ندارند. فایل `.env` در zip نیست |
| **دادهٔ commit‌شده** | — | دو بکاپ SQLite در zip هست: `FL/landing/archive/db_backup.sqlite3` (جدول `auth_user` با ۸ ردیف، به‌علاوهٔ جدول‌های session و social token) و `FL/landing/archive/db_backup2.sqlite3` (اسکیمای قدیمی company/part). مقادیرشان خوانده نشد. اگر این zip جایی پخش شده، داده‌های کاربر و هش رمزها در آن هست |
| i18n و RTL | ندارد | ندارد |
| کیفیت کد | lint، TypeScript، zod | TODOهای باز در مدل‌ها و serializerها (مثلاً `#TODO: wot?` در `FL/backend/product/models.py:91`، `#TODO: not sure of these status` در خط 167)؛ `Company.manager` اگر صفر یا بیش از یک main sales contact باشد خطا می‌دهد (`FL/backend/company/models.py:24-26`) و ارسال RFQ را می‌شکند |

**جمع‌بندی کیفیت:** کد آن‌ها نمونهٔ اولیهٔ کاربردی است و آمادهٔ production نیست. ارزشش در **مدل دامنه** است: شرکت، تیم، فیلدهای قطعه، ورود Excel و تنظیمات فروش. کد خودش ارزش پورت‌کردن ندارد. باید ایده‌ها را برداریم و با الگوها و گاردهای خودمان دوباره بسازیم.

---

## ز) برنامهٔ ساخت پیشنهادی

### تصمیم‌ها (فرجاد، ۸ دسامبر ۲۰۲۶)
| موضوع | تصمیم | پیامد |
|---|---|---|
| صاحب حساب | حساب شرکتی مثل آن‌ها، بدون بازنویسی | گزینهٔ B: Organization روی User، با یک helper مجوز و backfill سازمان شخصی. [specs/organizations.md](../specs/organizations.md) |
| دامنهٔ بازار | همه‌چیز: جوشکاری، قطعات صنعتی و مازاد | فیلدهای قطعه و ورود Excel/CSV اولویت P1 می‌گیرند. [specs/catalogue-parts.md](../specs/catalogue-parts.md) |
| RFQ از روی موجودی | «مدلی بهتر از هر دو» | Sourcing v2: یک Request از چهار ورودی (فرم، صفحهٔ محصول، سبد، BOM)، تطبیق BOM با موجودی، دعوتی و سپس باز، اعلام انصراف با دلیل، نقل‌قول خط‌به‌خط، بازنگری و پیام، ماتریس مقایسه، award خط‌به‌خط بین چند تأمین‌کننده و در نهایت یک Order. [specs/sourcing-v2.md](../specs/sourcing-v2.md) |
| zip و بکاپ‌ها | مالک zip خود فرجاد است | موضوع بسته شد؛ اقدامی لازم نیست |
| ارز | CAD، USD، EUR، AED و لیر ترکیه (TRY). اسپرد ۱٪ که از تنظیمات ادمین قابل تغییر است. فعلاً فقط CAD دریافت می‌شود، پس همهٔ سفارش‌ها CAD هستند | قیمت به هر ارز، سفارش به یک ارز، دفتر حساب به CAD؛ تسویه به ارز تأمین‌کننده؛ نرخ روزانه با قفل کهنگی. [specs/multi-currency.md](../specs/multi-currency.md) |
| صفحهٔ integrators | تصمیم با Claude | متن طوری بازنویسی شد که فقط کارهای واقعی محصول را بگوید (Request چندخطی تا ۵۰ خط به‌جای «آپلود CSV»، بدون «میلیون‌ها محصول»، و FAQ ساختاریافته هم اصلاح شد). شاخهٔ `myca/integrators-copy`. وقتی Sourcing v2 فاز 2.2 ساخته شد، ادعای BOM upload برمی‌گردد |

### برنامهٔ به‌روزشده
| اولویت | آیتم | spec | اندازه | کلاس |
|---|---|---|---|---|
| P0 | اصلاح صفحهٔ integrators (انجام شد، روی شاخه) | — | S | minor |
| P0 | اجرای تست در CI (کارت HW-44) | — | S | minor |
| P1 | سازمان و تیم، فاز ۱ (تأمین‌کننده) | organizations §8 | M–L | substantial |
| P1 | فیلدهای قطعه و جست‌وجو با part number | catalogue-parts §2 | S–M | substantial |
| P1 | ورود موجودی Excel/CSV با پیش‌نمایش و upsert | catalogue-parts §3 | M | substantial |
| P1 | چندارزی (پنج ارز) | multi-currency | M–L | substantial |
| P2 | سازمان فاز ۲ (خریدار چندنفره) | organizations §8 | M | substantial |
| P2 | Sourcing v2.1: Request دعوتی، ورودی از صفحهٔ محصول و سبد، انصراف با دلیل، شمارهٔ خوانا | sourcing-v2 §10 | M | substantial |
| P2 | Sourcing v2.2: BOM با تطبیق موجودی | sourcing-v2 §4 | M | substantial |
| P2 | حراج مازاد | surplus-auction | M | substantial |
| P3 | Sourcing v2.3: ماتریس مقایسه، award خط‌به‌خط، بازنگری و پیام | sourcing-v2 §6 | L | substantial |
| P3 | Sourcing v2.4 و Request Board در موبایل | sourcing-v2 §10 | M | substantial |
| P3 | سازمان فاز ۳ (آدرس‌ها، هویت صورت‌حساب، تنظیمات فروش) | organizations §8 | M | substantial |
| P3 | پروفایل غنی تأمین‌کننده | — | S | minor |
| P3 | i18n و RTL فارسی | — | L | substantial |

ترتیب وابستگی: سازمان فاز ۱ ← فیلدهای قطعه ← ورود Excel ← چندارزی ← Sourcing v2.1 تا v2.3. حراج بعد از چندارزی ساخته می‌شود تا lotها هم ارز داشته باشند.

**پاسخ‌های بعدی (۸ دسامبر):** لیر = TRY؛ اسپرد ۱٪ و قابل تغییر در `/admin/settings`؛ فعلاً فقط CAD دریافت می‌شود؛ خرید و فروش هر دو تأیید سازمان می‌خواهند و حساب‌های فعلی از قبل تأییدشده حساب می‌شوند. تنها سؤال باز: نقش SUPPLIER روی User بماند یا به سازمان منتقل شود (organizations §10، پیشنهاد: سازمان).

---

## پیوست: تفاوت دو نسخهٔ آن‌ها (deploy و feat-landing)

| | DP (deploy) | FL (feat-landing) |
|---|---|---|
| بک‌اند حراج | فقط مدل؛ `auction/urls.py`، `apis.py` و `serializers.py` ندارد و در `DP/backend/hubweld/urls.py` هم include نشده | API کامل ایجاد، لیست، ویرایش، پیشنهاد و پذیرش + migrationهای 0003 تا 0011 (`FL/backend/auction/`) |
| Request Board | ایجاد و جزئیات | به‌علاوهٔ ویرایش، تغییر وضعیت و نشان انقضا (`FL/frontend/src/views/product/request/edit.vue`، `RequestProductExpireBadge.vue`) |
| migrationها | ۷۴ | ۸۷ |
| تنظیمات | میزبان‌های prod: `portal.hubweld.com`، `api.hubweld.com` و یک IP؛ SMTP از env | `ALLOWED_HOSTS=['*']`، localhost و ایمیل روی فایل، یعنی پیکربندی توسعه |
| ابزار | `requirements.txt` با UTF-16؛ psycopg2 | `uv` و `pyproject.toml`، psycopg2-binary، `docker-compose.local.yaml` |
| لندینگ | ندارد | `FL/landing`: اپ جدای Django روی قالب Minia برای `hubweld.com` و `hubweld.online`، با اپ‌های قدیمی `company` و `part` (نسخهٔ پیشین محصول) و Google social login |
| داشبورد | | `FL/frontend/src/views/main/dashboard.vue` (فروش ماهانه) |

**نتیجه:** FL شاخهٔ ویژگی جدیدتر است با پیکربندی توسعه. DP همان چیزی است که روی سرور بوده (`api.hubweld.com`). هیچ‌کدام کامل‌تر از دیگری در همهٔ جهات نیست، ولی از نظر قابلیت FL ابرمجموعهٔ DP است.
