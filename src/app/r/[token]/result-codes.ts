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
  payment: "Payment is being set up; we will email you.",
  answered: "This was already answered. The page below shows where things stand.",
  comment: "Please tell us what to change, in up to 2,000 characters.",
  "quote-first": "Please accept the revised quote first, then approve the design.",
  busy: "Too many tries from this connection. Please try again in a little while.",
  unavailable: "That is not available right now. The page below shows where things stand.",
} as const;

export type CustomerDoneCode = keyof typeof CUSTOMER_DONE_TEXT;
export type CustomerProblemCode = keyof typeof CUSTOMER_PROBLEM_TEXT;
