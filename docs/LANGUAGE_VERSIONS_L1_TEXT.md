# Vietnamese text, phase L1: for the founder to read and correct

> **18 Dec 2026: the voice changed.** The founder decided the Vietnamese shop addresses the customer as
> "bạn" everywhere. Every "quý khách" below now reads "bạn" on the site ("Xin quý khách …" reads
> "Vui lòng …", the email greeting reads "Chào bạn,"). No promise changed in meaning. This list was not
> rewritten: the current wording is in `src/i18n/vi.ts`, `src/lib/custom-orders/customer-text.vi.ts` and
> `src/lib/catalog/vietnameseReference.ts`.

Every Vietnamese sentence that phase L1 puts on the site, beside its English. A person wrote
each one, but no Vietnamese speaker has read them yet. Write the correction in the last column
(or tell Claude the key and the new sentence); the sentences live in `src/i18n/vi.ts` under
the same key.

Marks such as `{price}` are filled in by the site and must stay as they are.

## Founder to decide

| # | Question | On the site now | An alternative |
|---|---|---|---|
| 1 | The label on a picture that is not a photo of a finished piece (`card.conceptRender`). Settled by the founder's rule of 7 Dec 2026 (catalog pictures are samples): English "Sample design". The Vietnamese is Claude's wording and still needs the founder's eye. Changed again after the review of 7 Dec 2026: "Mẫu thiết kế" read too close to "bản thiết kế" (the customer's own design), so the label is now "Mẫu tham khảo". | Mẫu tham khảo | Thiết kế mẫu |
| 2 | How we address the visitor. | "Bạn" on the home page, header and footer; "quý khách" on the error and not-found pages. Forms, order pages and emails (phase L3) will use "Quý khách". | "Quý khách" everywhere, the home page included |

## Founder to confirm

- **Changed after the review** (`docs/LANGUAGE_VERSIONS_L1_REVIEW.md`, Q4): `footer.rights`,
  `home.step2Body`, `home.step3Body`. They are marked in the tables below.
- **Motto.** "Meaning Before Strokes" is given as the classical saying "Ý tại bút tiên". Keep
  it, or give the wording you prefer.
- **Resin.** "nhựa resin trong như pha lê" is used for "crystal-look resin".
- **Not translated on purpose:** "Thi Bút" / "ThiBút", the Chinese characters 詩筆, collection
  and category names, design titles and size names (those come from the database: phase L2).

## Browser tab, search result and shared-link card (home page)

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `meta.homeTitle` | ThiBút — Art Beyond the Surface | ThiBút — Nghệ thuật vượt khỏi bề mặt |  |
| `meta.homeDescription` | Personalized crystal-look resin gifts, recognition pieces and interior décor. Buy a ready-made design or commission a custom composition from your own photos and words. | Quà tặng, kỷ niệm chương và vật trang trí bằng nhựa resin trong như pha lê, làm riêng theo đơn. Mua mẫu có sẵn hoặc đặt thiết kế riêng từ ảnh và lời của chính bạn. |  |

## Language switch (globe) and the one-time line

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `language.switchLabel` | View this page in English | Xem trang này bằng tiếng Việt |  |
| `language.dismiss` | Dismiss | Đóng |  |
| `language.regionLabel` | Language | Ngôn ngữ |  |

## Header and phone menu

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `header.verseLibrary` | Verse Library | Vườn thơ |  |
| `header.howItWorks` | How It Works | Quy trình |  |
| `header.businessPartners` | Partners | Đối tác |  |
| `header.browseDesigns` | Browse designs | Xem các mẫu thiết kế |  |
| `header.ordersAria` | Orders and downloads | Đơn hàng và tải về |  |
| `header.orders` | Orders & Downloads | Đơn hàng & tải về |  |
| `header.cartAria` | Cart ({count} items) | Giỏ hàng ({count} món) |  |
| `header.openMenu` | Open menu | Mở menu |  |
| `header.closeMenu` | Close menu | Đóng menu |  |
| `header.closeNavigation` | Close navigation menu | Đóng menu |  |
| `header.siteNavigation` | Site navigation | trang web |  |
| `header.navigation` | Navigation | Danh mục |  |
| `header.primaryNav` | Primary | Trang chính |  |
| `header.mobileNav` | Mobile | điện thoại |  |

## Footer

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `footer.tagline` | Crystal-look keepsakes with Vietnamese verse and your own photos, made to order. | Kỷ vật trong như pha lê, mang câu thơ Việt và chính những tấm ảnh của bạn, làm riêng theo đơn. |  |
| `footer.navLabel` | Footer | Chân trang |  |
| `footer.customDesign` | Custom Design | Thiết kế riêng |  |
| `footer.verseLibrary` | Verse Library | Vườn thơ |  |
| `footer.howItWorks` | How It Works | Quy trình |  |
| `footer.businessPartners` | Partners | Đối tác |  |
| `footer.legal` | Legal | Pháp lý |  |
| `footer.terms` | Terms | Điều khoản |  |
| `footer.support` | Support | Hỗ trợ |  |
| `footer.rights` | © {year} Thi Bút. All rights reserved. | © {year} Thi Bút. Bảo lưu mọi quyền. | Founder to confirm (changed after review: was "Giữ mọi quyền") |
| `footer.motto` | Meaning Before Strokes · 詩筆 | Ý tại bút tiên · 詩筆 | Founder to confirm |

