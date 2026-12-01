/**
 * Custom orders, pure rules (docs/CUSTOM_ORDER_PLAN.md): statuses, quotes, deposits, sizes,
 * the private link, retention, settings, the form schema, upload checks and sealed tickets.
 */
import {
  ADMIN_NOTICE_TTL_MS,
  deriveAdminLinkKey,
  deriveAdminNoticeKey,
  openAdminNotice,
  sealAdminNotice,
} from "@/lib/custom-orders/admin-notice";
import { looksLikeRealStripeKey, usableServerSecret } from "@/lib/custom-orders/config-checks";
import {
  CHANGE_COMMENT_LIMIT,
  CUSTOMER_PROBLEM_TEXT,
  FORM_NO_DEPOSIT_NOTE,
  NO_PAYMENT_NOW,
  changeDepositSentence,
  customerHeadline,
  depositRuleSentences,
  formPaymentSentences,
  formTermsEnding,
} from "@/lib/custom-orders/customer-text";
import { emailLinkBase } from "@/lib/custom-orders/emails";
import { readBodyCapped, readFormDataCapped } from "@/lib/custom-orders/read-body";
import {
  DEFAULT_CUSTOM_ORDER_SETTINGS as REVIEW_DEFAULTS,
  depositStateText,
  settingsProblems as reviewSettingsProblems,
} from "@/lib/custom-orders/settings";
import { RECEIPT_TTL_MS } from "@/lib/custom-orders/upload-ticket";
import { sanitizeReportedUri } from "@/lib/security/csp-report-uri";
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  BALANCE_FLOOR_PERCENT,
  balanceDueMinor,
  balanceFloorMinor,
  changeDepositDecision,
  depositAmountMinor,
  isValidDepositPercent,
  percentOfMinor,
  photoSwapIsFree,
} from "@/lib/custom-orders/deposit";
import {
  QUOTE_MAX_LINES,
  computeQuote,
  parseStoredQuoteLines,
  serializeQuoteLines,
  type QuoteLine,
} from "@/lib/custom-orders/quote";
import {
  NOTES_MAX,
  VERSE_MAX,
  honeypotTripped,
  parseCustomRequestForm,
  readCustomRequestFormData,
} from "@/lib/custom-orders/request-form";
import {
  filesDeleteAfter,
  isPastRetention,
  unpaidCloseDue,
  unpaidReminderDue,
} from "@/lib/custom-orders/retention";
import {
  DEFAULT_CUSTOM_ORDER_SETTINGS,
  depositsActive,
  settingsProblems,
} from "@/lib/custom-orders/settings";
import {
  DEFAULT_SIZE_LIMITS,
  checkCustomSize,
  formatLimits,
  formatSizeMm,
  parseDimension,
  toMm,
} from "@/lib/custom-orders/size";
import {
  DESIGN_REQUEST_STATUSES,
  canTransition,
  customerView,
  isClosedStatus,
  isOpenStatus,
  type DesignRequestStatus,
  type TransitionActor,
  type TransitionFacts,
} from "@/lib/custom-orders/status";
import {
  REQUEST_NUMBER_PATTERN,
  customerLinkPath,
  generateLinkToken,
  generateRequestNumber,
  hashLinkToken,
  isLinkExpired,
  isWellFormedLinkToken,
  linkExpiryAfterClose,
  rotateLinkToken,
  verifyLinkToken,
} from "@/lib/custom-orders/token";
import {
  MAX_UPLOAD_FILE_BYTES,
  checkUploadCandidate,
  orphanUploadExpired,
  sanitizeDisplayName,
  sniffUpload,
} from "@/lib/custom-orders/upload-rules";
import {
  deriveReceiptKey,
  deriveUploadTicketKey,
  newUploadSession,
  openReceipt,
  openUploadSession,
  openUploadTicket,
  sealReceipt,
  sealUploadSession,
  sealUploadTicket,
  type UploadTicketPayload,
} from "@/lib/custom-orders/upload-ticket";
import { LIBRARY_VERSES, findLibraryVerse, libraryVerseText } from "@/lib/custom-orders/verses";
import { jpegBytes, validForm } from "./helpers/custom-order-fakes";

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-12-01T12:00:00Z");
const ACTORS: TransitionActor[] = ["ADMIN", "CUSTOMER", "WEBHOOK", "SYSTEM"];

test("statuses: every allowed move in the plan's table is allowed for its actor and facts, and for nobody else", () => {
  type Row = [DesignRequestStatus, DesignRequestStatus, TransitionActor, TransitionFacts];
  const allowed: Row[] = [
    ["SUBMITTED", "AWAITING_DEPOSIT", "ADMIN", { hasQuote: true }],
    ["SUBMITTED", "DECLINED", "ADMIN", { hasReason: true }],
    ["SUBMITTED", "CANCELLED", "ADMIN", {}],
    ["AWAITING_DEPOSIT", "IN_DESIGN", "WEBHOOK", { paymentPaid: true, depositsActive: true }],
    ["AWAITING_DEPOSIT", "IN_DESIGN", "CUSTOMER", { depositsActive: false }],
    ["AWAITING_DEPOSIT", "SUBMITTED", "ADMIN", { hasPaymentForStep: false }],
    ["AWAITING_DEPOSIT", "EXPIRED", "ADMIN", { pastUnpaidLimit: true }],
    ["IN_DESIGN", "DESIGN_READY", "ADMIN", { hasNewProof: true }],
    ["DESIGN_READY", "APPROVED", "CUSTOMER", {}],
    ["DESIGN_READY", "CHANGE_AWAITING_DEPOSIT", "CUSTOMER", { hasChangeComment: true }],
    ["DESIGN_READY", "IN_DESIGN", "CUSTOMER", { hasChangeComment: true, tier: "PERSONALIZED", freeSwapAvailable: true, depositsActive: true }],
    ["DESIGN_READY", "IN_DESIGN", "CUSTOMER", { hasChangeComment: true, depositsActive: false }],
    ["CHANGE_AWAITING_DEPOSIT", "IN_DESIGN", "WEBHOOK", { paymentPaid: true }],
    ["CHANGE_AWAITING_DEPOSIT", "DESIGN_READY", "CUSTOMER", { hasPaymentForStep: false }],
    ["APPROVED", "PAID", "WEBHOOK", { paymentPaid: true }],
    ["APPROVED", "IN_DESIGN", "ADMIN", {}],
    ["PAID", "IN_PRODUCTION", "SYSTEM", {}],
    ["PAID", "IN_PRODUCTION", "ADMIN", {}],
    ["IN_PRODUCTION", "SHIPPED", "ADMIN", {}],
    ["SHIPPED", "DELIVERED", "ADMIN", {}],
  ];
  for (const [from, to, actor, facts] of allowed) {
    assert.equal(canTransition(from, to, actor, facts), true, `${from} -> ${to} by ${actor}`);
  }
  // With no facts at all, the only moves anyone can make are the unconditional ones
  const unconditional = new Set([
    "ADMIN:SUBMITTED>CANCELLED", "ADMIN:AWAITING_DEPOSIT>CANCELLED", "ADMIN:IN_DESIGN>CANCELLED",
    "ADMIN:DESIGN_READY>CANCELLED", "ADMIN:CHANGE_AWAITING_DEPOSIT>CANCELLED", "ADMIN:APPROVED>CANCELLED",
    "ADMIN:AWAITING_DEPOSIT>SUBMITTED", "CUSTOMER:AWAITING_DEPOSIT>IN_DESIGN",
    "CUSTOMER:DESIGN_READY>APPROVED", "CUSTOMER:CHANGE_AWAITING_DEPOSIT>DESIGN_READY",
    "ADMIN:APPROVED>IN_DESIGN", "SYSTEM:PAID>IN_PRODUCTION", "ADMIN:PAID>IN_PRODUCTION",
    "ADMIN:IN_PRODUCTION>SHIPPED", "ADMIN:SHIPPED>DELIVERED",
  ]);
  for (const from of DESIGN_REQUEST_STATUSES) {
    for (const to of DESIGN_REQUEST_STATUSES) {
      for (const actor of ACTORS) {
        const key = `${actor}:${from}>${to}`;
        assert.equal(canTransition(from, to, actor), unconditional.has(key), key);
      }
    }
  }
});

