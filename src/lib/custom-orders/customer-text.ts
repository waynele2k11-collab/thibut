/**
 * Every sentence a customer reads about deposits, payment and what happens next
 * (docs/CUSTOM_ORDER_PLAN.md; review finding CO-M6). One module, so the founder and counsel
 * can read the promises in one place, and so each sentence is chosen from what the code will
 * actually do: whether deposits are ACTIVE (switched on, payments set up), not merely switched
 * on. Pure: no database, no framework.
 */
import { BALANCE_FLOOR_PERCENT } from "./deposit";
import { NOTES_MAX } from "./request-form";
import { DEPOSIT_PAYMENT_BUILT } from "./settings";
import { customerView, type DesignRequestStatus } from "./status";

/** Shown wherever a customer might expect to pay and nothing is charged. */
export const NO_PAYMENT_NOW = "No payment is taken at this step.";

/** Deposits are active but paying is not available yet (Phase 1a). */
export const PAYMENT_PENDING_MESSAGE = "Payment is being set up; we will email you.";

/**
 * Policy, not a feature: no refund code exists in Phase 1a. When a deposit has been taken and
 * Thi Bút cannot deliver a design, the founder refunds it by hand in the payment provider.
 */
export const DEPOSIT_REFUND_POLICY = "If we cannot deliver a design, your deposit is refunded.";

/** The deposit rule, shown only when deposits are active. Matches `changeDepositDecision`. */
export function depositRuleSentences(percent: number): string[] {
  return [
    `Design starts after a ${percent}% deposit on your quote.`,
    "The deposit counts toward your final price.",
    "If you decide not to go ahead after work has started, the deposit is kept.",
    DEPOSIT_REFUND_POLICY,
    `Each change after the first design costs a further ${percent}% of the quote, paid before we redo it.`,
    `Change deposits count toward your final price until the amount left to pay would fall under ${BALANCE_FLOOR_PERCENT}% of the quote. After that, a change is charged on top of the price.`,
  ];
}

/** What the request form says about paying: the rule when deposits are active, else one line. */
export function formPaymentSentences(depositsActive: boolean, percent: number): string[] {
  return depositsActive ? depositRuleSentences(percent) : [];
}

/** The line under the form when no deposit will be asked. */
export const FORM_NO_DEPOSIT_NOTE = `We reply with a quote. ${NO_PAYMENT_NOW}`;

/** The end of the form's terms tick box. */
export function formTermsEnding(depositsActive: boolean): string {
  return depositsActive ? ", including the deposit rule above." : ".";
}

/**
 * The sentence at the top of the customer's page. Where the plain status sentence would
 * promise a payment step that will not happen, it is replaced.
 */
export function customerHeadline(status: DesignRequestStatus, depositsActive: boolean): string {
  if (status === "AWAITING_DEPOSIT" && !depositsActive) {
    return `Your quote is ready. Accept it and we start on your design. ${NO_PAYMENT_NOW}`;
  }
  if (status === "CHANGE_AWAITING_DEPOSIT" && !depositsActive) {
    return "Change requested. We are back at work on your design.";
  }
  if (status === "APPROVED") {
    // Paying the balance arrives with checkout (Phase 1b). Until then we write to the customer.
    return "Design approved. We will email you about payment and delivery.";
  }
  return customerView(status).headline;
}

/** What a change costs, shown beside the design when deposits are active. */
export function changeDepositSentence(percent: number, amount: string, credited: boolean): string {
  return `A change costs a further ${percent}% of your quote: ${amount}, paid before we redo the design. ${
    credited
      ? "It counts toward your final price."
      : `It is charged on top of your final price, because the amount left to pay would otherwise fall under ${BALANCE_FLOOR_PERCENT}% of the quote.`
  }`;
}

export const CHANGE_COMMENT_LIMIT = NOTES_MAX;

/**
 * Fixed sentences for the customer's private page. The address carries only one of these
 * short codes after an action, never anything the customer typed.
 */
export const CUSTOMER_DONE_TEXT = {
  accepted: "Thank you. Your quote is accepted and we are starting on your design.",
  "accepted-revised": "Thank you. The revised quote is accepted.",
  approved: "Thank you. Your design is approved.",
  change: "We have your change request and are back at work on your design.",
  "deposit-paid": "Thank you. Your deposit was received and we are starting on your design.",
  "change-paid": "Thank you. Your change deposit was received and we are updating your design.",
  "change-cancelled": "Your pending change request was cancelled. You can approve the current design below.",
  "balance-paid": "Thank you. Your final payment was received and your order is now in our production queue.",
} as const;

