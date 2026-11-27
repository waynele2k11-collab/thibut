/**
 * Custom order statuses (docs/CUSTOM_ORDER_PLAN.md, section 3). Pure.
 *
 * One internal status per request. The customer sees two simpler things derived from it:
 * a Design status (In progress / Done) and, after the balance is paid, an Order status.
 */

export const DESIGN_REQUEST_STATUSES = [
  "SUBMITTED",
  "AWAITING_DEPOSIT",
  "IN_DESIGN",
  "DESIGN_READY",
  "CHANGE_AWAITING_DEPOSIT",
  "APPROVED",
  "PAID",
  "IN_PRODUCTION",
  "SHIPPED",
  "DELIVERED",
  "DECLINED",
  "CANCELLED",
  "EXPIRED",
] as const;
export type DesignRequestStatus = (typeof DESIGN_REQUEST_STATUSES)[number];

export function isDesignRequestStatus(value: unknown): value is DesignRequestStatus {
  return (
    typeof value === "string" && (DESIGN_REQUEST_STATUSES as readonly string[]).includes(value)
  );
}

export const REQUEST_TIERS = ["CUSTOM", "PERSONALIZED"] as const;
export type RequestTier = (typeof REQUEST_TIERS)[number];

/** Who is asking for the move. WEBHOOK is a verified payment event; SYSTEM is the fulfilment job. */
export type TransitionActor = "ADMIN" | "CUSTOMER" | "WEBHOOK" | "SYSTEM";

/** Facts the service has already read from the database. Missing facts count as false. */
export interface TransitionFacts {
  /** A quote version exists that can be sent. */
  hasQuote?: boolean;
  /** A reason was typed (declined, cancelled). */
  hasReason?: boolean;
  /** Deposits are switched on and payments are configured. */
  depositsActive?: boolean;
  /** Any payment row exists for the step being left (pending or paid). */
  hasPaymentForStep?: boolean;
  /** The payment for this step is PAID (verified by the webhook). */
  paymentPaid?: boolean;
  /** The request is past the unpaid limit in settings. */
  pastUnpaidLimit?: boolean;
  /** A proof version newer than the last one sent is attached. */
  hasNewProof?: boolean;
  /** The customer typed what to change (or, Personalized, sent a new photo). */
  hasChangeComment?: boolean;
  /** Personalized, and a free photo swap is still available. */
  freeSwapAvailable?: boolean;
  /** A revised quote is waiting for the customer's agreement. */
  revisedQuotePending?: boolean;
  tier?: RequestTier;
}

const CLOSED: readonly DesignRequestStatus[] = ["DELIVERED", "DECLINED", "CANCELLED", "EXPIRED"];
const BEFORE_PAID: readonly DesignRequestStatus[] = [
  "SUBMITTED",
  "AWAITING_DEPOSIT",
  "IN_DESIGN",
  "DESIGN_READY",
  "CHANGE_AWAITING_DEPOSIT",
  "APPROVED",
];

/** No further work or payment is expected. */
export function isClosedStatus(status: DesignRequestStatus): boolean {
  return CLOSED.includes(status);
}

/** Counts toward the "open requests per email" cap. */
export function isOpenStatus(status: DesignRequestStatus): boolean {
  return BEFORE_PAID.includes(status);
}

export const OPEN_REQUEST_STATUSES: readonly DesignRequestStatus[] = BEFORE_PAID;

/**
 * The one rule for moving a request from one status to another. The service calls this, then
 * repeats the expected status inside the write so two requests cannot both win.
 */
export function canTransition(
  from: DesignRequestStatus,
  to: DesignRequestStatus,
  actor: TransitionActor,
  facts: TransitionFacts = {}
): boolean {
  if (from === to) return false;
  if (!isDesignRequestStatus(from) || !isDesignRequestStatus(to)) return false;

  // Any status before PAID can be cancelled by the admin.
  if (to === "CANCELLED") {
    return actor === "ADMIN" && BEFORE_PAID.includes(from);
  }

  switch (from) {
    case "SUBMITTED":
      if (to === "AWAITING_DEPOSIT") return actor === "ADMIN" && facts.hasQuote === true;
      if (to === "DECLINED") return actor === "ADMIN" && facts.hasReason === true;
      return false;

    case "AWAITING_DEPOSIT":
      if (to === "IN_DESIGN") {
        if (actor === "WEBHOOK") return facts.paymentPaid === true;
        // "Accept quote" replaces the payment only while deposits are off or not configured.
        if (actor === "CUSTOMER") return facts.depositsActive !== true;
        return false;
      }
      if (to === "SUBMITTED") return actor === "ADMIN" && facts.hasPaymentForStep !== true;
      if (to === "EXPIRED") return actor === "ADMIN" && facts.pastUnpaidLimit === true;
      return false;

    case "IN_DESIGN":
      if (to === "DESIGN_READY") return actor === "ADMIN" && facts.hasNewProof === true;
      return false;

    case "DESIGN_READY":
      if (to === "APPROVED") return actor === "CUSTOMER";
      if (to === "CHANGE_AWAITING_DEPOSIT") {
        return actor === "CUSTOMER" && facts.hasChangeComment === true;
      }
      if (to === "IN_DESIGN") {
        if (actor !== "CUSTOMER" || facts.hasChangeComment !== true) return false;
        // Free route: a Personalized photo swap that is still free, or any change while
        // deposits are off (nothing to pay, so nothing to wait for).
        if (facts.tier === "PERSONALIZED" && facts.freeSwapAvailable === true) return true;
        return facts.depositsActive !== true;
      }
      return false;

    case "CHANGE_AWAITING_DEPOSIT":
      if (to === "IN_DESIGN") {
        return (
          actor === "WEBHOOK" && facts.paymentPaid === true && facts.revisedQuotePending !== true
        );
      }
      if (to === "DESIGN_READY") {
        return actor === "CUSTOMER" && facts.hasPaymentForStep !== true;
      }
      return false;

    case "APPROVED":
      if (to === "PAID") return actor === "WEBHOOK" && facts.paymentPaid === true;
      if (to === "IN_DESIGN") return actor === "ADMIN";
      return false;

    case "PAID":
      return to === "IN_PRODUCTION" && (actor === "SYSTEM" || actor === "ADMIN");
    case "IN_PRODUCTION":
      return to === "SHIPPED" && actor === "ADMIN";
    case "SHIPPED":
      return to === "DELIVERED" && actor === "ADMIN";

    default:
      return false;
  }
}

