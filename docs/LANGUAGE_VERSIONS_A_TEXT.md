# Vietnamese text, Batch A: for the founder to read and correct

> **18 Dec 2026: the voice changed.** The founder decided the Vietnamese shop addresses the customer as
> "bạn" everywhere. Every "quý khách" below now reads "bạn" on the site ("Xin quý khách …" reads
> "Vui lòng …", the email greeting reads "Chào bạn,"). No promise changed in meaning. This list was not
> rewritten: the current wording is in `src/i18n/vi.ts`, `src/lib/custom-orders/customer-text.vi.ts` and
> `src/lib/catalog/vietnameseReference.ts`.

Every sentence Batch A of `docs/LANGUAGE_VERSIONS_CHECKLIST.md` puts on the site, English
beside Vietnamese: Support, About, Business Partners, Orders, checkout and its result page,
the site's default title and shared-link card, and the note on Terms and Legal. No Vietnamese
speaker has read the Vietnamese yet. Write the correction in the last column (or tell Claude
the key and the new sentence); the sentences live in `src/i18n/vi.ts` under the same key.

Marks such as `{order}` are filled in by the site and must stay as they are. This file was
regenerated after the review (`docs/LANGUAGE_VERSIONS_A_REVIEW.md`); the tables show the
current text.

## Founder to decide

| # | Question | On the site now | An alternative |
|---|---|---|---|
| 1 | **"Recognition pieces"** (Support, Business Partners, site description). "Kỷ niệm chương" usually means a commemorative medal or plaque. Is that the product? | kỷ niệm chương | "sản phẩm vinh danh" or "quà lưu niệm vinh danh" |
| 2 | **"Proof"**. | "bản thiết kế" (as on the home page and How It Works) | "bản duyệt" or "bản mẫu" |
| 3 | **"Cast"** ("Nothing is cast until you approve it", "Cast by hand"). | "đúc" ("Chúng tôi chỉ đúc sản phẩm sau khi quý khách đã duyệt", "Đúc thủ công") | "đổ khuôn" |
| 4 | **Business Partners heading.** | Menu: "Đối tác" (your choice). Page heading and browser title: "Đối tác doanh nghiệp". | "Đối tác" for the heading too |
| 5 | **About page: the English was rewritten, not only translated.** Half of it described the old calligraphy studio: four steps ending in "wearable garments"; a block on phonetic, literal and poetic renderings with the internal code "(INV-011)" and a "David → Đa-vít → 大衛" example; "Explore the Gallery". | The page now describes the keepsake shop and states only what the site already promises elsewhere (see "About: what it promises" below). The old text is in git: `git show a46e2ba:src/app/about/page.tsx`. | Restore the old explanation and example, or give your own wording. Nothing links to this page today. |
| 6 | **Support: what to include in an e-mail.** It said "Include your order link if you have one". The link opens the order for anyone who has it, and that page can accept a quote and approve a design. | "Include your request number and the email address you used. Keep your order link private: anyone who has it can open your order." | Your wording |
| 7 | **Time zone of an order's date** on the Orders page. | Central Time (America/Chicago), for every visitor and both languages. Before, it was the server's date (UTC), so an evening order showed the next day. | Another zone |
| 8 | **Site default title and description** (browser tab and shared links for a page with none of its own). The old ones said "Personalized Asian Calligraphy Artwork & Apparel". | "Thi Bút \| Crystal-Look Resin Keepsakes with Vietnamese Verse" / "Thi Bút \| Kỷ vật nhựa resin trong như pha lê với thơ Việt" | Your wording |
| 9 | **Orders page heading.** It said "Orders & Digital Library" and spoke of "300 DPI archival masters". | "Your Orders" / "Đơn hàng của quý khách" | Your wording |
| 10 | **Order states.** PAID "Đã thanh toán", PROCESSING "Đang xử lý", IN_PRODUCTION "Đang sản xuất", SHIPPED "Đã gửi hàng", DELIVERED "Đã giao", FULFILLED "Đã hoàn tất", PARTIALLY_FULFILLED "Đã hoàn tất một phần", COMPLETED "Hoàn thành". No code sets FULFILLED or COMPLETED today. | As listed | Your wording, once you decide what "fulfilled" means |
| 11 | **Business Partners, first item of "What Partners Order".** "Closing gifts with the home, family name and date". | "Quà mừng hoàn tất mua nhà, ghi căn nhà, họ gia đình và ngày tháng" | "...có hình căn nhà, họ gia đình và ngày tháng" |
| 12 | **Checkout: technical wording.** "server-verified pricing" and "Session Unavailable". | "giá đã được máy chủ xác nhận"; "Phiên không khả dụng" | "giá chính thức"; "Không mở được giỏ hàng này" |
| 13 | **Support: badge above the heading.** | Badge "Trợ giúp & Hỗ trợ" directly above the heading "Hỗ trợ" | Drop the badge on the Vietnamese page, or "Trung tâm trợ giúp" |
| 14 | **"Online payment is not open yet"** (shown under the Pay button on a Vietnamese page while Stripe is not set up). | "Thanh toán trực tuyến chưa mở. Xin quý khách gửi email đến support@thibut.com, chúng tôi sẽ hỗ trợ quý khách đặt hàng." | Your wording; or hide Buy Now until payments open |

