/**
 * Fixed sentences for the customer's private page live in one module with every other
 * customer-facing sentence about payment: src/lib/custom-orders/customer-text.ts.
 */
import { PERSONALIZED_DONE_TEXT, PERSONALIZED_PROBLEM_TEXT } from "@/lib/custom-orders/customer-text";

export {
  CUSTOMER_DONE_TEXT,
  CUSTOMER_PROBLEM_TEXT,
  type CustomerDoneCode,
  type CustomerProblemCode,
} from "@/lib/custom-orders/customer-text";
export { PERSONALIZED_DONE_TEXT, PERSONALIZED_PROBLEM_TEXT };
export type PersonalizedDoneCode = keyof typeof PERSONALIZED_DONE_TEXT;
export type PersonalizedProblemCode = keyof typeof PERSONALIZED_PROBLEM_TEXT;
