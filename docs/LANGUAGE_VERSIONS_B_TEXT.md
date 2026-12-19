# Vietnamese text, Batch B: the request path. For the founder to read line by line

> **18 Dec 2026: the voice changed.** The founder decided the Vietnamese shop addresses the customer as
> "bạn" everywhere. Every "quý khách" below now reads "bạn" on the site ("Xin quý khách …" reads
> "Vui lòng …", the email greeting reads "Chào bạn,"). No promise changed in meaning. This list was not
> rewritten: the current wording is in `src/i18n/vi.ts`, `src/lib/custom-orders/customer-text.vi.ts` and
> `src/lib/catalog/vietnameseReference.ts`.

Every sentence Batch B of `docs/LANGUAGE_VERSIONS_CHECKLIST.md` adds: the custom request form,
the Personalize form, their "received" pages, what the forms answer when something is wrong,
the private order page, and the emails to the customer. English beside Vietnamese.

**None of this is live.** The section is called `request` and it is held back
(`src/i18n/release.ts`). Until you release it, the forms, the private page and the emails
stay English exactly as they are today, on `/vi` addresses too. Releasing it is one word:
add `"request"` to `RELEASED_VI_SECTIONS`.

**Why you must read this one yourself.** These are promises: deposits, refunds, the price of
a change, what happens to photos, what "approve" means. A Vietnamese sentence that is a
little softer or a little stronger than the English is still a promise to the customer. No
Vietnamese speaker has read these yet. The first table gathers the commitments; please read
it line by line. Write the correction in the last column (or tell Claude the key and the new
sentence).

Where the sentences live:
- Keys in CAPITALS or written like `name(...)`: `src/lib/custom-orders/customer-text.ts`
  (English) and `customer-text.vi.ts` (Vietnamese), name for name.
- Keys like `requestForm.names`: `src/i18n/en.ts` and `src/i18n/vi.ts`.

Marks such as `{max}` are filled in by the site and must stay as they are. In the tables,
10% and $14.90 are examples: the real figures come from your settings and the price.
"Quý khách" is used throughout this batch.

## For counsel

Two questions from the review of "Show on block" (`docs/SHOW_ON_BLOCK_REVIEW.md`, 7 Dec 2026).
They apply to the English as much as to the Vietnamese.