## About: what it promises

The reviewer asked whether the business can keep each statement. After the review the page
states only these, each of which another page already says:

| Statement | Where the site already says it |
|---|---|
| Made to order | Home, How It Works, cart |
| Cast by hand | Design page ("Each piece is cast by hand, so yours will vary") |
| Personalized and custom pieces are made only after you approve the design | Home step 3, Support, How It Works |

Sentences changed after the review (English; the Vietnamese follows each):

| Key | Was | Now |
|---|---|---|
| `about.steps.3.body` | Each piece is cast to order and checked before it ships. | Each piece is cast by hand, to order. |
| `about.principleBody` | So the words come first. On every personalized or custom piece we check the wording with you on the proof before anything is made. | So the words come first. On personalized and custom pieces, you see the design and approve it before we make it. |
| `about.checksTitle` | What we check with you | How each piece is made |
| `about.checks` | Vietnamese spelling and tone marks / Names and dates / How a verse is broken into lines | Made to order / Cast by hand / Personalized and custom pieces are made only after you approve the design |
| `about.lead`, `about.metaDescription`, `site.titleDefault` | "crystal-look keepsakes" | "crystal-look resin keepsakes", so nobody takes the product for crystal or glass |
| `about.nameQuestion`, `about.together` | "Thi Bút" written in | `{name}`, so the name is marked as Vietnamese for screen readers |

Still for you: "Made by Hand" as the fourth step's title, and whether the old explanation of
renderings should come back (item 5 above).

## Founder to confirm

- **Register.** "Quý khách" on Support, Orders, checkout, its result page and Business
  Partners; "bạn" on About, the home page and the browsing pages. "Quý vị" is not used.
  Support links to the Custom Design page, so one customer can meet both forms.
