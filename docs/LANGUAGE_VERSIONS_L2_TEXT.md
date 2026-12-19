# Vietnamese text, phase L2: for the founder to read and correct

> **18 Dec 2026: the voice changed.** The founder decided the Vietnamese shop addresses the customer as
> "bạn" everywhere. Every "quý khách" below now reads "bạn" on the site ("Xin quý khách …" reads
> "Vui lòng …", the email greeting reads "Chào bạn,"). No promise changed in meaning. This list was not
> rewritten: the current wording is in `src/i18n/vi.ts`, `src/lib/custom-orders/customer-text.vi.ts` and
> `src/lib/catalog/vietnameseReference.ts`.

Every Vietnamese sentence that phase L2 puts on the shopping pages, beside its English: the
collection and category pages, the design page, the Verse Library, How It Works, the Custom
Design page and the cart. A person wrote each one, but no Vietnamese speaker has read them yet.

Write the correction in the last column (or tell Claude the key and the new sentence). The
sentences live in `src/i18n/vi.ts` under the same key; the names in the last two tables live
in `src/lib/catalog/vietnameseReference.ts` and can also be changed in admin.

The shopping pages are released in Vietnamese now, so that you can read them on the preview.
To hold them back until you have finished reading, one line does it: see "Holding the
Vietnamese back" in `docs/LANGUAGE_VERSIONS_PLAN.md`.

Marks such as `{name}` and `{price}` are filled in by the site and must stay as they are.
Prices are never translated: "$99.00" reads the same in both languages.

## A contradiction that needs the founder's answer first

Two English sentences on the site disagree, and the Vietnamese repeats both faithfully. Both
were on the site before this work. **Nothing was changed; the wording waits for your answer.**

| Where | English | Vietnamese |
|---|---|---|
| How It Works, Custom Design, step 3 (`how.customSteps.2`) | Submit and pay. Design work begins after payment. | Gửi yêu cầu và thanh toán. Việc thiết kế bắt đầu sau khi thanh toán. |
| Custom Design page, step 3 (`custom.steps.2.1`) | We send a quote. Design starts once you accept it. If a deposit applies, your quote says so before you pay anything. | Chúng tôi gửi báo giá. Việc thiết kế bắt đầu khi bạn chấp nhận báo giá. Nếu cần đặt cọc, báo giá sẽ ghi rõ trước khi bạn trả bất kỳ khoản nào. |

Which is the promise: payment first, or a quote first? When you say, both languages change
together.

## Founder to decide

