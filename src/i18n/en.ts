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
};

export type Dictionary = typeof en;