- **Other changed English** (so it is true of the shop today): `site.*`, `orders.metaTitle`,
  `orders.title`, `orders.lead`, `orders.browserSession`, `orders.emptyTitle`,
  `orders.emptyBody`, `orders.itemFallback`, `orders.productFallback`,
  `checkoutResult.itemFallback`, `checkoutResult.history` (was "Order History & Library"),
  `checkoutResult.confirmingPaid` (was "...finalizing your order ledger and print master
  now"), `support.contactBody`, `support.topics.4.body` and `orders.emptyBody` ("Each
  Personalized or Custom order has a private link": Personalized orders have one too).
- **Not changed, though out of date:** the checkout sentence "Select a personalized
  calligraphy piece in the Studio or review your cart before proceeding to payment." It is
  shown when someone opens `/checkout` with nothing to pay for. The English is the payment
  code's own; the Vietnamese says "Xin quý khách chọn một sản phẩm hoặc xem lại giỏ hàng
  trước khi thanh toán." Say if the English should change too.
- **Under the Pay button on a Vietnamese page** (`checkout.refusals.*`, `checkout.payFailed`
  and `cartErrors.templateRefused`): the payment code answers in English only, so the page
  says the same reason in Vietnamese. The English lines in the `checkout.refusals` rows are
  not drawn on the English page (it shows the payment code's own sentence); they are there
  so you can see what each Vietnamese line stands for.
- **Terms and Legal note:** "Trang này được viết bằng tiếng Anh. Bản tiếng Anh là bản có
  hiệu lực áp dụng; hiện chưa có bản dịch tiếng Việt." For counsel with the rest of those
  pages, which still describe the old marketplace.
- **Old Studio rows on checkout** (`checkout.digitalMaster`, `.printMaster`, `.meaningTitle`,
  `.inputPhrase`, `.script`, `.romanization`, `.meaning`, `.snapshot`, `.royalty`,
  `.personalization`, `.digitalLine`, `.merchandise`, `.noteFrozen`, `.returnToStudio`): no
  new order can show them. Translated plainly; a light read is enough.

## Site default title, description and shared-link card

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `site.titleDefault` | Thi Bút \| Crystal-Look Resin Keepsakes with Vietnamese Verse | Thi Bút \| Kỷ vật nhựa resin trong như pha lê với thơ Việt |  |
| `site.description` | Thi Bút makes crystal-look resin keepsakes to order, with Vietnamese verse, calligraphy and your own photos: gifts for family, weddings and remembrance, recognition pieces and décor. | Thi Bút làm kỷ vật nhựa resin trong như pha lê theo đơn, với thơ Việt, thư pháp và ảnh của chính bạn: quà tặng gia đình, cưới hỏi và tưởng nhớ, kỷ niệm chương và vật trang trí. |  |
| `site.cardDescription` | Made-to-order resin keepsakes with Vietnamese verse and your own photos. | Kỷ vật resin làm theo đơn, với thơ Việt và ảnh của chính bạn. |  |
| `site.organization` | Thi Bút makes crystal-look resin keepsakes to order, with Vietnamese verse, calligraphy and customers' own photos. | Thi Bút làm kỷ vật nhựa resin trong như pha lê theo đơn, với thơ Việt, thư pháp và ảnh của chính khách hàng. |  |

## Support (`/support`)

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `support.metaTitle` | Support & Help Center | Hỗ trợ & Trợ giúp |  |
| `support.metaDescription` | Help with Thi Bút orders: photos, verses, proofs, order status, shipping and business orders. | Hỗ trợ về đơn hàng Thi Bút: ảnh, câu thơ, bản thiết kế, tình trạng đơn hàng, vận chuyển và đơn hàng doanh nghiệp. |  |
| `support.badge` | Help & Assistance | Trợ giúp & Hỗ trợ |  |
| `support.title` | Support | Hỗ trợ |  |
| `support.lead` | Need help with your Thi Bút? | Quý khách cần hỗ trợ về sản phẩm Thi Bút? |  |
| `support.intro` | Questions about photos, wording, proofs or an order in progress? Start here, or email us. | Quý khách có câu hỏi về ảnh, lời chữ, bản thiết kế hay một đơn hàng đang làm? Xin bắt đầu tại đây, hoặc gửi email cho chúng tôi. |  |
| `support.processTitle` | How Custom Orders Work | Quy trình đặt thiết kế riêng |  |
| `support.processBody` | See the six steps from sending your photos to approval and shipping, with sizes and prices. | Xem sáu bước, từ lúc gửi ảnh đến khi duyệt bản thiết kế và giao hàng, cùng kích thước và giá. |  |
| `support.processLink` | See the Process | Xem quy trình |  |
| `support.contactTitle` | Contact Support | Liên hệ hỗ trợ |  |
| `support.contactBody` | Email us about an order, a design or a date you need a piece by. Include your request number and the email address you used. Keep your order link private: anyone who has it can open your order. | Xin gửi email cho chúng tôi về đơn hàng, mẫu thiết kế hoặc ngày quý khách cần nhận sản phẩm. Xin ghi kèm mã yêu cầu và địa chỉ email quý khách đã dùng. Xin giữ kín đường dẫn đơn hàng: bất kỳ ai có đường dẫn đều mở được đơn hàng của quý khách. |  |
| `support.contactButton` | Contact Thi Bút Support | Liên hệ hỗ trợ Thi Bút |  |
| `support.commonTitle` | Common Questions | Câu hỏi thường gặp |  |
| `support.topics.0.title` | Buy Now, Personalized and Custom | Mua ngay, Cá nhân hóa và Thiết kế riêng |  |
| `support.topics.0.body` | Buy Now ships a design as shown. Personalized puts your photo into a ready design. Custom is designed for you and quoted first. | Mua ngay: quý khách nhận đúng mẫu như hình. Cá nhân hóa: ảnh của quý khách được đặt vào một mẫu có sẵn. Thiết kế riêng: mẫu được thiết kế riêng cho quý khách và được báo giá trước. |  |
| `support.topics.1.title` | Your Photos | Ảnh của quý khách |  |
| `support.topics.1.body` | Send JPEG, PNG or WebP files up to 4 MB each. The sharper and better lit the photo, the better the finished piece. | Xin gửi tệp JPEG, PNG hoặc WebP, mỗi tệp tối đa 4 MB. Ảnh càng nét và càng đủ sáng thì sản phẩm hoàn thiện càng đẹp. |  |
| `support.topics.2.title` | Verses & Wording | Câu thơ & lời chữ |  |
| `support.topics.2.body` | Choose a verse from the Verse Library or send your own words. We check Vietnamese spelling and tone marks with you on the proof. | Quý khách có thể chọn một câu trong Vườn thơ hoặc gửi lời của riêng mình. Chúng tôi cùng quý khách kiểm tra chính tả và dấu tiếng Việt trên bản thiết kế. |  |
| `support.topics.3.title` | Proofs & Approval | Bản thiết kế & duyệt mẫu |  |
| `support.topics.3.body` | For Personalized and Custom orders you see the design before we make it. Nothing is cast until you approve it. | Với đơn Cá nhân hóa và Thiết kế riêng, quý khách xem bản thiết kế trước khi chúng tôi làm. Chúng tôi chỉ đúc sản phẩm sau khi quý khách đã duyệt. |  |
| `support.topics.4.title` | Order Status | Tình trạng đơn hàng |  |
| `support.topics.4.body` | Each Personalized or Custom order has a private link, sent by email, that shows where your design and your order stand. | Mỗi đơn Cá nhân hóa hoặc Thiết kế riêng có một đường dẫn riêng, gửi qua email, cho biết bản thiết kế và đơn hàng của quý khách đang ở bước nào. |  |
| `support.topics.5.title` | Shipping | Vận chuyển |  |
| `support.topics.5.body` | Every piece is made to order. Shipping cost is shown at checkout before you pay. Email us if you need a piece by a certain date. | Mỗi sản phẩm đều được làm theo đơn. Phí vận chuyển được hiển thị ở bước thanh toán, trước khi quý khách trả tiền. Nếu cần nhận sản phẩm trước một ngày nhất định, xin gửi email cho chúng tôi. |  |
| `support.topics.6.title` | Business Orders | Đơn hàng doanh nghiệp |  |
| `support.topics.6.body` | Recognition pieces and gifts in quantity, with your logo and wording. See Business Partners or email us for a quote. | Kỷ niệm chương và quà tặng số lượng lớn, có logo và lời chữ của quý khách. Xin xem trang Đối tác hoặc gửi email để nhận báo giá. |  |

## About (`/about`)

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `about.metaTitle` | About Thi Bút — Meaning Before Style | Về Thi Bút — Ý nghĩa đi trước kiểu dáng |  |
| `about.metaDescription` | What the name Thi Bút means, and how we turn names, verses and family photos into made-to-order crystal-look resin keepsakes. | Ý nghĩa của tên gọi Thi Bút, và cách chúng tôi biến tên, câu thơ và ảnh gia đình thành kỷ vật nhựa resin trong như pha lê, làm theo đơn. |  |
| `about.eyebrow` | About Thi Bút | Về Thi Bút |  |
| `about.headingLine1` | Words carry meaning. | Lời chứa ý nghĩa. |  |
| `about.headingLine2` | Strokes give them character. | Nét bút tạo nên thần thái. |  |
| `about.lead` | Thi Bút turns names, verses and family photos into crystal-look resin keepsakes, made to order. | Thi Bút biến tên, câu thơ và ảnh gia đình thành kỷ vật nhựa resin trong như pha lê, làm theo đơn. |  |
| `about.nameQuestion` | What does {name} mean? | {name} nghĩa là gì? |  |
| `about.thi` | Poetry | Thơ |  |
| `about.but` | Pen · Brush | Cây bút · Bút lông |  |
| `about.together` | Together, {name} evokes the poetic brush: words expressed through artistic strokes. | Ghép lại, {name} gợi hình ảnh ngọn bút thơ: lời được thể hiện qua những nét bút nghệ thuật. |  |
| `about.wordsBecomeArt` | Words Become Art. | Lời hóa thành nghệ thuật. |  |
| `about.wordsBody` | A name can carry identity. A phrase can carry conviction. A family name can carry history. Thi Bút gives those words a visual form. | Một cái tên mang theo bản sắc. Một câu nói mang theo niềm tin. Một họ tộc mang theo lịch sử. Thi Bút trao cho những lời ấy một hình hài. |  |
| `about.howTitle` | How it works | Cách thực hiện |  |
| `about.steps.0.title` | Choose or Describe | Chọn mẫu hoặc mô tả |  |
| `about.steps.0.body` | Pick a ready-made design, or tell us the piece you have in mind. | Chọn một mẫu có sẵn, hoặc cho chúng tôi biết sản phẩm bạn hình dung. |  |
| `about.steps.1.title` | Send Your Words and Photos | Gửi lời và ảnh |  |
| `about.steps.1.body` | A name, a date, a verse, and the photos that matter to you. | Một cái tên, một ngày tháng, một câu thơ, và những tấm ảnh quan trọng với bạn. |  |
| `about.steps.2.title` | Approve the Design | Duyệt bản thiết kế |  |
| `about.steps.2.body` | For personalized and custom pieces, you see the design before we make it. | Với sản phẩm cá nhân hóa và thiết kế riêng, bạn xem bản thiết kế trước khi chúng tôi làm. |  |
| `about.steps.3.title` | Made by Hand | Làm thủ công |  |
| `about.steps.3.body` | Each piece is cast by hand, to order. | Mỗi sản phẩm được đúc thủ công, theo đơn. |  |
| `about.principleTitle` | Meaning Before Style. | Ý nghĩa đi trước kiểu dáng. |  |
| `about.principleLead` | Beautiful lettering means little if the words are wrong. | Chữ đẹp đến đâu cũng chẳng còn mấy ý nghĩa nếu lời bị sai. |  |
| `about.principleBody` | So the words come first. On personalized and custom pieces, you see the design and approve it before we make it. | Vì vậy, lời luôn đi trước. Với sản phẩm cá nhân hóa và thiết kế riêng, bạn xem bản thiết kế và duyệt trước khi chúng tôi làm. |  |
| `about.checksTitle` | How each piece is made | Mỗi sản phẩm được làm thế nào |  |
| `about.checks.0` | Made to order | Làm theo đơn |  |
| `about.checks.1` | Cast by hand | Đúc thủ công |  |
| `about.checks.2` | Personalized and custom pieces are made only after you approve the design | Sản phẩm cá nhân hóa và thiết kế riêng chỉ được làm sau khi bạn duyệt bản thiết kế |  |
| `about.closing` | What will your words become? | Lời của bạn sẽ trở thành điều gì? |  |
| `about.startCustom` | Start a Custom Order | Bắt đầu thiết kế riêng |  |
| `about.browse` | Browse Designs | Xem các mẫu |  |

## Business Partners (`/business-partners`)

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `partners.metaTitle` | Business Partners — Recognition and Client Gifts | Đối tác doanh nghiệp — Kỷ niệm chương và quà tặng khách hàng |  |
| `partners.metaDescription` | ThiBút works with real estate agents, builders, salons, wedding planners, photographers, funeral homes, HR teams, schools, sports organizations and interior designers. | ThiBút hợp tác với môi giới bất động sản, nhà xây dựng, salon, đơn vị tổ chức cưới, nhiếp ảnh gia, nhà tang lễ, bộ phận nhân sự, trường học, tổ chức thể thao và nhà thiết kế nội thất. |  |
| `partners.badge` | ThiBút Business | ThiBút Doanh nghiệp |  |
| `partners.title` | Business Partners | Đối tác doanh nghiệp |  |
| `partners.lead` | Made-to-order recognition pieces and client gifts for organizations that mark milestones on behalf of the people they serve. | Kỷ niệm chương và quà tặng khách hàng làm theo đơn, dành cho những tổ chức thay mặt người mình phục vụ ghi dấu các cột mốc đáng nhớ. |  |
| `partners.contact` | Contact Us | Liên hệ với chúng tôi |  |
| `partners.whoTitle` | Who We Work With | Chúng tôi hợp tác với |  |
| `partners.who.0` | Real estate agents and builders | Môi giới bất động sản và nhà xây dựng |  |
| `partners.who.1` | Wedding planners and photographers | Đơn vị tổ chức cưới và nhiếp ảnh gia |  |
| `partners.who.2` | Salons and local businesses | Salon và doanh nghiệp địa phương |  |
| `partners.who.3` | Funeral homes | Nhà tang lễ |  |
| `partners.who.4` | HR departments and schools | Bộ phận nhân sự và trường học |  |
| `partners.who.5` | Sports organizations | Tổ chức thể thao |  |
| `partners.who.6` | Interior designers | Nhà thiết kế nội thất |  |
| `partners.whatTitle` | What Partners Order | Đối tác thường đặt |  |
| `partners.what.0` | Closing gifts with the home, family name and date | Quà mừng hoàn tất mua nhà, ghi căn nhà, họ gia đình và ngày tháng |  |
| `partners.what.1` | Grand opening pieces with your logo and a prosperity verse | Sản phẩm mừng khai trương có logo của quý khách và một câu chúc thịnh vượng |  |
| `partners.what.2` | Awards, retirement and years-of-service recognition | Giải thưởng, kỷ niệm nghỉ hưu và ghi nhận số năm cống hiến |  |
| `partners.what.3` | Reception artwork and branded décor | Tác phẩm cho khu lễ tân và vật trang trí mang thương hiệu |  |
| `partners.plannedNote` | Partner accounts with saved logos, approved templates, volume pricing and bulk recipient lists are planned. Today, partner orders are arranged directly with our team by email. | Chúng tôi dự định mở tài khoản đối tác với logo lưu sẵn, mẫu đã duyệt, giá theo số lượng và danh sách người nhận số lượng lớn. Hiện nay, đơn hàng đối tác được sắp xếp trực tiếp với chúng tôi qua email. |  |
| `partners.browse` | Browse Business Designs | Xem các mẫu cho doanh nghiệp |  |

## Orders (`/orders`)

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `orders.metaTitle` | Your Orders | Đơn hàng của quý khách |  |
| `orders.metaDescription` | Orders placed from this browser, with their production and shipping status. | Các đơn hàng đặt từ trình duyệt này, kèm tình trạng sản xuất và vận chuyển. |  |
| `orders.signedInAs` | Signed in as {email} | Đang đăng nhập: {email} |  |
| `orders.browserSession` | Orders From This Browser | Đơn hàng từ trình duyệt này |  |
| `orders.title` | Your Orders | Đơn hàng của quý khách |  |
| `orders.lead` | Orders you placed from this browser, with their production and shipping status. | Các đơn hàng quý khách đã đặt từ trình duyệt này, kèm tình trạng sản xuất và vận chuyển. |  |
| `orders.emptyTitle` | No orders here yet | Chưa có đơn hàng nào ở đây |  |
| `orders.emptyBody` | Orders you place appear here with their production and shipping status. A Personalized or Custom order has its own private link, sent by email. | Đơn hàng quý khách đặt sẽ hiện ở đây, kèm tình trạng sản xuất và vận chuyển. Đơn Cá nhân hóa và đơn Thiết kế riêng có đường dẫn riêng, gửi qua email. |  |
| `orders.browse` | Browse Designs | Xem các mẫu |  |
| `orders.customDesign` | Custom Design | Thiết kế riêng |  |
| `orders.placed` | Placed {date} | Đặt ngày {date} |  |
| `orders.tracking` | Tracking: {tracking} | Mã vận đơn: {tracking} |  |
| `orders.total` | Total | Tổng cộng |  |
| `orders.itemFallback` | Made-to-order piece | Sản phẩm làm theo đơn |  |
| `orders.productFallback` | Keepsake | Kỷ vật |  |
| `orders.sizePrefix` | Size {size} | Kích thước {size} |  |
| `orders.digitalMeta` | 4500 × 5400 px · 300 DPI PNG file | 4500 × 5400 px · tệp PNG 300 DPI |  |
| `orders.revoked` | (Revoked) | (Đã thu hồi) |  |
| `orders.download` | 300 DPI PNG | PNG 300 DPI |  |
| `orders.status.PENDING_PAYMENT` | Pending payment | Chờ thanh toán |  |
| `orders.status.PAID` | Paid | Đã thanh toán |  |
| `orders.status.PROCESSING` | Processing | Đang xử lý |  |
| `orders.status.PARTIALLY_FULFILLED` | Partially fulfilled | Đã hoàn tất một phần |  |
| `orders.status.FULFILLED` | Fulfilled | Đã hoàn tất |  |
| `orders.status.COMPLETED` | Completed | Hoàn thành |  |
| `orders.status.CANCELLED` | Cancelled | Đã hủy |  |
| `orders.status.REFUNDED` | Refunded | Đã hoàn tiền |  |
| `orders.status.PARTIALLY_REFUNDED` | Partially refunded | Đã hoàn tiền một phần |  |
| `orders.fulfilment.PENDING` | Pending | Chờ xử lý |  |
| `orders.fulfilment.PROCESSING` | Processing | Đang xử lý |  |
| `orders.fulfilment.IN_PRODUCTION` | In production | Đang sản xuất |  |
| `orders.fulfilment.SHIPPED` | Shipped | Đã gửi hàng |  |
| `orders.fulfilment.DELIVERED` | Delivered | Đã giao |  |
| `orders.fulfilment.CANCELLED` | Cancelled | Đã hủy |  |
| `orders.fulfilment.FAILED` | Failed | Không thành công |  |

## Checkout (`/checkout`)

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `checkout.metaTitle` | Secure Checkout | Thanh toán an toàn |  |
| `checkout.title` | Secure Checkout | Thanh toán an toàn |  |
| `checkout.lead` | Review your items and server-verified pricing before payment. | Xin quý khách xem lại sản phẩm và giá đã được máy chủ xác nhận trước khi thanh toán. |  |
| `checkout.qty` | Qty: {count} | Số lượng: {count} |  |
| `checkout.madeToOrder` | Made to order · catalog artwork as shown | Làm theo đơn · đúng mẫu như hình |  |
| `checkout.digitalMaster` | Instant 4500×5400 px @ 300 DPI Master | Bản gốc 4500×5400 px @ 300 DPI, tải ngay |  |
| `checkout.printMaster` | Print-Ready 4500×5400 px @ 300 DPI Master | Bản gốc sẵn sàng in 4500×5400 px @ 300 DPI |  |
| `checkout.meaningTitle` | Cultural Meaning & Romanization | Ý nghĩa văn hóa & phiên âm |  |
| `checkout.inputPhrase` | Input Phrase | Lời đã nhập |  |
| `checkout.script` | Calligraphy Script ({type}) | Chữ thư pháp ({type}) |  |
| `checkout.romanization` | Romanization | Phiên âm |  |
| `checkout.meaning` | Cultural Meaning | Ý nghĩa văn hóa |  |
| `checkout.snapshot` | Immutable Snapshot | Bản ghi cố định |  |
| `checkout.summary` | Order Summary | Tóm tắt đơn hàng |  |
| `checkout.royalty` | Artwork License Royalty | Phí bản quyền tác phẩm |  |
| `checkout.personalization` | AI & Brush Personalization | Cá nhân hóa bằng AI & nét bút |  |
| `checkout.digitalLine` | High-Res Digital Master (300 DPI) | Bản gốc kỹ thuật số độ phân giải cao (300 DPI) |  |
| `checkout.madeToOrderItems` | Made-to-order items | Sản phẩm làm theo đơn |  |
| `checkout.merchandise` | Merchandise & Print Production | Sản phẩm & in ấn |  |
| `checkout.shipping` | Shipping | Phí vận chuyển |  |
| `checkout.tax` | Estimated Tax | Thuế ước tính |  |
| `checkout.total` | Total (USD) | Tổng cộng (USD) |  |
| `checkout.secure` | Stripe Encrypted · Server-Verified Quote | Mã hóa bởi Stripe · Giá do máy chủ xác nhận |  |
| `checkout.noteCatalog` | Each piece is made to order. Production begins after payment, and you will receive tracking details when it ships. | Mỗi sản phẩm đều được làm theo đơn. Việc sản xuất bắt đầu sau khi thanh toán, và quý khách sẽ nhận được thông tin theo dõi vận chuyển khi hàng được gửi đi. |  |
| `checkout.noteFrozen` | By completing this purchase, your personalization version and license terms are permanently frozen on your order record and cannot be altered after checkout. | Khi hoàn tất giao dịch này, phiên bản cá nhân hóa và điều khoản bản quyền của quý khách được ghi cố định vĩnh viễn trên đơn hàng và không thể thay đổi sau khi thanh toán. |  |
| `checkout.pay` | Pay with Card | Thanh toán bằng thẻ |  |
| `checkout.preparing` | Preparing Secure Session... | Đang chuẩn bị phiên thanh toán an toàn... |  |
| `checkout.payFailed` | Unable to initiate checkout. Please try again. | Chưa thể bắt đầu thanh toán. Xin quý khách thử lại. |  |
| `checkout.networkError` | Network error while connecting to checkout. | Lỗi mạng khi kết nối đến bước thanh toán. |  |
| `checkout.emptyCustom` | Custom Keepsakes | Kỷ vật thiết kế riêng |  |
| `checkout.viewCart` | View Cart | Xem giỏ hàng |  |
| `checkout.backToCart` | Back to Cart | Quay lại giỏ hàng |  |
| `checkout.returnToStudio` | Return to Studio | Quay lại Studio |  |
| `checkout.emptyGenericTitle` | Checkout Is Not Available | Chưa thể thanh toán |  |
| `checkout.emptyGenericBody` | We could not prepare this checkout. Please try again later, or reach us through the Support page. | Chúng tôi chưa thể chuẩn bị bước thanh toán này. Xin quý khách thử lại sau, hoặc liên hệ với chúng tôi qua trang Hỗ trợ. |  |
| `checkout.refusals.itemUnavailable` | One item in your cart is not available right now | Một sản phẩm trong giỏ hàng hiện không đặt được. Xin quý khách quay lại giỏ hàng và bỏ sản phẩm đó. |  |
| `checkout.refusals.tooMany` | Too many checkout attempts. Please wait a moment, then try again. | Quý khách đã thử thanh toán quá nhiều lần. Xin chờ một lát rồi thử lại. |  |
| `checkout.refusals.notOpen` | Online payment is not open yet. Please email support@thibut.com and we will help you place your order. | Thanh toán trực tuyến chưa mở. Xin quý khách gửi email đến support@thibut.com, chúng tôi sẽ hỗ trợ quý khách đặt hàng. |  |
| `checkout.empty.cartEmpty.title` | Your Cart Is Empty | Giỏ hàng của quý khách đang trống |  |
| `checkout.empty.cartEmpty.message` | There are no active items ready for checkout in this cart. | Giỏ hàng này không có sản phẩm nào sẵn sàng để thanh toán. |  |
| `checkout.empty.otherSession.title` | Session Unavailable | Phiên không khả dụng |  |
| `checkout.empty.otherSession.message` | This cart belongs to a different browser session. Please return to your active cart. | Giỏ hàng này thuộc về một phiên trình duyệt khác. Xin quý khách quay lại giỏ hàng đang dùng. |  |
| `checkout.empty.itemUnavailable.title` | Item Unavailable | Sản phẩm không còn khả dụng |  |
| `checkout.empty.itemUnavailable.message` | One or more cart items are no longer available for fulfillment. | Một hoặc nhiều sản phẩm trong giỏ hàng không còn khả dụng để thực hiện đơn. |  |
| `checkout.empty.noSession.title` | No Active Checkout Session | Chưa có phiên thanh toán |  |
| `checkout.empty.noSession.message` | Select a personalized calligraphy piece in the Studio or review your cart before proceeding to payment. | Xin quý khách chọn một sản phẩm hoặc xem lại giỏ hàng trước khi thanh toán. |  |
| `checkout.empty.pricing.title` | Pricing Unavailable | Chưa tính được giá |  |
| `checkout.empty.pricing.message` | Unable to compute authoritative pricing for the selected item. | Chưa thể tính giá chính thức cho sản phẩm đã chọn. |  |

## Checkout result (`/checkout/success`)

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `checkoutResult.metaTitle` | Order Confirmation | Xác nhận đơn hàng |  |
| `checkoutResult.metaDescription` | Verify your Thi Bút payment confirmation and fulfillment status. | Kiểm tra xác nhận thanh toán và tình trạng thực hiện đơn hàng Thi Bút của quý khách. |  |
| `checkoutResult.thankYou` | Thank You | Cảm ơn quý khách |  |
| `checkoutResult.thankYouBody` | If you have just completed a payment, your confirmation email has the details of your order. To see an order on this page, open it in the browser you ordered with. | Nếu quý khách vừa hoàn tất thanh toán, email xác nhận có đầy đủ chi tiết đơn hàng. Để xem đơn hàng trên trang này, xin mở bằng trình duyệt quý khách đã dùng để đặt hàng. |  |
| `checkoutResult.myOrders` | My Orders | Đơn hàng của tôi |  |
| `checkoutResult.home` | Return Home | Về trang chủ |  |
| `checkoutResult.notFoundTitle` | Order Not Found | Không tìm thấy đơn hàng |  |
| `checkoutResult.notFoundBody` | We could not verify an order matching this checkout link. If you recently completed a payment, please check your confirmation email or review your order history. | Chúng tôi không xác minh được đơn hàng nào khớp với đường dẫn thanh toán này. Nếu quý khách vừa hoàn tất thanh toán, xin kiểm tra email xác nhận hoặc xem lại lịch sử đơn hàng. |  |
| `checkoutResult.notCompletedTitle` | Payment Not Completed | Thanh toán chưa hoàn tất |  |
| `checkoutResult.notCompletedBody` | Order {order} currently has status {status}. No production job has been dispatched. | Đơn hàng {order} hiện có trạng thái {status}. Chưa có việc sản xuất nào được tiến hành. |  |
| `checkoutResult.returnToCart` | Return to Cart | Quay lại giỏ hàng |  |
| `checkoutResult.customKeepsakes` | Custom Keepsakes | Kỷ vật thiết kế riêng |  |
| `checkoutResult.confirmedTitle` | Payment Confirmed | Đã xác nhận thanh toán |  |
| `checkoutResult.confirmedBody` | Your order {order} ({total}) has been verified and locked for fulfillment. | Đơn hàng {order} ({total}) của quý khách đã được xác minh và chốt để thực hiện. |  |
| `checkoutResult.downloadReady` | Instant 300 DPI Archival Download Ready | Tệp lưu trữ 300 DPI đã sẵn sàng để tải ngay |  |
| `checkoutResult.downloadItem` | Download {title} (PNG) | Tải {title} (PNG) |  |
| `checkoutResult.digitalFallback` | 300 DPI Digital Master | Bản gốc kỹ thuật số 300 DPI |  |
| `checkoutResult.orderReference` | Order Reference | Mã đơn hàng |  |
| `checkoutResult.itemFallback` | Made-to-order piece | Sản phẩm làm theo đơn |  |
| `checkoutResult.totalPaid` | Total Paid | Tổng đã thanh toán |  |
| `checkoutResult.history` | Order History | Lịch sử đơn hàng |  |
| `checkoutResult.continue` | Continue Exploring | Tiếp tục khám phá |  |
| `checkoutResult.confirmingTitle` | Confirming Your Payment | Đang xác nhận thanh toán của quý khách |  |
| `checkoutResult.confirmingPaid` | Stripe reported payment received for order {order} ({total}). We are finalizing your order now. | Stripe báo đã nhận thanh toán cho đơn hàng {order} ({total}). Chúng tôi đang hoàn tất đơn hàng của quý khách. |  |
| `checkoutResult.confirmingWaiting` | Order {order} ({total}) is currently awaiting payment confirmation from Stripe. | Đơn hàng {order} ({total}) đang chờ Stripe xác nhận thanh toán. |  |
| `checkoutResult.orderStatus` | Order Status | Tình trạng đơn hàng |  |
| `checkoutResult.pendingSettlement` | Pending Payment Settlement | Đang chờ hoàn tất thanh toán |  |
| `checkoutResult.orderNumber` | Order Number | Số đơn hàng |  |
| `checkoutResult.refresh` | Refresh Status | Cập nhật tình trạng |  |

## Terms and Legal: title and note only

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `legalPages.termsTitle` | Terms of Service | Điều khoản dịch vụ |  |
| `legalPages.termsDescription` | The rules that protect creators, customers, and Thi Bút. | Những quy định bảo vệ người sáng tạo, khách hàng và Thi Bút. |  |
| `legalPages.legalTitle` | Legal & IP Policy | Pháp lý & chính sách sở hữu trí tuệ |  |
| `legalPages.legalDescription` | Create with respect. Learn about Thi Bút's intellectual property, trademark, and copyright policies. | Sáng tạo với sự tôn trọng. Tìm hiểu chính sách của Thi Bút về sở hữu trí tuệ, nhãn hiệu và bản quyền. |  |
| `legalPages.englishApplies` | This page is written in English, and the English text is the one that applies. | Trang này được viết bằng tiếng Anh. Bản tiếng Anh là bản có hiệu lực áp dụng; hiện chưa có bản dịch tiếng Việt. |  |

## Shared: a picture that can no longer be shown (spoken text)

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `thumb.unavailable` | {alt} (picture no longer available) | {alt} (hình không còn nữa) |  |
