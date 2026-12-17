# Custom Order Plan: Buy Now, Personalized and Custom

Revised 2026-11-26 from `CUSTOM_ORDER_DECISIONS_2026-11-26.md` (the founder's decisions; it wins where this plan and the 2026-11-24 proposal disagree). Status: PLAN, nothing built. Admin sign-in is done (`AUTH_MOVE_PLAN.md`, "As built"): admin lives at `/adm/admin`, links use `adminPath()`, every page and action calls `requireAdmin()`.

## What changed from the previous plan

| Topic | Before (2026-11-24) | Now |
| --- | --- | --- |
| Tiers | Custom and Premium Custom | Buy Now, **Personalized** (template plus the customer's photo, fixed price), **Custom** (quoted) |
| Payment order | Free request; pay after approving the design | Custom: quote, then **10% deposit**, then design. Personalized: photo, then 10% of the template price, then preview. Balance after approval |
| Changes | One round included | Each change request costs another 10% of the current quote, paid first. Personalized: one free photo swap, then 10% per swap |
| Deposit setting | Default off, built with checkout | Default **on**, settings page built in Phase 1a |
| Stripe | Phase 2 | Needed for the first slice that takes real requests (Phase 1b) |
| Size | Catalog sizes only | Catalog sizes plus **Other size** (3 x 3 in to 8 x 10 in, admin limits) |
| References | None | Up to 3: catalog designs or templates, or uploads used as inspiration only |
| Statuses | One list | Internal status, plus the two the customer sees: **Design status** and **Order status** (with Delivered) |
| Admin | "Requests" page | Sidebar item **Custom Orders**; Edit, **Design** (opens Admin Studio), **Prepare Films** (opens the keepsake editor) |
| Admin Studio | Not in scope | Image step, export, save a sample into a division (Phase 3) |

## 0. Before writing code

Read under `node_modules/next/dist/docs/01-app/`: `02-guides/forms.md`, `02-guides/server-actions.md`, `02-guides/data-security.md`, `01-getting-started/15-route-handlers.md`, `01-getting-started/07-mutating-data.md`, `02-guides/content-security-policy.md`, `01-getting-started/16-proxy.md`. This Next.js version differs from common knowledge (`AGENTS.md`).

## 1. What the code says today (questions A to D)

### A. Admin Studio and images

| Question | Answer | Where |
| --- | --- | --- |
| Can it place an image today? | Yes, one background image. The control sits at the bottom of step 2 (Brush), which is why it is easy to miss | `BackgroundLayerControls.tsx`, rendered from `StepBrushPanel.tsx:497` |
| Where does the image come from? | A file input that posts to `/api/uploads/background` (JPEG, PNG or WebP, stored privately), or an AI preset that calls `/api/backgrounds/generate` and needs an outside AI key | `src/app/api/uploads/background/route.ts`, `BackgroundUploadRouteService.ts` |
| What can be done with it? | Fill mode only (cover or contain). It cannot be moved, scaled or layered: the canvas marks it as the background and makes it unselectable | `MainStageCanvas.tsx` (role `background`), `studioStore.ts` (`backgroundAssetId`, `backgroundFillMode`) |
| Stage | An 800 x 800 square. It has no notion of the piece's real size or shape | `MainStageCanvas.tsx:24` |
| What does it export? | Nothing the admin can download. "Save" stores a composition in a `PersonalizationSession`. The 4500 x 5400 print master is made on the server for the old print-on-demand path | `useStudioActions.ts`, `src/lib/print-generator.tsx` |
| Saving a sample into a division | The action exists: `saveCatalogDesignFormAction` creates or updates a `Design` with `imageKind` (`CONCEPT_RENDER` or `PRODUCT_PHOTO`), a category inside a division, and `DesignProduct` links. But it takes image **paths** typed by hand (files under `public/keepsakes/`), not an upload | `src/app/actions/keepsake-admin.ts:174` |

To add (Phase 3): (1) an **Image** step of its own in the Studio, with up to three images that can be moved and scaled; (2) a stage that takes the piece's width and height; (3) **Export**: a PNG of the whole composition for the proof, plus a transparent PNG of the brush text and seal and a PNG of each image, at 300 DPI for the piece size; (4) **Save as sample**: upload the exported PNG to storage, then call the existing design action with the stored address, the chosen division and subcategory, and `imageKind = CONCEPT_RENDER` (the "Concept render" badge then shows as it does today). Item 4 needs catalog images to be allowed from storage, not only from `public/`: the developer checks `parseCatalogImagePaths` and the image settings in `next.config.ts`.

### B. Admin Studio to keepsake editor

| | Admin Studio | Keepsake editor |
| --- | --- | --- |
| Units | Fractions of an 800 px square | Millimetres on the real piece |
| Text | One text, one font, a stroke preset, a seal; drawn as SVG paths | Up to 8 text blocks set from font files |
| Images | One background, stored on the server | Up to 3, never stored: the admin attaches the files each time (`ImageBlock.fileName`) |
| Layers | None | Back, Middle, Front |
| Saved as | `PersonalizationSession` composition | A project file (`scene.ts`, version 1) |

The two shapes do not convert into each other. **The honest hand-off is images, not data.** The Studio's Export (A, item 3) downloads the layer PNGs and a generated keepsake project file. In that file the background is an image block on Back, the brush text is an image block on Front, and Middle holds an empty block marked `isCustomerPhoto` for the portrait. The founder opens the project in the editor and attaches the downloaded files by name, which the editor already supports. Lost: the brush text is a picture in the editor, so wording or stroke changes go back to the Studio and are exported again. No customer image is stored by the editor, as today.

### C. Templates (Personalized)

| Question | Decision |
| --- | --- |
| How is a template stored? | A new `DesignTemplate` row linked to one `Design`. It holds a keepsake project file (the scene JSON) with **exactly one** image block marked `isCustomerPhoto`: that is the photo slot. The fixed layer images (background, text) are stored privately and listed on the row, so the founder does not hunt for files on each order |
| What is fixed, what is swapped? | Everything in the scene is fixed. Only the photo slot's image changes per order. This matches the film layers: Back and Front films are the same for every order of that template |
| Where does the price come from? | The template names its `CatalogVariant` (size). The price is `baseRetailMinor` with the existing side rule (`resolveSideSurchargeMinor`). No new price field |
| How does a design page know which buttons to show? | A design with an **active** `DesignTemplate` shows **Personalized** and **Custom**. A design without one shows **Buy Now** and a "Customize this design" link to the custom form. No change to `Design` itself |
| How is the preview made? | The founder opens the template in the keepsake editor from the order, attaches the customer's photo, exports the preview and attaches it as the proof (v1: download and upload) |

### D. Deposits on the existing payment path

The Stripe webhook accepts a payment only when the session names an `orderId` and `amount_total` equals the order's total exactly (`StripeWebhookService.ts`, "Order total mismatch"). A 10% payment against a full-price order would be rejected, and should be. So:

**Decision: option 2.** A deposit is its own small payment record, `DesignRequestPayment`, not an `Order`. The order is created only for the balance.

| Topic | Design |
| --- | --- |
| Deposit session | A Stripe Checkout session per deposit, created with the existing `createStripeCheckoutSessionWithIdempotency`. Metadata: `kind = "design_request_deposit"` and `designRequestPaymentId`. No `orderId` |
| Webhook | A new branch in `processVerifiedStripeWebhook`, chosen by `metadata.kind`, **before** the order branch and sharing its event lease (idempotent). It checks `payment_status = paid`, the currency, and `amount_total` = the stored `amountMinor`; then marks the payment `PAID` and moves the request on. The order branch is not touched |
| Amount | Integer minor units: `(base x percent + 50) / 100` in BigInt, where base is the accepted quote total (Custom) or the template price (Personalized), item price only. The rate and the amount are stored on the payment row when it is created. Nothing is recalculated later |
| Change deposit | Another payment of the same kind (`CHANGE`), 10% of the **current accepted** quote. A change is not worked on until it is paid |
| Quote revision | Quotes are versioned (`DesignRequestQuote`). A new version must be **accepted by the customer on the link** before any deposit can be created against it. Earlier deposits keep their amounts |
| Balance | `executeDesignRequestCheckout` (new, modelled on `executeDirectCheckout`) creates one `Order`: item revenue = the accepted quote total; `discountMinor` = the sum of paid deposits; the webhook's existing total check then expects quote minus deposits plus shipping and tax. Ledger and earnings code run unchanged on the order |
| Deposits reach the total | A change deposit is refused when paid deposits would exceed the quote total minus a floor (proposal: the balance must stay at least 10% of the quote). Past that point the founder issues a new quote or declines further changes. See open question 7 |
| Shipping and tax | Proposal: none on a deposit; both on the balance order, as for other orders. With `STRIPE_TAX_ENABLED` on, tax must be charged on the full price, not on the price after the deposit credit: **the founder asks an accountant before turning tax on**. Flagged in open question 4 |
| Ledger | Deposits are money received before an order exists. The developer reads `LedgerService.ts` and proposes either a deposit entry type or keeping deposits out of the ledger until the balance order, shown on the Finance page as "deposits held". Flagged for the review |
| Refund (Thi Bút cannot deliver) | Admin action on the payment row: refund through Stripe, mark `REFUNDED`, write an event. The `charge.refunded` webhook confirms it |
| Customer walks away | Deposits stay `PAID` and the request closes as `EXPIRED` or `CANCELLED`. Nothing is credited |
| Chargeback | `charge.dispute.created` marks the payment `DISPUTED`, pauses the request and puts it in the "needs attention" list |
| Before each payment | The link page shows the amount, what it pays for, that it counts toward the final price, and the non-refundable wording from section 12, with a required tick box. The same sentence is in the Stripe session description |
| Stripe not configured, or deposits off | No deposit step: the request goes from an accepted quote straight to design. This is what makes Phase 1a testable |

## 2. Three ways to buy

| Tier | Customer does | Price | Deposit |
| --- | --- | --- | --- |
| Buy Now | Buys a fixed design as shown (unchanged path) | Catalog | None |
| Personalized | Picks a template, uploads a photo | The template's catalog price | 10% before the preview; one free photo swap, then 10% each |
| Custom | Fills in the custom form; the founder designs it | Quoted by the founder | 10% of the quote before design; 10% per change |

**Design page** (`src/app/design/[slug]/page.tsx`, `DesignPurchasePanel.tsx`): with an active template, two buttons, **Personalized** (`/personalize/[slug]`) and **Custom** (`/custom/request?ref=[slug]`); otherwise **Buy Now** and "Customize this design" (same custom link). The reference is a slug of a public design, looked up on the server; nothing else travels in the address.

**Custom page** (`src/app/custom/page.tsx`): the "Start a custom order" button, today an email link that does nothing without a mail app, becomes a link to `/custom/request`.

## 3. Flows and statuses

### Custom

1. The customer opens `/custom/request` (optionally with a reference), fills in the form and submits.
2. The site stores the request and files privately, shows the private link once and emails it.
3. The founder opens **Custom Orders**, reads the brief, uses **Edit** to correct details, builds the quote and clicks **Send quote**.
4. The customer opens the link, sees the quote, ticks the deposit terms and pays 10%. (Deposits off: clicks **Accept quote**.)
5. The request shows **Design status: In progress**. The founder clicks **Design** to open the Admin Studio with the brief loaded, makes the design and attaches the proof. He clicks **Send design**.
6. The customer sees **Design status: Done** and the proof with the concept label. They **approve** or **request a change**.
7. Change: the customer writes what to change. If the founder revises the quote, the customer accepts the new price first. The customer pays the change deposit; the request returns to In progress.
8. Approved: the page shows the balance (quote minus deposits, plus shipping and tax) and the checkout button.
9. Paid: **Order status: Paid**. The founder clicks **Prepare Films** to open the keepsake editor, then makes the piece.
10. The founder sets In production, Shipped (with tracking) and Delivered on the existing orders page. The link shows each.

### Personalized

1. The customer clicks **Personalized** on a template page, uploads one photo (and names or a date if the template has such fields) and submits.
2. The link shows the fixed price and the deposit. The customer pays 10% of the template price.
3. **Design status: In progress.** The founder opens the template in the keepsake editor from the order, places the photo, attaches the preview and sends it.
4. **Design status: Done.** The customer approves, or swaps the photo: the first swap is free, later swaps cost 10% each, paid first.
5. Approval, balance, production and delivery as for Custom.

### Internal status and what the customer sees

| Internal status | Meaning | Customer sees |
| --- | --- | --- |
| `SUBMITTED` | Received; no quote yet (Custom only) | "Request received. We are preparing your quote" |
| `AWAITING_DEPOSIT` | Quote sent, or template price shown; deposit not paid | Quote and the deposit button |
| `IN_DESIGN` | Deposit paid (or quote accepted, deposits off) | **Design status: In progress** |
| `DESIGN_READY` | Proof sent | **Design status: Done**, with the proof |
| `CHANGE_AWAITING_DEPOSIT` | Change or paid photo swap requested; payment or new-quote acceptance pending | **Design status: Done** (change requested) and the payment button |
| `APPROVED` | Proof approved; balance not paid | **Design status: Done**, approved; the checkout button |
| `PAID` | Balance paid | **Order status: Paid** |
| `IN_PRODUCTION` | Being made | **Order status: In production** |
| `SHIPPED` | Sent, with tracking | **Order status: Shipped** |
| `DELIVERED` | Received | **Order status: Delivered** |
| `DECLINED` | Thi Bút declined the request (rights, feasibility) | "We cannot make this request", with the reason |
| `CANCELLED` | Closed by the admin or the customer | "Cancelled" |
| `EXPIRED` | No deposit or reply within the limit | "This request has closed" |

Order status after `PAID` is read from the linked order (`Order.fulfillmentStatus` already has `IN_PRODUCTION`, `SHIPPED`, `DELIVERED`; the orders page already lets the admin set them, `ADMIN_FULFILLMENT_STATUSES`). **Delivered is set by hand in v1**; no carrier tracking feed.

### Transitions

| From | To | By | Condition |
| --- | --- | --- | --- |
| `SUBMITTED` | `AWAITING_DEPOSIT` | Admin (Send quote) | A quote version exists |
| `SUBMITTED` | `DECLINED`, `CANCELLED` | Admin | Reason required for declined |
| `AWAITING_DEPOSIT` | `IN_DESIGN` | Deposit webhook | Payment `PAID` for the accepted quote |
| `AWAITING_DEPOSIT` | `IN_DESIGN` | Customer (Accept quote) | Only when deposits are off or Stripe is not configured |
| `AWAITING_DEPOSIT` | `SUBMITTED` | Admin (withdraw quote) | No payment exists |
| `AWAITING_DEPOSIT` | `EXPIRED` | Admin button "Close expired" | Past the limit in settings |
| `IN_DESIGN` | `DESIGN_READY` | Admin (Send design) | A new proof version is attached |
| `DESIGN_READY` | `APPROVED` | Customer | Records proof version, time, email |
| `DESIGN_READY` | `CHANGE_AWAITING_DEPOSIT` | Customer | Comment required; for Personalized, a new photo |
| `DESIGN_READY` | `IN_DESIGN` | Customer | Personalized free photo swap still available |
| `CHANGE_AWAITING_DEPOSIT` | `IN_DESIGN` | Deposit webhook | Change payment `PAID`; a revised quote, if any, accepted first |
| `CHANGE_AWAITING_DEPOSIT` | `DESIGN_READY` | Customer (withdraw the change) | No payment made |
| `APPROVED` | `PAID` | Order webhook only | |
| `APPROVED` | `IN_DESIGN` | Admin (reopen; clears the approval) | |
| `PAID` → `IN_PRODUCTION` → `SHIPPED` → `DELIVERED` | | Fulfilment job, then admin on the orders page | Mirrored onto the request |
| Any before `PAID` | `CANCELLED` | Admin | Deposits follow the refund rule |

One pure function, `canTransition(from, to, actor, facts)`, enforces this in the service. Every write re-checks the status inside the write (`updateMany` with the expected status).

## 4. Forms

### Custom form (`/custom/request`)

| Field | Rule |
| --- | --- |
| Division and occasion | From `src/lib/catalog/divisions.ts`; required |
| Size | Active `CatalogVariant` sizes as quick picks, or **Other size**: width and height. The customer picks inches or millimetres; the server stores millimetres. Limits from settings (default 76 x 76 mm to 203 x 254 mm, that is 3 x 3 in to 8 x 10 in), either way round. The form says custom sizes cost more and take longer |
| Sides | Single or double |
| References | Up to 3 in total. A catalog design or template (chosen from a picker, or passed as `?ref=slug`), or an uploaded image. Under uploads: "We create an original design inspired by your reference. It will not be an exact copy." |
| Photos | 0 to 5 photos to appear in the piece |
| Names, date | 120 characters each; optional |
| Verse | From the shared verse list, typed (600 characters, line breaks kept, NFC), or none |
| Language | English, Vietnamese, or both |
| Notes | 1,000 characters: what they want, what to change in the reference |
| Email, phone | Email required; phone optional |
| Required tick boxes | (1) I have the right to use the photos, logos, words and reference images I send; Thi Bút may decline a request. (2) Photo use for this order only. (3) Terms, including the deposit rule shown in plain words |

### Personalized form (`/personalize/[slug]`)

The template's image, size and price are shown, not chosen. Fields: one photo (required), the template's text fields if it has any (names, date), email, phone, and the same three tick boxes. The deposit amount and rule are shown before submit.

Both forms: server-side zod validation mirrored on the client; honeypot; `enforceDistributedRateLimit` (3 per address per hour, 20 per day overall); at most 3 open requests per email; total upload cap 30 MB.

## 5. Settings (`/adm/admin/custom-orders/settings`)

A single-row table, edited on one page. Every change writes an event.

| Setting | Default | Rule |
| --- | --- | --- |
| Deposits on | **On** | Cannot be on while Stripe is not configured; the page says so. The founder asked for 10% up front and did not say to remove the switch (open question 1) |
| Deposit percent | 10 | Whole number, 1 to 50 |
| Free photo swaps (Personalized) | 1 | 0 to 5 |
| Custom size minimum | 76 x 76 mm | |
| Custom size maximum | 203 x 254 mm | Starting numbers until the first test piece |
| References allowed | 3 | 0 to 5 |
| Days before an unpaid request can be closed | 14 | Proposal; open question 6 |
| Email the founder on a new request | On | Proposed, not confirmed; open question 3 |

The rate and the amount are copied onto each payment row when it is created. Changing a setting never alters an existing request.

## 6. Admin: Custom Orders (`/adm/admin/custom-orders`)

A ninth sidebar item, **Custom Orders**, after Orders (`AdminSidebar.tsx`; `tests/admin-sidebar.test.ts` pins the list and is updated).

| Screen or button | Content |
| --- | --- |
| Queue | Newest first. Columns: customer name or email, tier (Custom, Personalized), size, date, status. Filters by status and tier; a "needs attention" count (disputes, expired, past retention) |
| Detail | The brief, verse, photos and references (thumbnails served through a guarded route, with download), quotes by version, payments, proofs by version, change requests, private notes, activity log |
| **Edit** | Quote lines, size (catalog or custom), sides, verse text, names and date, private notes, and status moves the table in section 3 allows for the admin. Editing the price creates a new quote version; it never rewrites one that was sent |
| Quote | Lines in integer minor units: base (catalog price, or a typed base for a custom size), side surcharge from `resolveSideSurchargeMinor`, extras, discount. The server computes the total and stores `linesJson` and `totalMinor` |
| **Design** | A link to `adminPath("/studio") + "?request=" + id`. The page reads the request on the server behind `requireAdmin()` and passes the piece size, verse, and guarded addresses for the photos and references to the Studio. **Only the request id is in the address.** Phase 1a: the button opens the Studio as it is today and the founder copies details by hand; the loaded context arrives with Phase 3 |
| Proof | Upload an image (v1), stored privately in a `proofs` folder. Later: the Studio's Export attaches it directly |
| **Send quote**, **Send design** | Each needs its input, issues a fresh link token, emails the customer and writes an event |
| **Prepare Films** | Shown from `PAID`. A link to `adminPath("/keepsake-editor") + "?request=" + id`: the editor opens with the piece size, and for Personalized with the template scene. Phase 1a: opens the editor as it is |
| Refund deposit, Decline, Cancel | Each asks for a reason and a confirmation |
| Log | `DesignRequestEvent`: who, what, when. No file data, no token |

Every page calls `requireAdmin()` first; every action calls it and checks the origin; file routes use `assertAdminApi`.

## 7. Private customer link (`/r/[token]`)

| Topic | Design |
| --- | --- |
| Token | 32 random bytes, base64url; only the SHA-256 hash is stored. A fresh token (the old one ends) each time a quote or design is sent |
| Life | Until 30 days after the request closes |
| Guessing and leaks | Rate-limited lookups; one 404 for unknown and expired; `Referrer-Policy: no-referrer`; `noindex`; `Cache-Control: private, no-store`; no third-party scripts except Stripe's redirect; the token is never logged |
| Shows | The brief; the current quote with its lines; payments made; **Design status**; the latest proof labelled "Concept preview, not a photograph of the finished piece" (APR-009), front and back for double-sided; earlier proof versions; after payment, **Order status** and tracking |
| Buttons by status | Pay deposit or Accept quote; Approve; Request a change (comment, and for Personalized a new photo); Accept revised quote; Pay change deposit; Pay balance |
| Approve | Records proof version, time and email (APR-004). Any admin change afterwards clears it (APR-006) |
| Every payment button | Shows the amount and the terms tick box; the amount comes from the stored row, never from the page |

The link is the key: anyone holding it can pay and approve. The email says not to forward it.

## 8. Data model

Migration `0005_custom_orders` (after `0004_admin_sign_in`). Additive only: new tables, and back-relations on `Order`, `Design` and `CatalogVariant`. No column is changed or dropped.

```prisma
enum DesignRequestStatus {
  SUBMITTED
  AWAITING_DEPOSIT
  IN_DESIGN
  DESIGN_READY
  CHANGE_AWAITING_DEPOSIT
  APPROVED
  PAID
  IN_PRODUCTION
  SHIPPED
  DELIVERED
  DECLINED
  CANCELLED
  EXPIRED
}

model DesignRequest {
  id               String              @id @default(uuid())
  requestNumber    String              @unique            // "TBR-…"
  tier             String                                 // "CUSTOM" | "PERSONALIZED"
  status           DesignRequestStatus @default(SUBMITTED)
  customerName     String?
  email            String
  phone            String?
  division         String
  occasion         String?
  catalogVariantId String?                                // null for a custom size
  catalogVariant   CatalogVariant?     @relation(fields: [catalogVariantId], references: [id])
  customWidthMm    Int?
  customHeightMm   Int?
  sides            String                                 // "single" | "double"
  templateId       String?                                // Personalized only
  template         DesignTemplate?     @relation(fields: [templateId], references: [id])
  names            String?
  eventDate        String?
  verseId          String?
  verseText        String?
  language         String
  notes            String?
  consentRightsAt  DateTime
  consentPhotoAt   DateTime
  consentTermsAt   DateTime
  linkTokenHash    String              @unique
  linkExpiresAt    DateTime?
  acceptedQuoteId  String?             @unique
  approvedProofId  String?             @unique
  approvedAt       DateTime?
  approvedByEmail  String?
  freeSwapsUsed    Int                 @default(0)
  orderId          String?             @unique
  order            Order?              @relation(fields: [orderId], references: [id])
  internalNotes    String?
  closeReason      String?
  createdAt        DateTime            @default(now())
  updatedAt        DateTime            @updatedAt
  closedAt         DateTime?

  references DesignRequestReference[]
  files      DesignRequestFile[]
  quotes     DesignRequestQuote[]
  payments   DesignRequestPayment[]
  changes    DesignRequestChange[]
  proofs     DesignProof[]
  events     DesignRequestEvent[]

  @@index([status, createdAt])
  @@index([tier, status])
  @@index([email])
}

model DesignRequestFile {                                  // photos and uploaded references
  id        String        @id @default(uuid())
  requestId String
  request   DesignRequest @relation(fields: [requestId], references: [id], onDelete: Cascade)
  purpose   String                                         // "PHOTO" | "REFERENCE"
  objectKey String
  mimeType  String
  sha256    String
  width     Int
  height    Int
  sizeBytes Int
  replacedAt DateTime?                                     // a swapped Personalized photo
  deletedAt DateTime?
  createdAt DateTime      @default(now())

  @@index([requestId, purpose])
}

model DesignRequestReference {
  id        String             @id @default(uuid())
  requestId String
  request   DesignRequest      @relation(fields: [requestId], references: [id], onDelete: Cascade)
  kind      String                                         // "CATALOG_DESIGN" | "UPLOAD"
  designId  String?
  design    Design?            @relation(fields: [designId], references: [id])
  fileId    String?            @unique
  position  Int

  @@unique([requestId, position])
}

model DesignRequestQuote {
  id          String        @id @default(uuid())
  requestId   String
  request     DesignRequest @relation(fields: [requestId], references: [id], onDelete: Cascade)
  version     Int
  linesJson   Json
  totalMinor  BigInt
  currency    String        @default("USD")
  status      String        @default("DRAFT")              // "DRAFT" | "SENT" | "ACCEPTED" | "SUPERSEDED"
  sentAt      DateTime?
  acceptedAt  DateTime?
  createdAt   DateTime      @default(now())

  @@unique([requestId, version])
}

model DesignRequestPayment {
  id                      String        @id @default(uuid())
  requestId               String
  request                 DesignRequest @relation(fields: [requestId], references: [id])
  kind                    String                           // "DEPOSIT" | "CHANGE" | "PHOTO_SWAP"
  quoteId                 String?                          // the quote the amount was taken from
  changeId                String?       @unique
  baseMinor               BigInt
  ratePercent             Int
  amountMinor             BigInt
  currency                String        @default("USD")
  status                  String        @default("PENDING") // "PENDING" | "PAID" | "REFUNDED" | "DISPUTED" | "VOID"
  stripeCheckoutSessionId String?       @unique
  providerChargeId        String?       @unique
  termsAcceptedAt         DateTime
  paidAt                  DateTime?
  refundedAt              DateTime?
  createdAt               DateTime      @default(now())

  @@index([requestId, status])
}

model DesignRequestChange {
  id          String        @id @default(uuid())
  requestId   String
  request     DesignRequest @relation(fields: [requestId], references: [id], onDelete: Cascade)
  proofId     String                                       // the proof the change is about
  comment     String
  newPhotoId  String?                                      // Personalized swap
  free        Boolean       @default(false)
  status      String        @default("OPEN")               // "OPEN" | "PAID" | "WITHDRAWN" | "DONE"
  createdAt   DateTime      @default(now())

  @@index([requestId, createdAt])
}

model DesignProof {
  id        String        @id @default(uuid())
  requestId String
  request   DesignRequest @relation(fields: [requestId], references: [id], onDelete: Cascade)
  version   Int
  side      String        @default("front")
  objectKey String
  mimeType  String
  sha256    String
  imageKind String        @default("CONCEPT_RENDER")
  sentAt    DateTime?
  createdAt DateTime      @default(now())

  @@unique([requestId, version, side])
}

model DesignRequestEvent {
  id        String        @id @default(uuid())
  requestId String?
  request   DesignRequest? @relation(fields: [requestId], references: [id], onDelete: SetNull)
  actor     String                                         // "ADMIN" | "CUSTOMER" | "SYSTEM"
  type      String
  detail    Json?
  createdAt DateTime      @default(now())

  @@index([requestId, createdAt])
}

model CustomOrderSettings {
  id                  Int      @id @default(1)             // single row
  depositsEnabled     Boolean  @default(true)
  depositPercent      Int      @default(10)
  freePhotoSwaps      Int      @default(1)
  minWidthMm          Int      @default(76)
  minHeightMm         Int      @default(76)
  maxWidthMm          Int      @default(203)
  maxHeightMm         Int      @default(254)
  maxReferences       Int      @default(3)
  unpaidCloseDays     Int      @default(14)
  notifyFounder       Boolean  @default(true)
  updatedAt           DateTime @updatedAt
}

model DesignTemplate {                                     // Phase 2; its own migration 0006
  id               String         @id @default(uuid())
  designId         String         @unique
  design           Design         @relation(fields: [designId], references: [id])
  catalogVariantId String
  catalogVariant   CatalogVariant @relation(fields: [catalogVariantId], references: [id])
  sides            String         @default("single")
  sceneJson        Json                                    // keepsake project file; one photo slot
  assetKeys        Json                                    // private keys of the fixed layer images
  textFields       Json?                                   // optional names/date fields
  active           Boolean        @default(false)
  createdAt        DateTime       @default(now())
  updatedAt        DateTime       @updatedAt
  requests         DesignRequest[]
}
```

Payments keep their rows when a request's files are deleted for retention: financial records are never hard-deleted (architecture rule), which is why `DesignRequestPayment` has no cascade.

## 9. Storage, privacy, spam, emails

Carried over from the earlier plan, with these changes.

| Topic | Design |
| --- | --- |
| Upload path | Browser → server action → `UploadService.uploadImage` → Vercel Blob, private. JPEG, PNG, WebP by magic bytes; 10 MB each; decoded and re-encoded (drops EXIF and GPS); no public addresses |
| Reference uploads | Same pipeline, `purpose = REFERENCE`. Shown to the admin with an "Inspiration only" label. Never shown on the customer page again, never used in the catalog |
| Admin view | `GET /api/admin/custom-orders/[id]/files/[fileId]`: `assertAdminApi`, private stream, `no-store`, attachment for download and an inline thumbnail variant |
| Storage not configured | The forms load and say "Photo upload is not available right now"; they refuse to submit with files |
| Retention (proposal) | Files and proofs deleted 30 days after `CANCELLED`, `DECLINED` or `EXPIRED`; 12 months after `DELIVERED`. "Delete now" per request and "Delete expired" in the queue. Rows for quotes, payments and events stay |
| Emails (`src/lib/email.ts` style) | Customer: request received with the link; quote ready; deposit received; design ready; change deposit received; balance received (existing order email). Founder (proposed): new request; change requested; approved; dispute. Without `RESEND_API_KEY` each is logged as skipped with the request number only; the admin can copy a fresh link to send by hand |

## 10. Checkout for the balance

As in section 1 D. `executeDesignRequestCheckout` reads the accepted quote and the paid deposits from the database; **no amount comes from the browser**. It reuses `ensurePlatformCreator`, `ensureDesignAndVersion` (a `PRIVATE` design for the request), `calculateFlatShippingMinor`, `assertPhysicalItemsMadeInHouse` (a custom size has no variant: the developer adds an in-house "Custom keepsake" product and variant in the seed so the order item keeps its required links) and `createStripeCheckoutSessionWithIdempotency`. `DesignRequest.orderId` is unique, so a second click returns the open session. In the paid-effects step the request moves to `PAID`; fulfilment status changes on the order are mirrored onto the request.

## 11. Phases and tasks

Deposits gate design, so real customers need Stripe from the start. Phase 1a is built so the founder can test the whole flow on a preview before Stripe exists: with deposits off, "Accept quote" replaces the payment.

**Phase 1a: Custom, without payments.** Testable with: nothing new (text-only requests). Photo and reference upload needs the Blob store. Emails need Resend; without it the link is shown and copied by hand.

| ID | Task | Depends on |
| --- | --- | --- |
| CO-01 | Pure modules and tests: transitions, quote lines, deposit arithmetic, size limits and units, token, retention, form schemas, shared verse list | — |
| CO-02 | Migration `0005_custom_orders`; seed row for settings; in-house "Custom keepsake" product | — |
| CO-03 | Custom form, references picker and upload, Other size, confirmation page; `/custom` button | CO-01, CO-02 |
| CO-04 | Custom Orders queue, detail, Edit, quote versions, proof upload, Send quote, Send design, files route, sidebar | CO-02 |
| CO-05 | Customer link: quote, Accept quote (deposits off), design status, proof, approve, request change | CO-02 |
| CO-06 | Settings page; emails; retention and delete; "Close expired" | CO-04 |
| CO-R1 | Security-first review | CO-01 to CO-06 |

**Phase 1b: payments.** Needs Stripe test keys and the webhook secret.

| ID | Task |
| --- | --- |
| CO-07 | Deposit sessions and the deposit webhook branch; terms tick box; refund, dispute |
| CO-08 | Change deposits; quote revision and acceptance; the deposit ceiling |
| CO-09 | Balance checkout with the deposit credit; paid hook; order status mirrored, with Delivered |
| CO-R2 | Review, and a full test-mode order by the founder: quote, deposit, change, balance |

**Phase 2: Personalized.** Needs at least one real template with its layer images and size.

| ID | Task |
| --- | --- |
| CO-10 | `DesignTemplate` (migration `0006`), admin template page, private layer assets |
| CO-11 | Design page buttons; Personalized form; deposit on the template price |
| CO-12 | Photo swap rule (free count, then paid); open-in-editor with the template scene |
| CO-R3 | Review |

**Phase 3: Admin Studio.** Needs real mold and sheet sizes.

| ID | Task |
| --- | --- |
| CO-13 | Image step with movable images; piece-shaped stage |
| CO-14 | Export (proof PNG, layer PNGs, generated editor project); attach proof from the Studio |
| CO-15 | Save as sample into a division (stored image, existing design action, concept label) |
| CO-16 | Design and Prepare Films buttons carry the request context |
| CO-R4 | Review |

### What each phase needs from the founder

| Phase | Outside set-up | Decisions and text | Cannot be tested until then |
| --- | --- | --- | --- |
| 1a | Vercel Blob store; Resend domain for thibut.com (optional) | Open questions 1, 2, 3, 6; retention periods; consent and rights wording | Uploads without Blob; emails without Resend |
| 1b | Stripe account for Thi Bút: test keys, webhook secret | Deposit and refund wording; open questions 4, 7; shipping prices | Any payment, the deposit gate, the balance credit |
| 2 | — | One template's size, layers and price; open question 5 | The Personalized path |
| 3 | — | Real mold and sheet sizes | Studio export sizes, the film hand-off |

## 12. Text the founder or counsel must supply

These need the founder's wording and counsel's review. This plan states the rules he chose; it does not say what the law allows.

| Text | Used |
| --- | --- |
| Deposit: what it pays for; it counts toward the final price; it is kept if the customer does not go ahead once work has started; it is returned if Thi Bút cannot deliver | Forms, every payment screen, terms, refund policy |
| Change deposits and the Personalized photo-swap rule | Link page, terms |
| Revised quotes: a change can change the price; the customer agrees before paying | Link page |
| Photo consent: this order only, not marketing, deleted after the stated period | Forms, privacy page |
| Reference rights: the customer confirms they may use what they send; inspiration only, not an exact copy; Thi Bút may decline | Forms |
| Approval: what it means; no change after approval without a new approval | Approve button |
| Cancellation, refund and remake rules; custom sizes cost more and take longer | Terms, forms |
| "Concept preview" wording | Proof page (APR-009) |

## 13. Threats and tests

| Threat | Control |
| --- | --- |
| Price tampering | Quote, deposit and balance all come from stored rows; deposit amount fixed at creation; webhook compares `amount_total` to the stored amount |
| Paying against an old quote | A deposit can be created only for the accepted, current quote version; a new version voids pending payments |
| Double payment | One open payment per purpose; session ids unique; a second click reuses the session |
| Webhook replay or forgery | Signature check and event lease as today; the deposit branch is idempotent on the payment row |
| Deposit taken for the wrong kind of session | Branch chosen by `metadata.kind`; an order session never reaches the deposit branch and the reverse |
| Deposits exceeding the price | Ceiling in section 1 D; balance never negative |
| Hostile upload; someone else's artwork as reference | Magic-byte sniff, re-encode, caps, private storage; rights tick box; decline action; references never published |
| Photo or reference exposure | No public addresses; admin-guarded streams; not shown on the customer page; retention |
| Link theft or guessing | 256-bit token, hash only, rotation, no referrer, no cache, rate limit |
| Customer data in admin addresses | Design and Prepare Films carry a request id only, read on the server behind the guard |
| Approval forgery or replay | Token, status re-checked in the write, version recorded |
| Spam | Honeypot, rate limits, per-email cap, size cap; Turnstile later if needed |
| Stored text in admin screens | Rendered as text only |

Tests: every transition for every actor; deposit arithmetic and rounding at the 1 and 50 percent edges and odd cents; the ceiling; quote versioning (pay against a superseded quote is refused); the deposit webhook (paid, wrong amount, wrong currency, replay, wrong kind); balance = quote minus deposits and the existing total check still passes; price integrity when the catalog price changes after a quote; size limits in both units and both orientations; reference count; form limits and NFC; upload refusals; token hash, expiry, rotation; free swap count; guards on every admin page, action and route (source test); the sidebar list.

Cannot be verified here: a browser, real Blob uploads, real emails, Stripe, `next build`, and migrations against Postgres.

## 14. Open questions for the founder

| # | Question | Recommendation |
| --- | --- | --- |
| 1 | Keep the deposit on/off switch, now that deposits are wanted up front? | Keep it, default on. It lets the form be tested before Stripe, and gives a way to run a promotion |
| 2 | Three references per request? (Assumed on the call) | Yes |
| 3 | Email you when a request arrives, a change is asked for, or a design is approved? | Yes, to an `ADMIN_EMAIL` setting |
| 4 | Tax and shipping: none on deposits, both on the balance? | Yes for shipping. Ask an accountant about tax before turning it on |
| 5 | Should template pages also offer Buy Now? | No: a template needs the customer's photo. Keep Buy Now for designs without faces |
| 6 | What happens to a request with no deposit after N days? | Close it after 14 days with one reminder email at day 7; files deleted 30 days later |
| 7 | When deposits approach the full price after many changes? | Stop credited changes once the balance would fall under 10% of the quote; you then requote or decline |
| 8 | Is the first photo swap free only once per order, or once per preview? | Once per order (the setting counts per order) |


## Founder decisions after the proposal (2026-11-24)

| Decision | Detail | By |
| --- | --- | --- |
| Payment order | **Superseded 2026-11-26** (a 10% deposit now comes before design). Was: the customer pays after approving the design. Still true: nothing physical is made before the balance is paid | Founder |
| Design deposit | **Partly superseded 2026-11-26** (default is now ON; see section 5). An admin setting, not a code constant: on or off, and the percentage. Was default: off, 10%. The founder asked for "a setting to turn on/off and change the %" | Founder |
| Deposit rules | **Superseded 2026-11-26** (the base is now the quote, or the template price; see section 5). Was: Percentage of the chosen size's price including the side or tier uplift; whole percent from 1 to 50; credited toward the order; not refundable once a design has been sent, fully refundable if no design is delivered. The rate and the amount are copied onto the request when it is submitted, so a later change to the setting never alters an existing request. Deposit and balance are computed on the server. The form shows the deposit and the rule before the customer submits | CTO, from the founder's "10%" |
| Where the setting lives | **Partly superseded 2026-11-26** (built in Phase 1a; see section 11). A single-row settings table edited on an admin page, with every change written to the activity log. Was: built with the checkout phase (Phase 2), because a deposit needs Stripe. While Stripe is not configured the switch cannot be turned on | CTO |
| Customer view | Private link by email, no account. The founder was asked and did not answer | CTO (assumption, founder told) |

## Founder answers to the open questions (2026-11-26)

The founder was shown the eight open questions with a recommendation each and replied "go with your suggestions". Each recommendation is therefore the decision:

| # | Decision |
| --- | --- |
| 1 | The deposit on/off switch stays, default on |
| 2 | Up to three references per request |
| 3 | Email the founder on a new request, a change request and an approval |
| 4 | No shipping or tax on deposits; both are charged on the balance. Tax stays off until an accountant has been asked |
| 5 | Template pages do not show Buy Now |
| 6 | A request with no deposit paid gets a reminder at day 7 and is closed at day 14 |
| 7 | Change deposits stop being credited once the remaining balance would fall under 10% of the quote; further changes are charged on top |
| 8 | Personalized: one free photo swap per order |

Phase 1a starts on branch `feat/custom-orders-1a`.

## As built: Phase 1a part 1 (CO-01, CO-02, CO-03)

Code: `src/lib/custom-orders/` (rules, ports, use cases, database store), `src/app/custom/request/` (form, action, confirmation page), `src/app/api/custom-requests/uploads/route.ts` (one image per request), `prisma/migrations/0005_custom_orders/`. Tests: `tests/custom-orders*.test.ts`.

### How photos are uploaded, and why

Each image travels in its own request to the upload route. The form itself carries no file, only a sealed ticket per image.

1. The form page is given a sealed upload session, valid for two hours.
2. The browser makes a large photo smaller before sending it (longest side 3000 px, JPEG; a second, smaller try if it is still too big). This is a convenience only.
3. The upload route is the authority. It is rate limited, refuses anything over 4 MB, checks the first bytes of the file (JPEG, PNG or WebP only), decodes the image and writes a new one (which drops location data and anything hidden in the file), and stores it in the private store under a random name. It never reads the file name or the type the browser claims.
4. The route answers with a ticket: the storage address and the image's facts, encrypted and signed with a key derived from `ANON_SESSION_SECRET`. The browser cannot read or alter it, and it never sees the storage address.
5. On submit the server opens each ticket. A ticket counts only with the session of the page it came from, for the field it was uploaded to, for two hours, and for one request (the file's address is unique in the database).

Why not send every file with the form: Vercel refuses a request over 4.5 MB, and a Next.js server action over 1 MB. Five phone photos do not fit.

Why not let the browser upload straight to the Blob store (client upload): the server would never see the bytes before they are stored, so the byte check and the re-encoding could only happen afterwards, and an unchecked file would sit in the store in the meantime. Going through the server keeps one rule: nothing is stored that was not checked and rewritten first. The price is the 4 MB limit per image, which the browser step hides for ordinary photos. The form states the limit.

Images uploaded but never sent with a form: every stored image is first written to `DesignRequestUpload`. Submitting a request marks its images as claimed in the same database step. Images still unclaimed after 24 hours are to be deleted by the clean-up job (CO-06), which finds them with `listUnclaimedUploads`. The job itself, and deleting from the store, are not built yet.

If storage or the server secret is missing, the form still works without photos and says "Photo upload is not available right now"; the request is taken and photos are asked for by email.

### Additions to the data model in section 8

- `DesignRequestUpload` (new table): the record of images awaiting a form, described above.
- `DesignRequestFile.objectKey` is unique, so one upload cannot be attached to two requests.
- `DesignRequest.reminderSentAt` and `CustomOrderSettings.unpaidReminderDays` (default 7): needed for founder answer 6.
- `DesignRequest.templateId` has no foreign key yet; `DesignTemplate` arrives with migration 0006.

### Differences from the plan

- With deposits switched off, a customer's change request at `DESIGN_READY` goes straight back to `IN_DESIGN` (it needs a comment). The plan's table had no route for this case.
- The form accepts both `?ref=<slug>` (the plan) and `?design=<slug>` (the task wording).
- Photos: 0 to 5, as in section 4.
- The "Custom keepsake" product is seeded with price 0 and no design attached, so it cannot be put in a basket; the quote sets the price.
- Three sentences on `/custom` were changed to match the founder's deposit and paid-change decisions.
- No email is sent yet (CO-06). The confirmation page shows the reference number and the private link once; the link page `/r/[token]` is CO-05.

### What the founder must set

- `BLOB_READ_WRITE_TOKEN` on Vercel (Production and Preview): the read-write token of the private store "thibut-blob". Without it photo upload is switched off and the form says so.
- `ANON_SESSION_SECRET`: already required by the site; nothing new.
- Run migration 0005 and the keepsake seed on the database (not run by the agent).

Not part of this work, but found on the way: `src/lib/print-generator.tsx:690` stores with `access: "public"`, which a private store refuses. It needs its own decision.

## As built: Phase 1a part 2 (CO-04, CO-05, CO-06)

What exists after this part, and where it differs from the sections above.

**Admin (`/adm/admin/custom-orders`)**: ninth sidebar item. Queue, newest first, with a status
filter and pages of 25. Request page: brief, contact, photos, references (our designs link to
the design; uploaded ones are labelled "Inspiration only"), Edit, quote versions, design
images, changes asked for, private notes, status and link, activity. Settings page. Every page,
action and route checks the admin session first.

**Customer link (`/r/<token>`)**: summary, quote with lines, Accept quote, design status and
order status, latest concept preview, Approve design, Request a change. Wrong, expired and
malformed tokens, and a connection over the rate limit, all get the same not-found page.

**Differences from the plan**

1. `DesignProof.deletedAt` was added to the schema and to migration 0005 (edited in place; the
   migration had never been applied). Retention deletes the stored image and marks the row,
   so the record of what was approved stays.
2. Deposits in this phase. "Active" means the switch is on and the payment key is present.
   Active: the customer cannot accept a first quote or ask for a change; the page says
   "Payment is being set up; we will email you." and shows the amounts. Not active (switch
   off, or no payment key): the customer accepts and asks for changes without paying. A
   revised quote is accepted without payment in both cases. Approving is always free.
3. Design images are uploaded through a route handler, not a server action (server actions
   are limited to 1 MB), with the same 4 MB limit and checks as customer uploads.
4. The link token is replaced each time a quote or design is sent, on "Make a new private
   link", and with the reminder. When no email goes out, the new link is shown once to the
   admin on the request page (carried in a sealed five-minute cookie, never in an address).
5. The day-7 reminder needs email: without it the reminder is counted as skipped and the
   link is left alone. Closing at day 14 works either way.
6. Edit windows: the brief until the design is sent; the quote until approval; decline only
   before a quote is sent; cancel any time before payment; reopen only from approved.
7. "Delete this request's files now" works only on a closed request.
8. The confirmation page shows the private link only when no email carried it.
9. Design and Prepare Films open the Admin Studio and the keepsake editor with
   `?request=<id>`; neither tool reads it yet.

**Not built in this part**: deposit and balance payment, refunds, the payments list, a tier
filter and "needs attention" count on the queue, Personalized templates, any scheduled job
(reminders, closing and file deletion run from the two buttons on the queue page).

**Set-up**: apply migration 0005; run the keepsake seed (it holds the sizes the form offers); set
`CUSTOM_ORDERS_NOTIFY_EMAIL` (optional) beside `RESEND_API_KEY`; open Custom Orders, Settings
and save once.

## As built: fixes after review 1A (`docs/CUSTOM_ORDER_REVIEW_1A.md`)

What changed after the adversarial review of Phase 1a. Where this section and an earlier one
disagree, this one is right. Migration 0005 was edited in place again (it has still never been
applied); every change is an added column or index.

### Schema additions (migration 0005, in place)

| Table | Added | Why |
|---|---|---|
| `DesignRequest` | `clientHash`, `heldAt`, `quoteNeedsReview` (default false), `fileDeleteTries` (default 0); indexes on `createdAt` and on `clientHash, createdAt` | per-address cap, hold for review, brief-changed warning, retention order |
| `DesignRequestUpload` | `clientHash`, `deleteTries` (default 0); indexes on `createdAt` and on `clientHash, createdAt` | upload caps counted in the database, clean-up order |
| `CustomOrderSettings` | the six limits below | caps are settings |

`clientHash` is a keyed hash (HMAC with a key derived from `ANON_SESSION_SECRET`) of the
visitor's network address. The address itself is never stored.

### New settings (Custom Orders, Settings)

| Setting | Default | Allowed | What it does |
|---|---|---|---|
| Images accepted per day, whole site | 400 | 10 to 5000 | past it, uploads are refused |
| Megabytes accepted per day, whole site | 1000 | 50 to 20000 | past it, uploads are refused |
| Form visits with uploads per hour, per address | 4 | 1 to 50 | past it, uploads from that address are refused |
| Images per form visit | 8 | 1 to 16 | five photos and three references; also never more than 5 photos or 3 references |
| Hold requests for review after (per day) | 20 | 1 to 1000 | further requests are saved but held |
| Stop taking requests after (per day) | 200 | must be above the hold number, up to 5000 | the form says "We are receiving a lot of requests; please email us." |

Fixed in code, not settings: 3 requests an hour per address, 3 requests per email address in
24 hours, 30 form tries an hour per address (the loose limiter), 4 MB per image, about 40
megapixels per image, 8 MB for the re-written image.

### What changed, finding by finding

- **CO-H1 (storage flooding).** An upload first writes a record, then the database is asked
  what has been used (count after write), then the image is stored, then the record gets the
  storage address. Refusals use one sentence ("We cannot take more images right now…") and
  leave no record. The queue page shows the last 24 hours against the limits and a warning
  when a limit is reached. Abandoned images are deleted after 3 hours (a form visit lasts 2),
  ten at a time after each accepted upload and each time the queue page is opened. "Delete
  expired files" takes up to 200 per press and reports how many remain. Because a replaced
  photo still counts, a customer who swaps photos several times may be asked to reload the form.
- **CO-H2 (request flooding).** The whole form is validated first. The caps then count
  requests that were really created. A held request is saved, shows a "Held for review" badge
  in the queue and on its page, sends the customer no link (the confirmation page says we will
  write once we have looked at it), and still notifies the founder. "Release and email the
  customer" sends the link; if that email is refused the request stays held. A held request
  cannot be quoted until released.
- **CO-M1 (limits fail closed).** Every cap above is a database count. If the database cannot
  be asked, nothing is stored or saved. Only the loose per-try and per-view limiters use the
  shared store (Upstash) and fall back to per-instance memory without it; the launch-readiness
  script now warns when Upstash is not configured.
- **CO-M2 (tokens in logs).** The CSP report endpoint logs any address under `/r/` as
  `/r/[token]` and never keeps a query string (`src/lib/security/csp-report-uri.ts`). No other
  logger in `src/` records a request address.
- **CO-M3 (send first, rotate after).** Send quote, Send design, Release and the day-7 reminder
  email the new link first and replace the stored link only when the email was accepted. If
  the email is refused, the customer's earlier link keeps working and shows the new quote or
  design, and the admin sees an error notice. If email is not set up at all, the link is
  replaced and shown once to the admin. One remaining gap: if the email is accepted and the
  database write of the new link then fails, the emailed link does not open; the earlier link
  still does, and the admin is told the send failed.
- **CO-M4 (one consistent design version).** One rule, `planProofUpload` in
  `src/lib/custom-orders/proof-plan.ts`, is used by the database store and by the test fake.
  The working version is the newest version while nothing in it is sent; a second upload of
  the same side replaces the first (the old file is deleted). Send design needs every side of
  the piece in that same version: a double-sided piece needs its front and back again after a
  change. The store also refuses unless exactly that many images are marked sent.
- **CO-M5 (deposit state).** A payment key counts only if it has the provider's shape
  (`sk_live_…`, `sk_test_…` or a restricted key, a long random tail, no placeholder words). The
  queue, each request page and Settings show one line: "Deposits: off", "Deposits: on, but
  payments are not set up, so customers accept quotes without paying", or "Deposits: active"
  (with a sentence explaining that paying is not built yet). `DEPOSIT_PAYMENT_BUILT` in
  `settings.ts` is the single switch Phase 1b flips: while it is false and deposits are
  active, the customer page says payment is being set up and "Send reminders and close
  expired" neither reminds nor closes those requests.
- **CO-M6 (true sentences).** All customer-facing payment sentences are in
  `src/lib/custom-orders/customer-text.ts`. Deposit sentences appear only when deposits are
  active; otherwise the form and the quote say "No payment is taken at this step." The
  approved page no longer says "Pay the balance". Change-deposit wording follows founder
  answer 7 (credited until the amount left would fall under the floor, then charged on top).
  The comment limit shown is the limit enforced (1,000 characters). **"If we cannot deliver a
  design, your deposit is refunded" is a policy the founder carries out by hand in the
  payment provider: there is no refund code in Phase 1a.** The public "how it works" page was
  reworded so it is true with deposits on or off.
- **CO-M7 (byte cap).** Both upload routes read the body in chunks and stop at 4 MB plus form
  overhead, whatever `Content-Length` says (`src/lib/custom-orders/read-body.ts`).
- **CO-L1.** Images over 6400 pixels on a side (about 40 megapixels) are refused before
  decoding; the re-written image may be at most 8 MB.
- **CO-L2.** A customer's accept, approve or change is written only if the request still
  carries the same link, the quote is still the sent one, the design is still the newest one
  sent, and (for approval) no quote is waiting.
- **CO-L3.** The per-email refusal is "We could not take this request just now…" and looks
  back 24 hours only. Someone can still use up another person's three requests for a day by
  typing their address; that costs them their own per-address allowance and ends after 24
  hours.
- **CO-L4.** In production, no customer email is sent unless `NEXT_PUBLIC_APP_URL` is an
  https address. Until then links are shown to the admin, and the queue page says why.
- **CO-L5.** The design a customer approved is kept until the retention date, even under
  "Delete this request's files now". A request or image whose file will not delete moves
  behind the others. A stored image that could not be recorded, or a discarded one that could
  not be deleted, is written down and removed by the clean-up.
- **CO-L6.** The "shown once" link is forgotten by the server as soon as the page has shown
  it, and its cookie is sealed with a key of its own. **Difference from the review's
  proposal:** `?notice=` and `?error=` do not use a list of codes, because the sentences carry
  counts; instead each is signed by the server for one page and ten minutes
  (`admin-notice.ts`), so text placed in an address by anyone else is not shown.
- **CO-L7.** Customer actions check the token's shape, then the limiter, then the database.
- **CO-L8.** A placeholder `ANON_SESSION_SECRET` counts as missing.
- **CO-L9.** Editing the brief after a quote was sent or accepted shows a warning on the
  request page until a quote is sent again. Saving a quote and attaching a design image now
  check the request's status inside the same database transaction.

### What the founder must set (in addition to the earlier lists)

1. `NEXT_PUBLIC_APP_URL` to the site's https address in production, or no customer email goes out.
2. A real `ANON_SESSION_SECRET` (32 or more random characters). With a placeholder, uploads
   are off and the form is closed in production.
3. `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (recommended; the readiness script warns without them).
4. Apply migration 0005, then open Custom Orders, Settings, check the six limits and save.

### Hand-test script (replaces the earlier one for these points)

1. Queue page: the deposit line reads as expected for your set-up; the 24-hour numbers show.
2. Send the form with three photos: it is accepted. On a fresh form add five photos, remove
   one and add another: that sixth upload in one visit is refused with the fixed sentence,
   and reloading the form lets you continue.
3. Settings: set "Hold requests for review after" to 1. Send two requests. The second shows
   "Held for review", its confirmation page shows no link, and no email arrives. Release it:
   the email arrives and the link opens. Set the number back.
4. Settings: set "Stop taking requests after" to 2 (hold at 1). The third request is refused
   with "We are receiving a lot of requests; please email us." Set both back.
5. Quote a request and send it with email working: the old link stops, the emailed one opens.
6. With deposits off (or no payment key): the customer page shows "No payment is taken at
   this step." and no deposit sentence. With deposits on and a real test key: it shows the
   deposit and "Payment is being set up; we will email you."; pressing "Send reminders and
   close expired" reports that nothing was closed.
7. Double-sided request: attach a front only, Send design is refused; attach the back, it
   sends. Ask for a change as the customer, attach a new front only: refused until the back
   is attached again.
8. Attach a front twice before sending: only the second remains.
9. With email not set up, send a quote: the new link appears once; reload the page and it is gone.
10. Edit the brief after sending a quote: the red warning appears and clears when a revised quote is sent.
11. Paste `?notice=Hello` onto the queue address: nothing is shown.
12. Cancel a request with an approved design and press "Delete this request's files now":
    photos go, the approved design stays.

## Founder decisions of 27 November 2026 (by voice)

| Decision | Detail |
| --- | --- |
| Order of work | Admin Studio and samples next (Phase 3 tasks CO-13 to CO-15), then Personalized templates (Phase 2), payments last (Phase 1b), once the founder has tested everything. "Accept quote" keeps standing in for the deposit until then |
| Why | The shop needs many sample designs to fill its categories before launch |
| New subcategory | "Faith & Blessings" under Living, for faith pieces (for example Buddhist or Christian subjects with verses). The founder chose this name over "Religious". Note: Personal already has "Religious & spiritual" from the requirements document; both stay unless the founder says otherwise |
| Samples | A finished Studio sample is saved into a division and subcategory the founder selects and keeps the "Concept render" label |

Branch: `feat/studio-samples`. CO-16 (loading a customer request into the Studio and the editor) follows these three tasks.

## As built: Admin Studio samples (CO-13, CO-14, CO-15)

Nothing here changes checkout, pricing, the ledger, the keepsake editor's own code or the
custom-order workflow. The public Studio is unchanged: every part below is behind `isAdmin`
and is downloaded only by the Admin Studio.

### What was built

| Task | What | Where |
| --- | --- | --- |
| Catalog | "Faith & Blessings" under Living (slug `living-faith-blessings`) | `src/lib/catalog/divisions.ts`. The seed walks this list; saving a sample also creates the row if it is missing |
| CO-13 | Sample builder: a stage in the piece's shape (preset or typed width and height, Turn for portrait or landscape), up to 3 images, drag, corner handles that keep the shape, rotate, in front of or behind the brush text, delete, keyboard and touch | `src/components/studio/sample/`, rules in `src/lib/studio/sample/geometry.ts` |
| CO-14 | "Download proof PNG" at print resolution, made in the browser by the same drawing as the stage; refused while a brush font is not loaded. "Layers for the editor" downloads the images layer, the brush layer and a keepsake project file | `SampleStudio.tsx`, `src/lib/studio/sample/handoff.ts` |
| CO-15 | "Save as sample": title, description, division, subcategory, products, draft unless "Publish now" is ticked. Always a concept render | `src/app/api/admin/studio/samples/route.ts`, `src/lib/studio/sample/save-sample.ts` |

### Where sample images live

The Blob store is private, so a saved sample is not a public file. One new table,
`CatalogImage` (migration `0006_catalog_images`, additive), records each stored image. The
design lists it as `/catalog-image/<id>-<hash>-<width>x<height>.<ext>` (see the fixes below);
the route of that name looks the id up and sends the image only while a published, public
design lists it (an administrator also sees drafts). No storage address is ever taken from, or shown to, a visitor. The catalog form and
the Studio now share one design service, `src/lib/catalog/saveCatalogDesign.ts`.

### Differences from the plan

- The stage shows the printed film (the piece less a 3 mm margin), so the exported layers sit
  exactly on the keepsake editor's film.
- The sample builder is a second stage beside the classic one ("Sample builder (images)" and
  "Classic stage" at the top of the Admin Studio), not a change to the classic stage.
- The hand-off to the editor is two pictures and a project file to open there; the admin
  attaches the two pictures by name. Nothing is sent between the two tools automatically.
- (Replaced by the fixes below.) A published image was first cached for a year; it is now
  five minutes.

### What the founder must do

1. `npx prisma generate`
2. `node --env-file=.env.local node_modules/prisma/build/index.js migrate deploy` (adds `CatalogImage`)
3. Optional: re-run the keepsake seed to add "Faith & Blessings" now (saving a sample in it also adds it).
4. Stop the dev server, delete `.next`, start it again.

### Not yet tested by hand

Everything on screen: the stage, dragging and resizing, the downloads, the font check, saving
to storage and the picture appearing in the shop.

## As built: fixes after the samples review (`docs/STUDIO_SAMPLES_REVIEW.md`)

Still nothing in checkout logic, pricing, the ledger or the custom-order workflow. Migration
`0006_catalog_images` was edited in place because it had not been applied anywhere.

| Finding | What changed | Where |
| --- | --- | --- |
| SS-H1 | A stored image is no longer served long after unpublishing. Browsers keep it 5 minutes (`public, max-age=300, must-revalidate`, no stale serving), then must ask again; the route answers `ETag` and `304`, and checks "still published" before either. The image optimizer is bypassed (`unoptimized`) wherever a stored image is shown, because it keeps its own copy. The address carries the content hash and pixel size, so one address is one exact picture. After unpublishing, a browser that already has the picture can show it for at most 5 more minutes | `catalogImages.ts`, `serveCatalogImage.ts`, `src/app/catalog-image/[file]/route.ts` |
| SS-L10 | Cart and checkout show a neutral placeholder when a kept address stops answering | `src/components/catalog/CatalogThumb.tsx` |
| SS-M1 | The server makes the web address from the title (Vietnamese marks removed, đ to d, a-z and 0-9 only, "sample" when nothing is left, 60 characters, a short random suffix on a clash, 6 tries). The Studio has no web-address field or error. The catalog form is unchanged | `src/lib/catalog/sampleSlug.ts`, `saveCatalogDesign.ts` |
| SS-M2 | Proof and layers are exactly film-shaped: one size function gives width and height, and the stage draws onto a canvas of exactly that size | `geometry.ts` (`proofPixels`), `SampleStage.tsx` |
| SS-M3 | Division cards keep one shape; a stored image that is not 3:2 is shown whole on the neutral ground. The design page shows a stored image in its own proportions. Width and height are recorded on `CatalogImage` and carried in the address. The shop's static `/keepsakes/*.webp` pictures look as before | `DesignCard.tsx`, `src/app/design/[slug]/page.tsx`, `src/app/page.tsx` |
| SS-M4 | Proof, layers and save are refused when any character would be drawn in a stand-in font, and the message names the characters. The font registry is asked first (admin-only `POST /adm/admin/studio/glyphs`); a font it cannot check is checked in the browser. The seal's font is needed only while the seal is on | `glyphs/route.ts`, `glyph-check.ts`, `geometry.ts` |
| SS-M5 | Save is off while a save is in flight and while nothing changed since the last save. Each opening of the dialog makes a save key; the server refuses a second save with the same key (409, unique column `saveKey`). Result links open in a new tab. The browser warns before the page is left, and the Studio asks before switching to the classic stage, with unsaved work. "Save and start another" clears only after the server confirms | `SampleStudio.tsx`, `StudioWorkspace.tsx`, `save-sample.ts` |
| SS-M6 | No text draws nothing (no "Thi Bút" placeholder in the builder). A sample of images only is allowed. A sample with neither text nor image cannot be saved or published | `StudioWorkspace.tsx`, `SampleStage.tsx`, `save-sample.ts` |
| SS-L1 | Only files in the `catalog-images` folder are ever read, checked on each read | `catalogImages.ts` (`isCatalogImageObjectKey`) |
| SS-L2 | Product and publishing rules are checked before the image is uploaded. Uploads whose save never finished are removed, 10 at a time, once they are an hour old, each time the Admin Studio opens | `catalogImageStore.ts` (`sweepOrphanCatalogImages`) |
| SS-L3 | A picture that cannot be read answers 422, not 503 | `save-sample.ts` |
| SS-L4 | The server refuses products that are inactive, not in-house, or the custom keepsake product | `saveCatalogDesign.ts` (`checkSampleDesignInputs`) |
| SS-L5 | `ETag` on the public route, and the existing rate limiter (1,200 requests per address per 10 minutes) | `route.ts` |
| SS-L6 | The extra SVG is built only while the admin sample builder is showing | `StudioWorkspace.tsx` |
| SS-L7 | Keyboard: Tab and Shift+Tab select the images in order, then the brush text; arrows move; Shift+arrows (or + and -) resize; Delete removes an image; the stage shows focus | `SampleStage.tsx` |
| SS-L8 | Exports are capped at about 12 megapixels, with a note saying the resolution was reduced; an added image over 50 megapixels is refused | `geometry.ts`, `SampleStudio.tsx` |
| SS-L9 | No code change. "Faith & Blessings" stays on the public custom-request form, because that form lists every subcategory of every division from the same list, as it does for the other Living subcategories | `src/lib/custom-orders/request-form.ts` |
| SS-L11 | Comment corrected | `catalogImageStore.ts` |
| SS-L12 | The browser sends a PNG when it fits in 4 MB, so the server's re-writing is the only lossy step. A sample with large photos still goes as JPEG and is re-written once more | `SampleStudio.tsx` |

### Schema (migration `0006_catalog_images`, edited in place, additive)

`CatalogImage` gains `saveKey` (text, optional, unique) and an index on `(deletedAt, createdAt)`.

### What the founder must do

The same four steps as above (`prisma generate`, `migrate deploy`, optional seed, restart with `.next` deleted).

### Not yet tested by hand

Everything on screen, as above, and: the 304 answer and 5-minute life in a real browser and
behind the host's CDN, the rate limiter on the image route, the font check against the
deployed font files, the keyboard on the stage, the leave-page warning, and the orphan sweep
against real storage.

## As built: small pictures for the shop, the full-size file for print (CO-16)

The founder asked: "use thumbnail or smaller pixel when display on web/mobile. Higher pixel
for download for printing."

### What is stored for one saved sample (all private)

| File | What it is | Who gets it |
|---|---|---|
| Stored picture (`CatalogImage`, as before) | The Studio's 2000 px render | Nobody directly; display files are made from it. Sent only if a display file cannot be made |
| Display files | WebP, 480 / 960 / 1600 px wide, quality 80, never enlarged | Visitors, through `/catalog-image/<file>?w=<width>` |
| Thumbnail | WebP, 240 px wide | Visitors and admin lists, `?w=240` |
| Print original | Lossless PNG at print size (300 dpi where the piece allows, 12 megapixels at most), dpi written in the file, folder `catalog-originals` | Administrators only: "Download for print" |

Each display file, thumbnail, original and upload piece is one `CatalogImageVariant` row
(migration `0007_catalog_image_variants`: one new table, no foreign key, `0006` untouched).

### How it works

- **Public route.** `?w=` must be exactly 240, 480, 960 or 1600 (no `w` means 1600); anything
  else is "not found". Published-only, id-only lookup, 5-minute cache, ETag/304, `nosniff`
  and the rate limit are unchanged. The route reads only rows of kind `DISPLAY`/`THUMBNAIL`
  in folder `catalog-images`, so the original cannot be reached through it.
- **Making the files.** Right after "Save as sample", and again on first request if one is
  missing (older samples). One at a time per picture and width; the unique index settles two
  servers doing it at once.
- **Pages.** `CatalogPicture` / `CatalogThumb` use `next/image` with a loader that maps any
  layout width to one of the four. `sizes`, lazy loading and `priority` as before. The shop's
  own `/keepsakes/*.webp` pictures are unchanged.
- **Print original upload.** After the sample is saved, the Studio exports the stage as PNG
  at print size and sends it in 3.5 MB pieces (the host takes 4.5 MB a request) to
  `/api/admin/catalog-images/<id>/original`, then `/complete`. The server joins the pieces,
  checks PNG, pixel limits and that the shape matches the saved picture, writes it again from
  its pixels and stores it. If this fails the sample is still saved and the Studio says so.
- **Download for print.** Admin design list and the Studio's "saved" panel. Fetched in 4 MB
  pieces and saved with a safe file name; the plain address answers as an attachment.
- **Older samples.** No original exists: the button gives the stored picture with the note
  "Saved before print-quality export; re-save from the Studio for full resolution."
- **Customer proofs (`/r/<token>`).** The page shows a 1600 px WebP copy made on request;
  the stored proof file is unchanged.

### What the founder must do

1. `npx prisma generate`
2. `node --env-file=.env.local node_modules/prisma/build/index.js migrate deploy` (applies 0007)
3. Delete `.next` and restart the dev server.

### Not yet tested by hand

Nothing here was run against the image library (sharp), private storage, the database or a
browser: making the WebP files, the chunked upload and download, ranged reads from storage,
the `srcset` the browser really requests, and the proof display copy.

## As built: fixes after the picture-sizes review (`docs/CATALOG_IMAGE_VARIANTS_REVIEW.md`)

Where this section and the CO-16 section above disagree, this section is the current state.

| Finding | What changed |
|---|---|
| IV-M1 | If the record of sized files cannot be read (migration 0007 not applied, or the database refuses), a published picture is sent from the stored picture instead of "not found". One fixed log sentence, at most once a minute. |
| IV-M2 | `images.localPatterns` in `next.config.ts` lists only `/keepsakes`, `/gallery`, `/mockups`, `/hero`, `/uploads` and the logo, each with no query string. The image optimizer refuses `/catalog-image/`, `/r/` and every admin route. |
| IV-M3 | A sized file that cannot be made is remembered for 5 minutes (per picture and width) and at most two are made at once. What is sent instead is bounded: another recorded file of the picture (nearest width first, thumbnail last); the stored picture only if it is 1600 px wide or less; otherwise 404 cached for 60 seconds. Exception: the IV-M1 case above sends the stored picture (up to 2000 px from the Studio). |
| IV-M4 | A print original is accepted only (a) from the save that created the picture, proved by that save's key, within one hour, while the picture has none; or (b) from "Replace print original" on Catalog, Designs, after a confirmation. It must have the saved picture's shape and be at least as large as the widest shop file. A small piece whose 300 dpi export would be smaller is exported at the shop picture's size with a higher dpi written in the file. A replacement is logged with the picture's short id. |
| IV-L1, L2 | Every piece carries the whole file's size (`size=`). The server refuses a total over 48 MB before reading the body or storing anything, derives the number of pieces from the size (15 at most), requires each piece to have exactly its expected length, and refuses a later piece that declares another size or count. |
| IV-L3 | Recording a piece or an original and forgetting the one it replaces is one database transaction. |
| IV-L4 | A repeated "complete" for an upload that already stored the original answers success again. |
| IV-L5 | `CatalogImageVariant.imageId` is now a foreign key to `CatalogImage` with cascade delete. The clean-up also marks pictures that belong to a design but that no design lists any more (after 24 hours) and removes their files, and leaves upload pieces alone while their upload is still arriving. Not covered: a file written to storage whose database row was never inserted (the server stopped between the two); finding those needs a listing of the store. |
| IV-L6 | Left as it is: the public route's rate limit is per address (1200 per 10 minutes) and a width is one of four, so the work one visitor can cause is bounded; no per-picture limit was added. |
| IV-L7 | Stored pictures are plain `<img>` elements with a hand-written `srcset` whose descriptors are the true widths of the files (a 1000 px picture says `?w=1600 1000w`). Cart and checkout rows use the 240 px thumbnail, and the 480 px file on a 2x screen. The shop's own `/keepsakes` pictures still use `next/image`. |
| IV-L8 | The deprecated `priority` property is replaced by `preload` (next/image) and `loading="eager"` with `fetchPriority="high"` (stored pictures). |
| IV-L9 | The whole-file download address is removed; the print file is only ever fetched in pieces. |
| IV-L10 | The proof's display copy is stored once, privately, in `custom-request-proof-display/` under a name derived from the proof file's address, and read from there on later views. Removing a proof file removes the copy first. No copy is kept in memory. |
| IV-L11 | Which folder a stored file is in is read from the path of a private-store address (or a local key), never from the text of the whole address; other hosts and public stores are refused. |
| IV-L12 | Tests added for all of the above in `tests/catalog-image-variants.test.ts`. |

### Schema (migration `0007_catalog_image_variants`, edited in place; it had not been applied)

- `CatalogImageVariant.partsTotal` and `totalBytes`, both nullable integers.
- Foreign key `CatalogImageVariant.imageId` to `CatalogImage.id`, `ON DELETE CASCADE`.
- `CatalogImage` gains only the relation field in `schema.prisma`; its table is not altered.

The founder's three steps above are unchanged.

### Not yet tested by hand

As before, plus: the "Replace print original" button, the stored proof copy in the real
private store (a named, overwritable private file), the foreign key against existing rows,
and the `srcset` a real browser picks on a phone and on a desktop.

## As built: Phase 2, Personalized templates (CO-10, CO-11, CO-12)

Partly superseded: see "As built: fixes after the templates review" at the end.

Where this section and sections 1.C, 4, 8 or the Phase 2 table above disagree, this section
is the current state. Payments are still not built: `DEPOSIT_PAYMENT_BUILT` is `false` and
the gating is the Phase 1a gating, unchanged.

### What the founder does to turn a design into a template

1. Admin Studio: open the sample, "Layers for the editor". It downloads the layer pictures
   (`studio-images-layer.png`, `studio-brush-layer.png`) and a keepsake project file.
2. Prepare Films: open the project, check that exactly one image is marked as the customer
   photo, save the project file.
3. Catalog, Designs: open the design, "Personalized template".
4. Tick the sizes, choose single-sided, choose the project file, "Save template".
5. Upload each layer picture, choosing which layer it is from the list.
6. "Switch the template on". Refused, with every reason listed, unless: the design is
   published; the project has exactly one photo slot; every layer the project names is
   uploaded; at least one size is chosen; every chosen size is on sale, has dimensions and a
   price above zero.

Switching off returns the design's page to Buy Now. An edit that leaves an active template
incomplete (a size removed, a layer removed) switches it off by itself and says so.

### What the customer sees

- Design page, template on: the fixed price per size, "Personalize With Your Photo",
  "Custom Design" (opens `/custom/request?design=<slug>`), and no Buy Now. Decided on the
  server (`designButtons`); the cart action refuses the design too.
- `/design/<slug>/personalize`: size, one to three photos, an optional note, name, email,
  phone, three tick boxes. It says the wording cannot be edited. With deposits active it
  shows the deposit rule and the amount for the chosen size; otherwise one line that no
  payment is taken.
- Private link: "Fixed Price" instead of a quote table. With no payment key, "Accept and
  Start My Preview" stands in for the deposit. With deposits active the page says payment is
  being set up, exactly as for a custom request.
- When the preview is sent: "Approve", and "Use a Different Photo" with the rule, the amount
  and the free swaps left. A swap uploads the new photo from the link.

### Rules as coded

| Rule | Where |
|---|---|
| A request is created at `AWAITING_DEPOSIT` with version 1 of its price already `SENT` (one BASE line: the chosen size's own price, times the product's double-sided multiplier only for a double-sided template). No status was added. | `submit-personalized.ts`, `request-store.ts` |
| The price and the deposit are worked out on the server at submit time and written down (the quote row; the event's `priceMinor`, `depositPercent`, `depositMinor`). The form has no price field and refuses unknown fields. | `personalize-form.ts`, `submit-personalized.ts` |
| Caps: the custom form's caps, counted over both kinds of request (3 per address per hour, 3 per email per day, held for review, emergency stop), same limiter bucket, same honeypot. | `submit-personalized.ts`, the form's action |
| An unknown, hidden or unpublished design, a template that is off, and a template that is no longer complete all answer "not available". | `templates.ts` (`templateOfferForDesign`) |
| Photo swap: free while `freeSwapsUsed < freePhotoSwaps` (setting, default 1), whatever the deposit state. After that: with deposits not active it goes ahead and is not charged (the stand-in, as for a custom change); with deposits active it is refused with the payment sentence. Only free swaps are counted. | `workflow.ts` (`requestPhotoSwap`), `status.ts` (unchanged) |
| A swap is one conditional write: same status, same link, same latest preview, same free-swap count. It marks the earlier photos `replacedAt`, adds the new ones, claims their upload records, records a `DesignRequestChange` (`free`, `newPhotoId`) and an event. | `workflow-store.ts` (`moveStatus`, `photoSwap`) |
| The replacement photo must come as sealed tickets from the upload session the private page issued, with a valid link token. A photo already on any request is refused. | `swap-actions.ts`, `workflow.ts` |
| A Personalized request has no quote to write, send or withdraw, no brief to edit and no free-text change request. | `workflow.ts` |

### Schema (migration `0010_design_templates`, additive)

- `DesignTemplate` (one per design: `sides`, `sceneJson`, `notes`, `active`),
  `DesignTemplateSize` (template to `CatalogVariant`), `DesignTemplateAsset` (a private layer
  file, one per file name).
- Foreign key `DesignRequest.templateId` to `DesignTemplate.id`, `ON DELETE SET NULL`. The
  column has existed since `0005`; no column was added to any existing table.
- Deploy order: `npx prisma migrate deploy` first, then deploy (the build runs
  `prisma generate`). If the code goes live first the shop keeps working: a design whose
  template cannot be read keeps Buy Now, with one fixed log sentence a minute.

### Different from the plan

- The template page is at `/adm/admin/catalog/templates/<designId>`, reached from Catalog,
  Designs. There is no separate list of templates.
- The form is at `/design/<slug>/personalize` (the plan said `/personalize/<slug>`).
- Several sizes per template, each at its own catalog price. One project file serves all of
  them: the founder scales it in Prepare Films when making a preview.
- No editable text fields (`textFields` in section 8 is not built).
- "Open in editor with the template loaded" is not built. The request page links to the
  template's project file and layer pictures to download (one link each, no archive).
- Layer pictures go through the same upload checks as a customer photo: 4 MB each, and they
  are re-written by the image library (PNG or WebP), so they are for previews, not for print.
- The swap action lives in its own file (`src/app/r/[token]/swap-actions.ts`).
- The reminder and closing sweep for unanswered quotes also covers a Personalized request
  whose price was never accepted; its reminder email speaks of a "quote".
- A design already in a cart when its template is switched on can still be checked out:
  checkout was not touched.

### Not yet tested by hand

Nothing here was run against the database, private storage, the image library or a browser:
the migration against real rows, the template page and its uploads, the Personalized form
and its photo upload, the confirmation page, the swap from the private link, and the emails.

## As built: fixes after the templates review (`docs/PERSONALIZED_TEMPLATES_REVIEW.md`)

Where this section and "As built: Phase 2" above disagree, this section is the current
state. Payments are still not built (`DEPOSIT_PAYMENT_BUILT` is `false`); no price, ledger,
earnings or signature code was changed.

### What changed, finding by finding

| Finding | Now |
|---|---|
| PT-H1 held requests | A request held for review, of either tier, gets no reminder and no customer email, is not expired, and cannot be accepted, approved, changed or given a new photo through its link. A held link shows one sentence ("We have your request and will be in touch.") and serves no preview. The unpaid clock starts at release: releasing re-dates the price already recorded as sent and clears the reminder mark. In the store: `listAwaitingDeposit` and `markReminderSent` carry `heldAt: null`; every customer write and the unpaid close carry `expectNotHeld`. |
| PT-M1 template that cannot be sold | Three answers instead of two (`templateStandingForDesign`): no active template (Buy Now), an offer of the sizes that are on sale, priced above zero and have dimensions (the others are left out), or "being updated" when no size qualifies or the project or a layer is incomplete. "Being updated" shows `DESIGN_BEING_UPDATED` with Custom Design and no Buy Now. The cart and checkout refuse whenever the template is on. Buy Now returns only when the admin switches the template off: an edit that leaves an active template incomplete no longer switches it off, it warns. A failed read is "being updated" too, except when the template tables do not exist yet (migration not applied), which keeps Buy Now. The admin template page and the admin design list show "Template is on, but Medium cannot be sold: no dimensions." |
| PT-M2 design already in a cart | Checkout start refuses a cart line, and a direct checkout from a personalization session, whose design has an active template (`assertNoPersonalizedTemplateDesigns`, beside `assertPhysicalItemsMadeInHouse`), with `CART_HAS_PERSONALIZED_DESIGN`. The gallery checkout has no catalog design and needs no check. |
| PT-M3 swap cap | New setting `maxPhotoSwapsPerOrder` (default 3, 1 to 10, the free ones included, not below the free count). It applies whether or not deposits are active. Past it the link says "For more changes, please contact us". The admin's request page has "Allow one more photo change" (`grantPhotoSwap`, event `PHOTO_SWAP_GRANTED`). |
| PT-M4 replacement upload | The private page issues a swap session sealed with the request id and the hash of the link it was opened with, valid 30 minutes (`issueSwapUploadSession`). The upload route accepts it only while that request can still take a photo under that link (`swapUploadStillOpen`), photos only, three per session. The swap accepts no other session; the two forms refuse a swap session. After a swap, photos replaced before the set just replaced are deleted from storage (`pruneReplacedPhotos`): the photos in use and the previous set are kept. |
| PT-M5 text and snapshot | The deposit percent, free changes and cap are written on the request at submit (`termsSnapshot`, both forms) and read from it on the link and in admin (`requestTerms`, `photoSwapStanding`); a request older than the columns falls back to the settings. A cost for a further photo change is stated only when one would be charged (deposits active and paying built). With deposits active and paying not built the page and form say "Payment is being set up; we will email you" and do not ask to confirm the price. A Personalized reminder says "your order" (`PERSONALIZED_UNPAID_REMINDER`). The sentences that were in `submit-personalized.ts` and `personalize-form.ts` moved to `customer-text.ts`. |
| PT-L1 | A template's sizes are re-checked against the design's products on every read (`onDesign`), so also at submit. |
| PT-L2 | The three template routes call the admin guard before awaiting `params`. |
| PT-L3 | Migration 0010 clears a dangling `templateId` before adding the foreign key. |
| PT-L4 | Left at Next's default 1 MB for a server action body; a project file is far smaller. Documented at the action. |
| PT-L5, PT-L6 | "found 2" documented as unreachable today; `.` and `..` are refused as layer names; two uploads of one new name at once no longer end in an error. |

Not changed: PT-L7 (the request page shows the template as it is today), PT-L8 (a
Personalized request is cancelled, not declined), PT-L9 (the received page renders for any
slug, showing nothing without the sealed cookie), PT-L10 (a template can be double-sided).

### Schema (still migration `0010_design_templates`, edited in place, not yet applied)

- `CustomOrderSettings.maxPhotoSwapsPerOrder` (integer, default 3).
- `DesignRequest.depositPercentAtSubmit`, `freePhotoSwapsAtSubmit`, `maxPhotoSwapsAtSubmit`
  (nullable integers) and `extraPhotoSwaps` (integer, default 0).
- One row change: a non-null `DesignRequest.templateId` that points at no template is set
  to null before the foreign key is added.
- The custom order pages read the new columns, so they fail until the migration is applied.
  Apply it before deploying.

### Not yet tested by hand

As above: nothing was run against the database, storage or a browser. New and untested by
hand: the migration's clean-up and added columns, the "being updated" page, the checkout
refusal, the swap cap and the admin's extra change, the swap session at the upload route,
and the deletion of superseded photos.

## As built: request context in the Studio and editor (CO-16)

Branch: `feat/request-to-studio`. No migration. Nothing here changes checkout, pricing, the
ledger, payments, the public Studio or any customer-facing page. The plan's rule holds: the
address carries the request id only, read on the server behind the admin guard.

(An earlier section of this file is also headed "CO-16"; it describes picture sizes. This
section is the CO-16 of the task table: the Design and Prepare Films buttons.)

### What was built

| Part | What | Where |
| --- | --- | --- |
| Buttons | **Design** and **Prepare Films** on a custom order open the Admin Studio and the keepsake editor with `?request=<id>`. The "later phase" note is replaced | `custom-orders/[id]/page.tsx` |
| Reading the request | The id must be one well-formed id. No id: the tool opens as before. A malformed or unknown id, or a database that cannot answer: the tool opens without a request and shows one sentence. Never an error page | `src/lib/custom-orders/tool-context.server.ts` (after `requireAdmin()` on both pages) |
| What a tool is told | Request number, the customer's name as given (as the request page shows it), tier, status, size with real dimensions, sides, names, date, language, wording, the customer's notes, the stored files (id, kind, pixel size, replaced or not), and for Personalized the template (title, whether its project is usable, its layer file names). Not passed: email, phone, link, prices, private notes, storage keys | `src/lib/custom-orders/tool-context.ts` |
| Request panel | The same panel in both tools: the brief, "Copy the wording", thumbnails of photos and references, "Back to the request". Replaced photos are marked "do not use"; references are marked inspiration only | `src/components/admin/RequestContextPanel.tsx` |
| Studio: size | The sample stage opens in the request's piece size (a catalog size with real dimensions, or the custom size). The size panel still changes it | `SampleStudio.tsx` |
| Studio: wording | The phrase box starts **empty** (no sample phrase, and the customer's wording is never typed in for the admin). A wording of one line and at most 200 characters has a "Use this wording" button with a sentence saying what pressing it does; a longer or multi-line wording is copied by hand. See "Where the wording goes" below | `StudioWorkspace.tsx`, `SampleStudio.tsx`, `studioStartingPhrase` |
| Studio: pictures | "Add to stage" on a photo or reference loads it through the admin-only file route (`/api/admin/custom-orders/<id>/files/<fileId>`, no caching) and adds it like a file from the computer. The 3-image limit applies | `SampleStudio.tsx` |
| Studio: proof | "Attach proof to this request" sends the stage (2000 px, PNG, or JPEG if the PNG is over the 4 MB upload limit) to the existing proof route, front or back. It goes through `addProofImage`: only while the request is In design, stored unsent, replacing an unsent image of the same side. No status changes and no email: **Send design** is still pressed on the request | `SampleStudio.tsx`, `api/admin/custom-orders/[id]/proofs/route.ts` (answers JSON when asked for it; the form post is unchanged) |
| Editor: size and name | Prepare Films opens in the request's piece size, with the request number as the project name (never a customer name: it is printed on the border label) | `KeepsakeEditor.tsx` |
| Editor: pictures | "Add as the customer photo" / "Add as an image" load a stored file into the tab's memory. When the project has a photo slot, "Use in the photo slot" puts the photo there | `KeepsakeEditor.tsx` |
| Editor: Personalized | "Load the template" opens the template's stored project and attaches its fixed layer pictures by file name (asking first if a project is open). Then "Use in the photo slot" places the customer's photo | `KeepsakeEditor.tsx`, `matchTemplateLayers` |

The editor still stores nothing on the server and makes no request of its own; the reads above
are in the shared panel's helpers and are reads only. The Studio builder now makes three
requests instead of two (the third is the proof attach).

### Still done by hand

- Design images from Prepare Films: download the preview there, then upload it under Design on
  the request. Only the Studio attaches directly.
- A Personalized template in a size other than the one it was drawn for: the editor says so
  after loading; set the size and scale the blocks.
- A template layer whose file name does not match a block in the project: the message names
  it; attach it by hand.
- The wording goes into the Studio only when "Use this wording" is pressed (or it is pasted by hand); a wording longer than one line or 200 characters is always pasted by hand.
- The Studio panel shows the status as it was when the page opened. If the request left
  In design since, the attach is refused with the workflow's own sentence; reload to see it.
- Sending the design, moving the order status and every email: on the request page, as before.

### Hand tests for the founder

1. Open a Custom request that is In design. Press **Design**. The Studio shows "Request TB-…"
   with the brief; the piece size button shows the request's size; the stage has no text and
   "Attach proof" is disabled. Press "Use this wording": the wording appears on the stage.
2. Press "Add to stage" on the customer's photo. It appears under the brush text.
3. Press "Attach proof to this request". Go back to the request: the image is under "Ready to
   send", the status is unchanged, and no email was sent. Attach again: it replaces the first.
4. Open a request that is not In design and press **Design**: the attach button is disabled
   and says why.
5. Press **Prepare Films**. The size and project name match the request. Add the photo as the
   customer photo; download the preview.
6. On a Personalized request, press **Prepare Films**, then "Load the template", then "Use in
   the photo slot". Check the layers are attached and the photo is in the slot.
7. Change the address to `?request=abc`, then to a well-formed id that does not exist: the
   tool opens with the "could not be found" sentence, not an error page.
8. Signed out, open `/api/admin/custom-orders/<id>/files/<fileId>`: Not found.

### Where the wording goes (RS-M1)

The shared Studio does two things with whatever is in its phrase box, without being asked:
it makes a `PersonalizationSession` row holding the text (`ensureStudioSessionAction`), and it
posts the text to `/api/personalization/analyze`, which writes it to that session and to the
phrase knowledge table (`CulturalKnowledgeService.storeGenerated`, table `PhraseKnowledge`).
Neither is covered by the custom-order retention rules or limited to admins.

That table **is read back for other visitors**: `CulturalKnowledgeService.lookup` matches on
the normalized text, input type and target language only. It has no user or session column in
the match, so anyone who types the same text later is answered from the stored row. They get
back the text they typed and the stored interpretation, so nothing is revealed to someone who
does not already know the wording; but the row, including `displayInput`, stays in a shared
table with no link to the request and no deletion when the request's files are deleted.

So, opened from a request, the Studio now starts with an empty phrase box and a session with
no text; an empty box runs no text check. The wording enters the box only when the founder
presses "Use this wording" (the sentence beside it says the phrase is then stored outside the
request) or pastes it. That system itself is unchanged. Skipping the session and analyze calls
for a request-opened Studio was not done: those calls live in hooks shared with the public
Studio, the drawn text comes from the analysis result for every treatment other than "keep
original", and nothing here could be tried in a browser to show the Studio still works
without them.

### Fixes after review (`docs/REQUEST_TO_STUDIO_REVIEW.md`)

Where this table and the sections above disagree, this table is the current state.

| Finding | What changed |
| --- | --- |
| RS-M1 | The wording is no longer passed as `initialText`. Phrase box empty on opening; "Use this wording" button with a plain sentence; see above |
| RS-M2 | The "public Studio gets no request" test reads `src/app/create/page.tsx` and `src/app/create/[sessionId]/page.tsx`, checks that they render the Studio with `isAdmin={false}`, and fails if either names a request |
| RS-M3 | The editor test is reworded to what is true (the editor's own files make no request) and pins the exact helpers it imports from the request panel. A new test holds the panel's helpers to two `fetch` calls with no method and no body, and the editor's addresses to `/api/admin/custom-orders/<id>/files/<fileId>` and `/api/admin/design-templates/<designId>/{project,files/<assetId>}` |
| RS-L1 | A photo the customer replaced is shown greyed with "The customer replaced this photo. It cannot be added." No button; the handlers and the fetch helper refuse it too |
| RS-L2 | After "Load the template" the project name is "<request number> · <template name>" |
| RS-L3 | While a template loads the editor below the request panel is `inert`; at the end, whatever is attached then (not at the click) is freed |
| RS-L4 | Opened from a request the stage has no sample phrase; "Attach proof" stays disabled until there is wording or an image, and says so |
| RS-L5 | JSON answers from the proof route: 400 bad input, 404 no such request, 409 not (or no longer) in design, 413 too large, 503 private storage down. The form post still redirects with the same sentences |
| RS-L6 | Not changed, known: each 144 px thumbnail loads the full stored picture, uncached, and "Add" downloads it again. A thumbnail size on the admin file route would need the image library on that route |
| RS-L7 | The panel shows the name as the customer gave it, as the admin's request page already does (`Customer` field). It is not cut to a first word, which for a Vietnamese name is the family name |
| RS-L8 | The disabled-attach hint ends "If the status has changed since, reload this page." |


## As built: Buy Now design by upload (12 Dec 2026)

The founder asked for a way, in admin Catalog, to upload a finished artwork and have it become
a Buy Now design as it is, with no editing in the Studio or the editor. Built on branch
`feat/design-help` (commit `6f09e40`), reviewed (`docs/UPLOADED_DESIGN_REVIEW.md`) and fixed
the same day; this section describes the state after the fixes. Nothing here has been run
against a database, file storage or a browser.

### What the founder does

1. Catalog, Designs, "New Buy Now design from an image" (there is a link on the Catalog product
   page). Title, optional description, collection and category, product, the image file (JPEG,
   PNG or WebP, up to 48 MB), and the tick box "I made this artwork or have the right to sell
   it on a product." Saving is refused without the tick.
2. Before saving, the form shows a print check for each size of the chosen product.
3. "Save as a hidden draft" stores the picture and the print file and creates the design
   hidden. The sizes are then checked against the stored print file. A size is switched on by
   itself only when the artwork's shape matches it.
4. In the list, the design has an "Uploaded artwork: sizes" panel. For each size: a tick box,
   the check, and, where the shape differs, the choice "Fit whole artwork (clear margin around
   it)" or "Fill and trim (about N% cut from the sides / top and bottom)". "Save sizes" stores
   it. Below it: the instruction for the person who prints each size (also as a text file),
   "Replace image", and the usual "Download for print".
5. The founder publishes with the existing "Published on the storefront" box. Publishing is
   refused while no size is switched on.

### Rules

| Subject | Rule | Where |
|---|---|---|
| The picture is not edited | It is drawn once at a size and stored. No text, filter or background is added. A picture taken sideways by a camera is turned upright. How it sits on a size of another shape is the founder's choice per size, and the shop says so | `UploadDesignForm.tsx` |
| The shop's picture | Made in the browser: long side at most 2000 px, JPEG for a JPEG, PNG for a PNG or WebP (which may have see-through parts), under 4 MB. On the server it is checked by its first bytes, decoded and written again by the same store as a Studio sample, kept privately, and served through `/catalog-image` in the usual widths. Camera data (place, device) is not carried over | `uploadedDesign.ts`, `uploadedDesignStore.ts`, route `api/admin/catalog/designs/upload` |
| The print file | A lossless PNG at the picture's own pixel size, sent in parts through the existing print-original route with the save key, within one hour, same shape as the shop's picture. Never enlarged, never cropped. A picture over 5000 px on a side or 12.5 million pixels is made smaller to fit those existing limits, and the form says so | `printOriginalClient.ts` (unchanged), `printTargetSize` |
| Different from the request | The request said a JPEG stays the same bytes. It does not: the existing print-original store accepts a PNG only, so a JPEG is decoded once and kept as a PNG from then on (no further loss; a larger file) | |
| Print check | For each size, with the piece turned portrait or landscape, whichever keeps more of the picture: the share of the picture that filling the piece would cut away, and the pixels per inch both ways (whole artwork inside the piece; artwork filling the piece) | `printFit` |
| On by default | Only when at most 3% would be trimmed (a rounding margin: "the shape matches") and there are at least 150 pixels per inch. Every other size starts off | `PRINT_WHOLE_TRIM_SHARE`, `PRINT_MIN_PPI` |
| Example | A 1600 × 2400 picture: Medium (4 × 6 in) matches, on. Small (square) would lose 33%, Large (6 × 8 in) 11%, Extra Large (8 × 10 in) 17%: all three off until the founder switches one on and chooses how the artwork sits | `tests/uploaded-design.test.ts` |
| Switching a size on | In the sizes panel, with the choice per size: "Fit whole artwork" (the default; nothing is trimmed, a margin is left) or "Fill and trim". A size under 150 pixels per inch the way it sits can be switched on and carries a warning each time. A size with no stored dimensions cannot be switched on | `judgeSizes`, designs page |
| What can be bought | A design of kind `ARTWORK` shows, prices and sells only its switched-on sizes. With no record it has no size. The cart refuses another size; checkout refuses again before any money moves (409), by kind and by record. Designs of the other kinds are not limited | `keepsakeCatalog.ts`, `uploadedDesignReads.ts`, `actions/cart.ts`, `CheckoutService.ts` (`assertUploadedDesignSizesOffered`) |
| Never published with nothing to buy | "Save sizes" with none ticked is refused on a published design ("Unpublish it first, or leave one size on"). If a published uploaded design has no size on for any other reason (its record is missing or cannot be read, its product lost its sizes), the shop treats it as not published: it is left out of lists and its page is "not found". It never shows the quote wording. The admin row says so | `setUploadedDesignSizes`, `uploadedDesignIsShown`, `keepsakeCatalog.ts` |
| Kind | `Design.imageKind = "ARTWORK"` (the column is text; no change to the table). Only the upload can create it. The catalog form cannot turn a design into one, turn one back, or change its picture | `saveCatalogDesign.ts` |
| Replace image | Same checks and the tick box again. The address, title, category and product stay. The design keeps showing and selling its earlier picture and print file until the new picture is stored, its print file is stored, and its sizes are judged; then one database step switches the cover, the record (picture, print-file size, judgement) and writes the history row. If the replacement is abandoned or any step fails, nothing changes for customers. A published design is not switched to a picture that would leave it with no size on. The new picture is judged afresh (the choices made for the earlier picture are not carried over) | `saveUploadedDesign`, `completeUploadedDesign`, `switchImage` |
| The judgement going out of date | Saving a size in Catalog (its dimensions, or on and off) checks again every uploaded design on that product. Saving an uploaded design in the catalog form checks it again for the products chosen, and publishing needs a size on in that judgement. A size whose dimensions are as judged keeps its state; a new or changed size starts from the default. The panel also shows when the stored judgement is for other sizes than the product has now, with a "Check sizes again" button | `planUploadedRejudge`, `rejudgeUploadedDesignsOfProduct`, `judgementIsStale` |
| One way to change the print file | "Replace print original" is not shown on an uploaded design, and neither is "Personalized template". "Replace image" is the one path: it judges again and asks for the tick again. (The print-original route itself still accepts a replacement for such a picture from a hand-made request by a signed-in admin; only the button is gone) | designs page |
| No Personalized template | Saving or switching on a template for an uploaded design is refused: "This design was made from an uploaded image and is sold as it is…". An uploaded artwork has no place for a customer's photo, and a template's sizes are not limited by this feature | `templates.ts` |
| Access | The route and all three actions check the admin session first; the route also checks the request came from this site and stops reading at the size cap. No rate limit: the neighbouring admin upload routes have none | |

### What a customer sees

| Where | English | Vietnamese |
|---|---|---|
| Label on the picture (lists and design page) | Artwork | Hình thiết kế |
| Under the picture | This is the artwork on your piece. Made to order. | Đây là hình thiết kế trên sản phẩm của quý khách. Làm theo đơn đặt hàng. |
| Beside a size the founder set to "Fill and trim" | Edges are trimmed to fit this size. | Mép hình được cắt bớt cho vừa kích thước này. |
| Beside a size set to "Fit whole artwork" whose shape differs | The whole artwork, with a margin around it. | Toàn bộ hình, có khoảng trống xung quanh. |
| Under Buy Now, when every size on offer shows the whole artwork (unchanged sentence) | Buy Now ships this artwork exactly as shown. Custom Design adds your own photos, names and wording, with a proof for your approval before production. | Mua ngay: quý khách nhận đúng mẫu như hình. Thiết kế riêng: thêm ảnh, tên và lời chữ của chính quý khách, kèm bản thiết kế để quý khách duyệt trước khi sản xuất. |
| Under Buy Now, when any size on offer is trimmed | Buy Now ships this artwork. Choose a size to see how it fits. Custom Design adds your own photos, names and wording, with a proof for your approval before production. | Mua ngay: quý khách nhận mẫu này. Xin chọn kích thước để xem hình nằm trên sản phẩm như thế nào. Thiết kế riêng: thêm ảnh, tên và lời chữ của chính quý khách, kèm bản thiết kế để quý khách duyệt trước khi sản xuất. |
| Cart, a size that is not on (only by a hand-made request) | This design is not available in the selected size | Mẫu này không có ở kích thước quý khách chọn. |
| Checkout, a size switched off since it was added | An item in your cart is no longer available in the size you chose. Remove it and choose another size. | Một sản phẩm trong giỏ hàng không còn đặt được ở kích thước quý khách đã chọn. Xin quý khách bỏ sản phẩm đó và chọn kích thước khác. |
| Checkout, the record cannot be read just now | We could not check an item in your cart just now. Please try again in a moment. | Chúng tôi chưa kiểm tra được một sản phẩm trong giỏ hàng. Xin quý khách thử lại sau giây lát. |

The picture itself is the same on every size: the shop does not draw the artwork trimmed or
with its margin (not built; the line beside the size says it). Only the switched-on sizes are
shown, and "From" is the lowest price among them.

### The rights tick box: what is recorded

Every tick is one row of table `DesignUploadEvent` with kind `RIGHTS`: the admin user's id,
the sentence as shown, the time, the picture it was ticked for, and the design when it exists
already (a replacement). Rows are only ever added; nothing updates or removes one. The row is
written before the design is created or changed, and if it cannot be written the save fails
and the stored picture is removed. Table `DesignUpload` (one row per design) carries a copy of
the latest tick for the picture the design shows, which the sizes panel displays. The same
history table has a `REPLACED` row for each replacement that took effect and a `SIZES` row
each time sizes are judged, checked again or chosen; each is written in the same database
step as the change it records, so a failed history write fails the action.

### Migration 0017 (`0017_uploaded_designs`)

Two new tables, nothing altered, no foreign keys. It was changed in place by the review fixes
(a `sizes` column holding the judgement per size in place of `forcedVariantIds`; history rows
whose design may be empty; kind `RIGHTS` in place of `CREATED`; an index on the picture). That
is safe only because 0017 has not been applied anywhere: it exists on this branch alone, the
branch has not been pushed, and the founder had not been given steps for it. If 0017 was
applied by hand between the two commits, tell Claude before migrating again.

Without it: the upload form is replaced by "Uploading a design needs database migration 0017
(uploaded designs). Apply it, then reload this page. Nothing was stored."; the route answers
the same sentence and stores nothing; every other page, the cart and checkout work as before.

### Fixes after review (`docs/UPLOADED_DESIGN_REVIEW.md`)

| Id | What changed |
|---|---|
| UD-M1 | "Replace image" no longer touches the design until the new print file is stored and judged; then one step switches everything. "Save sizes" with none ticked is refused on a published design. An uploaded design with nothing to buy is left out of lists and its page is "not found"; the admin row shows a notice |
| UD-M2 | Default rule tightened from "at most 15% trimmed" to "at most 3%". For any other size the founder chooses "Fit whole artwork" or "Fill and trim" per size; the choice is stored with the judgement and the shop says it beside the size. Note reworded without "printed". "Exactly as shown" is replaced on a design with a trimmed size. The admin form no longer says nothing is cropped. Print instructions per size are shown and downloadable; the print file is not cropped |
| UD-L1 | Checkout limits by kind as well as by record: kind `ARTWORK` with no record sells in no size. Tested by running the guard |
| UD-L2 | A read error that is not "table missing" refuses only a cart that holds an uploaded design, with status 503 and "We could not check an item in your cart just now. Please try again in a moment." Other carts proceed. If neither the kinds nor the records can be read, the cart waits too |
| UD-L3 | Not changed, noted: the guard runs when a checkout is started. A payment session already open can complete within its window (30 minutes) after a size is switched off or the image replaced. When Stripe is built, the webhook must check again and flag such an order (see the payments note below) |
| UD-L4 | The judgement stores the dimensions each size was judged for. Sizes are checked again when a size is saved and when the design is saved in the catalog form; publishing uses that judgement. "Check sizes again" on the panel |
| UD-L5 | A replacement is one database step (history row, record, cover). Sizes are not judged when the record is for another picture than the design shows |
| UD-L6 | Every rights tick is its own row, only ever added. A failed history write fails the action |
| UD-L7 | Not changed, noted: the browser makes both files, and the server checks the print file's type, pixel limits, shape and minimum size, not that it is the same picture as the shop's. A signed-in admin with a modified client could send two different pictures of one shape. "Download for print" lets the founder look before publishing |
| UD-L8 | The clean-up of unused files now also runs when Catalog, Designs opens (a small batch, as on the Admin Studio page): pictures no design was given after an hour, including an abandoned "Replace image"; pictures a design no longer lists after a day. Uploaded drafts older than 30 days that were never published are listed on the page. Deleting a design is not built (nothing in the site deletes one safely), and the page says so |
| UD-L9 | The readers behind the shop, the cart and checkout take the database as an argument (`uploadedDesignReads.ts`) and are run in tests against stand-ins: sizes on and off, no record, table missing, a client without the tables, a failed read, and designs that are not uploads |
| UD-L10 | This section and the Vietnamese text list corrected (five sentences were announced and four listed; "266" was 267; the clean-up's conditions) |
| UD-L11 | "Replace print original" is not shown on an uploaded design |
| Question 5 | A Personalized template on an uploaded design is refused for now |

Payments note (for when Stripe is built): the order webhook should re-check, for each line of
a design of kind `ARTWORK`, that the size is still switched on and that the design still shows
the picture the order was placed against, and mark the order for the founder's attention when
not. No code now.

### Not built

- A separate "display picture" (a different picture for the shop than the one printed, for
  example a photo of the finished piece). The label is one per design, so a second picture
  would be labelled "Artwork" too; it needs its own decision.
- The shop's picture drawn per size (trimmed, or with its margin). The line beside the size
  says it instead.
- Cropping of the print file. The founder gets the whole artwork and the instruction per size.
- More than one uploaded picture per design. Vietnamese title and description are typed
  afterwards in the design's own form.
- A rate limit on the upload route. A server-side refusal of "Replace print original" for an
  uploaded design's picture (the button is hidden).
- Deleting a draft.
- Keeping a JPEG's own bytes as the print file (see "Different from the request").
- The lists of designs offered inside the custom request form are not filtered for an uploaded
  design with no size (the shop's own lists and the design page are).

### The founder's steps, in order

1. Apply the migrations up to the newest (`0017_uploaded_designs`), in order.
2. `npx prisma generate`
3. `rm -rf .next`
4. `npm test` on the Mac (everything should pass there).
5. Restart the site (`npm run dev`, or redeploy).

### Hand tests for the founder

1. Before migration 0017: Catalog, Designs shows the migration sentence in place of the form;
   every existing design, the shop, the cart and checkout behave as before.
2. After it: upload a 1600 × 2400 JPEG with the tick. The design appears hidden, with only
   Medium ticked.
3. Try to save without the tick: refused, nothing stored.
4. Publish it. The shop shows "Artwork", the note, one size, and "exactly as shown".
5. "Download for print" gives a PNG of 1600 × 2400.
6. Tick Large with "Fit whole artwork", save: the shop offers Large with "The whole artwork,
   with a margin around it." and still says "exactly as shown".
7. Tick Small with "Fill and trim", save: the shop shows "Edges are trimmed to fit this size."
   on Small, and the sentence under Buy Now becomes "Buy Now ships this artwork. Choose a size
   to see how it fits."
8. Untick every size on the published design, save: refused. Unpublish, untick, save: allowed;
   publishing again is refused while no size is on.
9. "Replace image" on the published design with a different picture: while it uploads, the
   shop still shows and sells the earlier picture; afterwards the same address shows the new
   one. Start a replacement and close the page before it finishes: nothing changes.
10. In Catalog, change Medium's dimensions and save: the notice says the uploaded designs were
    checked again, and Medium is off on the design unless the shape still matches.
11. Upload a photo taken with a phone: the stored files carry no place or device data.
12. Upload a file over 48 MB, and a text file renamed `.jpg`: both refused.
13. Open "Personalized template" by its address for an uploaded design and save: refused.