test("statuses: the rules that protect money and approval", () => {
  // Deposits on: the customer cannot skip the deposit; only a paid webhook moves on
  assert.equal(canTransition("AWAITING_DEPOSIT", "IN_DESIGN", "CUSTOMER", { depositsActive: true }), false);
  assert.equal(canTransition("AWAITING_DEPOSIT", "IN_DESIGN", "WEBHOOK", { paymentPaid: false }), false);
  assert.equal(canTransition("AWAITING_DEPOSIT", "IN_DESIGN", "ADMIN", { paymentPaid: true }), false);
  // A quote cannot be withdrawn once a payment exists
  assert.equal(canTransition("AWAITING_DEPOSIT", "SUBMITTED", "ADMIN", { hasPaymentForStep: true }), false);
  // A change is not worked on until it is paid, and a revised quote is agreed first
  assert.equal(canTransition("DESIGN_READY", "IN_DESIGN", "CUSTOMER", { hasChangeComment: true, depositsActive: true, tier: "CUSTOM" }), false);
  assert.equal(canTransition("DESIGN_READY", "IN_DESIGN", "CUSTOMER", { hasChangeComment: true, depositsActive: true, tier: "PERSONALIZED", freeSwapAvailable: false }), false);
  assert.equal(canTransition("CHANGE_AWAITING_DEPOSIT", "IN_DESIGN", "WEBHOOK", { paymentPaid: true, revisedQuotePending: true }), false);
  assert.equal(canTransition("DESIGN_READY", "CHANGE_AWAITING_DEPOSIT", "CUSTOMER", {}), false);
  // Only a verified payment makes a request PAID; nobody approves on the customer's behalf
  for (const actor of ["ADMIN", "CUSTOMER", "SYSTEM"] as const) {
    assert.equal(canTransition("APPROVED", "PAID", actor, { paymentPaid: true }), false);
  }
  assert.equal(canTransition("DESIGN_READY", "APPROVED", "ADMIN"), false);
  // After payment nothing is cancelled here, and closed requests do not reopen
  for (const from of ["PAID", "IN_PRODUCTION", "SHIPPED", "DELIVERED", "CANCELLED", "DECLINED", "EXPIRED"] as const) {
    assert.equal(canTransition(from, "CANCELLED", "ADMIN", { hasReason: true }), false);
    assert.equal(canTransition(from, "SUBMITTED", "ADMIN"), false);
  }
  assert.equal(canTransition("SUBMITTED", "DECLINED", "ADMIN", {}), false);
  assert.equal(canTransition("SUBMITTED", "SUBMITTED", "ADMIN"), false);
  assert.equal(canTransition("NOPE" as DesignRequestStatus, "PAID", "ADMIN"), false);
});

test("statuses: what the customer sees", () => {
  assert.deepEqual(
    DESIGN_REQUEST_STATUSES.map((s) => [s, customerView(s).designStatus, customerView(s).orderStatus]),
    [
      ["SUBMITTED", null, null],
      ["AWAITING_DEPOSIT", null, null],
      ["IN_DESIGN", "IN_PROGRESS", null],
      ["DESIGN_READY", "DONE", null],
      ["CHANGE_AWAITING_DEPOSIT", "DONE", null],
      ["APPROVED", "DONE", null],
      ["PAID", "DONE", "PAID"],
      ["IN_PRODUCTION", "DONE", "IN_PRODUCTION"],
      ["SHIPPED", "DONE", "SHIPPED"],
      ["DELIVERED", "DONE", "DELIVERED"],
      ["DECLINED", null, null],
      ["CANCELLED", null, null],
      ["EXPIRED", null, null],
    ]
  );
  for (const status of DESIGN_REQUEST_STATUSES) {
    assert.ok(customerView(status).headline.length > 5);
    assert.equal(isOpenStatus(status) && isClosedStatus(status), false);
  }
  assert.deepEqual(DESIGN_REQUEST_STATUSES.filter(isOpenStatus), [
    "SUBMITTED", "AWAITING_DEPOSIT", "IN_DESIGN", "DESIGN_READY", "CHANGE_AWAITING_DEPOSIT", "APPROVED",
  ]);
});

test("deposits: integer arithmetic, half cents round up, percent from 1 to 50", () => {
  assert.equal(depositAmountMinor(9900n, 10), 990n);
  assert.equal(depositAmountMinor(104n, 10), 10n); // 10.4 -> 10
  assert.equal(depositAmountMinor(105n, 10), 11n); // 10.5 -> 11
  assert.equal(depositAmountMinor(106n, 10), 11n);
  assert.equal(depositAmountMinor(1n, 1), 0n); // 0.01 of a cent
  assert.equal(depositAmountMinor(50n, 1), 1n); // 0.5 -> 1
  assert.equal(depositAmountMinor(49n, 1), 0n);
  assert.equal(depositAmountMinor(999n, 50), 500n); // 499.5 -> 500
  assert.equal(depositAmountMinor(24900n, 50), 12450n);
  assert.equal(depositAmountMinor(0n, 10), 0n);
  // Far beyond what a float holds exactly
  assert.equal(percentOfMinor(900719925474099300n, 10), 90071992547409930n);
  for (const bad of [0, 51, -1, 10.5, Number.NaN, "10" as unknown as number]) {
    assert.equal(isValidDepositPercent(bad), false);
    assert.throws(() => depositAmountMinor(1000n, bad as number), RangeError);
  }
  assert.equal(isValidDepositPercent(1), true);
  assert.equal(isValidDepositPercent(50), true);
  assert.throws(() => depositAmountMinor(-1n, 10), RangeError);
  assert.throws(() => depositAmountMinor(100 as unknown as bigint, 10), RangeError);
});