export const CUSTOMER_PROBLEM_TEXT = {
  payment: PAYMENT_PENDING_MESSAGE,
  answered: "This was already answered. The page below shows where things stand.",
  comment: `Please tell us what to change, in up to ${CHANGE_COMMENT_LIMIT.toLocaleString("en-US")} characters.`,
  "quote-first": "Please accept the revised quote first, then approve the design.",
  "proof-changed":
    "A newer version of your design was posted while you were viewing it. Please review the latest design below before approving.",
  "payment-cancelled": "Payment was not completed. No charge was made; you can try again below.",
  "payments-closed": "Online payment is not open right now. Please email us if you need help.",
  busy: "Too many tries from this connection. Please try again in a little while.",
  unavailable: "That is not available right now. The page below shows where things stand.",
} as const;

export function payDepositButtonLabel(amount: string): string {
  return `Accept Quote & Pay Deposit (${amount})`;
}
export function personalizedPayDepositButtonLabel(amount: string): string {
  return `Pay Deposit & Start Preview (${amount})`;
}
export function payChangeDepositButtonLabel(amount: string): string {
  return `Request Change & Pay Deposit (${amount})`;
}
export function resumeChangePaymentButtonLabel(amount: string): string {
  return `Pay Change Deposit (${amount})`;
}
export function payBalanceButtonLabel(amount: string): string {
  return `Pay Balance & Place Order (${amount})`;
}
export function orderNumberSentence(orderNumber: string): string {
  return `Order number: ${orderNumber}`;
}
export const CANCEL_CHANGE_BUTTON = "Cancel Change Request";
export const DEPOSIT_CONFIRMING_TEXT =
  "We are confirming your payment. Please reload this page in a moment to see the update.";
export function depositsCreditedSentence(amount: string): string {
  return `Deposits credited so far: ${amount}`;
}

export type CustomerDoneCode = keyof typeof CUSTOMER_DONE_TEXT;
export type CustomerProblemCode = keyof typeof CUSTOMER_PROBLEM_TEXT;

/** Refusals on the request form that must not reveal anything about an address or the site's load. */
export const FORM_REFUSED_FOR_NOW =
  "We could not take this request just now. Please try again later, or write to us.";
export const FORM_BUSY = "We are receiving a lot of requests; please email us.";
export const FORM_TOO_MANY_TRIES =
  "Too many requests from this connection. Please try again in a little while.";

/** The confirmation page for a request that is held for review: no link is shown or sent yet. */
/** A private link opened while its request is still held for review: nothing else is shown. */
export const HELD_LINK_TITLE = "Your Request";
export const HELD_LINK_MESSAGE = "We have your request and will be in touch.";

export const HELD_REQUEST_NOTE =
  "Your request is with us. We will write to the email address you gave, with your private link, once we have looked at it.";

/**
 * The public "how a custom order works" page. It is the same for everyone, so these sentences
 * hold whether deposits are active or not.
 */
export const HOW_IT_WORKS_QUOTE_STEP = {
  title: "Quote",
  description:
    "We send a quote. Design starts once you accept it. If a deposit applies, your quote says so before you pay anything.",
} as const;
export const HOW_IT_WORKS_REVIEW_STEP =
  "You receive a digital proof to approve. You can ask for changes; if a change carries a charge, you are told the amount before we redo the design. Nothing is produced until you approve.";

// ── Personalized (a fixed design with your photo) ────────────────────────────

/** The two buttons on a design that has a template. */
export const PERSONALIZE_BUTTON = "Personalize With Your Photo";
export const CUSTOM_DESIGN_BUTTON = "Custom Design";
export const PERSONALIZE_BUTTONS_NOTE =
  "Personalize keeps this design exactly as shown and adds your photo, at a fixed price. Custom Design changes the wording, layout or size, and is quoted.";

/** Said to a browser that still tries to buy a template design as it is. */
export const BUY_NOW_REFUSED_FOR_TEMPLATE =
  "This design is made with your photo. Choose Personalize With Your Photo on its page.";

export const PERSONALIZE_INTRO =
  "This design stays exactly as shown. We place your photo in it, send you a preview, and make the piece only after you approve.";
/** Version 1 has no editable text; the form says so. */
export const PERSONALIZE_NO_TEXT_NOTE =
  "The wording and layout of this design are fixed and cannot be edited here. To change the wording, the names or the layout, choose Custom Design instead.";
export const PERSONALIZE_PHOTO_HELP =
  "Add one clear photo. You can add up to three so we can choose the one that works best. JPEG, PNG or WebP. Larger photos are made smaller in your browser before they are sent.";
export const PERSONALIZE_CONSENT_RIGHTS =
  "I own these photos or have permission to use them, and everyone shown agrees to appear on this piece.";
