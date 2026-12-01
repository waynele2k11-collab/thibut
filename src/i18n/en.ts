/**
 * English sentences of the customer pages. This file defines the keys; src/i18n/vi.ts must
 * carry exactly the same ones (the type check fails otherwise).
 * "{name}" marks a value filled in by fill() in src/i18n/dictionaries.ts.
 */
export const en = {
  meta: {
    homeTitle: "ThiBút — Art Beyond the Surface",
    homeDescription:
      "Personalized crystal-look resin gifts, recognition pieces and interior décor. Buy a ready-made design or commission a custom composition from your own photos and words.",
  },
  language: {
    switchLabel: "View this page in English",
    // The one-time line is always drawn from the Vietnamese sentences (it speaks to a
    // Vietnamese reader on an English page), so the next two are not read in English today.
    dismiss: "Dismiss",
    regionLabel: "Language",
  },
  header: {
    verseLibrary: "Verse Library",
    howItWorks: "How It Works",
    businessPartners: "Business Partners",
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
    customDesign: "Custom Design",
    verseLibrary: "Verse Library",
    howItWorks: "How It Works",
    businessPartners: "Business Partners",
    legal: "Legal",
    terms: "Terms",
    support: "Support",
    rights: "© {year} Thi Bút. All rights reserved.",
    motto: "Meaning Before Strokes · 詩筆",
  },
  home: {
    eyebrow: "ThiBút · Art Beyond the Surface",
    title: "Your Photo. Our Design. Your Approval.",
    lead: "Crystal-look resin gifts, recognition pieces and décor, made to order from artwork, poetry and your own photos.",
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
    conceptRender: "Concept render",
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
    divisionTitle: "ThiBút {name} — Crystal-Look Resin Art",
    verseTitle: "Verse Library — Blessings and Messages in Vietnamese and English",
    verseDescription:
      "Curated verses, blessings and messages for weddings, parents, grand openings, new homes, remembrance and recognition, in Vietnamese and English.",
    howTitle: "How It Works — Buy Now or Custom Design",
    howDescription:
      "Two ways to order from ThiBút: buy a ready-made design as shown, or commission a custom design with a proof you approve before production.",
    customTitle: "Custom Design — Your Photo, Our Design, Your Approval",
    customDescription:
      "Send your photos and wording. A ThiBút designer composes a personalized crystal-look resin keepsake, you approve the proof, then we produce and ship it.",
    cartTitle: "Your Cart",
    cartDescription: "Review the pieces in your cart before checkout.",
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
      "Concept render, not a photo of a finished piece. Each piece is cast by hand, so yours will vary.",
    personalizeButton: "Personalize With Your Photo",
    customDesignButton: "Custom Design",
    personalizeButtonsNote:
      "Personalize keeps this design exactly as shown and adds your photo, at a fixed price. Custom Design changes the wording, layout or size, and is quoted.",
    personalizePriceNote: "Shipping and tax are added when you order.",
    beingUpdated: "This design is being updated; please check back or request a Custom Design.",
    quoteOnly: "This piece is made to your dimensions and priced by quotation.",
    notOnline: "This design is not available to buy online yet.",
    requestQuote: "Request a Quote",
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
    tooMany: "Too many cart requests. Please wait a moment and try again.",
    addFailed: "Unable to add item to cart",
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
    lead: "Every ThiBút piece is made to order from artwork printed on transparent film and cast in clear resin. There are two ways to order.",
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
      ["Proof ready", "You receive a flat proof and a simulated product preview."],
      ["Approved", "Your approval locks the exact production artwork."],
      ["In production", "Film printing and clear resin casting."],
      ["Quality control", "We inspect alignment, finish, dimensions, bubbles and damage."],
      ["Shipped", "Packed, dispatched and tracked."],
    ],
    stagesNote: "The design, review and approval stages apply to Custom Design orders.",
  },
  custom: {
    title: "Custom Design",
    tagline: "Your photo. Our design. Your approval.",
    startingFrom: "Starting from:",
    lead: "Send us your photos and your words. A ThiBút designer composes the artwork for a crystal-look resin keepsake, and nothing is produced until you approve the proof.",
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
        "A Thi Bút designer composes the piece by hand, checks faces and spelling, and prepares a realistic preview.",
      ],
      [
        "Review and approve",
        "You receive a digital proof to approve. You can ask for changes; if a change carries a charge, you are told the amount before we redo the design. Nothing is produced until you approve.",
      ],
      [
        "Production and shipping",
        "Only approved artwork goes to film printing and resin casting. Every piece is quality-checked before it ships.",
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
  },
  // ── Batch A: information pages (docs/LANGUAGE_VERSIONS_A_TEXT.md) ─────────────────────
  /** The site's default title, description and shared-link card (src/app/layout.tsx). */
  site: {
    titleDefault: "Thi Bút | Crystal-Look Resin Keepsakes with Vietnamese Verse",
    description:
      "Thi Bút makes crystal-look resin keepsakes to order, with Vietnamese verse, calligraphy and your own photos: gifts for family, weddings and remembrance, recognition pieces and décor.",
    cardDescription: "Made-to-order resin keepsakes with Vietnamese verse and your own photos.",
    organization:
      "Thi Bút makes crystal-look resin keepsakes to order, with Vietnamese verse, calligraphy and customers' own photos.",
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
        body: "For Personalized and Custom orders you see the design before we make it. Nothing is cast until you approve it.",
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
      "What the name Thi Bút means, and how we turn names, verses and family photos into made-to-order crystal-look resin keepsakes.",
    eyebrow: "About Thi Bút",
    headingLine1: "Words carry meaning.",
    headingLine2: "Strokes give them character.",
    lead: "Thi Bút turns names, verses and family photos into crystal-look resin keepsakes, made to order.",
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
      { title: "Made by Hand", body: "Each piece is cast by hand, to order." },
    ],
    principleTitle: "Meaning Before Style.",
    principleLead: "Beautiful lettering means little if the words are wrong.",
    principleBody:
      "So the words come first. On personalized and custom pieces, you see the design and approve it before we make it.",
    checksTitle: "How each piece is made",
    checks: [
      "Made to order",
      "Cast by hand",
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
      tooMany: "Too many checkout attempts. Please wait a moment, then try again.",
      notOpen:
        "Online payment is not open yet. Please email support@thibut.com and we will help you place your order.",
    },
    /**
     * Why checkout cannot start. The English title and message are exactly the ones
     * src/app/checkout/checkoutLoader.ts returns (tests/language-versions-a.test.ts checks).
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
};

export type Dictionary = typeof en;