test("deposits: the ceiling (founder answer 7) and the balance", () => {
  assert.equal(BALANCE_FLOOR_PERCENT, 10);
  const quote = 10000n;
  assert.equal(balanceFloorMinor(quote), 1000n);
  // First deposit paid (1000). Changes at 10% each are credited while the balance stays >= 1000
  let credited = 1000n;
  const outcomes: boolean[] = [];
  for (let change = 1; change <= 10; change++) {
    const decision = changeDepositDecision({ quoteTotalMinor: quote, creditedPaidMinor: credited, percent: 10 });
    assert.equal(decision.amountMinor, 1000n);
    outcomes.push(decision.credited);
    if (decision.credited) credited += decision.amountMinor;
  }
  // Eight changes are credited (balance reaches exactly the 10% floor), the rest are on top
  assert.deepEqual(outcomes, [true, true, true, true, true, true, true, true, false, false]);
  assert.equal(credited, 9000n);
  assert.equal(balanceDueMinor(quote, credited), 1000n);
  // The balance never goes below zero, whatever was credited
  assert.equal(balanceDueMinor(quote, 12000n), 0n);
  assert.equal(balanceDueMinor(quote, 0n), quote);
  assert.throws(() => balanceDueMinor(-1n, 0n), RangeError);
  assert.throws(() => changeDepositDecision({ quoteTotalMinor: quote, creditedPaidMinor: -1n, percent: 10 }), RangeError);
  // An odd-cent quote: the deposit and the floor use the same rounding
  const odd = changeDepositDecision({ quoteTotalMinor: 4999n, creditedPaidMinor: 500n, percent: 10 });
  assert.deepEqual(odd, { amountMinor: 500n, credited: true });
});

test("deposits: free photo swaps are counted per order, and the rule is stated in plain words", () => {
  assert.equal(photoSwapIsFree(0, 1), true);
  assert.equal(photoSwapIsFree(1, 1), false);
  assert.equal(photoSwapIsFree(0, 0), false);
  assert.equal(photoSwapIsFree(-1, 1), false);
  assert.equal(photoSwapIsFree(0.5, 1), false);
  const text = depositRuleSentences(10).join(" ");
  assert.match(text, /10% deposit/);
  assert.match(text, /counts toward your final price/);
  assert.match(text, /deposit is kept/);
  assert.match(text, /If we cannot deliver a design, your deposit is refunded\./);
  // Founder answer 7: change deposits are credited down to the floor, then charged on top
  assert.match(text, /further 10% of the quote, paid before we redo it/);
  assert.match(text, /charged on top of the price/);
});

test("quotes: the server adds the lines up; one base line; discounts subtract", () => {
  const lines: QuoteLine[] = [
    { kind: "BASE", label: " Medium, single-sided ", amountMinor: 9900n },
    { kind: "SIDE", label: "Second side", amountMinor: 5940n },
    { kind: "EXTRA", label: "Custom size", amountMinor: 2000n },
    { kind: "DISCOUNT", label: "Launch offer", amountMinor: 840n },
  ];
  const quote = computeQuote(lines);
  assert.equal(quote.ok, true);
  if (!quote.ok) return;
  assert.equal(quote.totalMinor, 17000n);
  assert.equal(quote.lines[0].label, "Medium, single-sided");
  // Stored and read back exactly, with amounts as text (JSON has no BigInt)
  const stored = JSON.parse(JSON.stringify(serializeQuoteLines(quote.lines)));
  assert.deepEqual(parseStoredQuoteLines(stored), quote.lines);

  const expectError = (candidate: QuoteLine[], error: string) => {
    const result = computeQuote(candidate);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.error, error);
  };
  expectError([], "no-lines");
  expectError([{ kind: "EXTRA", label: "x", amountMinor: 1n }], "no-base");
  expectError([lines[0], lines[0]], "two-bases");
  expectError([{ kind: "BASE", label: "", amountMinor: 1n }], "bad-label");
  expectError([{ kind: "BASE", label: "x", amountMinor: -1n }], "bad-amount");
  expectError([{ kind: "BASE", label: "x", amountMinor: 100 as unknown as bigint }], "bad-amount");
  expectError([{ kind: "BONUS" as "BASE", label: "x", amountMinor: 1n }], "bad-kind");
  expectError([{ kind: "BASE", label: "x", amountMinor: 0n }], "total-not-positive");
  expectError([lines[0], { kind: "DISCOUNT", label: "all", amountMinor: 9900n }], "total-not-positive");
  expectError([{ kind: "BASE", label: "x", amountMinor: 10_000_001n }], "total-too-large");
  expectError(Array.from({ length: QUOTE_MAX_LINES + 1 }, () => lines[2]), "too-many-lines");

  for (const hostile of [null, "x", [], [{ kind: "BASE", label: "x", amountMinor: 5 }], [{ kind: "BASE", label: "x", amountMinor: "-5" }], [{ kind: "BASE", label: "x", amountMinor: "1e3" }], [{ __proto__: { kind: "BASE" } }]]) {
    assert.equal(parseStoredQuoteLines(hostile), null);
  }
});