export const PERSONALIZE_CONSENT_PHOTO =
  "I agree that Thi Bút stores my photos privately and uses them only to make this piece.";

/** The price line: "Fixed price: $149.00. Shipping and tax are added when you order." */
export const PERSONALIZE_PRICE_NOTE = "Shipping and tax are added when you order.";

/** The deposit rule for a fixed-price template, shown only when deposits are active. */
export function personalizedDepositSentences(percent: number, amount: string): string[] {
  return [
    `We start on your preview after a ${percent}% deposit on the fixed price: ${amount}.`,
    "The deposit counts toward your final price.",
    "If you decide not to go ahead after work has started, the deposit is kept.",
    DEPOSIT_REFUND_POLICY,
  ];
}

/**
 * What the form says about paying. Chosen from what the code will really do: with deposits
 * active and paying not built yet, the customer cannot confirm or pay anything, so the form
 * says we will write (review PT-M5).
 */
export function personalizedFormPaymentSentences(
  depositsActive: boolean,
  percent: number,
  amount: string,
  paymentBuilt: boolean = DEPOSIT_PAYMENT_BUILT
): string[] {
  if (!depositsActive) {
    return [`${NO_PAYMENT_NOW} You confirm the price on your private page, then we make your preview.`];
  }
  return paymentBuilt
    ? personalizedDepositSentences(percent, amount)
    : [...personalizedDepositSentences(percent, amount), PAYMENT_PENDING_MESSAGE];
}

/** The end of the Personalized form's terms tick box. */
export function personalizedTermsText(depositsActive: boolean): string {
  return depositsActive
    ? "I agree to the fixed price for the size I chose, and to the deposit rule above."
    : "I agree to the fixed price for the size I chose.";
}

/**
 * The photo change rule, true to what the code does (review PT-M3, PT-M5): how many changes
 * are free and how many the order may have in all. A price for a further change is stated
 * only when one would really be charged: deposits active AND paying built.
 */
export function photoSwapRuleSentence(rule: {
  freeSwaps: number;
  maxSwaps: number;
  /** A further change is charged: deposits are active and paying is built. */
  charged: boolean;
  percent: number;
  amount: string;
}): string {
  const parts: string[] = [];
  if (rule.freeSwaps === 1) parts.push("Your first photo change is free.");
  else if (rule.freeSwaps > 1) parts.push(`Your first ${rule.freeSwaps} photo changes are free.`);
  parts.push(
    rule.maxSwaps === 1 ? "You can change the photo once." : `You can change the photo up to ${rule.maxSwaps} times.`
  );
  if (rule.charged && rule.amount) {
    parts.push(
      `Each photo change after the free ones costs ${rule.percent}% of the fixed price: ${rule.amount}, paid before we redo the preview.`
    );
  }
  return parts.join(" ");
}

/** Shown once an order has had all its photo changes. */
export const PHOTO_SWAP_CAP_REACHED = "For more changes, please contact us.";

/** How many photo changes this order still has. */
export function photoSwapsLeftSentence(left: number): string {
  if (left <= 0) return PHOTO_SWAP_CAP_REACHED;
  return left === 1 ? "This order has 1 photo change left." : `This order has ${left} photo changes left.`;
}

export const PHOTO_SWAP_BUTTON = "Use a Different Photo";
export const PHOTO_SWAP_HELP = "Add the photo you would like us to use instead, then send it. We make a new preview and write to you.";
/** A further swap while deposits are switched off: nothing is charged for it. */
export const PHOTO_SWAP_NOT_CHARGED_NOW = `This photo change is not charged. ${NO_PAYMENT_NOW}`;
export const PERSONALIZED_APPROVE_NOTE =
  "Approving means the photo and the design are right. We make the piece from the approved design.";
export const PERSONALIZED_ACCEPT_BUTTON = "Accept and Start My Design";

/** Top-of-page sentences for a Personalized request, where the custom wording would mislead. */
export function personalizedHeadline(
  status: DesignRequestStatus,
  depositsActive: boolean,
  paymentBuilt: boolean = DEPOSIT_PAYMENT_BUILT
): string {
  if (status === "AWAITING_DEPOSIT") {
    if (!depositsActive) {
      return `We have your photo. Confirm the fixed price and we start on your preview. ${NO_PAYMENT_NOW}`;
    }
    // Nothing to confirm and nothing to pay yet: the customer waits for our email.
    return paymentBuilt
      ? "We have your photo. We start on your preview once the deposit is paid."
      : `We have your photo. ${PAYMENT_PENDING_MESSAGE}`;
  }
  if (status === "IN_DESIGN") return "We are placing your photo in the design. We will write when your preview is ready.";
  if (status === "DESIGN_READY") return "Your design is ready to review.";
  if (status === "CHANGE_AWAITING_DEPOSIT" && !depositsActive) return "We have your new photo and are making a new preview.";
  return customerHeadline(status, depositsActive);
}

