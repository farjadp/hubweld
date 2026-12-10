import { formatNumber } from "../translate";

/**
 * Persian text for error messages the API sends in English, keyed by the
 * exact English message. See src/lib/i18n/errors.ts.
 */
export const errorText: Record<string, string> = {
  // Generic
  "Sign in required": "ابتدا وارد حساب خود شوید.",
  "Not found": "پیدا نشد.",
  "Invalid input": "اطلاعات واردشده معتبر نیست.",
  "Invalid value": "مقدار واردشده معتبر نیست.",
  Invalid: "مقدار واردشده معتبر نیست.",
  Forbidden: "اجازهٔ این کار را ندارید.",
  "Something went wrong": "مشکلی پیش آمد. دوباره تلاش کنید.",
  "Transition not allowed": "این تغییر وضعیت مجاز نیست.",
  "Nothing to change": "چیزی برای تغییر وجود ندارد.",
  "Invalid path": "مسیر معتبر نیست.",
  "Sign in to view this document": "برای دیدن این سند وارد شوید.",
  "Rates are being updated, please try again shortly.": "نرخ‌های ارز در حال به‌روزرسانی است. کمی بعد دوباره تلاش کنید.",

  // Zod defaults that reach the client as the first issue message
  Required: "این فیلد الزامی است.",
  "Invalid email": "ایمیل معتبر نیست.",
  "Invalid url": "نشانی اینترنتی معتبر نیست.",
  "Invalid date": "تاریخ معتبر نیست.",
  "Expected integer, received float": "یک عدد صحیح وارد کنید.",
  // zod 4 wording
  "Invalid email address": "ایمیل معتبر نیست.",
  "Invalid URL": "نشانی اینترنتی معتبر نیست.",

  // Account and sign-up
  "Enter your current password to set a new one": "برای تعیین رمز عبور جدید، رمز عبور فعلی را وارد کنید.",
  "Account not found": "حساب کاربری پیدا نشد.",
  "Current password is incorrect": "رمز عبور فعلی درست نیست.",
  "Admin accounts are removed by another admin, not from here.": "حساب مدیر را فقط مدیر دیگری می‌تواند حذف کند، نه از این صفحه.",
  "Password is incorrect": "رمز عبور درست نیست.",
  "Enter your password to delete your account": "برای حذف حساب، رمز عبور خود را وارد کنید.",
  "New password must be at least 8 characters": "رمز عبور جدید باید دست‌کم ۸ نویسه باشد.",
  "Agree to the Terms of Service to create an account.": "برای ساخت حساب، شرایط استفاده از خدمات را بپذیرید.",
  "Email already registered": "این ایمیل قبلاً ثبت شده است.",
  "Enter a valid email address": "یک ایمیل معتبر وارد کنید.",
  "Use at least 10 characters for your password.": "رمز عبور باید دست‌کم ۱۰ نویسه باشد.",
  "Invalid JSON body": "اطلاعات ارسال‌شده معتبر نیست.",
  "Registration failed": "ثبت‌نام انجام نشد. دوباره تلاش کنید.",

  // Blocks and reports
  "You can't block yourself.": "نمی‌توانید خودتان را مسدود کنید.",
  "User not found": "کاربر پیدا نشد.",
  "You can't block HubWeld staff.": "نمی‌توانید کارکنان HubWeld را مسدود کنید.",
  "Choose a reason for the report.": "دلیل گزارش را انتخاب کنید.",
  "That content no longer exists.": "این محتوا دیگر وجود ندارد.",
  "You can't report your own content.": "نمی‌توانید محتوای خودتان را گزارش کنید.",

  // Cart and checkout
  "Product unavailable": "این محصول در دسترس نیست.",
  "Welders cannot post part requests.": "جوشکاران نمی‌توانند درخواست قطعه ثبت کنند.",
  "Nothing in the cart can be quoted.": "برای هیچ‌یک از اقلام سبد خرید نمی‌توان پیشنهاد قیمت گرفت.",
  "Cart is empty": "سبد خرید خالی است.",
  "Enter the delivery details": "اطلاعات تحویل را وارد کنید.",
  "Check the address": "نشانی را بررسی کنید.",

  // Jobs (welders)
  "Job not found": "آگهی کار پیدا نشد.",
  "Job not open": "این آگهی کار باز نیست.",
  "Job is not open": "این آگهی کار باز نیست.",
  "Bid not found": "پیشنهاد پیدا نشد.",
  "Only welders can bid": "فقط جوشکاران می‌توانند پیشنهاد بدهند.",
  "You already bid on this job": "برای این کار قبلاً پیشنهاد داده‌اید.",
  "Cannot message on a cancelled job": "برای کار لغوشده نمی‌توان پیام فرستاد.",
  "That welder has not bid on this job": "این جوشکار برای این کار پیشنهادی نداده است.",
  "No one has bid on this job yet, so there is nobody to message.": "هنوز کسی برای این کار پیشنهاد نداده است، پس کسی برای پیام دادن نیست.",
  "Choose which welder to reply to.": "جوشکاری را که می‌خواهید به او پاسخ دهید انتخاب کنید.",
  "No recipient found": "گیرنده‌ای پیدا نشد.",
  "You can't message this person.": "نمی‌توانید به این شخص پیام بدهید.",
  "Job must be completed to leave a review": "برای ثبت نظر، کار باید تمام شده باشد.",
  "No accepted bid found": "پیشنهاد پذیرفته‌شده‌ای پیدا نشد.",
  "Only the job owner can leave a review": "فقط صاحب آگهی کار می‌تواند نظر ثبت کند.",
  "You already reviewed this job": "برای این کار قبلاً نظر ثبت کرده‌اید.",
  "Only customers can post jobs": "فقط خریداران می‌توانند آگهی کار ثبت کنند.",
  "Welder not found": "جوشکار پیدا نشد.",
  "Welders only": "این بخش فقط برای جوشکاران است.",

  // Profile uploads
  "No file": "فایلی انتخاب نشده است.",
  "Only welders upload a résumé": "فقط جوشکاران رزومه بارگذاری می‌کنند.",
  "Resume must be PDF or Word.": "رزومه باید PDF یا Word باشد.",
  "Image must be JPG, PNG, or WebP.": "تصویر باید JPG، PNG یا WebP باشد.",

  // Orders
  "Order not found": "سفارش پیدا نشد.",
  "This order is already cancelled": "این سفارش قبلاً لغو شده است.",
  "A completed order cannot be cancelled": "سفارش تکمیل‌شده را نمی‌توان لغو کرد.",
  "This order is already being fulfilled. Contact us and we will sort it out.": "این سفارش در حال آماده‌سازی است. با ما تماس بگیرید تا رسیدگی کنیم.",
  "These details are already confirmed.": "این اطلاعات قبلاً تأیید شده است.",
  "This order is already complete": "این سفارش قبلاً تکمیل شده است.",
  "This order was cancelled": "این سفارش لغو شده است.",

  // Products and catalogue
  "Product not found": "محصول پیدا نشد.",
  "This is your own listing.": "این کالا متعلق به خودتان است.",
  "Slug already in use": "این نامک قبلاً استفاده شده است.",
  "Invalid category": "دسته‌بندی معتبر نیست.",
  "Pick a category": "یک دسته‌بندی انتخاب کنید.",
  "Slug must be at least 2 characters": "نامک باید دست‌کم ۲ نویسه باشد.",
  "Slug must be lowercase letters, numbers, and dashes": "نامک فقط می‌تواند حروف کوچک لاتین، عدد و خط تیره داشته باشد.",
  "Slug must be lowercase letters, numbers, and single dashes": "نامک فقط می‌تواند حروف کوچک لاتین، عدد و خط تیرهٔ تکی داشته باشد.",
  "Title must be at least 3 characters": "عنوان باید دست‌کم ۳ نویسه باشد.",
  "Not a valid GTIN (8, 12, 13 or 14 digits with check digit)": "GTIN معتبر نیست (۸، ۱۲، ۱۳ یا ۱۴ رقم همراه با رقم کنترل).",
  "Invalid photo": "عکس معتبر نیست.",
  "Photos must be uploaded through HubWeld": "عکس‌ها باید از طریق HubWeld بارگذاری شوند.",
  "Use an http(s) link": "از یک پیوند http یا https استفاده کنید.",
  "Colour must be a hex value like #ef4444": "رنگ باید یک مقدار hex مثل #ef4444 باشد.",
  "Suppliers only": "این بخش فقط برای تأمین‌کنندگان است.",
  "Not an Expo push token": "توکن اعلان Expo معتبر نیست.",

  // Part requests and quotes
  "Choose what to award": "انتخاب کنید چه چیزی واگذار شود.",
  "Quote not found": "پیشنهاد قیمت پیدا نشد.",
  "Request not found": "درخواست پیدا نشد.",
  "This request was awarded. Cancel the order instead.": "این درخواست واگذار شده است. به‌جای آن سفارش را لغو کنید.",
  "This request is already cancelled.": "این درخواست قبلاً لغو شده است.",
  "Your supplier profile is awaiting approval.": "پروفایل تأمین‌کنندهٔ شما در انتظار تأیید است.",
  "Pick a reason": "یک دلیل انتخاب کنید.",
  "This request is closed.": "این درخواست بسته شده است.",
  "You have quoted. Withdraw the quote instead.": "پیشنهاد قیمت داده‌اید. به‌جای آن پیشنهادتان را پس بگیرید.",
  "Only an open request can be opened to everyone.": "فقط درخواست باز را می‌توان برای همه باز کرد.",
  "Your supplier profile is awaiting approval. You can quote once HubWeld has verified it.": "پروفایل تأمین‌کنندهٔ شما در انتظار تأیید است. پس از تأیید HubWeld می‌توانید پیشنهاد قیمت بدهید.",
  "Request is closed": "این درخواست بسته شده است.",
  "You already quoted this request for another company.": "برای این درخواست قبلاً از طرف شرکت دیگری پیشنهاد قیمت داده‌اید.",
  "The request has closed; your quote stands until the buyer decides.": "درخواست بسته شده است؛ پیشنهاد قیمت شما تا تصمیم خریدار معتبر می‌ماند.",
  "This quote is no longer open.": "این پیشنهاد قیمت دیگر باز نیست.",
  "The request is closed, so the quote can no longer change.": "درخواست بسته شده است، پس پیشنهاد قیمت دیگر تغییر نمی‌کند.",
  "Only a live quote can be revised.": "فقط پیشنهاد قیمت فعال را می‌توان اصلاح کرد.",
  "Only an open request can be extended.": "فقط درخواست باز را می‌توان تمدید کرد.",
  "This request has already been extended once.": "این درخواست قبلاً یک بار تمدید شده است.",
  "Suppliers have already quoted on this request. You can extend it once or cancel it, but not change it.": "تأمین‌کنندگان برای این درخواست پیشنهاد قیمت داده‌اند. می‌توانید آن را یک بار تمدید یا لغو کنید، اما نمی‌توانید تغییرش دهید.",
  "A supplier quoted while you were editing. You can now only extend or cancel.": "در حین ویرایش شما، یک تأمین‌کننده پیشنهاد قیمت داد. اکنون فقط می‌توانید درخواست را تمدید یا لغو کنید.",
  "The Request Board is for suppliers. Your own requests are under ?mine=1.": "تابلوی درخواست‌ها برای تأمین‌کنندگان است. درخواست‌های خودتان در ?mine=1 هستند.",
  "This request can no longer be awarded.": "این درخواست دیگر قابل واگذاری نیست.",
  "Choose one quote per line.": "برای هر قلم فقط یک پیشنهاد قیمت انتخاب کنید.",
  "That quote was withdrawn.": "آن پیشنهاد قیمت پس گرفته شده است.",
  "That quote has expired. Ask the supplier to renew it.": "آن پیشنهاد قیمت منقضی شده است. از تأمین‌کننده بخواهید آن را تمدید کند.",
  "One supplier quoted all-or-nothing: award every line of that quote, or none.": "یکی از تأمین‌کنندگان پیشنهاد را «همه یا هیچ» داده است: یا همهٔ اقلام آن پیشنهاد را واگذار کنید یا هیچ‌کدام را.",
  "A line you chose was already awarded.": "یکی از اقلامی که انتخاب کردید قبلاً واگذار شده است.",
  "Choose a quote": "یک پیشنهاد قیمت انتخاب کنید.",
  "This quote was already awarded.": "این پیشنهاد قیمت قبلاً واگذار شده است.",
  "You cannot invite your own company.": "نمی‌توانید شرکت خودتان را دعوت کنید.",
  "Only verified suppliers can be invited.": "فقط تأمین‌کنندگان تأییدشده را می‌توان دعوت کرد.",
  "Invite at least one supplier.": "دست‌کم یک تأمین‌کننده را دعوت کنید.",
  "Invite at least one supplier, or post the request to everyone.": "دست‌کم یک تأمین‌کننده را دعوت کنید یا درخواست را برای همه منتشر کنید.",
  "Invites only apply to an invited request.": "دعوت فقط برای درخواست دعوتی کاربرد دارد.",
  "Open the request to everyone before it closes.": "درخواست را پیش از بسته شدن برای همه باز کنید.",
  "One of the products is no longer listed.": "یکی از محصولات دیگر در کاتالوگ نیست.",
  "One of the lines does not belong to this request.": "یکی از اقلام به این درخواست تعلق ندارد.",
  "Each item can be priced once.": "برای هر قلم فقط یک بار می‌توان قیمت داد.",
  "The buyer asked for the exact parts, without substitutes.": "خریدار همان قطعه‌ها را بدون جایگزین خواسته است.",
  "A linked product must be one of your own listings.": "محصول پیوندشده باید از کالاهای خودتان باشد.",
  "Add at least one item": "دست‌کم یک قلم اضافه کنید.",
  "Describe each item": "هر قلم را توضیح دهید.",
  "Give the request a title": "برای درخواست عنوانی بنویسید.",
  "Pick at least one accepted condition": "دست‌کم یک وضعیت قابل قبول برای کالا انتخاب کنید.",
  "Price at least one item": "دست‌کم برای یک قلم قیمت بدهید.",
  "Where does it ship to?": "مقصد ارسال کجاست؟",
  "Write a message": "پیامی بنویسید.",

  // BOM upload
  "Choose a file.": "یک فایل انتخاب کنید.",
  "The file is larger than 2 MB.": "حجم فایل بیشتر از ۲ مگابایت است.",
  "Paste the BOM lines.": "ردیف‌های BOM را اینجا بچسبانید.",
  "No lines found.": "هیچ ردیفی پیدا نشد.",
  "Choose what to do with at least one line.": "دست‌کم برای یک ردیف مشخص کنید چه کاری انجام شود.",
  "A line asks matched suppliers but has no match. Ask everyone for it instead.": "یکی از ردیف‌ها از تأمین‌کنندگان منطبق پیشنهاد می‌خواهد، اما موردی منطبق ندارد. به‌جای آن از همه پیشنهاد بخواهید.",

  // Inventory import
  "Confirm that products missing from the file should get stock 0.": "تأیید کنید که موجودی محصولاتی که در فایل نیستند صفر شود.",
  "Choose an .xlsx or .csv file.": "یک فایل ‎.xlsx یا ‎.csv انتخاب کنید.",
  "The file is larger than 5 MB. Split it into smaller files.": "حجم فایل بیشتر از ۵ مگابایت است. آن را به چند فایل کوچک‌تر تقسیم کنید.",
  "Upload an .xlsx or .csv file.": "یک فایل ‎.xlsx یا ‎.csv بارگذاری کنید.",
  "Import file not found.": "فایل درون‌ریزی پیدا نشد.",
  "The file has no rows under the header.": "فایل زیر سطر عنوان هیچ ردیفی ندارد.",
  "This .xlsx file is damaged (no zip directory).": "این فایل ‎.xlsx خراب است.",
  "This .xlsx file is damaged.": "این فایل ‎.xlsx خراب است.",
  "This .xlsx file is too large once unpacked, or damaged.": "این فایل ‎.xlsx پس از بازشدن بیش از حد بزرگ است یا خراب است.",
  "This .xlsx file uses an unsupported compression.": "این فایل ‎.xlsx با روش فشرده‌سازی پشتیبانی‌نشده‌ای ساخته شده است.",
  "This .xlsx file is too large once unpacked.": "این فایل ‎.xlsx پس از بازشدن بیش از حد بزرگ است.",
  "This .xlsx file has no worksheet.": "این فایل ‎.xlsx هیچ کاربرگی ندارد.",

  // Auctions
  "Choose a bid": "یک پیشنهاد انتخاب کنید.",
  "Lot not found": "بسته پیدا نشد.",
  "Admins do not bid.": "مدیران پیشنهاد ثبت نمی‌کنند.",
  "This lot has bids. Say why you are cancelling.": "برای این بسته پیشنهاد ثبت شده است. دلیل لغو را بنویسید.",
  "This lot has already ended.": "مزایدهٔ این بسته قبلاً تمام شده است.",
  "Extend by 1 to 7 days": "بین ۱ تا ۷ روز تمدید کنید.",
  "Only a lot taking bids can be extended.": "فقط بسته‌ای را که در حال پذیرفتن پیشنهاد است می‌توان تمدید کرد.",
  "A lot can be extended once.": "هر بسته را فقط یک بار می‌توان تمدید کرد.",
  "The reserve cannot be below the opening bid": "حداقل قیمت نمی‌تواند کمتر از پیشنهاد شروع باشد.",
  "A lot takes bids for at least one day.": "هر بسته دست‌کم یک روز پیشنهاد می‌پذیرد.",
  "A lot takes bids for at most 21 days.": "هر بسته حداکثر ۲۱ روز پیشنهاد می‌پذیرد.",
  "Link each catalogue product to one item only.": "هر محصول کاتالوگ را فقط به یک قلم پیوند دهید.",
  "Only your own catalogue products can be linked.": "فقط محصولات کاتالوگ خودتان را می‌توانید پیوند دهید.",
  "You cannot bid on your own lot.": "نمی‌توانید روی بستهٔ خودتان پیشنهاد بدهید.",
  "Bidding on this lot has closed.": "مهلت پیشنهاد برای این بسته تمام شده است.",
  "A bid can only be raised. Withdraw it to bid lower.": "پیشنهاد را فقط می‌توان بالا برد. برای پیشنهاد کمتر، ابتدا آن را پس بگیرید.",
  "Bidding has closed; your bid is binding until the award deadline.": "مهلت پیشنهاد تمام شده است؛ پیشنهاد شما تا مهلت واگذاری الزام‌آور است.",
  "You have no bid on this lot.": "روی این بسته پیشنهادی ندارید.",
  "Bids are sealed until the lot closes.": "پیشنهادها تا پایان مزایدهٔ بسته محرمانه می‌مانند.",
  "The award deadline has passed.": "مهلت واگذاری گذشته است.",
  "That bid was withdrawn.": "آن پیشنهاد پس گرفته شده است.",
  "This lot was already awarded or ended.": "این بسته قبلاً واگذار شده یا مزایده‌اش تمام شده است.",
  "Give the lot a title": "برای بسته عنوانی بنویسید.",
  "Where is the lot?": "بسته کجاست؟",
  "Enter your bid": "پیشنهاد خود را وارد کنید.",

  // Company, team and addresses
  "Your company is awaiting approval to buy on HubWeld. We review new companies within one business day.":
    "شرکت شما در انتظار تأیید برای خرید در HubWeld است. شرکت‌های جدید را ظرف یک روز کاری بررسی می‌کنیم.",
  "Your company is awaiting approval to sell. Your products are saved as drafts and can be published once HubWeld has verified the company.":
    "شرکت شما در انتظار تأیید برای فروش است. محصولاتتان به‌صورت پیش‌نویس ذخیره می‌شوند و پس از تأیید شرکت توسط HubWeld منتشر می‌شوند.",
  "A company needs at least one owner. Make someone else an owner first.": "هر شرکت دست‌کم یک مالک لازم دارد. ابتدا عضو دیگری را مالک کنید.",
  "Someone else changed the team at the same moment. Try again.": "هم‌زمان کس دیگری تیم را تغییر داد. دوباره تلاش کنید.",
  "Member not found": "عضو تیم پیدا نشد.",
  "Only owners and admins can manage the team.": "فقط مالکان و مدیران می‌توانند تیم را مدیریت کنند.",
  "Only an owner can change an owner or make someone an owner.": "فقط مالک می‌تواند نقش مالک دیگری را تغییر دهد یا کسی را مالک کند.",
  "This member changed meanwhile. Reload and try again.": "اطلاعات این عضو در این فاصله تغییر کرد. صفحه را دوباره بارگذاری کنید و دوباره تلاش کنید.",
  "This is that person's own account organization; it cannot be left. Transfer ownership instead.": "این شرکتِ حساب شخصی همین فرد است و نمی‌توان از آن خارج شد. به‌جای آن مالکیت را منتقل کنید.",
  "Only owners and admins can see invitations.": "فقط مالکان و مدیران دعوت‌نامه‌ها را می‌بینند.",
  "That person is already on the team.": "این شخص قبلاً عضو تیم است.",
  "Invitation not found": "دعوت‌نامه پیدا نشد.",
  "This invitation is no longer valid. Ask for a new one.": "این دعوت‌نامه دیگر معتبر نیست. دعوت‌نامهٔ جدیدی بخواهید.",
  "This invitation was already used.": "از این دعوت‌نامه قبلاً استفاده شده است.",
  "Organization not found": "شرکت پیدا نشد.",
  "Only owners and admins can edit the company.": "فقط مالکان و مدیران می‌توانند اطلاعات شرکت را ویرایش کنند.",
  "The sales contact must be a member of the team.": "مسئول فروش باید عضو تیم باشد.",
  "Only owners, admins and members who buy can edit addresses.": "فقط مالکان، مدیران و اعضایی که خرید می‌کنند می‌توانند نشانی‌ها را ویرایش کنند.",
  "Address not found": "نشانی پیدا نشد.",
  "City is required": "شهر را وارد کنید.",
  "Contact name is required": "نام فرد رابط را وارد کنید.",
  "Enter the street address": "نشانی خیابان را وارد کنید.",
  "Street address is required": "نشانی خیابان را وارد کنید.",
  "Use a two-letter country code": "از کد دوحرفی کشور استفاده کنید.",

  // Finance (admin forms that share lib schemas)
  "Each currency once.": "هر ارز را فقط یک بار وارد کنید.",
  "Enter the transfer reference so the payment can be traced.": "شمارهٔ پیگیری انتقال را وارد کنید تا پرداخت قابل ردیابی باشد.",
  "Payment date is in the future.": "تاریخ پرداخت در آینده است.",

  // Import preview rows (src/lib/inventory-import.ts) and BOM lines (src/lib/bom.ts)
  "Needs a part number or SKU.": "شمارهٔ قطعه یا SKU لازم است.",
  "SKU is longer than 80 characters.": "SKU بیشتر از ۸۰ نویسه است.",
  "Part number is longer than 80 characters.": "شمارهٔ قطعه بیشتر از ۸۰ نویسه است.",
  "Needs a name.": "نام لازم است.",
  "Name is shorter than 3 characters.": "نام کوتاه‌تر از ۳ نویسه است.",
  "Needs a brand.": "برند لازم است.",
  "Needs a category.": "دسته‌بندی لازم است.",
  "Use an https:// image link.": "برای تصویر از پیوند https:// استفاده کنید.",
  "Map a part number or SKU column.": "ستونی را به شمارهٔ قطعه یا SKU اختصاص دهید.",
  "Map a name or description column.": "ستونی را به نام یا توضیحات اختصاص دهید.",
  "Give a part number or a description.": "شمارهٔ قطعه یا توضیحی بنویسید.",
  "Quantity missing.": "تعداد وارد نشده است.",
};