test("sizes: inches or millimetres, limits either way round", () => {
  assert.equal(toMm(3, "in"), 76);
  assert.equal(toMm(8, "in"), 203);
  assert.equal(toMm(10, "in"), 254);
  assert.equal(toMm(127, "mm"), 127);
  assert.equal(formatLimits(DEFAULT_SIZE_LIMITS), "3 x 3 in to 8 x 10 in");
  assert.equal(formatSizeMm({ widthMm: 127, heightMm: 178 }), "127 x 178 mm (5 x 7 in)");

  const ok = (w: string, h: string, unit: "in" | "mm") => checkCustomSize(w, h, unit, DEFAULT_SIZE_LIMITS);
  assert.deepEqual(ok("3", "3", "in"), { ok: true, size: { widthMm: 76, heightMm: 76 } });
  assert.deepEqual(ok("8", "10", "in"), { ok: true, size: { widthMm: 203, heightMm: 254 } });
  // Turned the other way: accepted, and stored as typed
  assert.deepEqual(ok("10", "8", "in"), { ok: true, size: { widthMm: 254, heightMm: 203 } });
  assert.deepEqual(ok("5,5", "7.25", "in"), { ok: true, size: { widthMm: 140, heightMm: 184 } });
  assert.deepEqual(ok("76", "76", "mm"), { ok: true, size: { widthMm: 76, heightMm: 76 } });
  assert.deepEqual(ok("203", "254", "mm"), { ok: true, size: { widthMm: 203, heightMm: 254 } });
  assert.deepEqual(ok("2.9", "5", "in"), { ok: false, problem: "too-small" });
  assert.deepEqual(ok("75", "100", "mm"), { ok: false, problem: "too-small" });
  assert.deepEqual(ok("8", "10.1", "in"), { ok: false, problem: "too-large" });
  assert.deepEqual(ok("9", "9", "in"), { ok: false, problem: "too-large" });
  assert.deepEqual(ok("255", "100", "mm"), { ok: false, problem: "too-large" });
  for (const junk of ["", " ", "abc", "-5", "+5", "1e2", "5.123", "5..5", "0", "00000", "5 in", "٥", "Infinity", "99999"]) {
    assert.equal(parseDimension(junk) === null || junk === "00000" || junk === "0", true, junk);
    assert.equal(ok(junk, "5", "in").ok, false, junk);
  }
  assert.equal(parseDimension(5 as unknown as string), null);
});

test("private link: 256 random bits, only a hash stored, constant-time check, expiry, rotation", () => {
  const token = generateLinkToken();
  assert.equal(Buffer.from(token, "base64url").length, 32);
  assert.equal(isWellFormedLinkToken(token), true);
  assert.notEqual(generateLinkToken(), token);
  const hash = hashLinkToken(token);
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.equal(hash.includes(token), false);
  assert.equal(verifyLinkToken(token, hash), true);
  assert.equal(verifyLinkToken(generateLinkToken(), hash), false);
  for (const bad of ["", "short", token + "A", token.slice(1), `${token.slice(0, 42)}=`, `${token.slice(0, 42)}/`, null, 42, undefined]) {
    assert.equal(verifyLinkToken(bad, hash), false);
  }
  assert.equal(verifyLinkToken(token, "not-a-hash"), false);
  assert.equal(verifyLinkToken(token, null), false);
  assert.equal(customerLinkPath(token), `/r/${token}`);

  assert.equal(isLinkExpired(null, NOW), false);
  const expiry = linkExpiryAfterClose(NOW);
  assert.equal(expiry.getTime() - NOW.getTime(), 30 * DAY);
  assert.equal(isLinkExpired(expiry, new Date(expiry.getTime() - 1)), false);
  assert.equal(isLinkExpired(expiry, expiry), true);

  const rotated = rotateLinkToken();
  assert.equal(verifyLinkToken(rotated.token, rotated.tokenHash), true);
  assert.equal(verifyLinkToken(token, rotated.tokenHash), false);

  const numbers = new Set(Array.from({ length: 200 }, generateRequestNumber));
  assert.equal(numbers.size, 200);
  for (const number of numbers) assert.match(number, REQUEST_NUMBER_PATTERN);
});

test("retention and the unpaid reminder", () => {
  assert.equal(filesDeleteAfter("IN_DESIGN", NOW), null);
  assert.equal(filesDeleteAfter("CANCELLED", null), null);
  for (const status of ["CANCELLED", "DECLINED", "EXPIRED"] as const) {
    assert.equal(filesDeleteAfter(status, NOW)!.getTime(), NOW.getTime() + 30 * DAY);
    assert.equal(isPastRetention(status, NOW, new Date(NOW.getTime() + 30 * DAY - 1)), false);
    assert.equal(isPastRetention(status, NOW, new Date(NOW.getTime() + 30 * DAY)), true);
  }
  assert.equal(filesDeleteAfter("DELIVERED", NOW)!.getTime(), NOW.getTime() + 365 * DAY);
  assert.equal(isPastRetention("DELIVERED", NOW, new Date(NOW.getTime() + 364 * DAY)), false);
  assert.equal(isPastRetention("PAID", NOW, new Date(NOW.getTime() + 999 * DAY)), false);

  const waiting = { status: "AWAITING_DEPOSIT" as const, waitingSince: NOW, reminderSentAt: null };
  assert.equal(unpaidReminderDue(waiting, 7, new Date(NOW.getTime() + 7 * DAY - 1)), false);
  assert.equal(unpaidReminderDue(waiting, 7, new Date(NOW.getTime() + 7 * DAY)), true);
  assert.equal(unpaidReminderDue({ ...waiting, reminderSentAt: NOW }, 7, new Date(NOW.getTime() + 9 * DAY)), false);
  assert.equal(unpaidReminderDue({ ...waiting, status: "IN_DESIGN" }, 7, new Date(NOW.getTime() + 9 * DAY)), false);
  assert.equal(unpaidCloseDue(waiting, 14, new Date(NOW.getTime() + 14 * DAY - 1)), false);
  assert.equal(unpaidCloseDue(waiting, 14, new Date(NOW.getTime() + 14 * DAY)), true);
  assert.equal(unpaidCloseDue({ ...waiting, waitingSince: null }, 14, new Date(NOW.getTime() + 99 * DAY)), false);
});

test("settings: the founder's defaults, and the limits on each value", () => {
  assert.deepEqual(DEFAULT_CUSTOM_ORDER_SETTINGS, {
    depositsEnabled: true,
    depositPercent: 10,
    freePhotoSwaps: 1,
    maxPhotoSwapsPerOrder: 3,
    minWidthMm: 76,
    minHeightMm: 76,
    maxWidthMm: 203,
    maxHeightMm: 254,
    maxReferences: 3,
    unpaidReminderDays: 7,
    unpaidCloseDays: 14,
    notifyFounder: true,
    maxUploadsPerDay: 400,
    maxUploadMbPerDay: 1000,
    maxUploadSessionsPerHour: 4,
    maxUploadsPerSession: 8,
    reviewHoldPerDay: 20,
    emergencyStopPerDay: 200,
  });
  assert.deepEqual(settingsProblems(DEFAULT_CUSTOM_ORDER_SETTINGS), []);
  const bad = (change: object) => settingsProblems({ ...DEFAULT_CUSTOM_ORDER_SETTINGS, ...change });
  assert.deepEqual(bad({ depositPercent: 0 }), ["deposit-percent"]);
  assert.deepEqual(bad({ depositPercent: 51 }), ["deposit-percent"]);
  assert.deepEqual(bad({ freePhotoSwaps: 6 }), ["free-photo-swaps"]);
  // The cap on photo changes per order counts the free ones (review PT-M3)
  assert.deepEqual(bad({ maxPhotoSwapsPerOrder: 0 }), ["max-photo-swaps"]);
  assert.deepEqual(bad({ maxPhotoSwapsPerOrder: 11 }), ["max-photo-swaps"]);
  assert.deepEqual(bad({ freePhotoSwaps: 4, maxPhotoSwapsPerOrder: 3 }), ["max-photo-swaps"]);
  assert.deepEqual(bad({ freePhotoSwaps: 3, maxPhotoSwapsPerOrder: 3 }), []);
  assert.deepEqual(bad({ minWidthMm: 300 }), ["size-limits"]);
  assert.deepEqual(bad({ maxHeightMm: 2.5 }), ["size-limits"]);
  assert.deepEqual(bad({ maxReferences: 6 }), ["max-references"]);
  assert.deepEqual(bad({ unpaidCloseDays: 0 }), ["close-days", "reminder-days"]);
  assert.deepEqual(bad({ unpaidReminderDays: 14 }), ["reminder-days"]);
  // Deposits apply only when switched on AND payments are configured
  assert.equal(depositsActive({ depositsEnabled: true }, true), true);
  assert.equal(depositsActive({ depositsEnabled: true }, false), false);
  assert.equal(depositsActive({ depositsEnabled: false }, true), false);
});

