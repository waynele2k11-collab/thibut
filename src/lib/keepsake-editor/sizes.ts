// Piece sizes offered in the keepsake editor and the Studio sample builder.
// They are built from the shop's one list of standard sizes (src/lib/catalog/sizeLabel.ts),
// the same sizes customers choose on the design pages and the custom request form. A size
// that is not square is offered both ways round. Custom millimetres are always available.
//
// These are code constants matching the defaults the database is given (migration 0009):
// the editor runs in the browser and does not read the catalog, so a size an administrator
// changes on the Catalog page is typed here as a custom size until this list is updated.
import { STANDARD_KEEPSAKE_SIZES, dimensionsText } from "../catalog/sizeLabel";

export type KeepsakeSize = { id: string; label: string; wMm: number; hMm: number };

function preset(key: string, name: string, way: "" | "portrait" | "landscape", wMm: number, hMm: number): KeepsakeSize {
  const text = dimensionsText({ widthMm: wMm, heightMm: hMm });
  return {
    id: way ? `${key}-${way}` : key,
    label: `${name}${way ? ` ${way}` : ""}, ${text}`,
    wMm,
    hMm,
  };
}

export const KEEPSAKE_SIZES: readonly KeepsakeSize[] = STANDARD_KEEPSAKE_SIZES.flatMap((size) =>
  size.widthMm === size.heightMm
    ? [preset(size.key, size.name, "", size.widthMm, size.heightMm)]
    : [
        preset(size.key, size.name, "portrait", size.widthMm, size.heightMm),
        preset(size.key, size.name, "landscape", size.heightMm, size.widthMm),
      ]
);

export const KEEPSAKE_SIZES_NOTE =
  "These are the shop's standard sizes. Confirm them against a real mold or sheet before making films.";

export const DEFAULT_MARGIN_MM = 3;
