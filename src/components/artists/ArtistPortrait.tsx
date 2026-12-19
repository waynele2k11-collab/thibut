// An artist's picture or seal, shown whole in a square. With no picture the square holds the
// first letter of the name, so the grid of artists keeps its shape.
//
// The picture is one stored file at /artist-picture/<id> (src/lib/artists/artistPicture.ts):
// a plain <img>, never the image optimizer, which would keep its own public copy of a
// picture that stops being public when the artist is hidden.
import { storedArtistPicturePath } from "@/lib/artists/artist";

export function ArtistPortrait({
  picturePath,
  name,
  sizes,
  className = "",
}: {
  picturePath: string | null;
  name: string;
  /** Kept for callers; the one stored file is small enough to be sent at every screen width. */
  sizes: string;
  className?: string;
}) {
  void sizes;
  const src = storedArtistPicturePath(picturePath);
  return (
    <div
      data-artist-portrait
      className={`relative aspect-square overflow-hidden rounded-lg border border-surface-variant bg-surface-container ${className}`.trim()}
    >
      {src ? (
        <picture className="contents">
          <img
            src={src}
            alt={name}
            loading="lazy"
            decoding="async"
            data-artist-picture
            className="absolute inset-0 h-full w-full object-contain"
          />
        </picture>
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