test("verses: stable ids, Vietnamese kept exactly", () => {
  assert.equal(new Set(LIBRARY_VERSES.map((v) => v.id)).size, LIBRARY_VERSES.length);
  const verse = findLibraryVerse("parents-gratitude")!;
  assert.equal(libraryVerseText(verse, "vi"), "Công cha như núi Thái Sơn,\nNghĩa mẹ như nước trong nguồn chảy ra.");
  assert.equal(libraryVerseText(verse, "en"), "Your love is our greatest inheritance.");
  assert.equal(libraryVerseText(verse, "both").split("\n").length, 3);
  assert.equal(libraryVerseText(verse, "vi"), libraryVerseText(verse, "vi").normalize("NFC"));
  assert.equal(findLibraryVerse("__proto__"), null);
  assert.equal(findLibraryVerse(7), null);
});

test("form: a valid submission is normalised; line breaks and diacritics survive", () => {
  const parsed = parseCustomRequestForm(
    validForm({
      sizeChoice: "other",
      otherWidth: "5",
      otherHeight: "7",
      verseChoice: "typed",
      // Decomposed accents, a zero-width space, a Windows line break and trailing spaces
      verseText: "Co\u0302ng cha\u200B như núi   \r\nThái Sơn\n\n\n\nNghĩa mẹ",
      names: "  Ba\u00A0&  Mẹ ",
      customerName: " Lan\tNguyen ",
      email: "  Lan@Example.COM ",
      phone: "+1 (214) 555-0100",
      language: "vi",
    })
  );
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  const input = parsed.input;
  assert.equal(input.verseText, "Công cha như núi\nThái Sơn\n\nNghĩa mẹ");
  assert.equal(input.verseText, input.verseText!.normalize("NFC"));
  assert.equal(input.names, "Ba & Mẹ");
  assert.equal(input.customerName, "Lan Nguyen");
  assert.equal(input.email, "lan@example.com");
  assert.equal(input.phone, "+1 (214) 555-0100");
  assert.deepEqual(input.size, { kind: "other", rawWidth: "5", rawHeight: "7", unit: "in" });
  assert.equal(input.hiddenCharsRemoved, 1);
  assert.equal(input.occasion, "parents-family");
  assert.equal(input.eventDate, null);
  assert.equal(input.notes, null);

  const library = parseCustomRequestForm(validForm({ verseChoice: "library", verseId: "memorial", occasion: "other" }));
  assert.equal(library.ok && library.input.verseId, "memorial");
  assert.equal(library.ok && library.input.occasion, null);
  // Text typed for an option that was not chosen is not kept
  const none = parseCustomRequestForm(validForm({ verseChoice: "none", verseText: "left over" }));
  assert.equal(none.ok && none.input.verseText, null);
});

test("form: hostile and incomplete input is refused field by field, never thrown", () => {
  const errorsFor = (overrides: Record<string, unknown>) => {
    const parsed = parseCustomRequestForm(validForm(overrides));
    assert.equal(parsed.ok, false, JSON.stringify(overrides).slice(0, 80));
    return parsed.ok ? {} : parsed.fieldErrors;
  };
  assert.ok(errorsFor({ division: "weapons" }).division);
  assert.ok(errorsFor({ occasion: "grand-opening" }).occasion); // belongs to another division
  assert.ok(errorsFor({ sizeChoice: "1 OR 1=1" }).sizeChoice);
  assert.ok(errorsFor({ sizeChoice: "other", otherUnit: "ft" }).otherUnit);
  assert.ok(errorsFor({ sides: "triple" }).sides);
  assert.ok(errorsFor({ verseChoice: "library", verseId: "constructor" }).verseId);
  assert.ok(errorsFor({ verseChoice: "typed", verseText: " \u200B " }).verseText);
  assert.ok(errorsFor({ verseText: "x".repeat(VERSE_MAX + 1) }).verseText);
  assert.ok(errorsFor({ notes: "x".repeat(NOTES_MAX + 1) }).notes);
  assert.ok(errorsFor({ names: "x".repeat(121) }).names);
  assert.ok(errorsFor({ customerName: "   " }).customerName);
  for (const email of ["", "lan", "lan@", "@example.com", "lan@example", "lan @example.com", "lan@exa mple.com", "<script>@x.co", "a@b.c", `${"a".repeat(250)}@example.com`]) {
    assert.ok(errorsFor({ email }).email, email);
  }
  assert.ok(errorsFor({ phone: "call me" }).phone);
  assert.ok(errorsFor({ language: "fr" }).language);
  assert.ok(errorsFor({ consentRights: "" }).consentRights);
  assert.ok(errorsFor({ consentPhoto: "off" }).consentPhoto);
  assert.ok(errorsFor({ consentTerms: undefined }).consentTerms);
  assert.ok(errorsFor({ photoTickets: ["a", "b", "c", "d", "e", "f"] }).photoTickets);
  assert.ok(errorsFor({ photoTickets: ["same", "same"] }).photoTickets);
  assert.ok(errorsFor({ referenceDesigns: ["../etc/passwd"] }).referenceDesigns);
  assert.ok(errorsFor({ referenceDesigns: ["a", "a"] }).referenceDesigns);
  assert.ok(errorsFor({ referenceDesigns: ["a", "b", "c", "d", "e", "f"] }).referenceDesigns);
  // Unknown fields, wrong types and prototype tricks are refused, not ignored
  assert.ok(errorsFor({ admin: "true" }).form);
  assert.ok(errorsFor({ price: "0" }).form);
  assert.ok(Object.keys(errorsFor({ notes: 5 })).length > 0);
  assert.ok(Object.keys(errorsFor({ photoTickets: "x" })).length > 0);
  for (const junk of [null, undefined, 5, "x", [], JSON.parse('{"__proto__":{"division":"personal"}}')]) {
    assert.equal(parseCustomRequestForm(junk).ok, false);
  }
});