export type CustomerDesignStatus = "IN_PROGRESS" | "DONE";
export type CustomerOrderStatus = "PAID" | "IN_PRODUCTION" | "SHIPPED" | "DELIVERED";

export interface CustomerView {
  /** Null before design starts and after the request closes without a design. */
  designStatus: CustomerDesignStatus | null;
  /** Null until the balance is paid. */
  orderStatus: CustomerOrderStatus | null;
  /** One plain sentence for the top of the customer's page. */
  headline: string;
}

export const DESIGN_STATUS_LABEL: Record<CustomerDesignStatus, string> = {
  IN_PROGRESS: "In progress",
  DONE: "Done",
};

export const ORDER_STATUS_LABEL: Record<CustomerOrderStatus, string> = {
  PAID: "Paid",
  IN_PRODUCTION: "In production",
  SHIPPED: "Shipped",
  DELIVERED: "Delivered",
};

/** What the customer's private page shows for an internal status. */
export function customerView(status: DesignRequestStatus): CustomerView {
  switch (status) {
    case "SUBMITTED":
      return {
        designStatus: null,
        orderStatus: null,
        headline: "Request received. We are preparing your quote.",
      };
    case "AWAITING_DEPOSIT":
      return {
        designStatus: null,
        orderStatus: null,
        headline: "Your quote is ready. Design starts once the deposit is paid.",
      };
    case "IN_DESIGN":
      return {
        designStatus: "IN_PROGRESS",
        orderStatus: null,
        headline: "We are working on your design.",
      };
    case "DESIGN_READY":
      return {
        designStatus: "DONE",
        orderStatus: null,
        headline: "Your design is ready to review.",
      };
    case "CHANGE_AWAITING_DEPOSIT":
      return {
        designStatus: "DONE",
        orderStatus: null,
        headline: "Change requested. We start on it once the change deposit is paid.",
      };
    case "APPROVED":
      return {
        designStatus: "DONE",
        orderStatus: null,
        headline: "Design approved. Pay the balance to start production.",
      };
    case "PAID":
      return { designStatus: "DONE", orderStatus: "PAID", headline: "Payment received." };
    case "IN_PRODUCTION":
      return {
        designStatus: "DONE",
        orderStatus: "IN_PRODUCTION",
        headline: "Your piece is being made.",
      };
    case "SHIPPED":
      return { designStatus: "DONE", orderStatus: "SHIPPED", headline: "Your piece is on its way." };
    case "DELIVERED":
      return {
        designStatus: "DONE",
        orderStatus: "DELIVERED",
        headline: "Your piece was delivered.",
      };
    case "DECLINED":
      return { designStatus: null, orderStatus: null, headline: "We cannot make this request." };
    case "CANCELLED":
      return { designStatus: null, orderStatus: null, headline: "This request was cancelled." };
    case "EXPIRED":
      return { designStatus: null, orderStatus: null, headline: "This request has closed." };
  }
}

/** Short label for admin lists. */
export const ADMIN_STATUS_LABEL: Record<DesignRequestStatus, string> = {
  SUBMITTED: "New: needs a quote",
  AWAITING_DEPOSIT: "Awaiting deposit",
  IN_DESIGN: "In design",
  DESIGN_READY: "Design sent",
  CHANGE_AWAITING_DEPOSIT: "Change: awaiting deposit",
  APPROVED: "Approved: awaiting balance",
  PAID: "Paid",
  IN_PRODUCTION: "In production",
  SHIPPED: "Shipped",
  DELIVERED: "Delivered",
  DECLINED: "Declined",
  CANCELLED: "Cancelled",
  EXPIRED: "Expired",
};
