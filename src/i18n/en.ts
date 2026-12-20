/**
 * English sentences of the customer pages. This file defines the keys; src/i18n/vi.ts must
 * carry exactly the same ones (the type check fails otherwise).
 * "{name}" marks a value filled in by fill() in src/i18n/dictionaries.ts.
 */
export const en = {
  meta: {
    homeTitle: "ThiBút — Art Beyond the Surface",
    homeDescription:
      "Personalized clear keepsake gifts, recognition pieces and interior décor. Buy a ready-made design or commission a custom composition from your own photos and words.",
  },
  language: {
    switchLabel: "View this page in English",
    // The one-time line is always drawn from the Vietnamese sentences (it speaks to a
    // Vietnamese reader on an English page), so the next two are not read in English today.
    dismiss: "Dismiss",
    regionLabel: "Language",
  },
  header: {
    shop: "Shop",
    artists: "Artists",
    verseLibrary: "Verse Library",
    howItWorks: "How It Works",
    businessPartners: "Partners",
    browseDesigns: "Browse designs",
    ordersAria: "Orders and downloads",
    orders: "Orders & Downloads",
    cartAria: "Cart ({count} items)",
    openMenu: "Open menu",
    closeMenu: "Close menu",
    closeNavigation: "Close navigation menu",
    siteNavigation: "Site navigation",
    navigation: "Navigation",
    primaryNav: "Primary",
    mobileNav: "Mobile",
  },
  footer: {
    tagline: "Crystal-look keepsakes with Vietnamese verse and your own photos, made to order.",
    navLabel: "Footer",
    shop: "Shop",
    artists: "Artists",
    artistApply: "Apply as an artist",
    customDesign: "Custom Design",
    verseLibrary: "Verse Library",
    howItWorks: "How It Works",
    businessPartners: "Partners",
    legal: "Legal",
    terms: "Terms",
    support: "Support",
    rights: "© {year} Thi Bút. All rights reserved.",
    motto: "Meaning Before Strokes · 詩筆",
  },
  home: {
    eyebrow: "ThiBút · Art Beyond the Surface",
    title: "Your Photo. Our Design. Your Approval.",
    lead: "Clear keepsake gifts, recognition pieces and décor, made to order from artwork, poetry and your own photos.",
    shopDesigns: "Shop Designs",
    customDesign: "Custom Design",
    threeCollections: "Three Collections",
    ourCollections: "Our Collections",
    explore: "Explore",
    featured: "Featured Designs",
    howItWorks: "How It Works",
    howItWorksLead: "No custom piece is produced until you have seen the design and said yes.",
    step1Title: "1. Choose or Send",
    step1Body:
      "Buy a ready-made design as shown, or send your photos, names and wording for a custom design.",
    step2Title: "2. We Design It",
    step2Body:
      "For custom orders a ThiBút designer composes the artwork and checks every face and every spelling.",
    step3Title: "3. You Approve",
    step3Body:
      "You review a digital proof. Only approved custom artwork is produced, quality-checked and shipped.",
    fullProcess: "See the Full Process",
  },
  card: {
    from: "From {price}",
    byQuotation: "By quotation",
    conceptRender: "Sample design",
    /** On a design whose picture is the uploaded artwork itself (not a picture of a piece). */
    artwork: "Artwork",
  },
  notFound: {
    badge: "404 · Unwritten Scroll",
    title: "Page Not Found",
    body: "The scroll or artwork you are looking for has been moved or has not yet been inscribed.",
    explore: "Explore Thi Bút",
    custom: "Custom Keepsakes",
  },
  error: {
    eyebrow: "Studio Notice",
    title: "We couldn't load this page.",
    body: "A temporary issue prevented this view from rendering. Your artwork and cart remain preserved.",
    digest: "Digest: {digest}",
    tryAgain: "Try Again",
    home: "Return Home",
  },
  globalError: {
    pageTitle: "Unexpected Error | Thi Bút",
    badge: "System Interruption",
    title: "Something interrupted the studio.",
    body: "Your saved designs and orders remain intact. Please retry loading this view or return to the home page.",
    reference: "Reference: {digest}",
    tryAgain: "Try Again",
    home: "Return Home",
  },
  // ── Phase L2: the shopping pages (docs/LANGUAGE_VERSIONS_L2_TEXT.md) ──────────────────
  /** The shop's fixed size and side words. A size is stored by its English name. */
  sizes: {
    small: "Small",
    medium: "Medium",
    large: "Large",
    extraLarge: "Extra Large",
    oneSize: "One size",
    singleSided: "Single-sided",
    doubleSided: "Double-sided",
  },
  pageMeta: {
    notFound: "Not Found",
    divisionTitle: "ThiBút {name} — Clear Keepsake Art",
    verseTitle: "Verse Library — Blessings and Messages in Vietnamese and English",
    verseDescription:
      "Curated verses, blessings and messages for weddings, parents, grand openings, new homes, remembrance and recognition, in Vietnamese and English.",
    howTitle: "How It Works — Buy Now or Custom Design",
    howDescription:
      "Two ways to order from ThiBút: buy a ready-made design as shown, or commission a custom design with a proof you approve before production.",
    customTitle: "Custom Design — Your Photo, Our Design, Your Approval",
    customDescription:
      "Send your photos and wording. A ThiBút designer composes a personalized clear keepsake, you approve the proof, then we produce and ship it.",
    cartTitle: "Your Cart",
    cartDescription: "Review the pieces in your cart before checkout.",
  },
  shop: {
    metaTitle: "Shop All Designs — ThiBút",
    metaDescription:
      "Every ThiBút design in one place: clear keepsakes with Vietnamese verse and calligraphy, made to order. Browse by collection or see them all.",
    eyebrow: "ThiBút Shop",
    title: "Shop",
    lead: "Every design in one place. Choose a collection, or browse them all.",
    collectionsHeading: "Collections",
    allDesignsHeading: "All Designs",
    empty: "The first designs are being prepared. You can commission a custom piece today.",
  },
  /** Artist profiles and the artist line on designs (step 2a-2 of docs/PHASE2_PLAN.md). */
  artists: {
    metaTitle: "Artists — ThiBút",
    metaDescription:
      "Meet the Vietnamese artists whose hand-made calligraphy, art and illustration Thi Bút reproduces to order.",
    eyebrow: "ThiBút Artists",
    title: "Artists",
    lead: "Vietnamese calligraphers, painters and illustrators. Every work here was made by hand by the artist and is reproduced to order.",
    empty: "The first artists are joining soon. Until then, browse the shop’s own designs.",
    browseShop: "Browse the Shop",
    works: "{count} works",
    oneWork: "1 work",
    noWorksYet: "Works coming soon",
    applyLead: "Are you a Vietnamese artist? You can apply to sell reproductions of your hand-drawn work here.",
    applyCta: "Apply as an artist",
    filterLabel: "Filter the artists",
    filterAll: "All",
    filterStyles: "Style",
    filterSpecialties: "Specialty",
    filteredHeading: "Artists: {name}",
    filteredEmpty: "No artist is listed under {name} yet.",
    styleMetaTitle: "Vietnamese {name} artists — ThiBút",
    styleMetaDescription:
      "Vietnamese artists who work in {name}. Every work is drawn by hand by the artist and reproduced to order by Thi Bút.",
    specialtyMetaTitle: "Vietnamese artists for {name} — ThiBút",
    specialtyMetaDescription:
      "Vietnamese artists whose hand-drawn work suits {name}, reproduced to order by Thi Bút.",
    stylesLabel: "Style",
    specialtiesLabel: "Specialty",
    profileMetaTitle: "{name} — Artist at ThiBút",
    profileMetaDescription: "Hand-made work by {name}, reproduced to order by Thi Bút.",
    basedIn: "Based in {place}",
    about: "About the artist",
    linksHeading: "Find {name} elsewhere",
    website: "Website",
    copyLink: "Copy link to this page",
    linkCopied: "Link copied",
    copyFailed: "Copy this address: {url}",
    handMadeHeading: "Made by hand",
    handMadeStatement:
      "Every work on this page was made by hand by {name}. Nothing here was generated by AI. Thi Bút reproduces each work to order, and the artist keeps the rights to it.",
    worksHeading: "Works by {name}",
    worksEmpty: "{name}’s first works will be here soon.",
    allArtists: "All artists",
    by: "By {name}",
    handMadeMark: "Hand-made artwork, reproduced",
    handMadeNote: "Made by hand by the artist. Thi Bút reproduces it to order; it was not generated by AI.",
    aboutCardTitle: "About the artist",
    viewProfile: "View {name}’s page",
    moreFrom: "More from {name}",
  },
  artistApply: {
    metaTitle: "Apply as an artist — ThiBút",
    metaDescription:
      "Vietnamese artists: apply to sell reproductions of your hand-drawn calligraphy, art and illustration through Thi Bút.",
    eyebrow: "For artists",
    title: "Apply as an artist",
    lead: "Thi Bút reproduces hand-drawn work by Vietnamese artists to order. You send a digital copy of each work; we make, sell and ship the pieces. One work can sell many times, and you keep the original and the rights to it.",
    notAccount:
      "This is an application, not an account. We read every application ourselves and reply by email. We cannot promise that your work will sell.",
    closed: "Applications are not open just yet. This page will open soon.",
    sectionAbout: "About you",
    name: "Your name",
    nameHelp: "As you sign your work.",
    email: "Email address",
    emailHelp: "We reply to this address. It is never shown on the site.",
    city: "City (optional)",
    country: "Country (optional)",
    sectionWork: "Your work",
    styles: "Style (tick at least one)",
    specialties: "Specialty (optional)",
    bio: "A short introduction",
    bioHelp: "A few sentences about you and your work, in English or Vietnamese. Plain text, 20 to 2,000 characters.",
    website: "Your website (optional)",
    links: "Where we can see your work (up to 5 links)",
    linksHelp: "Full addresses starting with https://, one in each box.",
    linkLabel: "Link {n}",
    samples: "Sample pictures (up to {max})",
    samplesHelp:
      "Photos or scans of work you drew by hand. JPEG, PNG or WebP, up to 4 MB each. They are kept private and are seen only by Thi Bút.",
    samplesOff: "Picture upload is not available right now. Please give us links to your work instead.",
    sectionConfirm: "Please confirm",
    consentHand:
      "Every work I send is drawn by hand by me, on paper or on a tablet. None of it is generated by AI.",
    consentRights:
      "I hold the rights to the work I send. If Thi Bút accepts it, I will license it to Thi Bút non-exclusively and keep the rights myself.",
    consentTranslate:
      "I agree that Thi Bút may use an automated translation tool on my titles, descriptions and bio, and that a person checks the result before it is published.",
    submit: "Send application",
    sending: "Sending…",
    waitForUploads: "Please wait until your pictures have finished uploading.",
    errName: "Enter your name (2 to 80 characters).",
    errEmail: "Enter an email address we can reply to.",
    errPlace: "City and country must each be 60 characters or fewer.",
    errStyles: "Tick at least one style.",
    errBio: "Write a short introduction (20 to 2,000 characters).",
    errWebsite: "The website must be a full address starting with https://.",
    errLinks: "Each link must be a full address starting with https://.",
    errWork: "Add at least one sample picture or one link to your work.",
    errSamples: "A sample picture has expired or could not be read. Reload the page and add your pictures again.",
    errTooManySamples: "Add at most {max} sample pictures.",
    errConsent: "Please tick all three confirmations.",
    errCheck: "Please check the marked fields and send again.",
    errNotSaved: "Your application could not be saved. Please try again in a few minutes.",
    errTooMany: "Too many tries. Please try again later.",
    errRefused: "We cannot take this application right now. Please try again tomorrow, or write to us.",
    receivedMetaTitle: "Application received — ThiBút",
    receivedTitle: "Thank you. Your application is in.",
    receivedBody:
      "We read every application ourselves and reply to the email address you gave. Nothing is published and no account is created until we have written to you.",
    backToArtists: "See the artists",
  },
  artistEmails: {
    greeting: "Hello,",
    greetingNamed: "Hello {name},",
    receivedSubject: "We received your application to Thi Bút",
    receivedHeading: "Your application is in",
    receivedBody:
      "Thank you for applying to sell your hand-drawn work through Thi Bút. We read every application ourselves and will reply to this address. Nothing is published and no account is created until we have written to you.",
    declinedSubject: "About your application to Thi Bút",
    declinedHeading: "About your application",
    declinedBody:
      "Thank you for applying to Thi Bút and for showing us your work. We are not able to take your application forward at this time. You are welcome to apply again later.",
    declinedNoteIntro: "A note from us:",
    approvedSubject: "Your application to Thi Bút was accepted",
    approvedHeading: "Your application was accepted",
    approvedBody:
      "Thank you for applying. We would be glad to carry your hand-drawn work on Thi Bút. We will write to you again about the next steps, including how you will sign in. Nothing of yours is published yet. We cannot promise that your work will sell.",
  },
  collection: {
    categoriesHeading: "Categories",
    designsHeading: "Designs",
    emptyDivision:
      "The first {name} designs are being prepared. You can commission a custom piece today.",
    emptyCategory:
      "Ready-made {name} designs are coming soon. You can commission a custom piece today.",
    startCustom: "Start a Custom Design",
    workFrom: "For a custom design we work from: {inputs}",
  },
  design: {
    home: "Home",
    alternateView: "{title}, alternate view {number}",
    renderNote:
      "Sample design. Yours is made with your own photo, and you approve it before we make it.",
    renderNoteMadeToOrder: "Sample design. This piece is made to order.",
    artworkNote: "This is the artwork on your piece. Made to order.",
    personalizeButton: "Personalize With Your Photo",
    customDesignButton: "Custom Design",
    personalizeButtonsNote:
      "Personalize keeps this design exactly as shown and adds your photo, at a fixed price. Custom Design changes the wording, layout or size, and is quoted.",
    personalizePriceNote: "Shipping and tax are added when you order.",
    /**
     * A Personalized design whose own form is not open (its template is on but cannot be
     * sold just now): the page shows a starting price, the sizes, what happens next and one
     * button to ask for it. The quote and approval steps are `custom.steps` 3 and 5, word for
     * word, so the promises are said once. `fromPrice` takes the lowest price in the price list.
     */
    madeToOrderTitle: "Made to order for you",
    fromPrice: "From {price}",
    priceOnRequest: "Price on request",
    listPriceNote: "List prices by size, single-sided. Your quote confirms the price for your piece.",
    nextStepsTitle: "What happens next",
    sendDetailsStep: [
      "Send your details",
      "Tell us what goes on your piece: your logo, link or photos, and the wording you would like.",
    ],
    requestFreeNote: "Asking is free. We reply by email with a quote.",
    quoteOnly: "This piece is made to your dimensions and priced by quotation.",
    notOnline: "This design is not available to buy online yet.",
    /** Shown in place of Buy Now while the admin has online payments switched off. */
    paymentsClosedNote:
      "Online ordering is not open yet. Send us a request for this design and we will reply by email.",
    requestThisDesign: "Request This Design",
    requestQuote: "Request a Quote",
    /**
     * How this design is made (src/lib/catalog/materialFinish.ts). Shown as one line:
     * "Material and finish: Clear acrylic, UV printed". `materialNotSet` is the text for a
     * design whose material and finish have not been chosen yet.
     */
    materialLabel: "Material and finish",
    materialNotSet: "Confirmed before your piece is made",
    material: {
      RESIN: "Clear cast resin",
      ACRYLIC_UV_PRINT: "Clear acrylic, UV printed",
      ACRYLIC_ENGRAVED: "Clear acrylic, laser engraved",
    },
  },
  purchase: {
    size: "Size",
    sides: "Artwork sides",
    singleSided: "Single-Sided",
    doubleSided: "Double-Sided",
    shippingNote: "Shipping and tax are calculated at checkout.",
    buyAria: "Buy {title} now for {price}",
    adding: "Adding…",
    buyNow: "Buy Now",
    customWithPhotos: "Custom Design With Your Photos",
    note: "Buy Now ships this artwork exactly as shown. Custom Design adds your own photos, names and wording, with a proof for your approval before production.",
    addFailed: "Unable to add this item to your cart.",
    /**
     * Only on a design made from an uploaded image. Beside a size whose shape differs from
     * the artwork's: its edges are cut there, or it is shown whole with a margin.
     */
    sizeTrimmed: "Edges are trimmed to fit this size.",
    sizeMargin: "The whole artwork, with a margin around it.",
    /**
     * Only on a design made from an uploaded image (admin, Catalog, Buy Now): it is sold as it
     * is, so the page offers Buy Now alone and says so directly under the button. Founder's
     * wording, 17 December 2026. `asIsFitNote` follows it when the artwork is trimmed, or shown
     * with a margin, on a size on offer.
     */
    asIsNote: "Sold as is. This piece is made exactly as shown, with no changes.",
    asIsFitNote: "Choose a size to see how the artwork sits on it.",
    /** In place of `note` when any size on offer trims the artwork. */
    noteArtworkTrimmed:
      "Buy Now ships this artwork. Choose a size to see how it fits. Custom Design adds your own photos, names and wording, with a proof for your approval before production.",
  },
  /** What the cart says when an item cannot be added. Keys are matched in cartErrors.ts. */
  cartErrors: {
    invalid: "Invalid cart item payload",
    sizeUnavailable: "Selected size is unavailable",
    notAvailable: "This item is not available right now",
    designUnavailable: "This design is unavailable",
    templateRefused:
      "This design is made with your photo. Choose Personalize With Your Photo on its page.",
    notInProduct: "This design is not available in the selected product",
    sizeNotOffered: "This design is not available in the selected size",
    tooMany: "Too many cart requests. Please wait a moment and try again.",
    addFailed: "Unable to add item to cart",
    /** While online payments are switched off. The same words as checkout.refusals.notOpen. */
    notOpen:
      "Online payment is not open yet. Please email support@thibut.com and we will help you place your order.",
  },
  verse: {
    badge: "Vietnamese · English",
    title: "Verse Library",
    lead: "Blessings, wishes and messages for your piece. Each language has its own wording, chosen for meaning rather than translated word for word.",
    /** By verse id (src/lib/custom-orders/verses.ts). */
    occasions: {
      "wedding-love": "Wedding & Love",
      "parents-gratitude": "Parents & Gratitude",
      "grand-opening": "Grand Opening",
      "new-home": "New Home",
      "tan-gia-dai-cat": "New Home Blessing",
      "tan-gia-hung-thinh": "New Home Blessing",
      "an-cu-lac-nghiep": "New Home Blessing",
      "gia-dao-binh-an": "New Home Blessing",
      "phuc-loc-man-duong": "New Home Blessing",
      "gia-hoa-van-hung": "New Home Blessing",
      "phu-quy-cat-tuong": "New Home Blessing",
      "phuc-man-gia-dinh": "New Home Blessing",
      "couplet-dai-cat-vinh-hoa": "New Home Couplet",
      "couplet-don-loc-don-tai": "New Home Couplet",
      "couplet-an-cu-hanh-thong": "New Home Couplet",
      "couplet-nha-la-noi-de-ve": "Home & Family",
      "verse-nang-binh-minh": "New Home Verse",
      memorial: "Memorial",
      recognition: "Recognition",
    },
    ctaTitle: "Use a Verse, or Write Your Own",
    ctaBody:
      "With a Custom Design you can choose one of these, edit it, supply your own message, or leave the piece without text.",
  },
  how: {
    badge: "Made to Order",
    title: "How It Works",
    lead: "Every ThiBút piece is a clear keepsake made to order, in resin or in acrylic depending on the design. There are two ways to order.",
    waysAria: "Ways to order",
    buyName: "Buy Now",
    buySummary: "A ready-made design, exactly as shown.",
    buySteps: [
      "Choose a design from Personal, Business or Living.",
      "Select a size and single or double-sided artwork.",
      "Add to cart and pay.",
      "We produce your piece to order.",
      "We quality-check, pack and ship it with tracking.",
    ],
    buyNote: "Unchanged catalog artwork does not need a proof.",
    buyCta: "Shop Designs",
    customName: "Custom Design",
    customSummary: "A composition made from your photos, logo and words.",
    customSteps: [
      "Choose a design as inspiration, or start from scratch.",
      "Send your photos or logo and the names, dates and wording.",
      "Submit and pay. Design work begins after payment.",
      "A designer prepares a proof and checks likeness and spelling.",
      "You approve, or request changes. One revision round is included.",
      "Only the approved artwork is produced, checked and shipped.",
    ],
    customNote: "Nothing personalized is manufactured without your approval.",
    customCta: "Start a Custom Design",
    stagesTitle: "From Order to Delivery",
    stages: [
      ["Order submitted", "We record your configuration, uploads and requirements."],
      ["Designing", "A designer prepares artwork from approved assets."],
      ["Internal review", "We verify likeness, spelling, dimensions and print feasibility."],
      ["Proof ready", "You receive a picture of your design."],
      ["Approved", "Your approval locks the exact production artwork."],
      ["In production", "Your piece is being made, in resin or acrylic depending on the design."],
      ["Quality control", "We inspect alignment, finish, dimensions, bubbles and damage."],
      ["Shipped", "Packed, dispatched and tracked."],
    ],
    stagesNote: "The design, review and approval stages apply to Custom Design orders.",
  },
  custom: {
    title: "Custom Design",
    tagline: "Your photo. Our design. Your approval.",
    startingFrom: "Starting from:",
    lead: "Send us your photos and your words. A ThiBút designer composes the artwork for a clear keepsake, and nothing is produced until you approve the proof.",
    startOrder: "Start a Custom Order",
    seeSamples: "See sample designs",
    formatsTitle: "Choose Your Format",
    singleName: "Single-Sided",
    singlePriceNote: "Base price for your chosen size",
    singleSummary: "One custom design on the front.",
    singlePoints: [
      "One composed artwork",
      "Your photo, names, date and wording",
      "Digital proof before production",
    ],
    doubleName: "Double-Sided",
    doublePriceNote: "Of the single-sided price for the same size",
    doubleSummary: "Two custom designs, front and back.",
    doublePoints: [
      "Two composed artworks",
      "A different photo or message on each side",
      "Digital proof of both sides before production",
    ],
    madeFor: "Made for",
    occasions: ["Wedding", "Family", "Memorial", "Another occasion"],
    pricingTitle: "Sizes & Pricing",
    colSize: "Size",
    pricingNote:
      "Illustrative launch prices. Custom Design is quoted for your piece and includes a digital proof; other sizes are possible and cost more.",
    stepsTitle: "How a Custom Order Works",
    steps: [
      [
        "Choose product and size",
        "Pick single-sided or double-sided, a size, and the occasion: wedding, family, memorial, or something else.",
      ],
      [
        "Upload photos and personalization",
        "Send your portraits with the names, dates and wording you would like, and tell us whether the text should be in English or Vietnamese.",
      ],
      [
        "Quote",
        "We send a quote. Design starts once you accept it. If a deposit applies, your quote says so before you pay anything.",
      ],
      [
        "We design your artwork",
        "A Thi Bút designer composes the piece by hand, checks faces and spelling, and prepares a picture of your design.",
      ],
      [
        "Review and approve",
        "You receive a digital proof to approve. You can ask for changes; if a change carries a charge, you are told the amount before we redo the design. Nothing is produced until you approve.",
      ],
      [
        "Production and shipping",
        "Only approved artwork goes into production. Every piece is quality-checked before it ships.",
      ],
    ],
    readyTitle: "Ready to Begin?",
    readyBody:
      "Tell us your format, size and occasion and add your photos. We reply with a quote.",
    ask: "Ask a Question",
  },
  cart: {
    emptyTitle: "Your cart is empty",
    emptyBody:
      "Browse ready-made designs to buy now, or commission a custom design from your own photos.",
    browse: "Browse Designs",
    customDesign: "Custom Design",
    pastOrders: "View Past Orders",
    title: "Your Cart",
    countOne: "{count} item, made to order",
    countMany: "{count} items, made to order",
    addAnother: "+ Add Another Design",
    sizePrefix: "Size {size}",
    placement: "Placement: {placement}",
    unit: "{option} · Unit: {price}",
    decrease: "Decrease quantity of {title}",
    increase: "Increase quantity of {title}",
    editInStudio: "Edit in Studio",
    remove: "Remove",
    removeAria: "Remove {title} from cart",
    productBlanks: "Product Blanks & Placement",
    personalization: "Calligraphy Personalization",
    licence: "Artist & Font License",
    subtotal: "Subtotal",
    shipping: "Estimated US Flat Shipping",
    total: "Estimated Total",
    checkout: "Proceed to Secure Checkout",
    secure: "Encrypted Checkout · Made to Order",
    /** Shown in place of the checkout button while online payments are switched off. */
    paymentsClosed:
      "Online payment is not open yet. To order what is in your cart, send us a request or email support@thibut.com and we will help you.",
    requestInstead: "Send a Request",
  },
  // ── Batch A: information pages (docs/LANGUAGE_VERSIONS_A_TEXT.md) ─────────────────────
  /** The site's default title, description and shared-link card (src/app/layout.tsx). */
  site: {
    titleDefault: "Thi Bút | Clear Keepsakes with Vietnamese Verse",
    description:
      "Thi Bút makes clear keepsakes to order, in resin or acrylic, with Vietnamese verse, calligraphy and your own photos: gifts for family, weddings and remembrance, recognition pieces and décor.",
    cardDescription: "Made-to-order clear keepsakes with Vietnamese verse and your own photos.",
    organization:
      "Thi Bút makes clear keepsakes to order, in resin or acrylic, with Vietnamese verse, calligraphy and customers' own photos.",
  },
  /** Spoken text of a cart or checkout picture that can no longer be shown. Read with the
   *  foundation's sentences, because the cart and checkout belong to different sections. */
  thumb: {
    unavailable: "{alt} (picture no longer available)",
  },
  support: {
    metaTitle: "Support & Help Center",
    metaDescription:
      "Help with Thi Bút orders: photos, verses, proofs, order status, shipping and business orders.",
    badge: "Help & Assistance",
    title: "Support",
    lead: "Need help with your Thi Bút?",
    intro: "Questions about photos, wording, proofs or an order in progress? Start here, or email us.",
    processTitle: "How Custom Orders Work",
    processBody:
      "See the six steps from sending your photos to approval and shipping, with sizes and prices.",
    processLink: "See the Process",
    contactTitle: "Contact Support",
    contactBody:
      "Email us about an order, a design or a date you need a piece by. Include your request number and the email address you used. Keep your order link private: anyone who has it can open your order.",
    contactButton: "Contact Thi Bút Support",
    commonTitle: "Common Questions",
    topics: [
      {
        title: "Buy Now, Personalized and Custom",
        body: "Buy Now ships a design as shown. Personalized puts your photo into a ready design. Custom is designed for you and quoted first.",
      },
      {
        title: "Your Photos",
        body: "Send JPEG, PNG or WebP files up to 4 MB each. The sharper and better lit the photo, the better the finished piece.",
      },
      {
        title: "Verses & Wording",
        body: "Choose a verse from the Verse Library or send your own words. We check Vietnamese spelling and tone marks with you on the proof.",
      },
      {
        title: "Proofs & Approval",
        body: "For Personalized and Custom orders you see the design before we make it. Nothing is made until you approve it.",
      },
      {
        title: "Order Status",
        body: "Each Personalized or Custom order has a private link, sent by email, that shows where your design and your order stand.",
      },
      {
        title: "Shipping",
        body: "Every piece is made to order. Shipping cost is shown at checkout before you pay. Email us if you need a piece by a certain date.",
      },
      {
        title: "Business Orders",
        body: "Recognition pieces and gifts in quantity, with your logo and wording. See Business Partners or email us for a quote.",
      },
    ],
  },
  about: {
    metaTitle: "About Thi Bút — Meaning Before Style",
    metaDescription:
      "What the name Thi Bút means, and how we turn names, verses and family photos into made-to-order clear keepsakes.",
    eyebrow: "About Thi Bút",
    headingLine1: "Words carry meaning.",
    headingLine2: "Strokes give them character.",
    lead: "Thi Bút turns names, verses and family photos into clear keepsakes, made to order.",
    // {name} is the brand name, drawn with its language marked for screen readers.
    nameQuestion: "What does {name} mean?",
    thi: "Poetry",
    but: "Pen · Brush",
    together: "Together, {name} evokes the poetic brush: words expressed through artistic strokes.",
    wordsBecomeArt: "Words Become Art.",
    wordsBody:
      "A name can carry identity. A phrase can carry conviction. A family name can carry history. Thi Bút gives those words a visual form.",
    howTitle: "How it works",
    steps: [
      { title: "Choose or Describe", body: "Pick a ready-made design, or tell us the piece you have in mind." },
      { title: "Send Your Words and Photos", body: "A name, a date, a verse, and the photos that matter to you." },
      {
        title: "Approve the Design",
        body: "For personalized and custom pieces, you see the design before we make it.",
      },
      { title: "Made One at a Time", body: "Each piece is made individually, to order." },
    ],
    principleTitle: "Meaning Before Style.",
    principleLead: "Beautiful lettering means little if the words are wrong.",
    principleBody:
      "So the words come first. On personalized and custom pieces, you see the design and approve it before we make it.",
    checksTitle: "How each piece is made",
    checks: [
      "Made to order",
      "Made one piece at a time",
      "Personalized and custom pieces are made only after you approve the design",
    ],
    closing: "What will your words become?",
    startCustom: "Start a Custom Order",
    browse: "Browse Designs",
  },
  partners: {
    metaTitle: "Business Partners — Recognition and Client Gifts",
    metaDescription:
      "ThiBút works with real estate agents, builders, salons, wedding planners, photographers, funeral homes, HR teams, schools, sports organizations and interior designers.",
    badge: "ThiBút Business",
    title: "Business Partners",
    lead: "Made-to-order recognition pieces and client gifts for organizations that mark milestones on behalf of the people they serve.",
    contact: "Contact Us",
    whoTitle: "Who We Work With",
    who: [
      "Real estate agents and builders",
      "Wedding planners and photographers",
      "Salons and local businesses",
      "Funeral homes",
      "HR departments and schools",
      "Sports organizations",
      "Interior designers",
    ],
    whatTitle: "What Partners Order",
    what: [
      "Closing gifts with the home, family name and date",
      "Grand opening pieces with your logo and a prosperity verse",
      "Awards, retirement and years-of-service recognition",
      "Reception artwork and branded décor",
    ],
    plannedNote:
      "Partner accounts with saved logos, approved templates, volume pricing and bulk recipient lists are planned. Today, partner orders are arranged directly with our team by email.",
    browse: "Browse Business Designs",
  },
  orders: {
    metaTitle: "Your Orders",
    metaDescription: "Orders placed from this browser, with their production and shipping status.",
    signedInAs: "Signed in as {email}",
    browserSession: "Orders From This Browser",
    title: "Your Orders",
    lead: "Orders you placed from this browser, with their production and shipping status.",
    emptyTitle: "No orders here yet",
    emptyBody:
      "Orders you place appear here with their production and shipping status. A Personalized or Custom order has its own private link, sent by email.",
    browse: "Browse Designs",
    customDesign: "Custom Design",
    placed: "Placed {date}",
    tracking: "Tracking: {tracking}",
    total: "Total",
    itemFallback: "Made-to-order piece",
    productFallback: "Keepsake",
    sizePrefix: "Size {size}",
    digitalMeta: "4500 × 5400 px · 300 DPI PNG file",
    revoked: "(Revoked)",
    download: "300 DPI PNG",
    /** The order's state, by the code the database stores. */
    status: {
      PENDING_PAYMENT: "Pending payment",
      PAID: "Paid",
      PROCESSING: "Processing",
      PARTIALLY_FULFILLED: "Partially fulfilled",
      FULFILLED: "Fulfilled",
      COMPLETED: "Completed",
      CANCELLED: "Cancelled",
      REFUNDED: "Refunded",
      PARTIALLY_REFUNDED: "Partially refunded",
    },
    /** The making and shipping state, by the code the database stores. */
    fulfilment: {
      PENDING: "Pending",
      PROCESSING: "Processing",
      IN_PRODUCTION: "In production",
      SHIPPED: "Shipped",
      DELIVERED: "Delivered",
      CANCELLED: "Cancelled",
      FAILED: "Failed",
    },
  },
  checkout: {
    metaTitle: "Secure Checkout",
    title: "Secure Checkout",
    lead: "Review your items and server-verified pricing before payment.",
    qty: "Qty: {count}",
    madeToOrder: "Made to order · catalog artwork as shown",
    digitalMaster: "Instant 4500×5400 px @ 300 DPI Master",
    printMaster: "Print-Ready 4500×5400 px @ 300 DPI Master",
    meaningTitle: "Cultural Meaning & Romanization",
    inputPhrase: "Input Phrase",
    script: "Calligraphy Script ({type})",
    romanization: "Romanization",
    meaning: "Cultural Meaning",
    snapshot: "Immutable Snapshot",
    summary: "Order Summary",
    royalty: "Artwork License Royalty",
    personalization: "AI & Brush Personalization",
    digitalLine: "High-Res Digital Master (300 DPI)",
    madeToOrderItems: "Made-to-order items",
    merchandise: "Merchandise & Print Production",
    shipping: "Shipping",
    tax: "Estimated Tax",
    total: "Total (USD)",
    secure: "Stripe Encrypted · Server-Verified Quote",
    noteCatalog:
      "Each piece is made to order. Production begins after payment, and you will receive tracking details when it ships.",
    noteFrozen:
      "By completing this purchase, your personalization version and license terms are permanently frozen on your order record and cannot be altered after checkout.",
    pay: "Pay with Card",
    preparing: "Preparing Secure Session...",
    payFailed: "Unable to initiate checkout. Please try again.",
    networkError: "Network error while connecting to checkout.",
    emptyCustom: "Custom Keepsakes",
    viewCart: "View Cart",
    backToCart: "Back to Cart",
    returnToStudio: "Return to Studio",
    // Shown on a Vietnamese page for a refusal that has no wording of its own below.
    /** The checkout page while online payments are switched off; the body is refusals.notOpen. */
    paymentsClosedTitle: "Online Payment Is Not Open Yet",
    emptyGenericTitle: "Checkout Is Not Available",
    emptyGenericBody: "We could not prepare this checkout. Please try again later, or reach us through the Support page.",
    /**
     * What the Pay button says on a Vietnamese page when the payment route refuses. The
     * route answers in English only, so the page chooses by the answer's status and, for the
     * route's fixed sentences, by exact match (src/i18n/checkoutText.ts). An English page
     * shows the route's own sentence; these English lines are the same reasons in plain words.
     */
    refusals: {
      itemUnavailable: "One item in your cart is not available right now",
      sizeNotOffered:
        "An item in your cart is no longer available in the size you chose. Remove it and choose another size.",
      sizeCheckFailed: "We could not check an item in your cart just now. Please try again in a moment.",
      tooMany: "Too many checkout attempts. Please wait a moment, then try again.",
      notOpen:
        "Online payment is not open yet. Please email support@thibut.com and we will help you place your order.",
    },
    /**
     * Why checkout cannot start. The English title and message are exactly the ones
     * src/app/shop/checkout/checkoutLoader.ts returns (tests/language-versions-a.test.ts checks).
     */
    empty: {
      cartEmpty: {
        title: "Your Cart Is Empty",
        message: "There are no active items ready for checkout in this cart.",
      },
      otherSession: {
        title: "Session Unavailable",
        message: "This cart belongs to a different browser session. Please return to your active cart.",
      },
      itemUnavailable: {
        title: "Item Unavailable",
        message: "One or more cart items are no longer available for fulfillment.",
      },
      noSession: {
        title: "No Active Checkout Session",
        message:
          "Select a personalized calligraphy piece in the Studio or review your cart before proceeding to payment.",
      },
      pricing: {
        title: "Pricing Unavailable",
        message: "Unable to compute authoritative pricing for the selected item.",
      },
    },
  },
  checkoutResult: {
    metaTitle: "Order Confirmation",
    metaDescription: "Verify your Thi Bút payment confirmation and fulfillment status.",
    thankYou: "Thank You",
    thankYouBody:
      "If you have just completed a payment, your confirmation email has the details of your order. To see an order on this page, open it in the browser you ordered with.",
    myOrders: "My Orders",
    home: "Return Home",
    notFoundTitle: "Order Not Found",
    notFoundBody:
      "We could not verify an order matching this checkout link. If you recently completed a payment, please check your confirmation email or review your order history.",
    notCompletedTitle: "Payment Not Completed",
    notCompletedBody: "Order {order} currently has status {status}. No production job has been dispatched.",
    returnToCart: "Return to Cart",
    customKeepsakes: "Custom Keepsakes",
    confirmedTitle: "Payment Confirmed",
    confirmedBody: "Your order {order} ({total}) has been verified and locked for fulfillment.",
    downloadReady: "Instant 300 DPI Archival Download Ready",
    downloadItem: "Download {title} (PNG)",
    digitalFallback: "300 DPI Digital Master",
    orderReference: "Order Reference",
    itemFallback: "Made-to-order piece",
    totalPaid: "Total Paid",
    history: "Order History",
    continue: "Continue Exploring",
    confirmingTitle: "Confirming Your Payment",
    confirmingPaid:
      "Stripe reported payment received for order {order} ({total}). We are finalizing your order now.",
    confirmingWaiting: "Order {order} ({total}) is currently awaiting payment confirmation from Stripe.",
    orderStatus: "Order Status",
    pendingSettlement: "Pending Payment Settlement",
    orderNumber: "Order Number",
    refresh: "Refresh Status",
  },
  /** Terms and Legal stay in English (decision D5); these are the frame around them. */
  legalPages: {
    termsTitle: "Terms of Service",
    termsDescription: "The rules that protect creators, customers, and Thi Bút.",
    legalTitle: "Legal & IP Policy",
    legalDescription:
      "Create with respect. Learn about Thi Bút's intellectual property, trademark, and copyright policies.",
    // Drawn on the Vietnamese page only.
    englishApplies: "This page is written in English, and the English text is the one that applies.",
  },
  // ── Batch B: the request path (docs/LANGUAGE_VERSIONS_B_TEXT.md) ─────────────────────
  // The promises about deposits, approval and photos are not here: they live in
  // src/lib/custom-orders/customer-text.ts (English) and customer-text.vi.ts (Vietnamese).
  requestPage: {
    metaTitle: "Start a Custom Order",
    metaDescription:
      "Tell us the size, the occasion, your wording and your photos. We reply with a quote, and nothing is made until you approve the design.",
    badge: "Made to Order",
    title: "Start a Custom Order",
    lead: "Tell us what you have in mind. We reply with a quote, and nothing is made until you approve the design.",
    howLink: "How a custom order works",
    /** Shown above the form when it was opened from a design's page (?design=<slug>). */
    chosenDesignLabel: "Your request is about this design",
    chosenDesignNote: "It is attached below as your reference. Tell us what should go on yours.",
  },
  requestForm: {
    honeypot: "Website",
    pieceHeading: "The piece",
    division: "What is it for?",
    occasion: "Occasion",
    occasionOther: "Something else",
    size: "Size",
    sizeOrientationNote: "Sizes are width × height; a piece can be made portrait or landscape.",
    sizeOther: "Other size",
    width: "Width",
    height: "Height",
    unit: "Unit",
    inches: "inches",
    millimetres: "millimetres",
    sizeLimits: "We make {limits}. Custom sizes cost more and take longer.",
    /** The word between the smallest and the largest size: "3 x 3 in to 8 x 10 in". */
    limitsTo: "to",
    sides: "Sides",
    sidesSingle: "Single-sided: one design on the front",
    sidesDouble: "Double-sided: a design on the front and on the back",
    wordsHeading: "Words",
    names: "Names (optional)",
    date: "Date to show (optional)",
    verseLegend: "Verse or message",
    verseNone: "No text",
    verseLibrary: "Choose from our verse library",
    verseTyped: "Write my own",
    verse: "Verse",
    wording: "Your wording",
    wordingHint: "Line breaks are kept as you type them. Up to {max} characters.",
    language: "Language on the piece",
    languageEn: "English",
    languageVi: "Vietnamese",
    languageBoth: "Both",
    photosHeading: "Photos and references",
    uploadsUnavailable:
      "Photo upload is not available right now. You can still send your request, and we will ask for your photos by email.",
    photos: "Photos to appear in the piece (up to {max})",
    photosHint:
      "JPEG, PNG or WebP, up to {size} each. Larger photos are made smaller in your browser before they are sent.",
    photoLabel: "Photo {n}",
    referenceLabel: "Reference image {n}",
    added: "{label}: added",
    addedReference: "{label}: added (inspiration only)",
    remove: "Remove",
    referencesLegend: "References (up to {max} in total)",
    referencesHint: "Show us what you like: one of our designs, or an image of your own.",
    referenceUpload: "Upload a reference image",
    referenceNote: "We create an original design inspired by your reference. It will not be an exact copy.",
    uploading: "Uploading…",
    notes: "Anything else we should know (optional)",
    notesHint: "What you want, and what to change in a reference.",
    aboutHeading: "About you",
    customerName: "Your name",
    email: "Email address",
    phone: "Phone (optional)",
    beforeHeading: "Before you send",
    depositHeading: "How the deposit works",
    consentRights:
      "I have the right to use the photos, logos, words and reference images I send. Thi Bút may decline a request.",
    consentPhoto: "Thi Bút may use my photos to design and make this order only. They are not used for marketing.",
    /** {terms} is the link below; {ending} comes from customer-text (formTermsEnding). */
    termsSentence: "I agree to the {terms}{ending}",
    termsLink: "terms (opens in a new tab)",
    /**
     * Under the terms tick box of a form whose wording is not English (the Terms page is in
     * English only). An English form does not show it; this is the sentence the Vietnamese
     * one says.
     */
    termsLanguageNote: "The terms are in English only, and the English text is the one that applies.",
    submit: "Send my request",
    tooManyPhotos: "You can send at most {max} photos.",
    tooManyReferences: "You can attach at most {max} references.",
  },
  /** What the server answers when a form is refused. Marks are filled by the server. */
  formErrors: {
    /** For a check that has no sentence of its own (shown on a Vietnamese page only). */
    fieldInvalid: "Please check this field.",
    checkFields: "Please check the marked fields.",
    /** The form's wording is not the one the server draws now (consent-text.ts). */
    reloadAndSend: "This page has changed since you opened it. Please reload the page and send again.",
    notSaved: "We could not save your request just now. Please try again.",
    division: "Choose what the piece is for.",
    occasion: "Choose an occasion.",
    occasionsChanged:
      "The list of occasions changed while this form was open. Reload the page and choose the occasion again.",
    size: "Choose a size.",
    sizeUnavailable: "That size is not available. Choose another.",
    unit: "Choose inches or millimetres.",
    sizeNotANumber: "Type the width and the height as numbers, for example 5 and 7.",
    sizeTooSmall: "That size is smaller than we can make.",
    sizeTooLarge: "That size is larger than we can make.",
    sizeProblemWithLimits: "{problem} We make {limits}.",
    sides: "Choose single-sided or double-sided.",
    namesTooLong: "Names is too long.",
    namesAtMost: "Names can be at most {max} characters.",
    dateTooLong: "The date is too long.",
    dateAtMost: "The date can be at most {max} characters.",
    verseChoice: "Choose a verse option.",
    verseFromList: "Choose a verse from the list.",
    wordingMissing: "Type your wording, or choose no text.",
    wordingTooLong: "Your wording is too long.",
    wordingAtMost: "Your wording can be at most {max} characters.",
    language: "Choose a language.",
    notesTooLong: "Your notes are too long.",
    notesAtMost: "Notes can be at most {max} characters.",
    noteTooLong: "Your note is too long.",
    noteAtMost: "A note can be at most {max} characters.",
    nameTooLong: "Your name is too long.",
    nameMissing: "Tell us your name.",
    nameAtMost: "Your name can be at most {max} characters.",
    emailTooLong: "That email address is too long.",
    emailInvalid: "Enter a valid email address.",
    phoneTooLong: "That phone number is too long.",
    phoneInvalid: "Enter a phone number, or leave it empty.",
    photosAtMost: "You can send at most {max} photos.",
    referenceImagesAtMost: "You can send at most {max} reference images.",
    referenceDesignInvalid: "One reference design is not valid.",
    referenceDesignsAtMost: "You can choose at most {max} reference designs.",
    referenceDesignTwice: "The same reference design was chosen twice.",
    referenceDesignGone: "One of the reference designs is no longer available.",
    referencesOff: "References are not accepted at the moment.",
    referencesAtMost: "You can attach at most {max} references.",
    photoTwice: "The same photo was added twice.",
    referenceImageTwice: "The same reference image was added twice.",
    uploadOff: "Photo upload is not available right now",
    imageExpired: "One of your images has expired. Please add it again.",
    imageTwice: "The same image was added twice.",
    imagesTooLarge: "Your images are larger than 30 MB in total. Remove one and try again.",
    imageReused: "One of your images was already sent with another request. Please add it again.",
    consentRights: "Please confirm you have the right to use what you send.",
    consentPhoto: "Please agree to how your photos are used.",
    consentTerms: "Please agree to the terms and the deposit rule.",
    designUnavailable: "This design is not available.",
  },
  /** Sending one photo ahead of a form: the browser's own sentences and the server's answers. */
  uploads: {
    sending: "Sending your photo…",
    tooLargeToShrink:
      "That image is larger than {size} and could not be made smaller here. Save a smaller copy and try again.",
    failed: "That image could not be uploaded. Please try again.",
    connection: "That image could not be uploaded. Check your connection and try again.",
    /** By the code the upload route answers with (src/lib/custom-orders/upload-rules.ts). */
    codes: {
      invalid: "That upload is not valid.",
      unavailable: "Photo upload is not available right now",
      session: "This page has been open too long. Reload it and add your images again.",
      empty: "That file is empty.",
      "too-large": "Each image must be {size} or smaller.",
      heic: "HEIC and AVIF photos are not accepted yet. Send a JPEG instead: on an iPhone, share the photo by email or set Camera, Formats to Most Compatible.",
      format: "Only JPEG, PNG and WebP images are accepted.",
      refused: "We cannot take more images right now. Please try again later, or email your photos to us.",
      unreadable: "That image could not be read. Try saving it again as a JPEG.",
      "not-allowed": "That upload is not allowed.",
      choose: "Choose an image to upload.",
      "too-many": "Too many uploads. Please try again in a few minutes.",
      failed: "That image could not be uploaded. Please try again.",
    },
  },
  personalizePage: {
    metaTitle: "Personalize {title}",
    badge: "With Your Photo",
    title: "Personalize {title}",
  },
  personalizeForm: {
    sizeHeading: "Size",
    chooseSize: "Choose a size",
    startCustom: "Start a custom design",
    photoHeading: "Your photo",
    photoLabel: "Your photo (1 needed, up to {max})",
    photoNote: "A note about your photo (optional)",
    /** {price} is the price sentence from customer-text; {terms} is the link. */
    termsSentence: "{price} I agree to the {terms}.",
    sending: "Sending…",
    submit: "Send My Photo",
    uploadsUnavailable: "Photo upload is not available right now.",
  },
  received: {
    requestMetaTitle: "Request received",
    photoMetaTitle: "Photo received",
    badge: "Thank You",
    requestTitle: "Request Received",
    photoTitle: "Photo Received",
    requestLead:
      "We read every request ourselves and reply with a quote. No design work starts, and nothing is charged, before you agree to the quote.",
    referenceNumber: "Your reference number",
    emailed:
      "We have sent a private link to your email address. It opens your quote, your design and the status of your order, so please do not share or forward it.",
    privateLink: "Your private link",
    saveLink:
      "Save this link now: it is shown here only for the next 15 minutes. It opens your quote, your design and the status of your order, so please do not share or forward it.",
    willWrite: "We will write to the email address you gave when your quote is ready.",
    noReceipt: "Your request is with us. We will write to the email address you gave when your quote is ready.",
    back: "Back to Thi Bút",
  },
  privatePage: {
    metaTitle: "Your request",
    title: "Your Request",
    summary: "Summary",
    designStatus: "Design status",
    notStarted: "Not started",
    orderStatus: "Order status",
    notOrdered: "Not ordered yet",
    size: "Size",
    sides: "Sides",
    revisedQuote: "Revised quote",
    yourQuote: "Your quote",
    total: "Total",
    shippingTax: "Shipping and tax are added when you order.",
    deposit: "Deposit: {amount}",
    balance: "Balance before shipping and tax: {amount}",
    acceptRevised: "Accept revised quote",
    accept: "Accept quote",
    yourDesign: "Your design",
    conceptNote:
      "This is your design. Your piece is made with the same photo, wording and layout. This is a picture of the design, not a photograph of the finished piece: colours can look different, and pale or clear areas can be see-through.",
    sideFront: "front",
    sideBack: "back",
    proofAlt: "Your design, {side}, version {version}",
    proofCaption: "Your design: {side}, version {version}",
    openFullSize: "Open at full size",
    approveNote:
      "Approving means the names, dates and wording are right. We make the piece from the approved design.",
    approve: "Approve design",
    requestChange: "Request a change",
    earlier: "Earlier versions of your design",
    earlierAlt: "Earlier version of your design, {side}, version {version}",
    earlierCaption: "Version {version}, {side}",
    privateNote: "This page is private to you. Please do not share or forward its address.",
  },
  /** Emails to the customer about a custom request. Emails to the founder stay English. */
  requestEmails: {
    greeting: "Hello,",
    greetingNamed: "Hello {name},",
    reference: "Reference: {number}",
    REQUEST_RECEIVED: {
      subject: "We received your Thi Bút custom request",
      heading: "Your request is with us",
      body: "We read every request ourselves and reply with a quote. No design work starts, and nothing is charged, before you agree to the quote.",
      button: "Open your request",
    },
    QUOTE_READY: {
      subject: "Your Thi Bút quote is ready",
      heading: "Your quote is ready",
      body: "Open your private page to see the price and what happens next.",
      button: "See your quote",
    },
    DESIGN_READY: {
      subject: "Your Thi Bút design is ready to review",
      heading: "Your design is ready",
      body: "Open your private page to see the design. It shows the design we will make for you. You can approve it or ask for a change.",
      button: "See your design",
    },
    CHANGE_RECEIVED: {
      subject: "We received your change request",
      heading: "Change request received",
      body: "We are working on your design again and will write when the new version is ready.",
      button: "Open your request",
    },
    UNPAID_REMINDER: {
      subject: "Your Thi Bút quote is waiting",
      heading: "Your quote is still waiting",
      body: "Your quote has not been answered yet. If we do not hear from you, the request will close on its own. This email carries a new private link; the earlier one no longer works.",
      button: "See your quote",
    },
  },
};

export type Dictionary = typeof en;
