/**
 * Every sentence a customer reads about deposits, payment and what happens next
 * (docs/CUSTOM_ORDER_PLAN.md; review finding CO-M6). One module, so the founder and counsel
 * can read the promises in one place, and so each sentence is chosen from what the code will
 * actually do: whether deposits are ACTIVE (switched on, payments set up), not merely switched
 * on. Pure: no database, no framework.
 */
import { BALANCE_FLOOR_PERCENT } from "./deposit";
import { NOTES_MAX } from "./request-form";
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
} as const;

export const CUSTOMER_PROBLEM_TEXT = {
  payment: PAYMENT_PENDING_MESSAGE,
  answered: "This was already answered. The page below shows where things stand.",
  comment: `Please tell us what to change, in up to ${CHANGE_COMMENT_LIMIT.toLocaleString("en-US")} characters.`,
  "quote-first": "Please accept the revised quote first, then approve the design.",
  busy: "Too many tries from this connection. Please try again in a little while.",
  unavailable: "That is not available right now. The page below shows where things stand.",
} as const;

export type CustomerDoneCode = keyof typeof CUSTOMER_DONE_TEXT;
export type CustomerProblemCode = keyof typeof CUSTOMER_PROBLEM_TEXT;

/** Refusals on the request form that must not reveal anything about an address or the site's load. */
export const FORM_REFUSED_FOR_NOW =
  "We could not take this request just now. Please try again later, or write to us.";
export const FORM_BUSY = "We are receiving a lot of requests; please email us.";
export const FORM_TOO_MANY_TRIES =
  "Too many requests from this connection. Please try again in a little while.";

/** The confirmation page for a request that is held for review: no link is shown or sent yet. */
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