| # | Question | On the site now | An alternative |
|---|---|---|---|
| 1 | The word for "Personalize" (a ready design with the customer's photo, fixed price). | "Cá nhân hóa"; the button reads "Cá nhân hóa với ảnh của quý khách" | "Đặt mẫu này với ảnh của quý khách" |
| 2 | The word for "proof" (the design the customer approves before we make the piece). | "bản thiết kế" (as in "duyệt bản thiết kế") | "bản xem trước" or "bản duyệt" |
| 3 | Size names. | Nhỏ, Vừa, Lớn, Rất lớn | "Cỡ nhỏ, Cỡ vừa, Cỡ lớn, Cỡ đại", or keep Small / Medium / Large / Extra Large |
| 4 | How we address the visitor (carried over from phase L1, still open). | "Quý khách" on the design page, the cart and every refusal; "bạn" on the collection pages, the Verse Library, How It Works and the Custom Design page | "Quý khách" everywhere |
| 5 | "Concept render" on the design page (the same open choice as in phase L1; the two change together). The review asked whether "ảnh minh họa" (illustration) is strong enough. | "Ảnh minh họa, không phải ảnh chụp sản phẩm đã hoàn thiện." | "Ảnh dựng mẫu, không phải ảnh chụp sản phẩm thật." or "Hình dựng ý tưởng, …" |
| 6 | Category "Real Estate Closing". | "Quà mừng nhận nhà" | "Hoàn tất mua nhà" |
| 7 | Two categories that are close in meaning: Personal has "Religious & Spiritual", Living has "Faith & Blessings". | "Tôn giáo & Tâm linh" and "Tín ngưỡng & Phước lành" | Any pair you prefer; they should not read as the same thing |
| 8 | The second half of the two seeded design titles. | "— Lời chúc ngày cưới", "— Tri ân cha mẹ" | Leave the titles as they are in both languages |
| 9 | "Estimated US Flat Shipping" in the cart. | "Phí vận chuyển ước tính (trong nước Mỹ, đồng giá)" | "Phí vận chuyển ước tính trong nước Mỹ" |
| 10 | "Base price" on the Custom Design page (`custom.singlePriceNote`). The first draft said "Giá gốc", which in a shop reads as "the price before a discount"; the review asked for a safer word. | "Giá khởi điểm theo kích thước bạn chọn" | "Giá cơ bản theo kích thước bạn chọn" |

## Founder to confirm

- **New on 15 Dec 2026: what customers read while online payments are switched off.** Written
  with the switch (Admin, Finance, Online payments). Please correct either language.

  | Where | Key | English | Vietnamese | Correction |
  |---|---|---|---|---|
  | Design page, in place of Buy Now | `design.paymentsClosedNote` | Online ordering is not open yet. Send us a request for this design and we will reply by email. | Đặt hàng trực tuyến chưa mở. Xin quý khách gửi yêu cầu cho mẫu này, chúng tôi sẽ trả lời qua email. |  |
  | Design page, button | `design.requestThisDesign` | Request This Design | Yêu cầu mẫu này |  |
  | Cart, in place of the checkout button | `cart.paymentsClosed` | Online payment is not open yet. To order what is in your cart, send us a request or email support@thibut.com and we will help you. | Thanh toán trực tuyến chưa mở. Để đặt những món trong giỏ hàng, xin quý khách gửi yêu cầu hoặc gửi email đến support@thibut.com, chúng tôi sẽ hỗ trợ quý khách. |  |
  | Cart, button | `cart.requestInstead` | Send a Request | Gửi yêu cầu |  |
  | Checkout page, title | `checkout.paymentsClosedTitle` | Online Payment Is Not Open Yet | Thanh toán trực tuyến chưa mở |  |
  | Checkout page and Pay button (already existed) | `checkout.refusals.notOpen` | Online payment is not open yet. Please email support@thibut.com and we will help you place your order. | Thanh toán trực tuyến chưa mở. Xin quý khách gửi email đến support@thibut.com, chúng tôi sẽ hỗ trợ quý khách đặt hàng. |  |

  Changed after the review of 15 Dec: the design page keeps showing the sizes and prices
  (to read, nothing to press) while payments are off, so the sentence no longer promises a
  reply "with the price". The same "not open yet" sentence is also what a customer gets if an
  old tab still shows Buy Now (`cartErrors.notOpen`, same words as `checkout.refusals.notOpen`).
  One thing to decide: "Request this design" opens the Custom request form, which is still
  English-only on a Vietnamese page (the `request` section is held).

- **Promises.** These sentences carry a promise and were translated to mean exactly what the
  English means, no more and no less: `purchase.note` ("ships exactly as shown", "proof for
  your approval before production"), `design.personalizeButtonsNote` ("exactly as shown",
  "fixed price", "quoted"), `custom.lead` and `custom.steps.4.1` ("nothing is produced until
  you approve", "told the amount before we redo the design"), `custom.steps.2.1` ("before you
  pay anything"; see the contradiction above), `how.customNote`, `how.customSteps.4` ("one
  revision round is included").
  Please read these line by line.
- **Two sentences the review asked you to look at** (each says the same as the English, in
  other words): `purchase.note` says "quý khách nhận đúng mẫu như hình" (you receive the
  design exactly as shown) for "Buy Now ships this artwork exactly as shown"; and the third
  point under each format on the Custom Design page says "Duyệt bản thiết kế trước khi sản
  xuất" (you approve the design before production) for "Digital proof before production",
  without the word "digital".
- **The quote e-mail.** On a design priced by quotation, the button opens an e-mail to the
  studio. Its subject is English in both languages, with the design's English title and its
  address in brackets, so you can find the design.
- **One English sentence was reworded.** The cart's description for search engines said
  "Review your personalized calligraphy art before checkout." It now says "Review the pieces
  in your cart before checkout." (the cart is not indexed, so no visitor reads it).
- **Designs made from an uploaded image (12 Dec 2026, reworded after the review the same
  day).** Eight sentences, none read by a Vietnamese speaker yet. Please confirm the English
  as well. The note no longer says "printed": it states no material or process as fact.

  | Key | English | Vietnamese | Correction |
  |---|---|---|---|
  | `card.artwork` (label on the picture) | Artwork | Hình thiết kế | |
  | `design.artworkNote` (under the picture) | This is the artwork on your piece. Made to order. | Đây là hình thiết kế trên sản phẩm của quý khách. Làm theo đơn đặt hàng. | |
  | `purchase.sizeTrimmed` (beside a size set to "Fill and trim") | Edges are trimmed to fit this size. | Mép hình được cắt bớt cho vừa kích thước này. | |
  | `purchase.sizeMargin` (beside a size that shows the whole artwork on a piece of another shape) | The whole artwork, with a margin around it. | Toàn bộ hình, có khoảng trống xung quanh. | |
  | `purchase.noteArtworkTrimmed` (under Buy Now, in place of `purchase.note`, when any size on offer is trimmed) | Buy Now ships this artwork. Choose a size to see how it fits. Custom Design adds your own photos, names and wording, with a proof for your approval before production. | Mua ngay: quý khách nhận mẫu này. Xin chọn kích thước để xem hình nằm trên sản phẩm như thế nào. Thiết kế riêng: thêm ảnh, tên và lời chữ của chính quý khách, kèm bản thiết kế để quý khách duyệt trước khi sản xuất. | |
  | `cartErrors.sizeNotOffered` | This design is not available in the selected size | Mẫu này không có ở kích thước quý khách chọn. | |
  | `checkout.refusals.sizeNotOffered` | An item in your cart is no longer available in the size you chose. Remove it and choose another size. | Một sản phẩm trong giỏ hàng không còn đặt được ở kích thước quý khách đã chọn. Xin quý khách bỏ sản phẩm đó và chọn kích thước khác. | |
  | `checkout.refusals.sizeCheckFailed` | We could not check an item in your cart just now. Please try again in a moment. | Chúng tôi chưa kiểm tra được một sản phẩm trong giỏ hàng. Xin quý khách thử lại sau giây lát. | |

  Three things to decide. (1) The label says "Hình thiết kế" while a sample says "Mẫu tham
  khảo". (2) `purchase.sizeMargin`: the review brief suggested "Shown with a clear margin";
  "clear" was left out so the sentence says nothing about the material. (3) `purchase.note`
  ("Buy Now ships this artwork exactly as shown") is unchanged and is shown on an uploaded
  design only while every size on offer shows the whole artwork.
- **Not translated on purpose:** "Thi Bút" / "ThiBút", prices, the measurements
  ("4 × 6 in (10 × 15 cm)"), the English wording of each verse, and anything a customer or
  the founder typed that has no Vietnamese text of its own.

- **Changed 7 Dec 2026 (sample wording).** The founder's rule: catalog pictures are samples
  ("most of our products require the customer's input, so it is not exactly the product
  image"). `design.renderNote` now says "Sample design. Yours is made with your own photo, and
  you approve it before we make it." and is shown only where the page offers
  Personalize or Custom Design with a template; a design sold as it is shows the new
  `design.renderNoteMadeToOrder`, which promises no approval. The label on pictures
  (`card.conceptRender`, in the L1 list) is "Sample design" / "Mẫu tham khảo". Both Vietnamese
  sentences are new and unread by a Vietnamese speaker.
- **Changed again 7 Dec 2026, after the review (`docs/SHOW_ON_BLOCK_REVIEW.md`). Founder to
  confirm each row.**

  | Key | Before the review | Now (English) | Now (Vietnamese) | Why |
  |---|---|---|---|---|
  | `design.renderNote` | Sample design. Yours is made with your own photo and words, and you approve it before we make it. | Sample design. Yours is made with your own photo, and you approve it before we make it. | Mẫu tham khảo. Sản phẩm của quý khách được làm với ảnh của chính quý khách, và quý khách duyệt trước khi chúng tôi làm. | SB-M2: a Personalized piece keeps the design's own wording, so "and words" promised too much |
  | `design.renderNoteMadeToOrder` | (Vietnamese only) Mẫu thiết kế. Sản phẩm này được làm theo đơn đặt hàng. | Sample design. This piece is made to order. (unchanged) | Mẫu tham khảo. Sản phẩm này được làm theo đơn đặt hàng. | SB-L4: the label word |
  | `how.stages.3.1` | You receive a flat proof and a simulated product preview. | You receive a picture of your design. | Bạn nhận hình bản thiết kế của mình. | SB-M6: one name for the customer's proof |
  | `custom.steps.3.1` (last clause) | …and prepares a realistic preview. | …and prepares a picture of your design. | …rồi chuẩn bị hình bản thiết kế của bạn. | SB-M6 |

## Size and side words

Shown on the design page, the Custom Design page and in the cart. A size is stored once, by its English name; only what a customer reads is translated.

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `sizes.small` | Small | Nhỏ |  |
| `sizes.medium` | Medium | Vừa |  |
| `sizes.large` | Large | Lớn |  |
| `sizes.extraLarge` | Extra Large | Rất lớn |  |
| `sizes.oneSize` | One size | Một cỡ |  |
| `sizes.singleSided` | Single-sided | Một mặt |  |
| `sizes.doubleSided` | Double-sided | Hai mặt |  |

## Browser tab and search result

The title and description of each page. `{name}` is the collection's name.

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `pageMeta.notFound` | Not Found | Không tìm thấy |  |
| `pageMeta.divisionTitle` | ThiBút {name} — Crystal-Look Resin Art | ThiBút {name} — Nghệ thuật resin trong như pha lê |  |
| `pageMeta.verseTitle` | Verse Library — Blessings and Messages in Vietnamese and English | Vườn thơ — Lời chúc và thông điệp bằng tiếng Việt và tiếng Anh |  |
| `pageMeta.verseDescription` | Curated verses, blessings and messages for weddings, parents, grand openings, new homes, remembrance and recognition, in Vietnamese and English. | Những câu thơ, lời chúc và thông điệp chọn lọc cho cưới hỏi, cha mẹ, khai trương, nhà mới, tưởng nhớ và vinh danh, bằng tiếng Việt và tiếng Anh. |  |
| `pageMeta.howTitle` | How It Works — Buy Now or Custom Design | Quy trình thực hiện — Mua ngay hoặc Thiết kế riêng |  |
| `pageMeta.howDescription` | Two ways to order from ThiBút: buy a ready-made design as shown, or commission a custom design with a proof you approve before production. | Hai cách đặt hàng tại ThiBút: mua mẫu có sẵn đúng như hình, hoặc đặt thiết kế riêng với bản thiết kế bạn duyệt trước khi sản xuất. |  |
| `pageMeta.customTitle` | Custom Design — Your Photo, Our Design, Your Approval | Thiết kế riêng — Ảnh của bạn, thiết kế của chúng tôi, bạn là người duyệt |  |
| `pageMeta.customDescription` | Send your photos and wording. A ThiBút designer composes a personalized crystal-look resin keepsake, you approve the proof, then we produce and ship it. | Gửi ảnh và lời bạn muốn ghi. Nhà thiết kế của ThiBút dựng một kỷ vật resin trong như pha lê dành riêng cho bạn; bạn duyệt bản thiết kế, rồi chúng tôi sản xuất và gửi hàng. |  |
| `pageMeta.cartTitle` | Your Cart | Giỏ hàng |  |
| `pageMeta.cartDescription` | Review the pieces in your cart before checkout. | Xem lại các sản phẩm trong giỏ hàng trước khi thanh toán. |  |

## Collection and category pages

`/vi/personal`, `/vi/personal/wedding-engagement`. Warm register ("bạn").

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `collection.categoriesHeading` | Categories | Danh mục |  |
| `collection.designsHeading` | Designs | Các mẫu thiết kế |  |
| `collection.emptyDivision` | The first {name} designs are being prepared. You can commission a custom piece today. | Những mẫu đầu tiên của bộ sưu tập {name} đang được chuẩn bị. Bạn có thể đặt thiết kế riêng ngay hôm nay. |  |
| `collection.emptyCategory` | Ready-made {name} designs are coming soon. You can commission a custom piece today. | Các mẫu có sẵn cho {name} sẽ sớm ra mắt. Bạn có thể đặt thiết kế riêng ngay hôm nay. |  |
| `collection.startCustom` | Start a Custom Design | Bắt đầu thiết kế riêng |  |
| `collection.workFrom` | For a custom design we work from: {inputs} | Với thiết kế riêng, chúng tôi làm từ: {inputs} |  |

## Design page

`/vi/design/...`. Transactional register ("quý khách"). The five Personalize sentences say what `customer-text.ts` promises in English. The quote e-mail's subject is not here: it is always English, for the studio.

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `design.home` | Home | Trang chủ |  |
| `design.alternateView` | {title}, alternate view {number} | {title}, góc nhìn khác {number} |  |
| `design.renderNote` | Sample design. Yours is made with your own photo, and you approve it before we make it. | Mẫu tham khảo. Sản phẩm của quý khách được làm với ảnh của chính quý khách, và quý khách duyệt trước khi chúng tôi làm. | Changed 7 Dec 2026 (sample wording): founder to confirm |
| `design.renderNoteMadeToOrder` | Sample design. This piece is made to order. | Mẫu tham khảo. Sản phẩm này được làm theo đơn đặt hàng. | New 7 Dec 2026 (shown on a design sold as it is, where no approval is promised): founder to confirm |
| `design.personalizeButton` | Personalize With Your Photo | Cá nhân hóa với ảnh của quý khách |  |
| `design.customDesignButton` | Custom Design | Thiết kế riêng |  |
| `design.personalizeButtonsNote` | Personalize keeps this design exactly as shown and adds your photo, at a fixed price. Custom Design changes the wording, layout or size, and is quoted. | Cá nhân hóa giữ nguyên mẫu này đúng như hình và thêm ảnh của quý khách, với giá cố định. Thiết kế riêng thay đổi lời chữ, bố cục hoặc kích thước, và được báo giá riêng. |  |
| `design.personalizePriceNote` | Shipping and tax are added when you order. | Phí vận chuyển và thuế được cộng thêm khi quý khách đặt hàng. |  |
| `design.beingUpdated` | This design is being updated; please check back or request a Custom Design. | Mẫu này đang được cập nhật; xin quý khách quay lại sau hoặc yêu cầu Thiết kế riêng. |  |
| `design.quoteOnly` | This piece is made to your dimensions and priced by quotation. | Sản phẩm này được làm theo kích thước của quý khách và tính giá theo báo giá. |  |
| `design.notOnline` | This design is not available to buy online yet. | Mẫu này chưa thể mua trực tuyến. |  |
| `design.requestQuote` | Request a Quote | Yêu cầu báo giá |  |

## Design page: size, sides and Buy Now

The panel with the size tiles, and the bar at the bottom of a phone screen.

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `purchase.size` | Size | Kích thước |  |
| `purchase.sides` | Artwork sides | Số mặt có hình | Changed with the Batch B review fixes (was "Số mặt in"): founder to confirm |
| `purchase.singleSided` | Single-Sided | Một mặt |  |
| `purchase.doubleSided` | Double-Sided | Hai mặt |  |
| `purchase.shippingNote` | Shipping and tax are calculated at checkout. | Phí vận chuyển và thuế được tính khi thanh toán. |  |
| `purchase.buyAria` | Buy {title} now for {price} | Mua ngay {title} với giá {price} |  |
| `purchase.adding` | Adding… | Đang thêm… |  |
| `purchase.buyNow` | Buy Now | Mua ngay |  |
| `purchase.customWithPhotos` | Custom Design With Your Photos | Thiết kế riêng với ảnh của quý khách |  |
| `purchase.note` | Buy Now ships this artwork exactly as shown. Custom Design adds your own photos, names and wording, with a proof for your approval before production. | Mua ngay: quý khách nhận đúng mẫu như hình. Thiết kế riêng: thêm ảnh, tên và lời chữ của chính quý khách, kèm bản thiết kế để quý khách duyệt trước khi sản xuất. |  |
| `purchase.addFailed` | Unable to add this item to your cart. | Chưa thể thêm sản phẩm này vào giỏ hàng của quý khách. |  |

## What the cart answers when an item cannot be added

Shown in red under the Buy Now button.

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `cartErrors.invalid` | Invalid cart item payload | Thông tin sản phẩm không hợp lệ. |  |
| `cartErrors.sizeUnavailable` | Selected size is unavailable | Kích thước quý khách chọn hiện không có. |  |
| `cartErrors.notAvailable` | This item is not available right now | Sản phẩm này hiện chưa có. |  |
| `cartErrors.designUnavailable` | This design is unavailable | Mẫu này hiện không có. |  |
| `cartErrors.templateRefused` | This design is made with your photo. Choose Personalize With Your Photo on its page. | Mẫu này được làm với ảnh của quý khách. Xin chọn Cá nhân hóa với ảnh của quý khách trên trang của mẫu. |  |
| `cartErrors.notInProduct` | This design is not available in the selected product | Mẫu này không có cho sản phẩm quý khách chọn. |  |
| `cartErrors.tooMany` | Too many cart requests. Please wait a moment and try again. | Có quá nhiều yêu cầu. Xin quý khách chờ một lát rồi thử lại. |  |
| `cartErrors.addFailed` | Unable to add item to cart | Chưa thể thêm sản phẩm vào giỏ hàng. |  |

## Verse Library

The verses themselves are not listed here: they already have both languages. The Vietnamese line leads; the English wording follows.

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `verse.badge` | Vietnamese · English | Tiếng Việt · Tiếng Anh |  |
| `verse.title` | Verse Library | Vườn thơ |  |
| `verse.lead` | Blessings, wishes and messages for your piece. Each language has its own wording, chosen for meaning rather than translated word for word. | Lời chúc phúc, lời chúc mừng và thông điệp cho sản phẩm của bạn. Mỗi ngôn ngữ có cách diễn đạt riêng, được chọn theo ý nghĩa chứ không dịch từng chữ. |  |
| `verse.occasions.wedding-love` | Wedding & Love | Cưới hỏi & Tình yêu |  |
| `verse.occasions.parents-gratitude` | Parents & Gratitude | Cha mẹ & Lòng biết ơn |  |
| `verse.occasions.grand-opening` | Grand Opening | Khai trương |  |
| `verse.occasions.new-home` | New Home | Nhà mới |  |
| `verse.occasions.memorial` | Memorial | Tưởng niệm |  |
| `verse.occasions.recognition` | Recognition | Vinh danh |  |
| `verse.ctaTitle` | Use a Verse, or Write Your Own | Dùng một câu thơ, hoặc tự viết lời của bạn |  |
| `verse.ctaBody` | With a Custom Design you can choose one of these, edit it, supply your own message, or leave the piece without text. | Với Thiết kế riêng, bạn có thể chọn một trong các câu trên, chỉnh sửa, gửi lời nhắn của riêng mình, hoặc để sản phẩm không có chữ. |  |

## How It Works

`/vi/how-it-works`.

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `how.badge` | Made to Order | Làm theo đơn |  |
| `how.title` | How It Works | Quy trình thực hiện |  |
| `how.lead` | Every ThiBút piece is made to order from artwork printed on transparent film and cast in clear resin. There are two ways to order. | Mỗi sản phẩm ThiBút đều được làm theo đơn: hình được in trên phim trong rồi đúc trong nhựa resin trong suốt. Có hai cách đặt hàng. |  |
| `how.waysAria` | Ways to order | Các cách đặt hàng |  |
| `how.buyName` | Buy Now | Mua ngay |  |
| `how.buySummary` | A ready-made design, exactly as shown. | Mẫu có sẵn, đúng như hình. |  |
| `how.buySteps.0` | Choose a design from Personal, Business or Living. | Chọn một mẫu trong bộ sưu tập Cá nhân, Doanh nghiệp hoặc Không gian. |  |
| `how.buySteps.1` | Select a size and single or double-sided artwork. | Chọn kích thước và in một mặt hoặc hai mặt. |  |
| `how.buySteps.2` | Add to cart and pay. | Thêm vào giỏ hàng và thanh toán. |  |
| `how.buySteps.3` | We produce your piece to order. | Chúng tôi sản xuất sản phẩm theo đơn của bạn. |  |
| `how.buySteps.4` | We quality-check, pack and ship it with tracking. | Chúng tôi kiểm tra chất lượng, đóng gói và gửi hàng kèm mã theo dõi. |  |
| `how.buyNote` | Unchanged catalog artwork does not need a proof. | Mẫu có sẵn, không chỉnh sửa, thì không cần duyệt bản thiết kế. |  |
| `how.buyCta` | Shop Designs | Xem các mẫu |  |
| `how.customName` | Custom Design | Thiết kế riêng |  |
| `how.customSummary` | A composition made from your photos, logo and words. | Một bố cục được dựng từ ảnh, logo và lời chữ của bạn. |  |
| `how.customSteps.0` | Choose a design as inspiration, or start from scratch. | Chọn một mẫu làm ý tưởng, hoặc bắt đầu từ đầu. |  |
| `how.customSteps.1` | Send your photos or logo and the names, dates and wording. | Gửi ảnh hoặc logo cùng tên, ngày tháng và lời muốn ghi. |  |
| `how.customSteps.2` | Submit and pay. Design work begins after payment. | Gửi yêu cầu và thanh toán. Việc thiết kế bắt đầu sau khi thanh toán. |  |
| `how.customSteps.3` | A designer prepares a proof and checks likeness and spelling. | Nhà thiết kế chuẩn bị bản thiết kế, kiểm tra nét giống của gương mặt và chính tả. |  |
| `how.customSteps.4` | You approve, or request changes. One revision round is included. | Bạn duyệt, hoặc yêu cầu chỉnh sửa. Đã bao gồm một lượt chỉnh sửa. |  |
| `how.customSteps.5` | Only the approved artwork is produced, checked and shipped. | Chỉ bản thiết kế đã được duyệt mới được sản xuất, kiểm tra và gửi đi. |  |
| `how.customNote` | Nothing personalized is manufactured without your approval. | Không sản phẩm cá nhân hóa nào được sản xuất khi chưa có sự đồng ý của bạn. |  |
| `how.customCta` | Start a Custom Design | Bắt đầu thiết kế riêng |  |
| `how.stagesTitle` | From Order to Delivery | Từ lúc đặt hàng đến khi giao hàng |  |
| `how.stages.0.0` | Order submitted | Đã nhận đơn |  |
| `how.stages.0.1` | We record your configuration, uploads and requirements. | Chúng tôi ghi nhận lựa chọn, tệp đã gửi và yêu cầu của bạn. |  |
| `how.stages.1.0` | Designing | Đang thiết kế |  |
| `how.stages.1.1` | A designer prepares artwork from approved assets. | Nhà thiết kế dựng hình từ các tư liệu đã được duyệt. |  |
| `how.stages.2.0` | Internal review | Kiểm tra nội bộ |  |
| `how.stages.2.1` | We verify likeness, spelling, dimensions and print feasibility. | Chúng tôi kiểm tra nét giống, chính tả, kích thước và khả năng in. |  |
| `how.stages.3.0` | Proof ready | Bản thiết kế sẵn sàng |  |
| `how.stages.3.1` | You receive a picture of your design. | Bạn nhận hình bản thiết kế của mình. |  |
| `how.stages.4.0` | Approved | Đã duyệt |  |
| `how.stages.4.1` | Your approval locks the exact production artwork. | Khi bạn duyệt, bản in dùng để sản xuất được chốt đúng như vậy. |  |
| `how.stages.5.0` | In production | Đang sản xuất |  |
| `how.stages.5.1` | Film printing and clear resin casting. | In phim và đúc nhựa resin trong suốt. |  |
| `how.stages.6.0` | Quality control | Kiểm tra chất lượng |  |
| `how.stages.6.1` | We inspect alignment, finish, dimensions, bubbles and damage. | Chúng tôi kiểm tra độ cân chỉnh, bề mặt hoàn thiện, kích thước, bọt khí và hư hại. |  |
| `how.stages.7.0` | Shipped | Đã gửi hàng |  |
| `how.stages.7.1` | Packed, dispatched and tracked. | Đóng gói, gửi đi và có mã theo dõi. |  |
| `how.stagesNote` | The design, review and approval stages apply to Custom Design orders. | Các bước thiết kế, kiểm tra và duyệt áp dụng cho đơn Thiết kế riêng. |  |

## Custom Design page

`/vi/custom` (the page before the request form; the form itself is phase L3).

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `custom.title` | Custom Design | Thiết kế riêng |  |
| `custom.tagline` | Your photo. Our design. Your approval. | Ảnh của bạn. Thiết kế của chúng tôi. Bạn là người duyệt. |  |
| `custom.startingFrom` | Starting from: | Bắt đầu từ mẫu: |  |
| `custom.lead` | Send us your photos and your words. A ThiBút designer composes the artwork for a crystal-look resin keepsake, and nothing is produced until you approve the proof. | Hãy gửi cho chúng tôi ảnh và lời của bạn. Nhà thiết kế của ThiBút dựng bố cục cho một kỷ vật resin trong như pha lê, và chúng tôi không sản xuất gì cho đến khi bạn duyệt bản thiết kế. |  |
| `custom.startOrder` | Start a Custom Order | Bắt đầu đặt thiết kế riêng |  |
| `custom.seeSamples` | See sample designs | Xem các mẫu tham khảo |  |
| `custom.formatsTitle` | Choose Your Format | Chọn kiểu sản phẩm |  |
| `custom.singleName` | Single-Sided | Một mặt |  |
| `custom.singlePriceNote` | Base price for your chosen size | Giá khởi điểm theo kích thước bạn chọn |  |
| `custom.singleSummary` | One custom design on the front. | Một thiết kế riêng ở mặt trước. |  |
| `custom.singlePoints.0` | One composed artwork | Một bố cục được dựng riêng |  |
| `custom.singlePoints.1` | Your photo, names, date and wording | Ảnh, tên, ngày tháng và lời chữ của bạn |  |
| `custom.singlePoints.2` | Digital proof before production | Duyệt bản thiết kế trước khi sản xuất |  |
| `custom.doubleName` | Double-Sided | Hai mặt |  |
| `custom.doublePriceNote` | Of the single-sided price for the same size | So với giá một mặt cùng kích thước |  |
| `custom.doubleSummary` | Two custom designs, front and back. | Hai thiết kế riêng, mặt trước và mặt sau. |  |
| `custom.doublePoints.0` | Two composed artworks | Hai bố cục được dựng riêng |  |
| `custom.doublePoints.1` | A different photo or message on each side | Mỗi mặt một tấm ảnh hoặc một lời nhắn khác nhau |  |
| `custom.doublePoints.2` | Digital proof of both sides before production | Duyệt bản thiết kế cả hai mặt trước khi sản xuất |  |
| `custom.madeFor` | Made for | Dành cho |  |
| `custom.occasions.0` | Wedding | Cưới hỏi |  |
| `custom.occasions.1` | Family | Gia đình |  |
| `custom.occasions.2` | Memorial | Tưởng niệm |  |
| `custom.occasions.3` | Another occasion | Dịp khác |  |
| `custom.pricingTitle` | Sizes & Pricing | Kích thước & Giá |  |
| `custom.colSize` | Size | Kích thước |  |
| `custom.pricingNote` | Illustrative launch prices. Custom Design is quoted for your piece and includes a digital proof; other sizes are possible and cost more. | Giá tham khảo trong giai đoạn ra mắt. Thiết kế riêng được báo giá theo sản phẩm của bạn và đã gồm bản thiết kế để duyệt; có thể làm kích thước khác, với chi phí cao hơn. |  |
| `custom.stepsTitle` | How a Custom Order Works | Một đơn thiết kế riêng diễn ra thế nào |  |
| `custom.steps.0.0` | Choose product and size | Chọn sản phẩm và kích thước |  |
| `custom.steps.0.1` | Pick single-sided or double-sided, a size, and the occasion: wedding, family, memorial, or something else. | Chọn một mặt hoặc hai mặt, kích thước và dịp: cưới hỏi, gia đình, tưởng niệm hoặc dịp khác. |  |
| `custom.steps.1.0` | Upload photos and personalization | Gửi ảnh và thông tin cá nhân hóa |  |
| `custom.steps.1.1` | Send your portraits with the names, dates and wording you would like, and tell us whether the text should be in English or Vietnamese. | Gửi ảnh chân dung cùng tên, ngày tháng và lời bạn muốn ghi, và cho chúng tôi biết chữ nên là tiếng Anh hay tiếng Việt. |  |
| `custom.steps.2.0` | Quote | Báo giá |  |
| `custom.steps.2.1` | We send a quote. Design starts once you accept it. If a deposit applies, your quote says so before you pay anything. | Chúng tôi gửi báo giá. Việc thiết kế bắt đầu khi bạn chấp nhận báo giá. Nếu cần đặt cọc, báo giá sẽ ghi rõ trước khi bạn trả bất kỳ khoản nào. |  |
| `custom.steps.3.0` | We design your artwork | Chúng tôi thiết kế |  |
| `custom.steps.3.1` | A Thi Bút designer composes the piece by hand, checks faces and spelling, and prepares a picture of your design. | Nhà thiết kế của Thi Bút tự tay dựng bố cục, kiểm tra gương mặt và chính tả, rồi chuẩn bị hình bản thiết kế của bạn. |  |
| `custom.steps.4.0` | Review and approve | Xem và duyệt |  |
| `custom.steps.4.1` | You receive a digital proof to approve. You can ask for changes; if a change carries a charge, you are told the amount before we redo the design. Nothing is produced until you approve. | Bạn nhận bản thiết kế để duyệt. Bạn có thể yêu cầu chỉnh sửa; nếu việc chỉnh sửa có tính phí, bạn sẽ được báo số tiền trước khi chúng tôi làm lại thiết kế. Chúng tôi không sản xuất gì cho đến khi bạn duyệt. |  |
| `custom.steps.5.0` | Production and shipping | Sản xuất và giao hàng |  |
| `custom.steps.5.1` | Only approved artwork goes to film printing and resin casting. Every piece is quality-checked before it ships. | Chỉ bản thiết kế đã duyệt mới được in phim và đúc resin. Mỗi sản phẩm đều được kiểm tra chất lượng trước khi gửi đi. |  |
| `custom.readyTitle` | Ready to Begin? | Sẵn sàng bắt đầu? |  |
| `custom.readyBody` | Tell us your format, size and occasion and add your photos. We reply with a quote. | Cho chúng tôi biết kiểu sản phẩm, kích thước, dịp tặng và gửi kèm ảnh. Chúng tôi sẽ phản hồi kèm báo giá. |  |
| `custom.ask` | Ask a Question | Đặt câu hỏi |  |

## Cart

`/vi/cart`. Transactional register ("quý khách").

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `cart.emptyTitle` | Your cart is empty | Giỏ hàng của quý khách đang trống |  |
| `cart.emptyBody` | Browse ready-made designs to buy now, or commission a custom design from your own photos. | Quý khách có thể xem các mẫu có sẵn để mua ngay, hoặc đặt thiết kế riêng từ ảnh của chính mình. |  |
| `cart.browse` | Browse Designs | Xem các mẫu |  |
| `cart.customDesign` | Custom Design | Thiết kế riêng |  |
| `cart.pastOrders` | View Past Orders | Xem đơn hàng trước đây |  |
| `cart.title` | Your Cart | Giỏ hàng |  |
| `cart.countOne` | {count} item, made to order | {count} sản phẩm, làm theo đơn |  |
| `cart.countMany` | {count} items, made to order | {count} sản phẩm, làm theo đơn |  |
| `cart.addAnother` | + Add Another Design | + Thêm mẫu khác |  |
| `cart.sizePrefix` | Size {size} | Kích thước {size} |  |
| `cart.placement` | Placement: {placement} | Vị trí in: {placement} |  |
| `cart.unit` | {option} · Unit: {price} | {option} · Đơn giá: {price} |  |
| `cart.decrease` | Decrease quantity of {title} | Giảm số lượng {title} |  |
| `cart.increase` | Increase quantity of {title} | Tăng số lượng {title} |  |
| `cart.editInStudio` | Edit in Studio | Sửa trong Studio |  |
| `cart.remove` | Remove | Xóa |  |
| `cart.removeAria` | Remove {title} from cart | Xóa {title} khỏi giỏ hàng |  |
| `cart.productBlanks` | Product Blanks & Placement | Phôi sản phẩm & vị trí in |  |
| `cart.personalization` | Calligraphy Personalization | Thư pháp cá nhân hóa |  |
| `cart.licence` | Artist & Font License | Bản quyền nghệ sĩ & phông chữ |  |
| `cart.subtotal` | Subtotal | Tạm tính |  |
| `cart.shipping` | Estimated US Flat Shipping | Phí vận chuyển ước tính (trong nước Mỹ, đồng giá) |  |
| `cart.total` | Estimated Total | Tổng ước tính |  |
| `cart.checkout` | Proceed to Secure Checkout | Tiến hành thanh toán an toàn |  |
| `cart.secure` | Encrypted Checkout · Made to Order | Thanh toán được mã hóa · Làm theo đơn |  |

## Names in the database: collections and categories

These are the reviewed names and descriptions for the categories the shop started with. They show on Vietnamese pages now, as built-in wording. To change one, type the new wording in admin (Catalog, Categories, the field "Vietnamese name (optional)"), or write it in the last column and tell Claude.

| Address | English name | Vietnamese name | English description | Vietnamese description | Correction |
|---|---|---|---|---|---|
| `/personal` | **Personal** | **Cá nhân** | Weddings, love, family, milestones and remembrance. | Cưới hỏi, tình yêu, gia đình, những cột mốc và tưởng nhớ. |  |
| `/personal/wedding-engagement` | Wedding & Engagement | Cưới hỏi & Đính hôn | Couple photos, names, wedding date, verse. | Ảnh cô dâu chú rể, tên, ngày cưới, câu thơ. |  |
| `/personal/anniversary` | Anniversary | Kỷ niệm ngày cưới | Portraits, years together, romantic message. | Ảnh chân dung, số năm bên nhau, lời nhắn yêu thương. |  |
| `/personal/parents-family` | Parents & Family | Cha mẹ & Gia đình | Family photos, gratitude verse. | Ảnh gia đình, câu thơ tri ân. |  |
| `/personal/birthday-friendship` | Birthday & Friendship | Sinh nhật & Tình bạn | Portraits, age, wishes or friendship quote. | Ảnh chân dung, tuổi, lời chúc hoặc câu nói về tình bạn. |  |
| `/personal/graduation` | Graduation | Tốt nghiệp | Graduate photo, school, degree, year. | Ảnh tân khoa, trường, bằng cấp, năm tốt nghiệp. |  |
| `/personal/memorial` | Memorial & Pet Memorial | Tưởng niệm & Tưởng nhớ thú cưng | Portrait, name, remembrance dates, tribute. | Ảnh chân dung, tên, ngày tháng tưởng nhớ, lời tưởng niệm. |  |
| `/personal/new-baby` | New Baby | Chào đón em bé | Baby photo, name, birth details. | Ảnh em bé, tên, thông tin ngày sinh. |  |
| `/personal/religious-spiritual` | Religious & Spiritual | Tôn giáo & Tâm linh | Prayer, scripture or spiritual artwork. | Lời nguyện, kinh văn hoặc hình ảnh tâm linh. |  |
| `/business` | **Business** | **Doanh nghiệp** | Grand openings, awards, real estate gifts, recognition and branded products. | Khai trương, giải thưởng, quà tặng bất động sản, vinh danh và sản phẩm mang thương hiệu. |  |
| `/business/grand-opening` | Grand Opening | Khai trương | Business name, logo, storefront, opening date, prosperity verse. | Tên doanh nghiệp, logo, ảnh mặt tiền, ngày khai trương, câu chúc phát đạt. |  |
| `/business/awards-trophies` | Awards & Trophies | Giải thưởng & Cúp | Recipient, achievement, award title, date. | Người nhận, thành tích, tên giải thưởng, ngày trao. |  |
| `/business/real-estate-closing` | Real Estate Closing | Quà mừng nhận nhà | House photo, decorative key, family name, closing date. | Ảnh ngôi nhà, chìa khóa trang trí, tên gia đình, ngày nhận nhà. |  |
| `/business/corporate-gifts` | Corporate Gifts | Quà tặng doanh nghiệp | Logo, recipient, appreciation message. | Logo, người nhận, lời tri ân. |  |
| `/business/employee-recognition` | Employee Recognition & Retirement | Vinh danh nhân viên & Nghỉ hưu | Photo, achievements, years of service. | Ảnh, thành tích, số năm cống hiến. |  |
| `/business/company-anniversary` | Company Anniversary | Kỷ niệm thành lập công ty | Brand identity, milestone, years in business. | Nhận diện thương hiệu, cột mốc, số năm hoạt động. |  |
| `/business/sports-awards` | Sports Awards | Giải thưởng thể thao | Team logo, athlete, achievement. | Logo đội, vận động viên, thành tích. |  |
| `/business/professional-appreciation` | Professional Appreciation | Tri ân nghề nghiệp | Profession, recipient, contribution. | Nghề nghiệp, người nhận, đóng góp. |  |
| `/business/business-signage` | Business Signage | Bảng hiệu doanh nghiệp | Logo, brand message, reception artwork. | Logo, thông điệp thương hiệu, tranh trang trí quầy lễ tân. |  |
| `/living` | **Living** | **Không gian** | Wall art, tabletops, decorative trays and commercial interiors. | Tranh treo tường, mặt bàn, khay trang trí và nội thất thương mại. |  |
| `/living/wall-art` | Wall Art | Tranh treo tường | Dimensions, theme, colors, frame, layers. | Kích thước, chủ đề, màu sắc, khung, số lớp. |  |
| `/living/tabletops` | Tabletops | Mặt bàn | Shape, dimensions, artwork, thickness, support. | Hình dáng, kích thước, họa tiết, độ dày, chân đỡ. |  |
| `/living/feng-shui` | Feng Shui | Phong thủy | Koi, eight horses, dragons, prosperity trees. | Cá chép, bát mã, rồng, cây tài lộc. |  |
| `/living/nature-landscape` | Nature & Landscape | Thiên nhiên & Phong cảnh | Ocean, mountains, forests, waterfalls. | Biển, núi, rừng, thác nước. |  |
| `/living/botanical` | Botanical | Hoa lá | Orchids, lotus, magnolia, cherry blossoms. | Hoa lan, hoa sen, mộc lan, hoa anh đào. |  |
| `/living/poetry-calligraphy` | Poetry & Calligraphy | Thơ & Thư pháp | Verse, typography, language, layout. | Câu thơ, kiểu chữ, ngôn ngữ, bố cục. |  |
| `/living/abstract-seasonal` | Abstract & Seasonal Art | Trừu tượng & Theo mùa | Palettes, patterns, metallic effects, holiday themes. | Bảng màu, hoa văn, hiệu ứng ánh kim, chủ đề lễ tết. |  |
| `/living/decorative-trays` | Decorative Trays | Khay trang trí | Shape, artwork, decorative accents. | Hình dáng, họa tiết, chi tiết trang trí. |  |
| `/living/commercial-interiors` | Commercial Interiors | Nội thất thương mại | Logo, reception panels, decorative surfaces. | Logo, vách lễ tân, bề mặt trang trí. |  |
| `/living/faith-blessings` | Faith & Blessings | Tín ngưỡng & Phước lành | Faith subject or symbol, verse, prayer or blessing. | Chủ đề hoặc biểu tượng tín ngưỡng, câu kinh, lời nguyện hoặc lời chúc phước. |  |

On a category page the description follows the words "For a custom design we work from:" / "Với thiết kế riêng, chúng tôi làm từ:", with its first letter in lower case.

## Names in the database: products and the two first designs

| What | English | Vietnamese | Correction |
|---|---|---|---|
| Product `resin-keepsake-rectangle`, name | Crystal-Look Resin Keepsake — Rectangle | Kỷ vật resin trong như pha lê — Hình chữ nhật |  |
| Product `resin-keepsake-rectangle`, description | Clear cast resin block with artwork printed on transparent film. Made to order. | Khối nhựa resin đúc trong suốt, hình in trên phim trong. Làm riêng theo đơn. |  |
| Product `resin-tabletop`, name | Resin Tabletop | Mặt bàn resin |  |
| Product `resin-tabletop`, description | Custom dimensions by quotation. | Kích thước theo yêu cầu, giá theo báo giá. |  |
| Product `custom-keepsake`, name | Custom Keepsake | Kỷ vật thiết kế riêng |  |
| Product `custom-keepsake`, description | Made to a customer's own size and design. Priced by quotation. | Làm theo kích thước và thiết kế riêng của khách. Giá theo báo giá. |  |
| Design `wedding-tram-nam-hanh-phuc`, title | Trăm Năm Hạnh Phúc — Wedding Blessing | Trăm Năm Hạnh Phúc — Lời chúc ngày cưới |  |
| Design `wedding-tram-nam-hanh-phuc`, description | A wedding couple in red áo dài with a blessing verse, apricot blossom, lotus and a double-happiness seal. The second image shows a matching reverse-side composition for double-sided pieces. | Cô dâu chú rể trong áo dài đỏ cùng câu thơ chúc phúc, hoa mai, hoa sen và dấu song hỷ. Hình thứ hai là bố cục mặt sau đi kèm, dành cho sản phẩm hai mặt. |  |
| Design `parents-nghia-me-cong-cha`, title | Nghĩa Mẹ · Công Cha — Parents Tribute | Nghĩa Mẹ · Công Cha — Tri ân cha mẹ |  |
| Design `parents-nghia-me-cong-cha`, description | Matching mother and father portraits with the folk verse honouring a mother's devotion and a father's labour, framed in orchid and blossom. Sold per piece; the image shows two. | Cặp chân dung mẹ và cha cùng câu ca dao ghi nhớ nghĩa mẹ, công cha, viền hoa lan và hoa mai. Bán theo từng chiếc; hình minh họa gồm hai chiếc. |  |
