/**
 * Fixed sentences for the customer's private page live in one module with every other
 * customer-facing sentence about payment: src/lib/custom-orders/customer-text.ts.
 */
import { PERSONALIZED_DONE_TEXT, PERSONALIZED_PROBLEM_TEXT } from "@/lib/custom-orders/customer-text";
import type { CustomerText } from "@/lib/custom-orders/customer-words";
import { langParam, type SiteLocale } from "@/lib/custom-orders/request-locale";
import { customerLinkPath } from "@/lib/custom-orders/token";
import { VIEW_PASS_PARAM } from "@/lib/custom-orders/view-pass";

export {
  CUSTOMER_DONE_TEXT,
  CUSTOMER_PROBLEM_TEXT,
  type CustomerDoneCode,
  type CustomerProblemCode,
} from "@/lib/custom-orders/customer-text";
export { PERSONALIZED_DONE_TEXT, PERSONALIZED_PROBLEM_TEXT };
export type PersonalizedDoneCode = keyof typeof PERSONALIZED_DONE_TEXT;
export type PersonalizedProblemCode = keyof typeof PERSONALIZED_PROBLEM_TEXT;

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function own<T extends object>(table: T, key: string | undefined): key is Extract<keyof T, string> {
  return typeof key === "string" && Object.prototype.hasOwnProperty.call(table, key);
}

/**
 * The sentence for the short code an action left in the address, in the language the page is
 * shown in. An unknown code gives nothing: the address never carries a sentence.
 */
export function resultText(
  text: CustomerText,
  done: string | string[] | undefined,
  problem: string | string[] | undefined
): { doneText: string | null; problemText: string | null } {
  const doneCode = one(done);
  const problemCode = one(problem);
  const doneText = own(text.CUSTOMER_DONE_TEXT, doneCode)
    ? text.CUSTOMER_DONE_TEXT[doneCode]
    : own(text.PERSONALIZED_DONE_TEXT, doneCode)
      ? text.PERSONALIZED_DONE_TEXT[doneCode]
      : null;
  const problemText = own(text.CUSTOMER_PROBLEM_TEXT, problemCode)
    ? text.CUSTOMER_PROBLEM_TEXT[problemCode]
    : own(text.PERSONALIZED_PROBLEM_TEXT, problemCode)
      ? text.PERSONALIZED_PROBLEM_TEXT[problemCode]
      : null;
  return { doneText, problemText };
}

const CODE = /^[a-z][a-z-]{0,30}$/;
const PASS = /^[A-Za-z0-9_-]{32}$/;

/**
 * The private page's one address with what may follow it: the language to read it in, and
 * the short code of what just happened. Only a language and a well-formed code are ever
 * written; nothing a customer typed. `pass` is only ever the language redirect's own mark
 * (src/lib/custom-orders/view-pass.ts), made by the server.
 */
export function privatePageAddress(
  token: string,
  extra: { lang?: unknown; done?: string | string[]; problem?: string | string[]; pass?: string | null } = {}
): string {
  const query = new URLSearchParams();
  const lang: SiteLocale | null = langParam(extra.lang);
  const done = one(extra.done);
  const problem = one(extra.problem);
  if (problem && CODE.test(problem)) query.set("problem", problem);
  else if (done && CODE.test(done)) query.set("done", done);
  if (lang) query.set("lang", lang);
  if (lang && typeof extra.pass === "string" && PASS.test(extra.pass)) query.set(VIEW_PASS_PARAM, extra.pass);
  const text = query.toString();
  return text ? `${customerLinkPath(token)}?${text}` : customerLinkPath(token);
}
