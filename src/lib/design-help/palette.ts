/**
 * A small colour palette from an image's pixels. Pure; the editor calls it in the browser
 * with pixels it sampled from a picture already in the design. The picture itself goes nowhere.
 */

export const PALETTE_DEFAULT_COLOURS = 5;
/** Two picked colours are at least this far apart (straight-line distance in RGB). */
const MIN_DISTANCE = 56;

function hex(value: number): string {
  return Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0");
}

/**
 * The most common colours of `rgba` (four numbers per pixel), most common first, at most
 * `max` (4 to 6). See-through pixels are ignored. Fewer than four are returned only when the
 * picture has fewer distinct colours.
 */
export function paletteFromPixels(rgba: ArrayLike<number>, max: number = PALETTE_DEFAULT_COLOURS): string[] {
  const want = Math.max(4, Math.min(6, Math.floor(Number.isFinite(max) ? max : PALETTE_DEFAULT_COLOURS)));
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (let at = 0; at + 3 < rgba.length; at += 4) {
    if (rgba[at + 3]! < 128) continue;
    const r = rgba[at]!;
    const g = rgba[at + 1]!;
    const b = rgba[at + 2]!;
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.n += 1;
      bucket.r += r;
      bucket.g += g;
      bucket.b += b;
    } else {
      buckets.set(key, { n: 1, r, g, b });
    }
  }
  const ranked = [...buckets.values()]
    .map((bucket) => ({ n: bucket.n, r: bucket.r / bucket.n, g: bucket.g / bucket.n, b: bucket.b / bucket.n }))
    .sort((a, b) => b.n - a.n);
  const picked: typeof ranked = [];
  for (const colour of ranked) {
    if (picked.length >= want) break;
    const near = picked.some((p) => Math.hypot(p.r - colour.r, p.g - colour.g, p.b - colour.b) < MIN_DISTANCE);
    if (!near) picked.push(colour);
  }
  return picked.map((colour) => `#${hex(colour.r)}${hex(colour.g)}${hex(colour.b)}`);
}