export const PERSONALIZED_DONE_TEXT = {
  "price-accepted": "Thank you. We are starting on your preview.",
  "photo-swapped": "We have your new photo and are making a new preview.",
} as const;

export const PERSONALIZED_PROBLEM_TEXT = {
  "swap-limit": PHOTO_SWAP_CAP_REACHED,
  "photo-needed": "Please add the photo you would like us to use instead.",
  "photo-expired": "Your photo could not be used. Please reload this page and add it again.",
} as const;

/** The confirmation page after the Personalized form. */
export const PERSONALIZED_RECEIVED_INTRO =
  "We have your photo. Your private page shows the fixed price and what happens next. We make your preview and write to you. Nothing is made before you approve the preview.";
export const PERSONALIZED_RECEIVED_NO_RECEIPT =
  "Your photo is with us. We will write to the email address you gave.";
export const PERSONALIZED_RECEIVED_EMAILED =
  "We have sent a private link to your email address. It opens your price, your preview and the status of your order, so please do not share or forward it.";
export const PERSONALIZED_RECEIVED_SAVE_LINK =
  "Save this link now: it is shown here only for the next 15 minutes. It opens your price, your preview and the status of your order, so please do not share or forward it.";

/** Emails for a Personalized request. */
export const PERSONALIZED_EMAIL_TEXT = {
  PERSONALIZED_RECEIVED: {
    subject: "We received your Thi Bút personalized order request",
    heading: "We have your photo",
    body: "Open your private page to see the fixed price and what happens next. We place your photo in the design and send you a preview. Nothing is made before you approve it.",
    button: "Open your request",
  },
  // A Personalized order has a fixed price, not a quote (review PT-M5).
  PERSONALIZED_UNPAID_REMINDER: {
    subject: "Your Thi Bút order is waiting",
    heading: "Your order is still waiting",
    body: "Your order has not been confirmed yet. If we do not hear from you, it will close on its own. This email carries a new private link; the earlier one no longer works.",
    button: "Open your order",
  },
  PHOTO_SWAP_RECEIVED: {
    subject: "We received your new photo",
    heading: "New photo received",
    body: "We are making a new preview with the photo you sent and will write when it is ready.",
    button: "Open your request",
  },
} as const;

/** The line under every email's button. A Personalized order has a price, not a quote. */
export const EMAIL_PRIVATE_LINK_NOTE =
  "This link is private. It opens your quote, your design and your order, so please do not forward this email.";
export const PERSONALIZED_EMAIL_PRIVATE_LINK_NOTE =
  "This link is private. It opens your price, your preview and your order, so please do not forward this email.";

/** Said when a cart or a checkout still holds a design that is now made with a photo. */
export const CART_HAS_PERSONALIZED_DESIGN =
  "One item in your cart is now a personalized design. Please remove it and use Personalize With Your Photo.";

/** Refusals on the Personalized form. */
export const PERSONALIZE_CHECK_FIELDS = "Please check the marked fields.";
export const PERSONALIZE_UPLOAD_OFF = "Photo upload is not available right now";
export const PERSONALIZE_PHOTO_EXPIRED = "One of your photos has expired. Please add it again.";
export const PERSONALIZE_PHOTO_TWICE = "The same photo was added twice.";
export const PERSONALIZE_PHOTOS_TOO_LARGE = "Your photos are larger than 30 MB in total. Remove one and try again.";
export const PERSONALIZE_PHOTO_REUSED =
  "One of your photos was already sent with another request. Please add it again.";
export const PERSONALIZE_NOT_SAVED = "We could not save your request just now. Please try again.";
export const PERSONALIZE_CONSENT_RIGHTS_NEEDED = "Please confirm you have the right to use what you send.";
export const PERSONALIZE_TERMS_NEEDED = "Please agree to the price.";
export const PERSONALIZE_NOT_AVAILABLE = "This design is not available to personalize right now.";
export const PERSONALIZE_SIZE_GONE = "That size is no longer available. Choose another.";
export const PERSONALIZE_PHOTO_REQUIRED = "Add at least one photo.";

/** Headings and buttons on the private page of a Personalized request. */
export const PERSONALIZED_PRICE_HEADING = "Fixed Price";
export const PERSONALIZED_PREVIEW_HEADING = "Your Design";
export const PERSONALIZED_APPROVE_BUTTON = "Approve";
export const PHOTO_SWAP_SEND_BUTTON = "Send This Photo";
export const PHOTO_SWAP_PHOTO_LABEL = "The photo to use instead";