test("form: only known fields are read from a submission; files are ignored; the honeypot is noticed", () => {
  const formData = new FormData();
  formData.set("division", "business");
  formData.set("occasion", "grand-opening");
  formData.set("sizeChoice", "other");
  formData.set("otherWidth", "8");
  formData.set("otherHeight", "10");
  formData.set("otherUnit", "in");
  formData.set("sides", "double");
  formData.set("customerName", "Minh");
  formData.set("email", "minh@example.com");
  formData.set("consentRights", "on");
  formData.set("consentPhoto", "on");
  formData.set("consentTerms", "on");
  formData.append("referenceDesign", "wedding-blessing");
  formData.append("photoTicket", "ticket-1");
  formData.append("photoTicket", new Blob(["not a ticket"]), "evil.png");
  formData.set("totalMinor", "1");
  formData.set("status", "PAID");
  const raw = readCustomRequestFormData(formData);
  assert.equal("totalMinor" in raw, false);
  assert.equal("status" in raw, false);
  assert.deepEqual(raw.photoTickets, ["ticket-1"]);
  assert.deepEqual(raw.referenceDesigns, ["wedding-blessing"]);
  const parsed = parseCustomRequestForm(raw);
  assert.equal(parsed.ok, true);
  assert.equal(honeypotTripped(formData), false);
  formData.set("website", "https://spam.example");
  assert.equal(honeypotTripped(formData), true);
});

test("uploads, first gate: the bytes decide, never the name or the claimed type", () => {
  assert.deepEqual(checkUploadCandidate(jpegBytes()), { ok: true, format: "jpeg" });
  const png = new Uint8Array(64);
  png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.deepEqual(checkUploadCandidate(png), { ok: true, format: "png" });
  const webp = new Uint8Array(64);
  webp.set(Buffer.from("RIFF\0\0\0\0WEBP"));
  assert.deepEqual(checkUploadCandidate(webp), { ok: true, format: "webp" });

  const refused = (bytes: Uint8Array) => {
    const result = checkUploadCandidate(bytes);
    assert.equal(result.ok, false);
    return result.ok ? "" : result.message;
  };
  assert.match(refused(new Uint8Array(0)), /empty/);
  assert.equal(MAX_UPLOAD_FILE_BYTES, 4 * 1024 * 1024);
  assert.match(refused(jpegBytes(MAX_UPLOAD_FILE_BYTES + 1)), /4 MB or smaller/);
  assert.equal(checkUploadCandidate(jpegBytes(MAX_UPLOAD_FILE_BYTES)).ok, true);
  const heic = new Uint8Array(64);
  heic.set(Buffer.from("\0\0\0\x18ftypheic"));
  assert.equal(sniffUpload(heic), "heic");
  assert.match(refused(heic), /HEIC/);
  for (const [name, head] of [
    ["gif", "GIF89a"], ["pdf", "%PDF-1.7"], ["svg", '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'],
    ["xml", '<?xml version="1.0"?><svg/>'], ["html", "<!doctype html><script>alert(1)</script>"],
    ["zip", "PK\x03\x04"], ["exe", "MZ\x90\0"], ["text", "hello"],
  ] as const) {
    const bytes = new Uint8Array(128);
    bytes.set(Buffer.from(head, "latin1"));
    assert.match(refused(bytes), /Only JPEG, PNG and WebP/, name);
  }
  // A file that only looks like a PNG by name: a truncated signature is not enough
  assert.match(refused(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0])), /Only JPEG/);
  // A polyglot (image signature, script after it) passes this first gate by design: the second
  // gate decodes the pixels and writes a new image, which drops everything else. See
  // UploadService.validateAndSanitizeImage and its tests.
  const polyglot = jpegBytes(512);
  polyglot.set(Buffer.from("<script>alert(1)</script>"), 100);
  assert.equal(checkUploadCandidate(polyglot).ok, true);

  assert.equal(sanitizeDisplayName("../../etc/passwd"), "passwd");
  assert.equal(sanitizeDisplayName("C:\\Users\\me\\mẹ.jpg"), "mẹ.jpg");
  assert.equal(sanitizeDisplayName('<img src=x onerror="1">.png'), "img src=x onerror=1.png");
  assert.equal(sanitizeDisplayName("\u202Egnp.exe"), "gnp.exe");
  assert.equal(sanitizeDisplayName(""), "image");
  assert.equal(sanitizeDisplayName(null), "image");
  assert.equal(sanitizeDisplayName("x".repeat(500)).length, 60);

  const HOURS_3 = 3 * 60 * 60 * 1000;
  assert.equal(orphanUploadExpired(NOW, null, new Date(NOW.getTime() + HOURS_3 - 1)), false);
  assert.equal(orphanUploadExpired(NOW, null, new Date(NOW.getTime() + HOURS_3)), true);
  assert.equal(orphanUploadExpired(NOW, NOW, new Date(NOW.getTime() + 99 * DAY)), false);
});

