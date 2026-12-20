// Admin only: the tick boxes of one of the two lists (Styles & specialties) on an artist's
// form and on a design's "Artist and proof" block. Drawn on the server. The boxes are named
// "<prefix>_<id>", which tickedArtListIds reads (src/lib/artists/artLists.ts). A hidden
// value is offered only where it is already ticked, so saving the form does not drop it.
import { ADMIN_LABEL } from "@/components/admin/AdminNotice";
import type { ArtListRow } from "@/lib/artists/artLists";

const CHECK = "inline-flex items-start gap-2 min-h-11 font-body-md text-body-md text-on-surface";

export function ArtListTicks({
  legend,
  prefix,
  values,
  chosen,
  className,
}: {
  legend: string;
  prefix: "style" | "specialty";
  values: readonly ArtListRow[];
  chosen: readonly string[];
  className?: string;
}) {
  const offered = values.filter((value) => !value.hidden || chosen.includes(value.id));
  return (
    <fieldset className={className}>
      <legend className={ADMIN_LABEL}>{legend}</legend>
      {offered.length === 0 ? (
        <p className="font-body-md text-body-md text-on-surface-variant">
          This list is empty. Add values in Artists, Styles &amp; specialties.
        </p>
      ) : (
        <div className="flex flex-wrap gap-x-6">
          {offered.map((value) => (
            <label key={value.id} className={CHECK}>
              <input type="checkbox" name={`${prefix}_${value.id}`} defaultChecked={chosen.includes(value.id)} className="mt-1" />
              {value.nameEn}
              {value.hidden ? " (hidden)" : ""}
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}
