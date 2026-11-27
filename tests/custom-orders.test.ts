/**
 * Custom orders, pure rules (docs/CUSTOM_ORDER_PLAN.md): statuses, quotes, deposits, sizes,
 * the private link, retention, settings, the form schema, upload checks and sealed tickets.
 */
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  BALANCE_FLOOR_PERCENT,
  balanceDueMinor,
  balanceFloorMinor,
  changeDepositDecision,
  depositAmountMinor,
  depositRuleSentences,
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
  assert.match(text, /cannot deliver.*returned/);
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
    minWidthMm: 76,
    minHeightMm: 76,
    maxWidthMm: 203,
    maxHeightMm: 254,
    maxReferences: 3,
    unpaidReminderDays: 7,
    unpaidCloseDays: 14,
    notifyFounder: true,
  });
  assert.deepEqual(settingsProblems(DEFAULT_CUSTOM_ORDER_SETTINGS), []);
  const bad = (change: object) => settingsProblems({ ...DEFAULT_CUSTOM_ORDER_SETTINGS, ...change });
  assert.deepEqual(bad({ depositPercent: 0 }), ["deposit-percent"]);
  assert.deepEqual(bad({ depositPercent: 51 }), ["deposit-percent"]);
  assert.deepEqual(bad({ freePhotoSwaps: 6 }), ["free-photo-swaps"]);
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

  assert.equal(orphanUploadExpired(NOW, null, new Date(NOW.getTime() + DAY - 1)), false);
  assert.equal(orphanUploadExpired(NOW, null, new Date(NOW.getTime() + DAY)), true);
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
