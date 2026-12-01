// Admin Studio samples: an in-browser check that a font really draws each character.
// Used when the server's font registry cannot check a font. Browser only.
//
// A character the font lacks is drawn by the browser in a fallback font. So: draw the character
// once asking for the font with a serif fallback, once with a sans-serif fallback, and once in
// the fallback alone. If the font has the character, the first two are identical and differ
// from the third. If the first equals the third, or the first two differ, a fallback drew it.

const SIZE = 48;
const BOX = 96;

function draw(context: CanvasRenderingContext2D, font: string, ch: string): Uint8ClampedArray {
  context.clearRect(0, 0, BOX, BOX);
  context.font = font;
  context.textBaseline = "middle";
  context.textAlign = "center";
  context.fillStyle = "#000";
  context.fillText(ch, BOX / 2, BOX / 2);
  return context.getImageData(0, 0, BOX, BOX).data;
}

function same(a: Uint8ClampedArray, b: Uint8ClampedArray): boolean {
  if (a.length !== b.length) return false;
  for (let i = 3; i < a.length; i += 4) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function blank(a: Uint8ClampedArray): boolean {
  for (let i = 3; i < a.length; i += 4) {
    if (a[i] !== 0) return false;
  }
  return true;
}

/**
 * Characters of `text` that the loaded font `family` does not draw itself: unique, in order of
 * first appearance. Returns null when the browser cannot run the check.
 */
export function fallbackDrawnChars(family: string, text: string): string[] | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = BOX;
  canvas.height = BOX;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  const quoted = `"${family.replace(/["\\]/g, "")}"`;
  const missing: string[] = [];
  const seen = new Set<string>();
  for (const ch of Array.from(text.normalize("NFC"))) {
    if (/\s/u.test(ch) || seen.has(ch)) continue;
    seen.add(ch);
    const withSerif = draw(context, `${SIZE}px ${quoted}, serif`, ch);
    const withSans = draw(context, `${SIZE}px ${quoted}, sans-serif`, ch);
    const serifOnly = draw(context, `${SIZE}px serif`, ch);
    const sansOnly = draw(context, `${SIZE}px sans-serif`, ch);
    if (blank(withSerif)) {
      missing.push(ch);
      continue;
    }
    const fontDrewIt = same(withSerif, withSans) && !(same(withSerif, serifOnly) && same(withSans, sansOnly));
    if (!fontDrewIt) missing.push(ch);
  }
  return missing;
}