A. **Should the proof promise be recorded with the approval?** Under every proof the private
   page now says: "This is your design. Your piece is made with the same photo, wording and
   layout. This is a picture of the design, not a photograph of the finished piece: colours
   can look different, and pale or clear areas can be see-through." When the customer
   approves, the request records the approved version, the ids of its pictures, and (on
   each picture's own record) the content hash of the stored file. It does not record the
   sentence the customer was shown; that can only be recovered from the code's history.
   This sentence is not part of the consent fingerprint. Should it be, or should the
   sentence itself be stored with the approval?
B. **How does the promise sit with the Terms?** The Terms (section 8) speak of a piece that
   is "materially different from the confirmed digital proof". The page now promises "the
   same photo, wording and layout" and excludes colour and see-through areas. Is that
   consistent with section 8, and does the exclusion on the page narrow or widen what the
   Terms give the customer?

Raised by the independent review (`docs/LANGUAGE_VERSIONS_B_REVIEW.md`). Please have these
answered before the section is released. None is a translation question.

1. **"Đặt cọc" and the Civil Code.** "Đặt cọc" is a defined security in the Vietnamese Civil
   Code (2015, Article 328), with a default consequence when the party that received it does
   not perform. Does using that word, together with "if we cannot deliver a design, your
   deposit is refunded", create a larger obligation than the English "deposit" under the
   law that governs these sales? Would "tiền trả trước" or an explicit sentence be safer?
2. **Vietnamese consent, English-only Terms.** The Vietnamese consent box links to Terms
   that exist in English only. Is consent to English-only terms, given on a
   Vietnamese-language form, adequate where these customers live? (After the review, a
   Vietnamese form says under the tick box that the Terms are in English only and that the
   English text applies. Is that sentence right, and is it enough?)
3. **"The English text prevails."** The plan says the English prevails where the two
   differ. Before the review the customer was told this on the Terms page only. It is now
   also said under the terms tick box of the Vietnamese forms. It is still not said on the
   private page or in the emails. Should it be?
4. **Is the consent record sufficient?** Each request records the language of the wording
   its customer was shown and ticked, and a version of that wording: a fingerprint (a hash)
   of the exact consent, deposit and terms sentences, with a date. The sentences themselves
   are not stored with the request; they can be recovered from the code's history. The
   record cannot show that the customer read them, and it does not cover the Terms page
   behind the link. (`docs/LANGUAGE_VERSIONS_PLAN.md`, "What the record proves, and what it
   does not".) Is that sufficient evidence of which wording was agreed to, or should the
   exact sentences be stored with each request?
5. **No retention sentence for photos.** The photo consent says nothing about how long
   photos are kept. Does the Vietnamese version need a retention sentence before it goes
   live? (And does the English?)

## Changed after the review

These lines changed in the fix commit. Each is marked in its table below. The two English
sentences changed too.

| Key | Was | Now |
|---|---|---|
| `received.saveLink`, `PERSONALIZED_RECEIVED_SAVE_LINK` (English) | Save this link now: it is shown here once. ... | Save this link now: it is shown here only for the next 15 minutes. ... |
| The same two (Vietnamese) | ... nó chỉ hiện ở đây một lần. ... | ... nó chỉ hiện ở đây trong 15 phút tới. ... |
| `depositRuleSentences(...)`, sentence 6 (Vietnamese) | ... cho đến khi số tiền còn phải trả xuống dưới 10% giá trị báo giá. | ... cho đến khi số tiền còn phải trả sẽ xuống dưới 10% giá trị báo giá. (keeps "would fall under" as a condition, in the words of the sentence shown beside a change) |
| `purchase.sides` (design page, phase L2), `requestForm.sides`, `privatePage.sides` | Số mặt in | Số mặt có hình (the piece is engraved or cast, not printed; one word in all three places) |
| `requestForm.termsLanguageNote` | (new) | Các điều khoản hiện chỉ có bằng tiếng Anh, và bản tiếng Anh là bản được áp dụng. |
| `formErrors.reloadAndSend` | (new) | English: This page has changed since you opened it. Please reload the page and send again. Vietnamese: Trang này đã thay đổi từ lúc quý khách mở. Xin quý khách tải lại trang và gửi lại. |

Any change to a consent, deposit or terms sentence from here on makes one test fail until
the wording's recorded version is updated (`CONSENT_TEXT_RECORD`). Tell Claude the key and
the new sentence and that is handled.

### Changed 7 Dec 2026: "what you approve is what we make"

The founder's rule: "After Thi Bút designs and the customer approves, they can expect the same
product." These sentences changed in English and Vietnamese together; the Vietnamese is new and
unread by a Vietnamese speaker. The `request` section is still held.

| Key | Was (English) | Now (English) | Now (Vietnamese) |
|---|---|---|---|
| `privatePage.conceptNote` | Concept preview. It shows the layout and wording; it is not a photo of the finished piece, and the engraved result will look different on the material. | This is your design. Your piece is made with the same photo, wording and layout. This is a picture of the design, not a photograph of the finished piece: colours can look different, and pale or clear areas can be see-through. | Đây là bản thiết kế của quý khách. Sản phẩm của quý khách được làm với cùng ảnh, lời chữ và bố cục. Đây là hình của bản thiết kế, không phải ảnh chụp sản phẩm đã hoàn thiện: màu sắc có thể trông khác, và những vùng nhạt màu hoặc trong suốt có thể nhìn xuyên qua được. |
| `requestEmails.DESIGN_READY.body` (middle sentence) | It is a concept preview, not a photograph of the finished piece. | It shows the design we will make for you. | Đây là bản thiết kế chúng tôi sẽ làm cho quý khách. |
| `privatePage.proofCaption`, `proofAlt` | Concept preview: {side}, version {version} | Your design: {side}, version {version} | Bản thiết kế của quý khách: {side}, phiên bản {version} |
| `privatePage.earlier`, `earlierAlt` | Earlier concept previews | Earlier versions of your design | Các phiên bản trước của bản thiết kế |

Not changed: `privatePage.approveNote` ("Approving means the names, dates and wording are right.
We make the piece from the approved design."). None of these sentences is in the consent
fingerprint, so the recorded consent versions did not change.

**Changed again 7 Dec 2026, after the review (`docs/SHOW_ON_BLOCK_REVIEW.md`). Founder to
confirm each row.** The first wording said "exactly this"; no picture can back that, and a
proof can come from the Admin Studio, the flat preview or any file. The promise is now about
content (the same photo, wording and layout) and is true of every proof, old or new, so
requests already waiting for approval need no special handling. The Vietnamese is new and
unread by a Vietnamese speaker.

| Key | Before the review | Now (English) | Now (Vietnamese) |
|---|---|---|---|
| `privatePage.conceptNote` | This is your design. We make your piece from exactly this: the same photo, wording and layout. Colours can look slightly different in print than on a screen. | This is your design. Your piece is made with the same photo, wording and layout. This is a picture of the design, not a photograph of the finished piece: colours can look different, and pale or clear areas can be see-through. | Đây là bản thiết kế của quý khách. Sản phẩm của quý khách được làm với cùng ảnh, lời chữ và bố cục. Đây là hình của bản thiết kế, không phải ảnh chụp sản phẩm đã hoàn thiện: màu sắc có thể trông khác, và những vùng nhạt màu hoặc trong suốt có thể nhìn xuyên qua được. |
| `requestEmails.DESIGN_READY.body` (middle sentence) | It shows your design as we will make it. | It shows the design we will make for you. | Đây là bản thiết kế chúng tôi sẽ làm cho quý khách. |
| `privatePage.openFullSize` (new: a link under each proof picture) | (none) | Open at full size | Mở ở kích thước đầy đủ |
| `PERSONALIZED_PREVIEW_HEADING` | Your Preview | Your Design | Bản thiết kế của quý khách |
| `PERSONALIZED_APPROVE_NOTE` | Approving means the photo and the preview are right. We make the piece from the approved preview. | Approving means the photo and the design are right. We make the piece from the approved design. | Duyệt nghĩa là ảnh và bản thiết kế đã đúng. Chúng tôi làm sản phẩm theo bản thiết kế đã được duyệt. |
| `PERSONALIZED_ACCEPT_BUTTON` | Accept and Start My Preview | Accept and Start My Design | Chấp nhận và bắt đầu bản thiết kế |
| Personalized headline at DESIGN_READY | Your preview is ready to review. | Your design is ready to review. | Bản thiết kế của quý khách đã sẵn sàng để xem. |
| On a proof picture from Show on block | Your design. We make your piece from exactly this. | Your design. Your piece is made with the same photo, wording and layout. | Bản thiết kế của quý khách. Sản phẩm của quý khách được làm với cùng ảnh, lời chữ và bố cục. |

Not changed, and why: the other Personalized sentences that say "preview" (what happens next,
the form's payment and deposit sentences, the Personalized e-mails). Several of them are in
the consent fingerprint, and they describe the step ("we prepare your preview") more than the
picture. They still say "preview" beside "Your Design" on the same page: founder to decide
whether to change them too, which would change the recorded consent version. None of the rows
above is in the consent fingerprint; the recorded consent versions did not change.

## Founder to decide

| # | Question | Now | An alternative |
|---|---|---|---|
| 1 | **"The deposit is kept"** (if the customer stops after work has started). | "tiền đặt cọc không được hoàn lại" (the deposit is not refunded). Same meaning, said the way a Vietnamese notice usually says it. | "Thi Bút giữ lại tiền đặt cọc" (closer word for word) |
| 2 | **"Preview"** (Personalized) and **"concept preview"** (the image on the private page). | "bản xem trước"; "bản xem trước ý tưởng". The home page and How It Works say "bản thiết kế" for "proof". | "bản duyệt"; "bản phác thảo" |
| 3 | **"Quote"** and **"revised quote"**. | "báo giá"; "báo giá điều chỉnh" | "báo giá mới" |
| 4 | **"Private link" / "private page"**. | "đường dẫn riêng"; "trang riêng" | "liên kết riêng" |
| 5 | **"Change"** (asking for a change to the design) and **"photo change"**. | "chỉnh sửa"; "đổi ảnh" | "thay đổi"; "thay ảnh" |
| 6 | **"Not used for marketing"** (photo consent on the custom form). | "Ảnh không được dùng cho việc quảng bá." | "...cho mục đích tiếp thị." |
| 7 | **Email greeting.** | "Kính chào quý khách," and, with a name, "Kính chào {name}," | "Xin chào {name}," |
| 8 | **Units on the "Other size" form.** | "inch", "milimét" | "in", "mm" |
| 9 | **The Vietnamese line of a verse leads the verse picker in both languages** (it is the line that goes on the piece); the occasion before it is translated. | "Cưới hỏi & Tình yêu: Trăm năm tình nghĩa vẹn toàn," | Show the English meaning after it too |
| 10 | **Design status words** on the private page. | "Đang thực hiện" / "Đã xong"; order: "Đã thanh toán", "Đang sản xuất", "Đã gửi hàng", "Đã giao hàng" | Your wording |
| 11 | **"No payment is taken at this step."** (`NO_PAYMENT_NOW`; raised by the review, left as it was). | "Ở bước này chưa thu khoản tiền nào." "Chưa" says "not yet": no money is collected yet at this step. The English has no "yet". | "Ở bước này không thu khoản tiền nào." |
| 12 | **"Marketing"** in the photo consent (your question 6; the review asked it again, left as it was). | "quảng bá" | "tiếp thị" |
| 13 | **"Sides"** (changed after the review, see above). | "Số mặt có hình" | "Số mặt" alone; "Số mặt khắc" |
| 14 | **The sentence under the terms tick box of the Vietnamese forms** (new, and counsel's question 2). | "Các điều khoản hiện chỉ có bằng tiếng Anh, và bản tiếng Anh là bản được áp dụng." | Your wording, or counsel's |
| 15 | **Quote lines and messages for a Vietnamese customer.** They are shown as you type them. Admin now says "Customer language: Vietnamese" and reminds you on the quote editor. A Personalized order's price line ("Wedding Blessing, Medium") stays English. | Acceptable for launch? | Translate the stored price line |

## Where the English can be read two ways

The Vietnamese keeps the same openness on purpose. Each of these is a question about the
English promise itself, for you and your counsel, not a translation choice.

| # | English | What it leaves open |
|---|---|---|
| 1 | "If we cannot deliver a design, your deposit is refunded." | "Cannot" is not defined (unable, or decline?). "A design" is the design, not the finished piece. Whether change deposits are refunded too is not said. No time for the refund is given. |
| 2 | "If you decide not to go ahead after work has started, the deposit is kept." | When work "has started" is not defined. "The deposit" is singular: change deposits are not mentioned. |
| 3 | "Change deposits count toward your final price until the amount left to pay would fall under 10% of the quote. After that, a change is charged on top of the price." | Whether "the price" is the quote or the quote plus earlier charges. |
| 4 | "No design work starts, and nothing is charged, before you agree to the quote." | With deposits switched on, agreeing and paying are different moments. |
| 5 | "Thi Bút may decline a request." | It sits inside the customer's own "I have the right..." tick box. No reason or stage is given. |
| 6 | "Thi Bút may use my photos to design and make this order only. They are not used for marketing." / "stores my photos privately" | How long photos are kept is not said to the customer anywhere on these pages. |
| 7 | "If we do not hear from you, the request will close on its own." (reminder emails) | When. |
| 8 | "Custom sizes cost more and take longer." | How much, how long. |
| 9 | "Nothing is made before you approve the preview." / "We make the piece from the approved design." | What happens if the customer never approves is not said here. |
| 10 | "You can approve it or ask for a change." (design-ready email) | With deposits on, a change costs money; the email does not say so (the page does). |

## Not translated, on purpose

- The names of quote lines, and the reason given when a request is declined: you type these
  in admin, per request. Type them in the customer's language (the admin request page does
  not show that language yet; see the plan, "Still English").
- What the customer typed, the verse on the piece, the "language on the piece" choice.
- Request numbers, prices, measurements.
- Emails to you, and everything in admin.

## Read these line by line: the commitments

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `NO_PAYMENT_NOW` | No payment is taken at this step. | Ở bước này chưa thu khoản tiền nào. |  |
| `PAYMENT_PENDING_MESSAGE` | Payment is being set up; we will email you. | Phần thanh toán đang được thiết lập; chúng tôi sẽ gửi email cho quý khách. |  |
| `DEPOSIT_REFUND_POLICY` | If we cannot deliver a design, your deposit is refunded. | Nếu chúng tôi không thể giao bản thiết kế, tiền đặt cọc của quý khách được hoàn lại. |  |
| `depositRuleSentences(10)[1]` | Design starts after a 10% deposit on your quote. | Việc thiết kế bắt đầu sau khi quý khách đặt cọc 10% trên báo giá. |  |
| `depositRuleSentences(10)[2]` | The deposit counts toward your final price. | Tiền đặt cọc được tính vào giá cuối cùng của quý khách. |  |
| `depositRuleSentences(10)[3]` | If you decide not to go ahead after work has started, the deposit is kept. | Nếu quý khách quyết định không tiếp tục sau khi công việc đã bắt đầu, tiền đặt cọc không được hoàn lại. |  |
| `depositRuleSentences(10)[4]` | If we cannot deliver a design, your deposit is refunded. | Nếu chúng tôi không thể giao bản thiết kế, tiền đặt cọc của quý khách được hoàn lại. |  |
| `depositRuleSentences(10)[5]` | Each change after the first design costs a further 10% of the quote, paid before we redo it. | Mỗi lần chỉnh sửa sau bản thiết kế đầu tiên tốn thêm 10% giá trị báo giá, thanh toán trước khi chúng tôi làm lại. |  |
| `depositRuleSentences(10)[6]` | Change deposits count toward your final price until the amount left to pay would fall under 10% of the quote. After that, a change is charged on top of the price. | Các khoản đặt cọc cho việc chỉnh sửa được tính vào giá cuối cùng của quý khách cho đến khi số tiền còn phải trả sẽ xuống dưới 10% giá trị báo giá. Sau mức đó, mỗi lần chỉnh sửa được tính thêm ngoài giá. | Changed after the review: founder to confirm |
| `FORM_NO_DEPOSIT_NOTE` | We reply with a quote. No payment is taken at this step. | Chúng tôi phản hồi kèm báo giá. Ở bước này chưa thu khoản tiền nào. |  |
| `formTermsEnding(true)` | , including the deposit rule above. | , kể cả quy định đặt cọc nêu trên. |  |
| `changeDepositSentence(10, "$14.90", true)` | A change costs a further 10% of your quote: $14.90, paid before we redo the design. It counts toward your final price. | Một lần chỉnh sửa tốn thêm 10% báo giá của quý khách: $14.90, thanh toán trước khi chúng tôi làm lại bản thiết kế. Khoản này được tính vào giá cuối cùng của quý khách. |  |
| `changeDepositSentence(10, "$14.90", false)` | A change costs a further 10% of your quote: $14.90, paid before we redo the design. It is charged on top of your final price, because the amount left to pay would otherwise fall under 10% of the quote. | Một lần chỉnh sửa tốn thêm 10% báo giá của quý khách: $14.90, thanh toán trước khi chúng tôi làm lại bản thiết kế. Khoản này được tính thêm ngoài giá cuối cùng của quý khách, vì nếu không thì số tiền còn phải trả sẽ xuống dưới 10% giá trị báo giá. |  |
| `personalizedDepositSentences(10, "$14.90")[1]` | We start on your preview after a 10% deposit on the fixed price: $14.90. | Chúng tôi bắt đầu làm bản xem trước sau khi quý khách đặt cọc 10% trên giá cố định: $14.90. |  |
| `personalizedDepositSentences(10, "$14.90")[2]` | The deposit counts toward your final price. | Tiền đặt cọc được tính vào giá cuối cùng của quý khách. |  |
| `personalizedDepositSentences(10, "$14.90")[3]` | If you decide not to go ahead after work has started, the deposit is kept. | Nếu quý khách quyết định không tiếp tục sau khi công việc đã bắt đầu, tiền đặt cọc không được hoàn lại. |  |
| `personalizedDepositSentences(10, "$14.90")[4]` | If we cannot deliver a design, your deposit is refunded. | Nếu chúng tôi không thể giao bản thiết kế, tiền đặt cọc của quý khách được hoàn lại. |  |
| `personalizedFormPaymentSentences(false, 10, "$14.90")[1]` | No payment is taken at this step. You confirm the price on your private page, then we make your preview. | Ở bước này chưa thu khoản tiền nào. Quý khách xác nhận giá trên trang riêng của mình, sau đó chúng tôi làm bản xem trước. |  |
| `personalizedTermsText(true)` | I agree to the fixed price for the size I chose, and to the deposit rule above. | Tôi đồng ý với giá cố định của kích thước tôi đã chọn, và với quy định đặt cọc nêu trên. |  |
| `personalizedTermsText(false)` | I agree to the fixed price for the size I chose. | Tôi đồng ý với giá cố định của kích thước tôi đã chọn. |  |
| `photoSwapRuleSentence (1 free, 3 in all, charged)` | Your first photo change is free. You can change the photo up to 3 times. Each photo change after the free ones costs 10% of the fixed price: $14.90, paid before we redo the preview. | Lần đổi ảnh đầu tiên của quý khách được miễn phí. Quý khách có thể đổi ảnh tối đa 3 lần. Mỗi lần đổi ảnh sau các lần miễn phí tốn 10% giá cố định: $14.90, thanh toán trước khi chúng tôi làm lại bản xem trước. |  |
| `photoSwapRuleSentence (2 free, 1 in all, not charged)` | Your first 2 photo changes are free. You can change the photo once. | 2 lần đổi ảnh đầu tiên của quý khách được miễn phí. Quý khách có thể đổi ảnh một lần. |  |
| `photoSwapsLeftSentence(1)` | This order has 1 photo change left. | Đơn này còn 1 lần đổi ảnh. |  |
| `photoSwapsLeftSentence(2)` | This order has 2 photo changes left. | Đơn này còn 2 lần đổi ảnh. |  |
| `PHOTO_SWAP_CAP_REACHED` | For more changes, please contact us. | Để thay đổi thêm, xin quý khách liên hệ với chúng tôi. |  |
| `PHOTO_SWAP_NOT_CHARGED_NOW` | This photo change is not charged. No payment is taken at this step. | Lần đổi ảnh này không tính phí. Ở bước này chưa thu khoản tiền nào. |  |
| `PERSONALIZE_INTRO` | This design stays exactly as shown. We place your photo in it, send you a preview, and make the piece only after you approve. | Mẫu này được giữ nguyên đúng như hình. Chúng tôi đặt ảnh của quý khách vào mẫu, gửi quý khách bản xem trước, và chỉ làm sản phẩm sau khi quý khách duyệt. |  |
| `PERSONALIZE_NO_TEXT_NOTE` | The wording and layout of this design are fixed and cannot be edited here. To change the wording, the names or the layout, choose Custom Design instead. | Lời chữ và bố cục của mẫu này là cố định và không thể chỉnh sửa tại đây. Để thay đổi lời chữ, tên hoặc bố cục, xin quý khách chọn Thiết kế riêng. |  |
| `PERSONALIZED_APPROVE_NOTE` | Approving means the photo and the design are right. We make the piece from the approved design. | Duyệt nghĩa là ảnh và bản thiết kế đã đúng. Chúng tôi làm sản phẩm theo bản thiết kế đã được duyệt. |  |
| `PERSONALIZE_CONSENT_RIGHTS` | I own these photos or have permission to use them, and everyone shown agrees to appear on this piece. | Tôi là chủ sở hữu các ảnh này hoặc được phép sử dụng chúng, và mọi người có mặt trong ảnh đều đồng ý xuất hiện trên sản phẩm này. |  |
| `PERSONALIZE_CONSENT_PHOTO` | I agree that Thi Bút stores my photos privately and uses them only to make this piece. | Tôi đồng ý để Thi Bút lưu giữ ảnh của tôi một cách riêng tư và chỉ dùng ảnh để làm sản phẩm này. |  |
| `PERSONALIZED_RECEIVED_INTRO` | We have your photo. Your private page shows the fixed price and what happens next. We make your preview and write to you. Nothing is made before you approve the preview. | Chúng tôi đã nhận ảnh của quý khách. Trang riêng của quý khách cho biết giá cố định và các bước tiếp theo. Chúng tôi làm bản xem trước và viết thư cho quý khách. Không sản phẩm nào được làm trước khi quý khách duyệt bản xem trước. |  |
| `HELD_REQUEST_NOTE` | Your request is with us. We will write to the email address you gave, with your private link, once we have looked at it. | Chúng tôi đã nhận yêu cầu của quý khách. Sau khi xem xét, chúng tôi sẽ viết thư đến địa chỉ email quý khách đã cung cấp, kèm đường dẫn riêng của quý khách. |  |
| `EMAIL_PRIVATE_LINK_NOTE` | This link is private. It opens your quote, your design and your order, so please do not forward this email. | Đường dẫn này là riêng tư. Nó mở báo giá, bản thiết kế và đơn của quý khách, vì vậy xin đừng chuyển tiếp email này. |  |
| `PERSONALIZED_EMAIL_PRIVATE_LINK_NOTE` | This link is private. It opens your price, your preview and your order, so please do not forward this email. | Đường dẫn này là riêng tư. Nó mở giá, bản xem trước và đơn của quý khách, vì vậy xin đừng chuyển tiếp email này. |  |
| `requestPage.lead` | Tell us what you have in mind. We reply with a quote, and nothing is made until you approve the design. | Xin cho chúng tôi biết ý tưởng của quý khách. Chúng tôi phản hồi kèm báo giá, và không sản xuất gì cho đến khi quý khách duyệt bản thiết kế. |  |
| `requestForm.sizeLimits` | We make {limits}. Custom sizes cost more and take longer. | Chúng tôi làm được từ {limits}. Kích thước riêng có giá cao hơn và cần nhiều thời gian hơn. |  |
| `requestForm.uploadsUnavailable` | Photo upload is not available right now. You can still send your request, and we will ask for your photos by email. | Hiện chưa thể tải ảnh lên. Quý khách vẫn có thể gửi yêu cầu, và chúng tôi sẽ xin ảnh của quý khách qua email. |  |
| `requestForm.referenceNote` | We create an original design inspired by your reference. It will not be an exact copy. | Chúng tôi tạo một thiết kế nguyên bản lấy cảm hứng từ hình tham khảo của quý khách. Đó sẽ không phải là bản sao y nguyên. |  |
| `requestForm.consentRights` | I have the right to use the photos, logos, words and reference images I send. Thi Bút may decline a request. | Tôi có quyền sử dụng các ảnh, logo, lời chữ và hình tham khảo mà tôi gửi. Thi Bút có thể từ chối một yêu cầu. |  |
| `requestForm.consentPhoto` | Thi Bút may use my photos to design and make this order only. They are not used for marketing. | Thi Bút chỉ được dùng ảnh của tôi để thiết kế và làm đơn hàng này. Ảnh không được dùng cho việc quảng bá. |  |
| `requestForm.termsSentence` | I agree to the {terms}{ending} | Tôi đồng ý với {terms}{ending} |  |
| `requestForm.termsLink` | terms (opens in a new tab) | các điều khoản (mở trong thẻ mới) |  |
| `requestForm.termsLanguageNote` (under the terms tick box of both Vietnamese forms; an English form does not show it) | The terms are in English only, and the English text is the one that applies. | Các điều khoản hiện chỉ có bằng tiếng Anh, và bản tiếng Anh là bản được áp dụng. | New after the review: founder to confirm |
| `personalizeForm.termsSentence` | {price} I agree to the {terms}. | {price} Tôi đồng ý với {terms}. |  |
| `received.requestLead` | We read every request ourselves and reply with a quote. No design work starts, and nothing is charged, before you agree to the quote. | Chúng tôi tự đọc từng yêu cầu và phản hồi kèm báo giá. Không có việc thiết kế nào bắt đầu, và không có khoản nào bị tính, trước khi quý khách đồng ý với báo giá. |  |
| `received.emailed` | We have sent a private link to your email address. It opens your quote, your design and the status of your order, so please do not share or forward it. | Chúng tôi đã gửi một đường dẫn riêng đến địa chỉ email của quý khách. Đường dẫn này mở báo giá, bản thiết kế và tình trạng đơn của quý khách, vì vậy xin đừng chia sẻ hay chuyển tiếp. |  |
| `received.saveLink` | Save this link now: it is shown here only for the next 15 minutes. It opens your quote, your design and the status of your order, so please do not share or forward it. | Xin lưu đường dẫn này ngay: nó chỉ hiện ở đây trong 15 phút tới. Đường dẫn này mở báo giá, bản thiết kế và tình trạng đơn của quý khách, vì vậy xin đừng chia sẻ hay chuyển tiếp. | Changed after the review: founder to confirm |
| `received.willWrite` | We will write to the email address you gave when your quote is ready. | Chúng tôi sẽ viết thư đến địa chỉ email quý khách đã cung cấp khi báo giá sẵn sàng. |  |
| `received.noReceipt` | Your request is with us. We will write to the email address you gave when your quote is ready. | Chúng tôi đã nhận yêu cầu của quý khách. Chúng tôi sẽ viết thư đến địa chỉ email quý khách đã cung cấp khi báo giá sẵn sàng. |  |
| `privatePage.shippingTax` | Shipping and tax are added when you order. | Phí vận chuyển và thuế được cộng thêm khi quý khách đặt hàng. |  |
| `privatePage.balance` | Balance before shipping and tax: {amount} | Số tiền còn lại, chưa gồm phí vận chuyển và thuế: {amount} |  |
| `privatePage.conceptNote` | This is your design. Your piece is made with the same photo, wording and layout. This is a picture of the design, not a photograph of the finished piece: colours can look different, and pale or clear areas can be see-through. | Đây là bản thiết kế của quý khách. Sản phẩm của quý khách được làm với cùng ảnh, lời chữ và bố cục. Đây là hình của bản thiết kế, không phải ảnh chụp sản phẩm đã hoàn thiện: màu sắc có thể trông khác, và những vùng nhạt màu hoặc trong suốt có thể nhìn xuyên qua được. | Changed 7 Dec 2026 (sample wording): founder to confirm |
| `privatePage.approveNote` | Approving means the names, dates and wording are right. We make the piece from the approved design. | Duyệt nghĩa là tên, ngày tháng và lời chữ đã đúng. Chúng tôi làm sản phẩm theo bản thiết kế đã được duyệt. |  |
| `privatePage.privateNote` | This page is private to you. Please do not share or forward its address. | Trang này là của riêng quý khách. Xin đừng chia sẻ hay chuyển tiếp địa chỉ của trang. |  |
| `requestEmails.REQUEST_RECEIVED.body` | We read every request ourselves and reply with a quote. No design work starts, and nothing is charged, before you agree to the quote. | Chúng tôi tự đọc từng yêu cầu và phản hồi kèm báo giá. Không có việc thiết kế nào bắt đầu, và không có khoản nào bị tính, trước khi quý khách đồng ý với báo giá. |  |
| `requestEmails.QUOTE_READY.body` | Open your private page to see the price and what happens next. | Xin mở trang riêng của quý khách để xem giá và các bước tiếp theo. |  |
| `requestEmails.DESIGN_READY.body` | Open your private page to see the design. It shows the design we will make for you. You can approve it or ask for a change. | Xin mở trang riêng của quý khách để xem bản thiết kế. Đây là bản thiết kế chúng tôi sẽ làm cho quý khách. Quý khách có thể duyệt hoặc yêu cầu chỉnh sửa. | Changed 7 Dec 2026 (sample wording): founder to confirm |
| `requestEmails.CHANGE_RECEIVED.body` | We are working on your design again and will write when the new version is ready. | Chúng tôi đang làm lại bản thiết kế của quý khách và sẽ viết thư khi phiên bản mới sẵn sàng. |  |
| `requestEmails.UNPAID_REMINDER.body` | Your quote has not been answered yet. If we do not hear from you, the request will close on its own. This email carries a new private link; the earlier one no longer works. | Báo giá của quý khách chưa được trả lời. Nếu chúng tôi không nhận được phản hồi của quý khách, yêu cầu sẽ tự đóng. Email này có một đường dẫn riêng mới; đường dẫn trước không còn dùng được. |  |
| `PERSONALIZED_EMAIL_TEXT.PERSONALIZED_RECEIVED.body` | Open your private page to see the fixed price and what happens next. We place your photo in the design and send you a preview. Nothing is made before you approve it. | Xin mở trang riêng của quý khách để xem giá cố định và các bước tiếp theo. Chúng tôi đặt ảnh của quý khách vào mẫu và gửi quý khách bản xem trước. Không sản phẩm nào được làm trước khi quý khách duyệt. |  |
| `PERSONALIZED_EMAIL_TEXT.PERSONALIZED_UNPAID_REMINDER.body` | Your order has not been confirmed yet. If we do not hear from you, it will close on its own. This email carries a new private link; the earlier one no longer works. | Đơn của quý khách chưa được xác nhận. Nếu chúng tôi không nhận được phản hồi của quý khách, đơn sẽ tự đóng. Email này có một đường dẫn riêng mới; đường dẫn trước không còn dùng được. |  |
| `PERSONALIZED_EMAIL_TEXT.PHOTO_SWAP_RECEIVED.body` | We are making a new preview with the photo you sent and will write when it is ready. | Chúng tôi đang làm bản xem trước mới với tấm ảnh quý khách đã gửi và sẽ viết thư khi bản xem trước sẵn sàng. |  |

## The sentence at the top of the customer's page, by status

A sentence is listed once, under the first status and condition that shows it.

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `Custom · SUBMITTED · deposits active` | Request received. We are preparing your quote. | Đã nhận yêu cầu. Chúng tôi đang chuẩn bị báo giá cho quý khách. |  |
| `Custom · AWAITING_DEPOSIT · deposits active` | Your quote is ready. Design starts once the deposit is paid. | Báo giá của quý khách đã sẵn sàng. Việc thiết kế bắt đầu khi tiền đặt cọc được thanh toán. |  |
| `Custom · AWAITING_DEPOSIT · deposits not active` | Your quote is ready. Accept it and we start on your design. No payment is taken at this step. | Báo giá của quý khách đã sẵn sàng. Quý khách chấp nhận báo giá thì chúng tôi bắt đầu thiết kế. Ở bước này chưa thu khoản tiền nào. |  |
| `Personalized · AWAITING_DEPOSIT · deposits active, paying built` | We have your photo. We start on your preview once the deposit is paid. | Chúng tôi đã nhận ảnh của quý khách. Chúng tôi bắt đầu làm bản xem trước khi tiền đặt cọc được thanh toán. |  |
| `Personalized · AWAITING_DEPOSIT · deposits active, paying not built` | We have your photo. Payment is being set up; we will email you. | Chúng tôi đã nhận ảnh của quý khách. Phần thanh toán đang được thiết lập; chúng tôi sẽ gửi email cho quý khách. |  |
| `Personalized · AWAITING_DEPOSIT · deposits not active` | We have your photo. Confirm the fixed price and we start on your preview. No payment is taken at this step. | Chúng tôi đã nhận ảnh của quý khách. Quý khách xác nhận giá cố định thì chúng tôi bắt đầu làm bản xem trước. Ở bước này chưa thu khoản tiền nào. |  |
| `Custom · IN_DESIGN · deposits active` | We are working on your design. | Chúng tôi đang thực hiện bản thiết kế của quý khách. |  |
| `Personalized · IN_DESIGN · deposits active, paying built` | We are placing your photo in the design. We will write when your preview is ready. | Chúng tôi đang đặt ảnh của quý khách vào mẫu. Chúng tôi sẽ viết thư khi bản xem trước sẵn sàng. |  |
| `Custom · DESIGN_READY · deposits active` | Your design is ready to review. | Bản thiết kế của quý khách đã sẵn sàng để xem. |  |
| `Personalized · DESIGN_READY · deposits active, paying built` | Your design is ready to review. | Bản thiết kế của quý khách đã sẵn sàng để xem. |  |
| `Custom · CHANGE_AWAITING_DEPOSIT · deposits active` | Change requested. We start on it once the change deposit is paid. | Đã nhận yêu cầu chỉnh sửa. Chúng tôi bắt đầu chỉnh sửa khi khoản đặt cọc cho lần chỉnh sửa được thanh toán. |  |
| `Custom · CHANGE_AWAITING_DEPOSIT · deposits not active` | Change requested. We are back at work on your design. | Đã nhận yêu cầu chỉnh sửa. Chúng tôi đang tiếp tục làm bản thiết kế của quý khách. |  |
| `Personalized · CHANGE_AWAITING_DEPOSIT · deposits not active` | We have your new photo and are making a new preview. | Chúng tôi đã nhận ảnh mới của quý khách và đang làm bản xem trước mới. |  |
| `Custom · APPROVED · deposits active` | Design approved. We will email you about payment and delivery. | Bản thiết kế đã được duyệt. Chúng tôi sẽ gửi email cho quý khách về việc thanh toán và giao hàng. |  |
| `Custom · PAID · deposits active` | Payment received. | Đã nhận thanh toán. |  |
| `Custom · IN_PRODUCTION · deposits active` | Your piece is being made. | Sản phẩm của quý khách đang được làm. |  |
| `Custom · SHIPPED · deposits active` | Your piece is on its way. | Sản phẩm của quý khách đang trên đường giao. |  |
| `Custom · DELIVERED · deposits active` | Your piece was delivered. | Sản phẩm của quý khách đã được giao. |  |
| `Custom · DECLINED · deposits active` | We cannot make this request. | Chúng tôi không thể thực hiện yêu cầu này. |  |
| `Custom · CANCELLED · deposits active` | This request was cancelled. | Yêu cầu này đã bị hủy. |  |
| `Custom · EXPIRED · deposits active` | This request has closed. | Yêu cầu này đã đóng. |  |

## Status words on the customer's page

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `DESIGN_STATUS_LABEL.IN_PROGRESS` | In progress | Đang thực hiện |  |
| `DESIGN_STATUS_LABEL.DONE` | Done | Đã xong |  |
| `ORDER_STATUS_LABEL.PAID` | Paid | Đã thanh toán |  |
| `ORDER_STATUS_LABEL.IN_PRODUCTION` | In production | Đang sản xuất |  |
| `ORDER_STATUS_LABEL.SHIPPED` | Shipped | Đã gửi hàng |  |
| `ORDER_STATUS_LABEL.DELIVERED` | Delivered | Đã giao hàng |  |

## The rest of customer-text.ts (private page, forms, refusals, emails)

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `CART_HAS_PERSONALIZED_DESIGN` | One item in your cart is now a personalized design. Please remove it and use Personalize With Your Photo. | Một sản phẩm trong giỏ hàng của quý khách nay là mẫu cá nhân hóa. Xin gỡ sản phẩm đó và dùng Cá nhân hóa với ảnh của quý khách. |  |
| `CUSTOMER_DONE_TEXT.accepted` | Thank you. Your quote is accepted and we are starting on your design. | Cảm ơn quý khách. Báo giá đã được chấp nhận và chúng tôi đang bắt đầu thiết kế. |  |
| `CUSTOMER_DONE_TEXT.accepted-revised` | Thank you. The revised quote is accepted. | Cảm ơn quý khách. Báo giá điều chỉnh đã được chấp nhận. |  |
| `CUSTOMER_DONE_TEXT.approved` | Thank you. Your design is approved. | Cảm ơn quý khách. Bản thiết kế của quý khách đã được duyệt. |  |
| `CUSTOMER_DONE_TEXT.change` | We have your change request and are back at work on your design. | Chúng tôi đã nhận yêu cầu chỉnh sửa và đang tiếp tục làm bản thiết kế của quý khách. |  |
| `CUSTOMER_PROBLEM_TEXT.payment` | Payment is being set up; we will email you. | Phần thanh toán đang được thiết lập; chúng tôi sẽ gửi email cho quý khách. |  |
| `CUSTOMER_PROBLEM_TEXT.answered` | This was already answered. The page below shows where things stand. | Việc này đã được trả lời rồi. Trang bên dưới cho biết tình trạng hiện tại. |  |
| `CUSTOMER_PROBLEM_TEXT.comment` | Please tell us what to change, in up to 1,000 characters. | Xin quý khách cho biết cần chỉnh sửa gì, tối đa 1.000 ký tự. |  |
| `CUSTOMER_PROBLEM_TEXT.quote-first` | Please accept the revised quote first, then approve the design. | Xin quý khách chấp nhận báo giá điều chỉnh trước, rồi mới duyệt bản thiết kế. |  |
| `CUSTOMER_PROBLEM_TEXT.busy` | Too many tries from this connection. Please try again in a little while. | Có quá nhiều lượt thử từ kết nối này. Xin quý khách thử lại sau ít phút. |  |
| `CUSTOMER_PROBLEM_TEXT.unavailable` | That is not available right now. The page below shows where things stand. | Hiện chưa thực hiện được việc này. Trang bên dưới cho biết tình trạng hiện tại. |  |
| `FORM_BUSY` | We are receiving a lot of requests; please email us. | Chúng tôi đang nhận rất nhiều yêu cầu; xin quý khách gửi email cho chúng tôi. |  |
| `FORM_REFUSED_FOR_NOW` | We could not take this request just now. Please try again later, or write to us. | Hiện chúng tôi chưa thể nhận yêu cầu này. Xin quý khách thử lại sau, hoặc viết thư cho chúng tôi. |  |
| `FORM_TOO_MANY_TRIES` | Too many requests from this connection. Please try again in a little while. | Có quá nhiều yêu cầu từ kết nối này. Xin quý khách thử lại sau ít phút. |  |
| `HELD_LINK_MESSAGE` | We have your request and will be in touch. | Chúng tôi đã nhận yêu cầu của quý khách và sẽ liên hệ. |  |
| `HELD_LINK_TITLE` | Your Request | Yêu cầu của quý khách |  |
| `PERSONALIZED_ACCEPT_BUTTON` | Accept and Start My Design | Chấp nhận và bắt đầu bản thiết kế |  |
| `PERSONALIZED_APPROVE_BUTTON` | Approve | Duyệt |  |
| `PERSONALIZED_DONE_TEXT.price-accepted` | Thank you. We are starting on your preview. | Cảm ơn quý khách. Chúng tôi đang bắt đầu làm bản xem trước. |  |
| `PERSONALIZED_DONE_TEXT.photo-swapped` | We have your new photo and are making a new preview. | Chúng tôi đã nhận ảnh mới của quý khách và đang làm bản xem trước mới. |  |
| `PERSONALIZED_EMAIL_TEXT.PERSONALIZED_RECEIVED.subject` | We received your Thi Bút personalized order request | Thi Bút đã nhận yêu cầu đặt sản phẩm cá nhân hóa của quý khách |  |
| `PERSONALIZED_EMAIL_TEXT.PERSONALIZED_RECEIVED.heading` | We have your photo | Chúng tôi đã nhận ảnh của quý khách |  |
| `PERSONALIZED_EMAIL_TEXT.PERSONALIZED_RECEIVED.body` | Open your private page to see the fixed price and what happens next. We place your photo in the design and send you a preview. Nothing is made before you approve it. | Xin mở trang riêng của quý khách để xem giá cố định và các bước tiếp theo. Chúng tôi đặt ảnh của quý khách vào mẫu và gửi quý khách bản xem trước. Không sản phẩm nào được làm trước khi quý khách duyệt. |  |
| `PERSONALIZED_EMAIL_TEXT.PERSONALIZED_RECEIVED.button` | Open your request | Mở yêu cầu của quý khách |  |
| `PERSONALIZED_EMAIL_TEXT.PERSONALIZED_UNPAID_REMINDER.subject` | Your Thi Bút order is waiting | Đơn Thi Bút của quý khách đang chờ |  |
| `PERSONALIZED_EMAIL_TEXT.PERSONALIZED_UNPAID_REMINDER.heading` | Your order is still waiting | Đơn của quý khách vẫn đang chờ |  |
| `PERSONALIZED_EMAIL_TEXT.PERSONALIZED_UNPAID_REMINDER.body` | Your order has not been confirmed yet. If we do not hear from you, it will close on its own. This email carries a new private link; the earlier one no longer works. | Đơn của quý khách chưa được xác nhận. Nếu chúng tôi không nhận được phản hồi của quý khách, đơn sẽ tự đóng. Email này có một đường dẫn riêng mới; đường dẫn trước không còn dùng được. |  |
| `PERSONALIZED_EMAIL_TEXT.PERSONALIZED_UNPAID_REMINDER.button` | Open your order | Mở đơn của quý khách |  |
| `PERSONALIZED_EMAIL_TEXT.PHOTO_SWAP_RECEIVED.subject` | We received your new photo | Chúng tôi đã nhận ảnh mới của quý khách |  |
| `PERSONALIZED_EMAIL_TEXT.PHOTO_SWAP_RECEIVED.heading` | New photo received | Đã nhận ảnh mới |  |
| `PERSONALIZED_EMAIL_TEXT.PHOTO_SWAP_RECEIVED.body` | We are making a new preview with the photo you sent and will write when it is ready. | Chúng tôi đang làm bản xem trước mới với tấm ảnh quý khách đã gửi và sẽ viết thư khi bản xem trước sẵn sàng. |  |
| `PERSONALIZED_EMAIL_TEXT.PHOTO_SWAP_RECEIVED.button` | Open your request | Mở yêu cầu của quý khách |  |
| `PERSONALIZED_PREVIEW_HEADING` | Your Design | Bản thiết kế của quý khách |  |
| `PERSONALIZED_PRICE_HEADING` | Fixed Price | Giá cố định |  |
| `PERSONALIZED_PROBLEM_TEXT.swap-limit` | For more changes, please contact us. | Để thay đổi thêm, xin quý khách liên hệ với chúng tôi. |  |
| `PERSONALIZED_PROBLEM_TEXT.photo-needed` | Please add the photo you would like us to use instead. | Xin quý khách thêm tấm ảnh muốn chúng tôi dùng thay thế. |  |
| `PERSONALIZED_PROBLEM_TEXT.photo-expired` | Your photo could not be used. Please reload this page and add it again. | Không dùng được ảnh của quý khách. Xin tải lại trang này và thêm ảnh lần nữa. |  |
| `PERSONALIZED_RECEIVED_EMAILED` | We have sent a private link to your email address. It opens your price, your preview and the status of your order, so please do not share or forward it. | Chúng tôi đã gửi một đường dẫn riêng đến địa chỉ email của quý khách. Đường dẫn này mở giá, bản xem trước và tình trạng đơn của quý khách, vì vậy xin đừng chia sẻ hay chuyển tiếp. |  |
| `PERSONALIZED_RECEIVED_NO_RECEIPT` | Your photo is with us. We will write to the email address you gave. | Chúng tôi đã nhận ảnh của quý khách. Chúng tôi sẽ viết thư đến địa chỉ email quý khách đã cung cấp. |  |
| `PERSONALIZED_RECEIVED_SAVE_LINK` | Save this link now: it is shown here only for the next 15 minutes. It opens your price, your preview and the status of your order, so please do not share or forward it. | Xin lưu đường dẫn này ngay: nó chỉ hiện ở đây trong 15 phút tới. Đường dẫn này mở giá, bản xem trước và tình trạng đơn của quý khách, vì vậy xin đừng chia sẻ hay chuyển tiếp. | Changed after the review: founder to confirm |
| `PERSONALIZE_CHECK_FIELDS` | Please check the marked fields. | Xin quý khách kiểm tra các ô được đánh dấu. |  |
| `PERSONALIZE_CONSENT_RIGHTS_NEEDED` | Please confirm you have the right to use what you send. | Xin quý khách xác nhận mình có quyền sử dụng những gì đã gửi. |  |
| `PERSONALIZE_NOT_AVAILABLE` | This design is not available to personalize right now. | Mẫu này hiện chưa thể cá nhân hóa. |  |
| `PERSONALIZE_NOT_SAVED` | We could not save your request just now. Please try again. | Hiện chúng tôi chưa lưu được yêu cầu của quý khách. Xin thử lại. |  |
| `PERSONALIZE_PHOTOS_TOO_LARGE` | Your photos are larger than 30 MB in total. Remove one and try again. | Tổng dung lượng ảnh của quý khách lớn hơn 30 MB. Xin bỏ bớt một tấm rồi thử lại. |  |
| `PERSONALIZE_PHOTO_EXPIRED` | One of your photos has expired. Please add it again. | Một tấm ảnh của quý khách đã hết hạn. Xin thêm lại. |  |
| `PERSONALIZE_PHOTO_HELP` | Add one clear photo. You can add up to three so we can choose the one that works best. JPEG, PNG or WebP. Larger photos are made smaller in your browser before they are sent. | Xin thêm một tấm ảnh rõ nét. Quý khách có thể thêm tối đa ba tấm để chúng tôi chọn tấm phù hợp nhất. Định dạng JPEG, PNG hoặc WebP. Ảnh lớn sẽ được thu nhỏ ngay trong trình duyệt của quý khách trước khi gửi. |  |
| `PERSONALIZE_PHOTO_REQUIRED` | Add at least one photo. | Xin thêm ít nhất một tấm ảnh. |  |
| `PERSONALIZE_PHOTO_REUSED` | One of your photos was already sent with another request. Please add it again. | Một tấm ảnh của quý khách đã được gửi kèm một yêu cầu khác. Xin thêm lại. |  |
| `PERSONALIZE_PHOTO_TWICE` | The same photo was added twice. | Cùng một tấm ảnh đã được thêm hai lần. |  |
| `PERSONALIZE_SIZE_GONE` | That size is no longer available. Choose another. | Kích thước đó không còn nữa. Xin chọn kích thước khác. |  |
| `PERSONALIZE_TERMS_NEEDED` | Please agree to the price. | Xin quý khách đồng ý với giá. |  |
| `PERSONALIZE_UPLOAD_OFF` | Photo upload is not available right now | Hiện chưa thể tải ảnh lên |  |
| `PHOTO_SWAP_BUTTON` | Use a Different Photo | Dùng ảnh khác |  |
| `PHOTO_SWAP_HELP` | Add the photo you would like us to use instead, then send it. We make a new preview and write to you. | Xin thêm tấm ảnh quý khách muốn chúng tôi dùng thay thế, rồi gửi đi. Chúng tôi làm bản xem trước mới và viết thư cho quý khách. |  |
| `PHOTO_SWAP_PHOTO_LABEL` | The photo to use instead | Ảnh dùng thay thế |  |
| `PHOTO_SWAP_SEND_BUTTON` | Send This Photo | Gửi ảnh này |  |
| `photoSwapsLeftSentence(0)` | For more changes, please contact us. | Để thay đổi thêm, xin quý khách liên hệ với chúng tôi. |  |
| `formTermsEnding(false)` | . | . |  |

## Already on the shopping pages (phase L2), reused here unchanged

These read "bạn" where the shopping pages do; they are not shown on the request path itself.

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `BUY_NOW_REFUSED_FOR_TEMPLATE` | This design is made with your photo. Choose Personalize With Your Photo on its page. | Mẫu này được làm với ảnh của quý khách. Xin chọn Cá nhân hóa với ảnh của quý khách trên trang của mẫu. |  |
| `CUSTOM_DESIGN_BUTTON` | Custom Design | Thiết kế riêng |  |
| `DESIGN_BEING_UPDATED` | This design is being updated; please check back or request a Custom Design. | Mẫu này đang được cập nhật; xin quý khách quay lại sau hoặc yêu cầu Thiết kế riêng. |  |
| `HOW_IT_WORKS_QUOTE_STEP.title` | Quote | Báo giá |  |
| `HOW_IT_WORKS_QUOTE_STEP.description` | We send a quote. Design starts once you accept it. If a deposit applies, your quote says so before you pay anything. | Chúng tôi gửi báo giá. Việc thiết kế bắt đầu khi bạn chấp nhận báo giá. Nếu cần đặt cọc, báo giá sẽ ghi rõ trước khi bạn trả bất kỳ khoản nào. |  |
| `HOW_IT_WORKS_REVIEW_STEP` | You receive a digital proof to approve. You can ask for changes; if a change carries a charge, you are told the amount before we redo the design. Nothing is produced until you approve. | Bạn nhận bản thiết kế để duyệt. Bạn có thể yêu cầu chỉnh sửa; nếu việc chỉnh sửa có tính phí, bạn sẽ được báo số tiền trước khi chúng tôi làm lại thiết kế. Chúng tôi không sản xuất gì cho đến khi bạn duyệt. |  |
| `PERSONALIZE_BUTTON` | Personalize With Your Photo | Cá nhân hóa với ảnh của quý khách |  |
| `PERSONALIZE_BUTTONS_NOTE` | Personalize keeps this design exactly as shown and adds your photo, at a fixed price. Custom Design changes the wording, layout or size, and is quoted. | Cá nhân hóa giữ nguyên mẫu này đúng như hình và thêm ảnh của quý khách, với giá cố định. Thiết kế riêng thay đổi lời chữ, bố cục hoặc kích thước, và được báo giá riêng. |  |
| `PERSONALIZE_PRICE_NOTE` | Shipping and tax are added when you order. | Phí vận chuyển và thuế được cộng thêm khi quý khách đặt hàng. |  |

## The request page (`requestPage`)

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `requestPage.metaTitle` | Start a Custom Order | Bắt đầu đặt thiết kế riêng |  |
| `requestPage.metaDescription` | Tell us the size, the occasion, your wording and your photos. We reply with a quote, and nothing is made until you approve the design. | Xin cho chúng tôi biết kích thước, dịp tặng, lời chữ và ảnh của quý khách. Chúng tôi phản hồi kèm báo giá, và không sản xuất gì cho đến khi quý khách duyệt bản thiết kế. |  |
| `requestPage.badge` | Made to Order | Làm theo đơn |  |
| `requestPage.title` | Start a Custom Order | Bắt đầu đặt thiết kế riêng |  |
| `requestPage.lead` | Tell us what you have in mind. We reply with a quote, and nothing is made until you approve the design. | Xin cho chúng tôi biết ý tưởng của quý khách. Chúng tôi phản hồi kèm báo giá, và không sản xuất gì cho đến khi quý khách duyệt bản thiết kế. |  |
| `requestPage.howLink` | How a custom order works | Một đơn thiết kế riêng diễn ra thế nào |  |

## The request form (`requestForm`)

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `requestForm.honeypot` | Website | Trang web |  |
| `requestForm.pieceHeading` | The piece | Sản phẩm |  |
| `requestForm.division` | What is it for? | Sản phẩm dùng cho việc gì? |  |
| `requestForm.occasion` | Occasion | Dịp |  |
| `requestForm.occasionOther` | Something else | Dịp khác |  |
| `requestForm.size` | Size | Kích thước |  |
| `requestForm.sizeOrientationNote` | Sizes are width × height; a piece can be made portrait or landscape. | Kích thước ghi theo chiều rộng × chiều cao; sản phẩm có thể làm theo chiều dọc hoặc chiều ngang. |  |
| `requestForm.sizeOther` | Other size | Kích thước khác |  |
| `requestForm.width` | Width | Chiều rộng |  |
| `requestForm.height` | Height | Chiều cao |  |
| `requestForm.unit` | Unit | Đơn vị |  |
| `requestForm.inches` | inches | inch |  |
| `requestForm.millimetres` | millimetres | milimét |  |
| `requestForm.sizeLimits` | We make {limits}. Custom sizes cost more and take longer. | Chúng tôi làm được từ {limits}. Kích thước riêng có giá cao hơn và cần nhiều thời gian hơn. |  |
| `requestForm.limitsTo` | to | đến |  |
| `requestForm.sides` | Sides | Số mặt có hình | Changed after the review: founder to confirm |
| `requestForm.sidesSingle` | Single-sided: one design on the front | Một mặt: một thiết kế ở mặt trước |  |
| `requestForm.sidesDouble` | Double-sided: a design on the front and on the back | Hai mặt: một thiết kế ở mặt trước và một thiết kế ở mặt sau |  |
| `requestForm.wordsHeading` | Words | Lời chữ |  |
| `requestForm.names` | Names (optional) | Tên (không bắt buộc) |  |
| `requestForm.date` | Date to show (optional) | Ngày tháng muốn ghi (không bắt buộc) |  |
| `requestForm.verseLegend` | Verse or message | Câu thơ hoặc lời nhắn |  |
| `requestForm.verseNone` | No text | Không có chữ |  |
| `requestForm.verseLibrary` | Choose from our verse library | Chọn trong Vườn thơ của chúng tôi |  |
| `requestForm.verseTyped` | Write my own | Tự viết lời của tôi |  |
| `requestForm.verse` | Verse | Câu thơ |  |
| `requestForm.wording` | Your wording | Lời chữ của quý khách |  |
| `requestForm.wordingHint` | Line breaks are kept as you type them. Up to {max} characters. | Chỗ xuống dòng được giữ đúng như quý khách gõ. Tối đa {max} ký tự. |  |
| `requestForm.language` | Language on the piece | Ngôn ngữ trên sản phẩm |  |
| `requestForm.languageEn` | English | Tiếng Anh |  |
| `requestForm.languageVi` | Vietnamese | Tiếng Việt |  |
| `requestForm.languageBoth` | Both | Cả hai |  |
| `requestForm.photosHeading` | Photos and references | Ảnh và hình tham khảo |  |
| `requestForm.uploadsUnavailable` | Photo upload is not available right now. You can still send your request, and we will ask for your photos by email. | Hiện chưa thể tải ảnh lên. Quý khách vẫn có thể gửi yêu cầu, và chúng tôi sẽ xin ảnh của quý khách qua email. |  |
| `requestForm.photos` | Photos to appear in the piece (up to {max}) | Ảnh sẽ xuất hiện trên sản phẩm (tối đa {max} tấm) |  |
| `requestForm.photosHint` | JPEG, PNG or WebP, up to {size} each. Larger photos are made smaller in your browser before they are sent. | Định dạng JPEG, PNG hoặc WebP, mỗi tấm tối đa {size}. Ảnh lớn sẽ được thu nhỏ ngay trong trình duyệt của quý khách trước khi gửi. |  |
| `requestForm.photoLabel` | Photo {n} | Ảnh {n} |  |
| `requestForm.referenceLabel` | Reference image {n} | Hình tham khảo {n} |  |
| `requestForm.added` | {label}: added | {label}: đã thêm |  |
| `requestForm.addedReference` | {label}: added (inspiration only) | {label}: đã thêm (chỉ để lấy ý tưởng) |  |
| `requestForm.remove` | Remove | Gỡ bỏ |  |
| `requestForm.referencesLegend` | References (up to {max} in total) | Tham khảo (tổng cộng tối đa {max}) |  |
| `requestForm.referencesHint` | Show us what you like: one of our designs, or an image of your own. | Xin cho chúng tôi xem quý khách thích gì: một mẫu của chúng tôi, hoặc một hình của riêng quý khách. |  |
| `requestForm.referenceUpload` | Upload a reference image | Tải lên một hình tham khảo |  |
| `requestForm.referenceNote` | We create an original design inspired by your reference. It will not be an exact copy. | Chúng tôi tạo một thiết kế nguyên bản lấy cảm hứng từ hình tham khảo của quý khách. Đó sẽ không phải là bản sao y nguyên. |  |
| `requestForm.uploading` | Uploading… | Đang tải lên… |  |
| `requestForm.notes` | Anything else we should know (optional) | Điều gì khác chúng tôi nên biết (không bắt buộc) |  |
| `requestForm.notesHint` | What you want, and what to change in a reference. | Quý khách muốn gì, và cần thay đổi gì so với hình tham khảo. |  |
| `requestForm.aboutHeading` | About you | Thông tin của quý khách |  |
| `requestForm.customerName` | Your name | Tên của quý khách |  |
| `requestForm.email` | Email address | Địa chỉ email |  |
| `requestForm.phone` | Phone (optional) | Điện thoại (không bắt buộc) |  |
| `requestForm.beforeHeading` | Before you send | Trước khi gửi |  |
| `requestForm.depositHeading` | How the deposit works | Quy định về tiền đặt cọc |  |
| `requestForm.consentRights` | I have the right to use the photos, logos, words and reference images I send. Thi Bút may decline a request. | Tôi có quyền sử dụng các ảnh, logo, lời chữ và hình tham khảo mà tôi gửi. Thi Bút có thể từ chối một yêu cầu. |  |
| `requestForm.consentPhoto` | Thi Bút may use my photos to design and make this order only. They are not used for marketing. | Thi Bút chỉ được dùng ảnh của tôi để thiết kế và làm đơn hàng này. Ảnh không được dùng cho việc quảng bá. |  |
| `requestForm.termsSentence` | I agree to the {terms}{ending} | Tôi đồng ý với {terms}{ending} |  |
| `requestForm.termsLink` | terms (opens in a new tab) | các điều khoản (mở trong thẻ mới) |  |
| `requestForm.termsLanguageNote` (under the terms tick box of both Vietnamese forms; an English form does not show it) | The terms are in English only, and the English text is the one that applies. | Các điều khoản hiện chỉ có bằng tiếng Anh, và bản tiếng Anh là bản được áp dụng. | New after the review: founder to confirm |
| `requestForm.submit` | Send my request | Gửi yêu cầu của tôi |  |
| `requestForm.tooManyPhotos` | You can send at most {max} photos. | Quý khách có thể gửi tối đa {max} tấm ảnh. |  |
| `requestForm.tooManyReferences` | You can attach at most {max} references. | Quý khách có thể đính kèm tối đa {max} hình tham khảo. |  |

## What the forms answer when something is wrong (`formErrors`)

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `formErrors.fieldInvalid` | Please check this field. | Xin quý khách kiểm tra lại ô này. |  |
| `formErrors.checkFields` | Please check the marked fields. | Xin quý khách kiểm tra các ô được đánh dấu. |  |
| `formErrors.reloadAndSend` (the form's wording is not the one the site shows now; on a `/vi` address both sentences are shown, English first) | This page has changed since you opened it. Please reload the page and send again. | Trang này đã thay đổi từ lúc quý khách mở. Xin quý khách tải lại trang và gửi lại. | New after the review: founder to confirm |
| `formErrors.notSaved` | We could not save your request just now. Please try again. | Hiện chúng tôi chưa lưu được yêu cầu của quý khách. Xin thử lại. |  |
| `formErrors.division` | Choose what the piece is for. | Xin chọn sản phẩm dùng cho việc gì. |  |
| `formErrors.occasion` | Choose an occasion. | Xin chọn một dịp. |  |
| `formErrors.occasionsChanged` | The list of occasions changed while this form was open. Reload the page and choose the occasion again. | Danh sách các dịp đã thay đổi trong lúc biểu mẫu này đang mở. Xin tải lại trang và chọn lại dịp. |  |
| `formErrors.size` | Choose a size. | Xin chọn một kích thước. |  |
| `formErrors.sizeUnavailable` | That size is not available. Choose another. | Kích thước đó hiện không có. Xin chọn kích thước khác. |  |
| `formErrors.unit` | Choose inches or millimetres. | Xin chọn inch hoặc milimét. |  |
| `formErrors.sizeNotANumber` | Type the width and the height as numbers, for example 5 and 7. | Xin gõ chiều rộng và chiều cao bằng số, ví dụ 5 và 7. |  |
| `formErrors.sizeTooSmall` | That size is smaller than we can make. | Kích thước đó nhỏ hơn mức chúng tôi làm được. |  |
| `formErrors.sizeTooLarge` | That size is larger than we can make. | Kích thước đó lớn hơn mức chúng tôi làm được. |  |
| `formErrors.sizeProblemWithLimits` | {problem} We make {limits}. | {problem} Chúng tôi làm được từ {limits}. |  |
| `formErrors.sides` | Choose single-sided or double-sided. | Xin chọn một mặt hoặc hai mặt. |  |
| `formErrors.namesTooLong` | Names is too long. | Phần tên quá dài. |  |
| `formErrors.namesAtMost` | Names can be at most {max} characters. | Phần tên có thể dài tối đa {max} ký tự. |  |
| `formErrors.dateTooLong` | The date is too long. | Phần ngày tháng quá dài. |  |
| `formErrors.dateAtMost` | The date can be at most {max} characters. | Phần ngày tháng có thể dài tối đa {max} ký tự. |  |
| `formErrors.verseChoice` | Choose a verse option. | Xin chọn một cách ghi câu thơ. |  |
| `formErrors.verseFromList` | Choose a verse from the list. | Xin chọn một câu thơ trong danh sách. |  |
| `formErrors.wordingMissing` | Type your wording, or choose no text. | Xin gõ lời chữ của quý khách, hoặc chọn không có chữ. |  |
| `formErrors.wordingTooLong` | Your wording is too long. | Lời chữ của quý khách quá dài. |  |
| `formErrors.wordingAtMost` | Your wording can be at most {max} characters. | Lời chữ của quý khách có thể dài tối đa {max} ký tự. |  |
| `formErrors.language` | Choose a language. | Xin chọn một ngôn ngữ. |  |
| `formErrors.notesTooLong` | Your notes are too long. | Ghi chú của quý khách quá dài. |  |
| `formErrors.notesAtMost` | Notes can be at most {max} characters. | Ghi chú có thể dài tối đa {max} ký tự. |  |
| `formErrors.noteTooLong` | Your note is too long. | Ghi chú của quý khách quá dài. |  |
| `formErrors.noteAtMost` | A note can be at most {max} characters. | Ghi chú có thể dài tối đa {max} ký tự. |  |
| `formErrors.nameTooLong` | Your name is too long. | Tên của quý khách quá dài. |  |
| `formErrors.nameMissing` | Tell us your name. | Xin cho chúng tôi biết tên của quý khách. |  |
| `formErrors.nameAtMost` | Your name can be at most {max} characters. | Tên của quý khách có thể dài tối đa {max} ký tự. |  |
| `formErrors.emailTooLong` | That email address is too long. | Địa chỉ email đó quá dài. |  |
| `formErrors.emailInvalid` | Enter a valid email address. | Xin nhập một địa chỉ email hợp lệ. |  |
| `formErrors.phoneTooLong` | That phone number is too long. | Số điện thoại đó quá dài. |  |
| `formErrors.phoneInvalid` | Enter a phone number, or leave it empty. | Xin nhập một số điện thoại, hoặc để trống. |  |
| `formErrors.photosAtMost` | You can send at most {max} photos. | Quý khách có thể gửi tối đa {max} tấm ảnh. |  |
| `formErrors.referenceImagesAtMost` | You can send at most {max} reference images. | Quý khách có thể gửi tối đa {max} hình tham khảo. |  |
| `formErrors.referenceDesignInvalid` | One reference design is not valid. | Có một mẫu tham khảo không hợp lệ. |  |
| `formErrors.referenceDesignsAtMost` | You can choose at most {max} reference designs. | Quý khách có thể chọn tối đa {max} mẫu tham khảo. |  |
| `formErrors.referenceDesignTwice` | The same reference design was chosen twice. | Cùng một mẫu tham khảo đã được chọn hai lần. |  |
| `formErrors.referenceDesignGone` | One of the reference designs is no longer available. | Một trong các mẫu tham khảo không còn nữa. |  |
| `formErrors.referencesOff` | References are not accepted at the moment. | Hiện chúng tôi chưa nhận hình tham khảo. |  |
| `formErrors.referencesAtMost` | You can attach at most {max} references. | Quý khách có thể đính kèm tối đa {max} hình tham khảo. |  |
| `formErrors.photoTwice` | The same photo was added twice. | Cùng một tấm ảnh đã được thêm hai lần. |  |
| `formErrors.referenceImageTwice` | The same reference image was added twice. | Cùng một hình tham khảo đã được thêm hai lần. |  |
| `formErrors.uploadOff` | Photo upload is not available right now | Hiện chưa thể tải ảnh lên |  |
| `formErrors.imageExpired` | One of your images has expired. Please add it again. | Một hình của quý khách đã hết hạn. Xin thêm lại. |  |
| `formErrors.imageTwice` | The same image was added twice. | Cùng một hình đã được thêm hai lần. |  |
| `formErrors.imagesTooLarge` | Your images are larger than 30 MB in total. Remove one and try again. | Tổng dung lượng các hình của quý khách lớn hơn 30 MB. Xin bỏ bớt một hình rồi thử lại. |  |
| `formErrors.imageReused` | One of your images was already sent with another request. Please add it again. | Một hình của quý khách đã được gửi kèm một yêu cầu khác. Xin thêm lại. |  |
| `formErrors.consentRights` | Please confirm you have the right to use what you send. | Xin quý khách xác nhận mình có quyền sử dụng những gì đã gửi. |  |
| `formErrors.consentPhoto` | Please agree to how your photos are used. | Xin quý khách đồng ý với cách ảnh của mình được sử dụng. |  |
| `formErrors.consentTerms` | Please agree to the terms and the deposit rule. | Xin quý khách đồng ý với các điều khoản và quy định đặt cọc. |  |
| `formErrors.designUnavailable` | This design is not available. | Mẫu này hiện không có. |  |

## Sending a photo (`uploads`)

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `uploads.sending` | Sending your photo… | Đang gửi ảnh của quý khách… |  |
| `uploads.tooLargeToShrink` | That image is larger than {size} and could not be made smaller here. Save a smaller copy and try again. | Hình đó lớn hơn {size} và không thể thu nhỏ tại đây. Xin lưu một bản nhỏ hơn rồi thử lại. |  |
| `uploads.failed` | That image could not be uploaded. Please try again. | Chưa tải được hình đó lên. Xin thử lại. |  |
| `uploads.connection` | That image could not be uploaded. Check your connection and try again. | Chưa tải được hình đó lên. Xin kiểm tra kết nối mạng rồi thử lại. |  |
| `uploads.codes.invalid` | That upload is not valid. | Lượt tải lên đó không hợp lệ. |  |
| `uploads.codes.unavailable` | Photo upload is not available right now | Hiện chưa thể tải ảnh lên |  |
| `uploads.codes.session` | This page has been open too long. Reload it and add your images again. | Trang này đã mở quá lâu. Xin tải lại trang và thêm lại các hình của quý khách. |  |
| `uploads.codes.empty` | That file is empty. | Tệp đó trống. |  |
| `uploads.codes.too-large` | Each image must be {size} or smaller. | Mỗi hình phải có dung lượng {size} trở xuống. |  |
| `uploads.codes.heic` | HEIC and AVIF photos are not accepted yet. Send a JPEG instead: on an iPhone, share the photo by email or set Camera, Formats to Most Compatible. | Hiện chúng tôi chưa nhận ảnh HEIC và AVIF. Xin gửi ảnh JPEG: trên iPhone, hãy chia sẻ ảnh qua email hoặc vào Camera, Định dạng và chọn Tương thích nhất. |  |
| `uploads.codes.format` | Only JPEG, PNG and WebP images are accepted. | Chúng tôi chỉ nhận hình JPEG, PNG và WebP. |  |
| `uploads.codes.refused` | We cannot take more images right now. Please try again later, or email your photos to us. | Hiện chúng tôi chưa thể nhận thêm hình. Xin thử lại sau, hoặc gửi ảnh cho chúng tôi qua email. |  |
| `uploads.codes.unreadable` | That image could not be read. Try saving it again as a JPEG. | Không đọc được hình đó. Xin thử lưu lại dưới dạng JPEG. |  |
| `uploads.codes.not-allowed` | That upload is not allowed. | Lượt tải lên đó không được phép. |  |
| `uploads.codes.choose` | Choose an image to upload. | Xin chọn một hình để tải lên. |  |
| `uploads.codes.too-many` | Too many uploads. Please try again in a few minutes. | Có quá nhiều lượt tải lên. Xin thử lại sau vài phút. |  |
| `uploads.codes.failed` | That image could not be uploaded. Please try again. | Chưa tải được hình đó lên. Xin thử lại. |  |

## The Personalize page (`personalizePage`)

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `personalizePage.metaTitle` | Personalize {title} | Cá nhân hóa {title} |  |
| `personalizePage.badge` | With Your Photo | Với ảnh của quý khách |  |
| `personalizePage.title` | Personalize {title} | Cá nhân hóa {title} |  |

## The Personalize form (`personalizeForm`)

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `personalizeForm.sizeHeading` | Size | Kích thước |  |
| `personalizeForm.chooseSize` | Choose a size | Chọn một kích thước |  |
| `personalizeForm.startCustom` | Start a custom design | Bắt đầu thiết kế riêng |  |
| `personalizeForm.photoHeading` | Your photo | Ảnh của quý khách |  |
| `personalizeForm.photoLabel` | Your photo (1 needed, up to {max}) | Ảnh của quý khách (cần 1 tấm, tối đa {max} tấm) |  |
| `personalizeForm.photoNote` | A note about your photo (optional) | Ghi chú về ảnh của quý khách (không bắt buộc) |  |
| `personalizeForm.termsSentence` | {price} I agree to the {terms}. | {price} Tôi đồng ý với {terms}. |  |
| `personalizeForm.sending` | Sending… | Đang gửi… |  |
| `personalizeForm.submit` | Send My Photo | Gửi ảnh của tôi |  |
| `personalizeForm.uploadsUnavailable` | Photo upload is not available right now. | Hiện chưa thể tải ảnh lên. |  |

## The "received" pages (`received`)

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `received.requestMetaTitle` | Request received | Đã nhận yêu cầu |  |
| `received.photoMetaTitle` | Photo received | Đã nhận ảnh |  |
| `received.badge` | Thank You | Cảm ơn quý khách |  |
| `received.requestTitle` | Request Received | Đã nhận yêu cầu |  |
| `received.photoTitle` | Photo Received | Đã nhận ảnh |  |
| `received.requestLead` | We read every request ourselves and reply with a quote. No design work starts, and nothing is charged, before you agree to the quote. | Chúng tôi tự đọc từng yêu cầu và phản hồi kèm báo giá. Không có việc thiết kế nào bắt đầu, và không có khoản nào bị tính, trước khi quý khách đồng ý với báo giá. |  |
| `received.referenceNumber` | Your reference number | Số tham chiếu của quý khách |  |
| `received.emailed` | We have sent a private link to your email address. It opens your quote, your design and the status of your order, so please do not share or forward it. | Chúng tôi đã gửi một đường dẫn riêng đến địa chỉ email của quý khách. Đường dẫn này mở báo giá, bản thiết kế và tình trạng đơn của quý khách, vì vậy xin đừng chia sẻ hay chuyển tiếp. |  |
| `received.privateLink` | Your private link | Đường dẫn riêng của quý khách |  |
| `received.saveLink` | Save this link now: it is shown here only for the next 15 minutes. It opens your quote, your design and the status of your order, so please do not share or forward it. | Xin lưu đường dẫn này ngay: nó chỉ hiện ở đây trong 15 phút tới. Đường dẫn này mở báo giá, bản thiết kế và tình trạng đơn của quý khách, vì vậy xin đừng chia sẻ hay chuyển tiếp. | Changed after the review: founder to confirm |
| `received.willWrite` | We will write to the email address you gave when your quote is ready. | Chúng tôi sẽ viết thư đến địa chỉ email quý khách đã cung cấp khi báo giá sẵn sàng. |  |
| `received.noReceipt` | Your request is with us. We will write to the email address you gave when your quote is ready. | Chúng tôi đã nhận yêu cầu của quý khách. Chúng tôi sẽ viết thư đến địa chỉ email quý khách đã cung cấp khi báo giá sẵn sàng. |  |
| `received.back` | Back to Thi Bút | Về trang Thi Bút |  |

## The private order page (`privatePage`)

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `privatePage.metaTitle` | Your request | Yêu cầu của quý khách |  |
| `privatePage.title` | Your Request | Yêu cầu của quý khách |  |
| `privatePage.summary` | Summary | Tóm tắt |  |
| `privatePage.designStatus` | Design status | Tình trạng thiết kế |  |
| `privatePage.notStarted` | Not started | Chưa bắt đầu |  |
| `privatePage.orderStatus` | Order status | Tình trạng đơn hàng |  |
| `privatePage.notOrdered` | Not ordered yet | Chưa đặt hàng |  |
| `privatePage.size` | Size | Kích thước |  |
| `privatePage.sides` | Sides | Số mặt có hình | Changed after the review: founder to confirm |
| `privatePage.revisedQuote` | Revised quote | Báo giá điều chỉnh |  |
| `privatePage.yourQuote` | Your quote | Báo giá của quý khách |  |
| `privatePage.total` | Total | Tổng cộng |  |
| `privatePage.shippingTax` | Shipping and tax are added when you order. | Phí vận chuyển và thuế được cộng thêm khi quý khách đặt hàng. |  |
| `privatePage.deposit` | Deposit: {amount} | Tiền đặt cọc: {amount} |  |
| `privatePage.balance` | Balance before shipping and tax: {amount} | Số tiền còn lại, chưa gồm phí vận chuyển và thuế: {amount} |  |
| `privatePage.acceptRevised` | Accept revised quote | Chấp nhận báo giá điều chỉnh |  |
| `privatePage.accept` | Accept quote | Chấp nhận báo giá |  |
| `privatePage.yourDesign` | Your design | Bản thiết kế của quý khách |  |
| `privatePage.conceptNote` | This is your design. Your piece is made with the same photo, wording and layout. This is a picture of the design, not a photograph of the finished piece: colours can look different, and pale or clear areas can be see-through. | Đây là bản thiết kế của quý khách. Sản phẩm của quý khách được làm với cùng ảnh, lời chữ và bố cục. Đây là hình của bản thiết kế, không phải ảnh chụp sản phẩm đã hoàn thiện: màu sắc có thể trông khác, và những vùng nhạt màu hoặc trong suốt có thể nhìn xuyên qua được. | Changed 7 Dec 2026 (sample wording): founder to confirm |
| `privatePage.sideFront` | front | mặt trước |  |
| `privatePage.sideBack` | back | mặt sau |  |
| `privatePage.proofAlt` | Your design, {side}, version {version} | Bản thiết kế của quý khách, {side}, phiên bản {version} | Changed 7 Dec 2026 (sample wording): founder to confirm |
| `privatePage.proofCaption` | Your design: {side}, version {version} | Bản thiết kế của quý khách: {side}, phiên bản {version} | Changed 7 Dec 2026 (sample wording): founder to confirm |
| `privatePage.approveNote` | Approving means the names, dates and wording are right. We make the piece from the approved design. | Duyệt nghĩa là tên, ngày tháng và lời chữ đã đúng. Chúng tôi làm sản phẩm theo bản thiết kế đã được duyệt. |  |
| `privatePage.approve` | Approve design | Duyệt bản thiết kế |  |
| `privatePage.requestChange` | Request a change | Yêu cầu chỉnh sửa |  |
| `privatePage.earlier` | Earlier versions of your design | Các phiên bản trước của bản thiết kế | Changed 7 Dec 2026 (sample wording): founder to confirm |
| `privatePage.earlierAlt` | Earlier version of your design, {side}, version {version} | Phiên bản trước của bản thiết kế, {side}, phiên bản {version} | Changed 7 Dec 2026 (sample wording): founder to confirm |
| `privatePage.earlierCaption` | Version {version}, {side} | Phiên bản {version}, {side} |  |
| `privatePage.privateNote` | This page is private to you. Please do not share or forward its address. | Trang này là của riêng quý khách. Xin đừng chia sẻ hay chuyển tiếp địa chỉ của trang. |  |

## Emails to the customer (custom requests) (`requestEmails`)

| Key | English | Vietnamese | Correction |
|---|---|---|---|
| `requestEmails.greeting` | Hello, | Kính chào quý khách, |  |
| `requestEmails.greetingNamed` | Hello {name}, | Kính chào {name}, |  |
| `requestEmails.reference` | Reference: {number} | Số tham chiếu: {number} |  |
| `requestEmails.REQUEST_RECEIVED.subject` | We received your Thi Bút custom request | Thi Bút đã nhận yêu cầu thiết kế riêng của quý khách |  |
| `requestEmails.REQUEST_RECEIVED.heading` | Your request is with us | Chúng tôi đã nhận yêu cầu của quý khách |  |
| `requestEmails.REQUEST_RECEIVED.body` | We read every request ourselves and reply with a quote. No design work starts, and nothing is charged, before you agree to the quote. | Chúng tôi tự đọc từng yêu cầu và phản hồi kèm báo giá. Không có việc thiết kế nào bắt đầu, và không có khoản nào bị tính, trước khi quý khách đồng ý với báo giá. |  |
| `requestEmails.REQUEST_RECEIVED.button` | Open your request | Mở yêu cầu của quý khách |  |
| `requestEmails.QUOTE_READY.subject` | Your Thi Bút quote is ready | Báo giá Thi Bút của quý khách đã sẵn sàng |  |
| `requestEmails.QUOTE_READY.heading` | Your quote is ready | Báo giá của quý khách đã sẵn sàng |  |
| `requestEmails.QUOTE_READY.body` | Open your private page to see the price and what happens next. | Xin mở trang riêng của quý khách để xem giá và các bước tiếp theo. |  |
| `requestEmails.QUOTE_READY.button` | See your quote | Xem báo giá |  |
| `requestEmails.DESIGN_READY.subject` | Your Thi Bút design is ready to review | Bản thiết kế Thi Bút của quý khách đã sẵn sàng để xem |  |
| `requestEmails.DESIGN_READY.heading` | Your design is ready | Bản thiết kế của quý khách đã sẵn sàng |  |
| `requestEmails.DESIGN_READY.body` | Open your private page to see the design. It shows the design we will make for you. You can approve it or ask for a change. | Xin mở trang riêng của quý khách để xem bản thiết kế. Đây là bản thiết kế chúng tôi sẽ làm cho quý khách. Quý khách có thể duyệt hoặc yêu cầu chỉnh sửa. | Changed 7 Dec 2026 (sample wording): founder to confirm |
| `requestEmails.DESIGN_READY.button` | See your design | Xem bản thiết kế |  |
| `requestEmails.CHANGE_RECEIVED.subject` | We received your change request | Chúng tôi đã nhận yêu cầu chỉnh sửa của quý khách |  |
| `requestEmails.CHANGE_RECEIVED.heading` | Change request received | Đã nhận yêu cầu chỉnh sửa |  |
| `requestEmails.CHANGE_RECEIVED.body` | We are working on your design again and will write when the new version is ready. | Chúng tôi đang làm lại bản thiết kế của quý khách và sẽ viết thư khi phiên bản mới sẵn sàng. |  |
| `requestEmails.CHANGE_RECEIVED.button` | Open your request | Mở yêu cầu của quý khách |  |
| `requestEmails.UNPAID_REMINDER.subject` | Your Thi Bút quote is waiting | Báo giá Thi Bút của quý khách đang chờ |  |
| `requestEmails.UNPAID_REMINDER.heading` | Your quote is still waiting | Báo giá của quý khách vẫn đang chờ |  |
| `requestEmails.UNPAID_REMINDER.body` | Your quote has not been answered yet. If we do not hear from you, the request will close on its own. This email carries a new private link; the earlier one no longer works. | Báo giá của quý khách chưa được trả lời. Nếu chúng tôi không nhận được phản hồi của quý khách, yêu cầu sẽ tự đóng. Email này có một đường dẫn riêng mới; đường dẫn trước không còn dùng được. |  |
| `requestEmails.UNPAID_REMINDER.button` | See your quote | Xem báo giá |  |