## Home page

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `home.eyebrow` | ThiBút · Art Beyond the Surface | ThiBút · Nghệ thuật vượt khỏi bề mặt |  |
| `home.title` | Your Photo. Our Design. Your Approval. | Ảnh của bạn. Thiết kế của chúng tôi. Bạn là người duyệt. |  |
| `home.lead` | Crystal-look resin gifts, recognition pieces and décor, made to order from artwork, poetry and your own photos. | Quà tặng, kỷ niệm chương và vật trang trí bằng nhựa resin trong như pha lê, làm theo đơn từ tranh, thơ và chính những tấm ảnh của bạn. |  |
| `home.shopDesigns` | Shop Designs | Xem các mẫu |  |
| `home.customDesign` | Custom Design | Thiết kế riêng |  |
| `home.threeCollections` | Three Collections | Ba bộ sưu tập |  |
| `home.ourCollections` | Our Collections | Các bộ sưu tập |  |
| `home.explore` | Explore | Khám phá |  |
| `home.featured` | Featured Designs | Mẫu nổi bật |  |
| `home.howItWorks` | How It Works | Quy trình thực hiện |  |
| `home.howItWorksLead` | No custom piece is produced until you have seen the design and said yes. | Chúng tôi chỉ bắt tay làm sản phẩm thiết kế riêng sau khi bạn đã xem mẫu và đồng ý. |  |
| `home.step1Title` | 1. Choose or Send | 1. Chọn mẫu hoặc gửi ảnh |  |
| `home.step1Body` | Buy a ready-made design as shown, or send your photos, names and wording for a custom design. | Mua mẫu có sẵn đúng như hình, hoặc gửi ảnh, tên và lời muốn ghi để chúng tôi thiết kế riêng cho bạn. |  |
| `home.step2Title` | 2. We Design It | 2. Chúng tôi thiết kế |  |
| `home.step2Body` | For custom orders a ThiBút designer composes the artwork and checks every face and every spelling. | Với đơn thiết kế riêng, nhà thiết kế của ThiBút dàn dựng bố cục và kiểm tra kỹ từng gương mặt, từng chữ, từng dấu. | Founder to confirm (changed after review: "nhà thiết kế"; "từng chữ, từng dấu") |
| `home.step3Title` | 3. You Approve | 3. Bạn duyệt mẫu |  |
| `home.step3Body` | You review a digital proof. Only approved custom artwork is produced, quality-checked and shipped. | Bạn xem bản thiết kế trên màn hình. Với sản phẩm có ảnh riêng hoặc thiết kế riêng, chỉ khi bạn duyệt chúng tôi mới sản xuất, kiểm tra chất lượng và gửi hàng. | Founder to confirm (changed after review: approval is promised for pieces with your photo or a custom design only, as in English) |
| `home.fullProcess` | See the Full Process | Xem toàn bộ quy trình |  |

## Design card on the home page

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `card.from` | From {price} | Từ {price} |  |
| `card.byQuotation` | By quotation | Giá theo báo giá |  |
| `card.conceptRender` | Sample design | Mẫu tham khảo | Founder to confirm. Changed twice on 7 Dec 2026: first "Mẫu thiết kế", then, after the review (SB-L4), "Mẫu tham khảo". Alternative: "Thiết kế mẫu" |

## Page not found

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `notFound.badge` | 404 · Unwritten Scroll | 404 · Trang giấy chưa viết |  |
| `notFound.title` | Page Not Found | Không tìm thấy trang |  |
| `notFound.body` | The scroll or artwork you are looking for has been moved or has not yet been inscribed. | Trang hoặc tác phẩm quý khách đang tìm đã được dời đi hoặc chưa được đăng. |  |
| `notFound.explore` | Explore Thi Bút | Khám phá Thi Bút |  |
| `notFound.custom` | Custom Keepsakes | Kỷ vật thiết kế riêng |  |

## Error page

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `error.eyebrow` | Studio Notice | Thông báo |  |
| `error.title` | We couldn't load this page. | Chúng tôi chưa tải được trang này. |  |
| `error.body` | A temporary issue prevented this view from rendering. Your artwork and cart remain preserved. | Một trục trặc tạm thời khiến trang chưa hiển thị được. Thiết kế và giỏ hàng của quý khách vẫn được giữ nguyên. |  |
| `error.digest` | Digest: {digest} | Mã lỗi: {digest} |  |
| `error.tryAgain` | Try Again | Thử lại |  |
| `error.home` | Return Home | Về trang chủ |  |

## Error page (whole site)

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `globalError.pageTitle` | Unexpected Error \| Thi Bút | Lỗi ngoài ý muốn \| Thi Bút |  |
| `globalError.badge` | System Interruption | Gián đoạn hệ thống |  |
| `globalError.title` | Something interrupted the studio. | Trang web vừa gặp gián đoạn. |  |
| `globalError.body` | Your saved designs and orders remain intact. Please retry loading this view or return to the home page. | Thiết kế đã lưu và đơn hàng của quý khách vẫn nguyên vẹn. Xin thử tải lại trang hoặc trở về trang chủ. | English corrected after review ("home page", was "gallery"); Vietnamese unchanged |
| `globalError.reference` | Reference: {digest} | Mã tham chiếu: {digest} |  |
| `globalError.tryAgain` | Try Again | Thử lại |  |
| `globalError.home` | Return Home | Về trang chủ |  |

## Also in Vietnamese, written in the code beside the switch

| Where | Text |
|---|---|
| Name of the language on the globe | Tiếng Việt |