test("upload sessions and tickets: sealed, bound to purpose and session, expiring, unforgeable", () => {
  const key = deriveUploadTicketKey("s".repeat(40));
  const otherKey = deriveUploadTicketKey("t".repeat(40));
  assert.throws(() => deriveUploadTicketKey("short"));
  assert.notDeepEqual(key, deriveReceiptKey("s".repeat(40)));

  const session = newUploadSession(NOW);
  const sealedSession = sealUploadSession(session, key);
  assert.deepEqual(openUploadSession(sealedSession, key, NOW), session);
  assert.equal(openUploadSession(sealedSession, otherKey, NOW), null);
  assert.equal(openUploadSession(sealedSession, key, new Date(session.expiresAt)), null);
  assert.equal(openUploadSession("", key, NOW), null);
  assert.equal(openUploadSession(null, key, NOW), null);

  const payload: UploadTicketPayload = {
    sessionId: session.sessionId,
    purpose: "PHOTO",
    objectKey: "https://store.private.blob.example/custom-request-photos/abc.webp",
    mimeType: "image/webp",
    sha256: "b".repeat(64),
    width: 3000,
    height: 2000,
    sizeBytes: 1_234_567,
    expiresAt: NOW.getTime() + 60_000,
  };
  const ticket = sealUploadTicket(payload, key);
  assert.equal(ticket.includes("blob"), false, "the storage address is not readable in the ticket");
  assert.deepEqual(openUploadTicket(ticket, key, NOW, "PHOTO"), payload);
  // Wrong field, wrong key, expired, altered
  assert.equal(openUploadTicket(ticket, key, NOW, "REFERENCE"), null);
  assert.equal(openUploadTicket(ticket, otherKey, NOW, "PHOTO"), null);
  assert.equal(openUploadTicket(ticket, key, new Date(payload.expiresAt), "PHOTO"), null);
  const parts = ticket.split(".");
  const flipped = Buffer.from(parts[3], "base64url");
  flipped[0] ^= 1;
  assert.equal(openUploadTicket([parts[0], parts[1], parts[2], flipped.toString("base64url")].join("."), key, NOW, "PHOTO"), null);
  // A session is not a ticket and a ticket is not a session, though sealed with the same key
  assert.equal(openUploadTicket(sealedSession, key, NOW, "PHOTO"), null);
  assert.equal(openUploadSession(ticket, key, NOW), null);
  for (const junk of ["", "x", "v1.a.b.c", "x".repeat(5000), null, 5, {}]) {
    assert.equal(openUploadTicket(junk, key, NOW, "PHOTO"), null);
  }
  // A ticket whose contents are out of range is refused even when correctly sealed
  for (const change of [{ width: 0 }, { height: 99999 }, { sizeBytes: -1 }, { sha256: "zz" }, { mimeType: "text/html" }, { objectKey: "" }, { sessionId: "nope" }]) {
    assert.equal(openUploadTicket(sealUploadTicket({ ...payload, ...change } as UploadTicketPayload, key), key, NOW, "PHOTO"), null, JSON.stringify(change));
  }

  const receiptKey = deriveReceiptKey("s".repeat(40));
  const receipt = { requestNumber: "TBR-7K2M9QXD", token: generateLinkToken(), emailed: false, expiresAt: NOW.getTime() + 1000 };
  const sealedReceipt = sealReceipt(receipt, receiptKey);
  assert.equal(sealedReceipt.includes(receipt.token), false);
  assert.deepEqual(openReceipt(sealedReceipt, receiptKey, NOW), receipt);
  assert.equal(openReceipt(sealedReceipt, key, NOW), null);
  assert.equal(openReceipt(sealedReceipt, receiptKey, new Date(receipt.expiresAt)), null);
  assert.equal(openReceipt(undefined, receiptKey, NOW), null);
  assert.equal(crypto.timingSafeEqual(key, key), true);
});

// ── Review 1A fixes (docs/CUSTOM_ORDER_REVIEW_1A.md) ─────────────────────────────

test("CO-M2: a CSP report never puts a customer's link token, or any query string, in the log", () => {
  const token = "A".repeat(43);
  for (const raw of [
    `https://thibut.com/r/${token}`,
    `https://thibut.com/r/${token}?done=accepted`,
    `https://thibut.com/r/${token}/files/11111111-1111-4111-8111-111111111111`,
    `https://thibut.com/R/${token}`,
    `https://thibut.com//r/${token}`,
    `https://thibut.com/%72/${token}`,
    `/r/${token}?x=1`,
    `r/${token}`,
  ]) {
    const safe = sanitizeReportedUri(raw);
    assert.equal(safe.includes(token), false, raw);
    assert.match(safe, /\/r\/\[token\]$/, raw);
  }
  assert.equal(sanitizeReportedUri("https://thibut.com/custom/request?ref=secret#frag"), "https://thibut.com/custom/request");
  assert.equal(sanitizeReportedUri("https://thibut.com/reviews/abc"), "https://thibut.com/reviews/abc");
  assert.equal(sanitizeReportedUri("inline"), "inline");
  assert.equal(sanitizeReportedUri(undefined), "");
});

test("CO-M5 and CO-L8: placeholder keys and secrets count as not configured", () => {
  for (const key of ["", "sk_test_placeholder", "sk_test_replace_me", "sk_live_" + "x".repeat(28), "sk_test_short", "pk_live_" + "a1B2".repeat(8), "your_stripe_secret_key"]) {
    assert.equal(looksLikeRealStripeKey(key), false, key);
  }
  assert.equal(looksLikeRealStripeKey("sk_test_" + "a1B2c3D4".repeat(4)), true);
  assert.equal(looksLikeRealStripeKey(" sk_live_" + "Zx9Kq2Lm".repeat(4) + " "), true);

  for (const secret of ["", "short", "replace-with-a-long-random-string-of-at-least-32-chars", "REPLACE_ME_REPLACE_ME_REPLACE_ME_REPLACE_ME", "changeme".repeat(5), "a".repeat(40), "your_anon_session_secret_goes_here_please"]) {
    assert.equal(usableServerSecret(secret), null, secret);
  }
  assert.equal(usableServerSecret("  7f3a9c1e5b2d8f4a6c0e9b7d1a3f5c8e2b4d6f0a  "), "7f3a9c1e5b2d8f4a6c0e9b7d1a3f5c8e2b4d6f0a");

  const on = { ...REVIEW_DEFAULTS, depositsEnabled: true };
  assert.equal(depositStateText({ ...on, depositsEnabled: false }, true), "Deposits: off");
  assert.equal(
    depositStateText(on, false),
    "Deposits: on, but payments are not set up, so customers accept quotes without paying"
  );
  assert.match(depositStateText(on, true), /^Deposits: active/);
});

test("CO-M6: every deposit sentence depends on deposits being active, not merely switched on", () => {
  assert.deepEqual(formPaymentSentences(false, 10), []);
  assert.deepEqual(formPaymentSentences(true, 10), depositRuleSentences(10));
  assert.equal(formTermsEnding(false), ".");
  assert.match(formTermsEnding(true), /deposit rule/);
  assert.match(FORM_NO_DEPOSIT_NOTE, /No payment is taken at this step\./);
  assert.equal(NO_PAYMENT_NOW, "No payment is taken at this step.");

  assert.match(customerHeadline("AWAITING_DEPOSIT", false), /No payment is taken at this step/);
  assert.doesNotMatch(customerHeadline("AWAITING_DEPOSIT", false), /deposit/i);
  assert.match(customerHeadline("AWAITING_DEPOSIT", true), /deposit/i);
  assert.doesNotMatch(customerHeadline("CHANGE_AWAITING_DEPOSIT", false), /deposit/i);
  assert.doesNotMatch(customerHeadline("APPROVED", true), /Pay the balance/);
  assert.doesNotMatch(customerHeadline("APPROVED", false), /Pay the balance/);

  assert.match(changeDepositSentence(10, "$11.00", true), /counts toward your final price/);
  assert.match(changeDepositSentence(10, "$11.00", false), /charged on top of your final price/);
  // The limit the customer is told is the limit the server enforces
  assert.equal(CHANGE_COMMENT_LIMIT, 1000);
  assert.match(CUSTOMER_PROBLEM_TEXT.comment, /1,000 characters/);
});

