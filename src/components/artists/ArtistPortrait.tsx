// An artist's picture or seal, shown whole in a square. With no picture the square holds the
// first letter of the name, so the grid of artists keeps its shape.
import { CatalogPicture } from "@/components/catalog/CatalogPicture";

export function ArtistPortrait({
  picturePath,
  name,
  sizes,
  className = "",
}: {
  picturePath: string | null;
  name: string;
  sizes: string;
  className?: string;
}) {
  return (
    <div
      data-artist-portrait
      className={`relative aspect-square overflow-hidden rounded-lg border border-surface-variant bg-surface-container ${className}`.trim()}
    >
      {picturePath ? (
        <CatalogPicture src={picturePath} alt={name} sizes={sizes} className="object-contain" />
      ) : (
        <span
          aria-hidden="true"
          className="absolute inset-0 flex items-center justify-center font-display-lg-mobile text-display-lg-mobile text-on-surface-variant"
        >
          {name.trim().charAt(0).toUpperCase()}
        </span>
      )}
    </div>
  );
}
