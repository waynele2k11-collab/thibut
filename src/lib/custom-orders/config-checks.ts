/**
 * Decides whether a configured secret is real (review findings CO-M5 and CO-L8). Pure, so it
 * can be tested. Values are checked and never printed.
 */
import { isPlaceholderSecret } from "@/lib/security/placeholder";

export function looksLikePlaceholder(value: string): boolean {
  const lower = value.toLowerCase();
  return (
    isPlaceholderSecret(value) ||
    lower.includes("replace_me") ||
    lower.includes("replace-me") ||
    lower.includes("changeme") ||
    lower.includes("change_me") ||
    lower.includes("placeholder") ||
    lower.includes("your_") ||
    /^(.)\1+$/.test(value)
  );
}

/** The signing secret, or null when it is missing, short, or copied from an example file. */
export function usableServerSecret(raw: string | undefined | null): string | null {
  const value = raw?.trim() ?? "";
  if (value.length < 32 || looksLikePlaceholder(value)) return null;
  return value;
}

/** A real secret key has the provider's prefix, a long random tail and no placeholder words. */
export function looksLikeRealStripeKey(raw: string | undefined | null): boolean {
  const key = raw?.trim() ?? "";
  if (!/^(sk|rk)_(live|test)_[A-Za-z0-9]{24,}$/.test(key)) return false;
  return !looksLikePlaceholder(key) && !/x{8,}/i.test(key);
}