/** A count in Persian digits; anything that is not a number is kept as is. */
function n(s: string): string {
  const v = Number(s.replace(/,/g, ""));
  return Number.isFinite(v) ? formatNumber(v, "fa") : s;
}

const conditionFa: Record<string, string> = { new: "نو", used: "کارکرده", refurbished: "بازسازی‌شده" };
const importStatusFa: Record<string, string> = {
  preview: "در مرحلهٔ پیش‌نمایش است",
  applying: "در حال اعمال است",
  applied: "اعمال شده است",
  failed: "ناموفق بوده است",
  discarded: "کنار گذاشته شده است",
};
const mapFieldFa: Record<string, string> = { brand: "برند", price: "قیمت", stock: "موجودی", category: "دسته‌بندی" };
const scopeFa: Record<string, string> = { buy: "خرید کنید", sell: "بفروشید", "see finances": "امور مالی را ببینید" };

/** Messages with variable parts. `fa` receives the regex match. */
export const errorPatterns: { re: RegExp; fa: (m: RegExpMatchArray) => string }[] = [
  // Client fallbacks (src/lib/api.ts) and rate limits (src/lib/rate-limit.ts)
  { re: /^Request failed \((\d+)\)$/, fa: (m) => `درخواست انجام نشد (خطای ${m[1]}). دوباره تلاش کنید.` },
  { re: /^Too many attempts\. Try again in (\S+) minutes?\.$/, fa: (m) => `تعداد تلاش‌ها زیاد بود. ${n(m[1])} دقیقهٔ دیگر دوباره تلاش کنید.` },

  // Zod defaults
  { re: /^String must contain at least (\d+) character\(s\)$/, fa: (m) => `دست‌کم ${n(m[1])} نویسه وارد کنید.` },
  { re: /^String must contain at most (\d+) character\(s\)$/, fa: (m) => `حداکثر ${n(m[1])} نویسه مجاز است.` },
  { re: /^String must contain exactly (\d+) character\(s\)$/, fa: (m) => `دقیقاً ${n(m[1])} نویسه وارد کنید.` },
  { re: /^Number must be greater than or equal to (-?[\d.]+)$/, fa: (m) => `عدد باید دست‌کم ${n(m[1])} باشد.` },
  { re: /^Number must be less than or equal to (-?[\d.]+)$/, fa: (m) => `عدد باید حداکثر ${n(m[1])} باشد.` },
  { re: /^Number must be greater than (-?[\d.]+)$/, fa: (m) => `عدد باید بیشتر از ${n(m[1])} باشد.` },
  { re: /^Number must be less than (-?[\d.]+)$/, fa: (m) => `عدد باید کمتر از ${n(m[1])} باشد.` },
  { re: /^Array must contain at least (\d+) element\(s\)$/, fa: (m) => `دست‌کم ${n(m[1])} مورد لازم است.` },
  { re: /^Array must contain at most (\d+) element\(s\)$/, fa: (m) => `حداکثر ${n(m[1])} مورد مجاز است.` },
  // zod 4 wording (v0.3.0 moved to zod 4; the zod 3 patterns above stay for safety)
  { re: /^Too small: expected string to have >=(\d+) characters?$/, fa: (m) => `دست‌کم ${n(m[1])} نویسه وارد کنید.` },
  { re: /^Too big: expected string to have <=(\d+) characters?$/, fa: (m) => `حداکثر ${n(m[1])} نویسه مجاز است.` },
  { re: /^Too (?:small|big): expected string to have exactly (\d+) characters?$/, fa: (m) => `دقیقاً ${n(m[1])} نویسه وارد کنید.` },
  { re: /^Too small: expected number to be >=(-?[\d.]+)$/, fa: (m) => `عدد باید دست‌کم ${n(m[1])} باشد.` },
  { re: /^Too big: expected number to be <=(-?[\d.]+)$/, fa: (m) => `عدد باید حداکثر ${n(m[1])} باشد.` },
  { re: /^Too small: expected number to be >(-?[\d.]+)$/, fa: (m) => `عدد باید بیشتر از ${n(m[1])} باشد.` },
  { re: /^Too big: expected number to be <(-?[\d.]+)$/, fa: (m) => `عدد باید کمتر از ${n(m[1])} باشد.` },
  { re: /^Too small: expected array to have >=(\d+) items?$/, fa: (m) => `دست‌کم ${n(m[1])} مورد لازم است.` },
  { re: /^Too big: expected array to have <=(\d+) items?$/, fa: (m) => `حداکثر ${n(m[1])} مورد مجاز است.` },
  { re: /^Invalid option: expected one of .+$/, fa: () => "یکی از گزینه‌های موجود را انتخاب کنید." },
  { re: /^Invalid input: expected \w+, received undefined$/, fa: () => "این فیلد الزامی است." },
  { re: /^Invalid input: expected int, received number$/, fa: () => "یک عدد صحیح وارد کنید." },
  { re: /^Invalid input: expected \w+, received \w+$/, fa: () => "نوع مقدار واردشده درست نیست." },
  { re: /^Invalid input: expected .+$/, fa: () => "مقدار واردشده معتبر نیست." },
  { re: /^Invalid enum value\. Expected .+$/, fa: () => "یکی از گزینه‌های موجود را انتخاب کنید." },
  { re: /^Invalid literal value, expected .+$/, fa: () => "مقدار واردشده معتبر نیست." },
  { re: /^Expected \w+, received \w+$/, fa: () => "نوع مقدار واردشده درست نیست." },

  // Stock
  { re: /^Not enough stock for (.+)\. Lower the quantity or unlink it\.$/, fa: (m) => `موجودی ${m[1]} کافی نیست. تعداد را کم کنید یا پیوند آن را بردارید.` },
  { re: /^Not enough stock left to restore (.+)$/, fa: (m) => `برای بازگرداندن ${m[1]} موجودی کافی باقی نمانده است.` },
  { re: /^Not enough stock for (.+)$/, fa: (m) => `موجودی ${m[1]} کافی نیست.` },
  { re: /^Insufficient stock for (.+)$/, fa: (m) => `موجودی ${m[1]} کافی نیست.` },
  { re: /^(.+) is no longer available$/, fa: (m) => `${m[1]} دیگر در دسترس نیست.` },
  {
    re: /^The supplier no longer has enough stock of (.+)\. Ask them to revise the quote\.$/,
    fa: (m) => `تأمین‌کننده دیگر موجودی کافی از ${m[1]} ندارد. از او درخواست اصلاح پیشنهاد قیمت کنید.`,
  },

  // Cart, orders, uploads
  { re: /^At most (\S+) lines per seller\.$/, fa: (m) => `برای هر فروشنده حداکثر ${n(m[1])} قلم مجاز است.` },
  { re: /^(\S+) item.? not shipped yet$/, fa: (m) => `${n(m[1])} قلم هنوز ارسال نشده است.` },
  { re: /^File too large\. Max (\S+?)MB\.$/, fa: (m) => `حجم فایل زیاد است. حداکثر ${n(m[1])} مگابایت.` },
  {
    re: /^Orders cannot be placed in (\w+) yet\. Choose (.+)\.$/,
    fa: (m) => `فعلاً نمی‌توان با ${m[1]} سفارش ثبت کرد. ${m[2].split(" or ").join(" یا ")} را انتخاب کنید.`,
  },

  // Part requests and BOM
  { re: /^A line: that listing is not a match any more\.$/, fa: () => "کالای یکی از ردیف‌ها دیگر منطبق نیست." },
  { re: /^(.+): that listing is not a match any more\.$/, fa: (m) => `${m[1]}: این کالا دیگر منطبق نیست.` },
  { re: /^(.+): only (\S+) in stock\. Ask for quotes instead\.$/, fa: (m) => `${m[1]}: فقط ${n(m[2])} عدد موجود است. به‌جای آن پیشنهاد قیمت بخواهید.` },
  {
    re: /^These lines match (\S+) suppliers; invite at most (\S+), or ask everyone\.$/,
    fa: (m) => `این ردیف‌ها با ${n(m[1])} تأمین‌کننده منطبق‌اند؛ حداکثر ${n(m[2])} تأمین‌کننده را دعوت کنید یا از همه پیشنهاد بخواهید.`,
  },
  { re: /^Leave suppliers at least (\S+) hours to quote\.$/, fa: (m) => `دست‌کم ${n(m[1])} ساعت به تأمین‌کنندگان فرصت دهید تا پیشنهاد قیمت بدهند.` },
  { re: /^A request can stay open for at most (\S+) days\.$/, fa: (m) => `هر درخواست حداکثر ${n(m[1])} روز باز می‌ماند.` },
  { re: /^You offered more than the (\S+) asked for\.$/, fa: (m) => `بیش از ${n(m[1])} عدد درخواستی پیشنهاد داده‌اید.` },
  {
    re: /^The buyer does not accept (\w+) for one of the items\.$/,
    fa: (m) => `خریدار برای یکی از اقلام، کالای ${conditionFa[m[1]] ?? m[1]} نمی‌پذیرد.`,
  },

  // Auctions
  { re: /^The opening bid is (\$[\d.,]+)\.$/, fa: (m) => `پیشنهاد شروع ${m[1]} است.` },

  // Inventory import
  { re: /^This import is already (\w+)\.$/, fa: (m) => `این درون‌ریزی ${importStatusFa[m[1]] ?? `قبلاً ${m[1]} شده است`}.` },
  {
    re: /^The file has (\S+) rows; the limit is (\S+)\. Split it into smaller files\.$/,
    fa: (m) => `فایل ${n(m[1])} ردیف دارد و سقف آن ${n(m[2])} ردیف است. آن را به چند فایل کوچک‌تر تقسیم کنید.`,
  },

  // Company and team
  {
    re: /^Your role in this company does not allow you to (.+)\. Ask an owner or admin\.$/,
    fa: (m) => `نقش شما در این شرکت اجازه نمی‌دهد ${scopeFa[m[1]] ?? m[1]}. از مالک یا مدیر شرکت بخواهید.`,
  },
  {
    re: /^This invitation is for (.+)\. Sign in with that address to accept it\.$/,
    fa: (m) => `این دعوت‌نامه برای ${m[1]} است. برای پذیرفتن آن با همین ایمیل وارد شوید.`,
  },
  { re: /^A company can keep up to (\S+) addresses\.$/, fa: (m) => `هر شرکت حداکثر ${n(m[1])} نشانی می‌تواند داشته باشد.` },
  {
    re: /^You are the only owner of (.+)\. Make another member an owner on the Team page first\.$/,
    fa: (m) => `شما تنها مالک ${m[1]} هستید. ابتدا در صفحهٔ تیم، عضو دیگری را مالک کنید.`,
  },
  // Import preview rows and BOM lines
  { re: /^"(.*)" is not a price\.$/, fa: (m) => `«${m[1]}» قیمت معتبری نیست.` },
  { re: /^"(.*)" is not a whole number\.$/, fa: (m) => `«${m[1]}» عدد صحیح نیست.` },
  { re: /^"(.*)" is not a whole quantity\.$/, fa: (m) => `«${m[1]}» تعداد صحیحی نیست.` },
  { re: /^"(.*)" is not a valid number here\.$/, fa: (m) => `«${m[1]}» در این ستون عدد معتبری نیست.` },
  { re: /^Unknown category "(.*)"\. Did you mean (.+)\?$/, fa: (m) => `دسته‌بندی «${m[1]}» شناخته نشد. منظورتان ${m[2]} بود؟` },
  { re: /^Unknown category "(.*)"\.$/, fa: (m) => `دسته‌بندی «${m[1]}» شناخته نشد.` },
  { re: /^Unknown condition "(.*)"\. Use one of (.+)\.$/, fa: (m) => `وضعیت «${m[1]}» شناخته نشد. یکی از این‌ها را به کار ببرید: ${m[2]}.` },
  { re: /^Unknown currency "(.*)"\. Use one of (.+)\.$/, fa: (m) => `ارز «${m[1]}» شناخته نشد. یکی از این‌ها را به کار ببرید: ${m[2]}.` },
  { re: /^Same product as row (\S+)\.$/, fa: (m) => `همان محصول ردیف ${n(m[1])} است.` },
  { re: /^Map the (brand|price|stock|category) column\.$/, fa: (m) => `ستونی را به ${mapFieldFa[m[1]] ?? m[1]} اختصاص دهید.` },
];
