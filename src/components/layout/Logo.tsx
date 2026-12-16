import type { CSSProperties } from "react";

/**
 * The Thi Bút logo: the lotus mark beside the wordmark.
 *
 * Both parts are drawn as CSS masks over the current text colour, so the same
 * files (public/brand/*.svg) serve the light header and the dark footer. The
 * name is kept as text for screen readers and for copy and paste.
 */
const MARK_RATIO = "618 / 342";
const WORDMARK_RATIO = "931 / 263";

function mask(file: string, aspectRatio: string): CSSProperties {
  const value = `url(/brand/${file}) center / contain no-repeat`;
  return { aspectRatio, mask: value, WebkitMask: value };
}

const SIZES = {
  header: { mark: "h-7 md:h-9", wordmark: "h-6 md:h-8", gap: "gap-2 md:gap-3" },
  small: { mark: "h-6", wordmark: "h-5", gap: "gap-2" },
} as const;

export function Logo({ size = "header" }: { size?: keyof typeof SIZES }) {
  const s = SIZES[size];
  return (
    <span className={`inline-flex items-center ${s.gap}`}>
      <span aria-hidden="true" className={`block bg-current ${s.mark}`} style={mask("thibut-mark.svg", MARK_RATIO)} />
      <span aria-hidden="true" className={`block bg-current ${s.wordmark}`} style={mask("thibut-wordmark.svg", WORDMARK_RATIO)} />
      <span className="sr-only">Thi Bút</span>
    </span>
  );
}