test("CO-M7: a body is counted while it is read and reading stops at the cap", async () => {
  let pulled = 0;
  const endless = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulled += 1;
      controller.enqueue(new Uint8Array(1024));
    },
  });
  // No Content-Length is involved at all: only the bytes that actually arrive count
  assert.deepEqual(await readBodyCapped(endless, 10 * 1024), { ok: false, reason: "too-large" });
  assert.ok(pulled <= 13, `stopped early (pulled ${pulled} chunks)`);
  assert.deepEqual(await readBodyCapped(null, 10), { ok: false, reason: "unreadable" });

  const small = await readBodyCapped(new Response(new Uint8Array([1, 2, 3])).body, 3);
  assert.deepEqual(small, { ok: true, bytes: new Uint8Array([1, 2, 3]) });
  assert.deepEqual(await readBodyCapped(new Response(new Uint8Array(4)).body, 3), { ok: false, reason: "too-large" });

  const form = new FormData();
  form.set("purpose", "PHOTO");
  form.set("file", new Blob([new Uint8Array(2000)]), "image");
  const make = (headers: Record<string, string> = {}) => {
    const request = new Request("https://thibut.com/api/custom-requests/uploads", { method: "POST", body: form });
    for (const [name, value] of Object.entries(headers)) request.headers.set(name, value);
    return request;
  };
  const read = await readFormDataCapped(make(), 64 * 1024);
  assert.equal(read.ok, true);
  if (read.ok) {
    assert.equal(read.form.get("purpose"), "PHOTO");
    assert.equal((read.form.get("file") as Blob).size, 2000);
  }
  // A lying Content-Length changes nothing: the real body is over the cap and is refused
  assert.deepEqual(await readFormDataCapped(make({ "content-length": "10" }), 1000), { ok: false, reason: "too-large" });
  const notForm = new Request("https://thibut.com/x", { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
  assert.deepEqual(await readFormDataCapped(notForm, 1000), { ok: false, reason: "unreadable" });
});

test("CO-L4: no emailed link without a real site address in production", () => {
  assert.equal(emailLinkBase(undefined, true), null);
  assert.equal(emailLinkBase("", true), null);
  assert.equal(emailLinkBase("http://thibut.com", true), null);
  assert.equal(emailLinkBase("https://localhost:3000", true), null);
  assert.equal(emailLinkBase("not a url", true), null);
  assert.equal(emailLinkBase("https://thibut.com/", true), "https://thibut.com");
  assert.equal(emailLinkBase(undefined, false), "http://localhost:3000");
});

test("CO-L6: an admin notice is shown only when this server signed it for this page, recently", () => {
  const key = deriveAdminNoticeKey("n".repeat(40));
  const now = new Date("2026-12-01T12:00:00Z");
  const path = "/adm/admin/custom-orders";
  const sealed = sealAdminNotice({ kind: "notice", path, message: "3 files deleted. Remaining: 0." }, key, now);
  assert.equal(openAdminNotice(sealed, { kind: "notice", path }, key, now), "3 files deleted. Remaining: 0.");
  // Free text, another page, another kind, another key, an altered value, an old value: nothing
  assert.equal(openAdminNotice("Your session expired. Sign in at evil.example", { kind: "notice", path }, key, now), null);
  assert.equal(openAdminNotice(sealed, { kind: "notice", path: `${path}/settings` }, key, now), null);
  assert.equal(openAdminNotice(sealed, { kind: "error", path }, key, now), null);
  assert.equal(openAdminNotice(sealed, { kind: "notice", path }, deriveAdminNoticeKey("m".repeat(40)), now), null);
  assert.equal(openAdminNotice(`${sealed.slice(0, -2)}xx`, { kind: "notice", path }, key, now), null);
  assert.equal(openAdminNotice(sealed, { kind: "notice", path }, key, new Date(now.getTime() + ADMIN_NOTICE_TTL_MS)), null);
  assert.equal(openAdminNotice(undefined, { kind: "notice", path }, key, now), null);

  // The link the admin is shown once is sealed with a key of its own, not the receipt's
  const secret = "s".repeat(40);
  const linkKey = deriveAdminLinkKey(secret);
  const token = "T".repeat(43);
  const cookie = sealReceipt({ requestNumber: "TBR-7K2M9QXD", token, emailed: false, expiresAt: now.getTime() + 1000 }, linkKey);
  assert.equal(openReceipt(cookie, linkKey, now)?.token, token);
  assert.equal(openReceipt(cookie, deriveReceiptKey(secret), now), null);
});

test("CO-H2: the receipt of a held request carries no link", () => {
  const key = deriveReceiptKey("r".repeat(40));
  const now = new Date("2026-12-01T12:00:00Z");
  const held = sealReceipt({ requestNumber: "TBR-7K2M9QXD", token: null, emailed: false, held: true, expiresAt: now.getTime() + RECEIPT_TTL_MS }, key);
  assert.deepEqual(openReceipt(held, key, now), { requestNumber: "TBR-7K2M9QXD", token: null, emailed: false, held: true, expiresAt: now.getTime() + RECEIPT_TTL_MS });
  // A receipt that is not held must carry a well-formed link
  const broken = sealReceipt({ requestNumber: "TBR-7K2M9QXD", token: null, emailed: false, expiresAt: now.getTime() + RECEIPT_TTL_MS }, key);
  assert.equal(openReceipt(broken, key, now), null);
});

test("CO-H1 and CO-H2: the flood limits are settings with defaults and are validated", () => {
  assert.deepEqual(
    [REVIEW_DEFAULTS.maxUploadsPerDay, REVIEW_DEFAULTS.maxUploadMbPerDay, REVIEW_DEFAULTS.maxUploadSessionsPerHour, REVIEW_DEFAULTS.maxUploadsPerSession, REVIEW_DEFAULTS.reviewHoldPerDay, REVIEW_DEFAULTS.emergencyStopPerDay],
    [400, 1000, 4, 8, 20, 200]
  );
  assert.deepEqual(reviewSettingsProblems(REVIEW_DEFAULTS), []);
  assert.ok(reviewSettingsProblems({ ...REVIEW_DEFAULTS, maxUploadsPerDay: 0 }).includes("upload-limits"));
  assert.ok(reviewSettingsProblems({ ...REVIEW_DEFAULTS, maxUploadsPerSession: 17 }).includes("upload-limits"));
  assert.ok(reviewSettingsProblems({ ...REVIEW_DEFAULTS, reviewHoldPerDay: 50, emergencyStopPerDay: 50 }).includes("request-limits"));
  assert.ok(reviewSettingsProblems({ ...REVIEW_DEFAULTS, emergencyStopPerDay: Number.NaN }).includes("request-limits"));
});
