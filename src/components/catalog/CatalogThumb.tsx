"use client";

// A small catalog picture for the cart and checkout. A stored catalog image (a Studio sample)
// can stop being served when its design is unpublished or removed; an address kept in a cart
// then answers 404. This shows a neutral placeholder in that case, never a broken image.
import { useState } from "react";
import Image from "next/image";
import { fill } from "@/i18n/dictionaries";
import { useDictionary } from "@/i18n/LocaleProvider";
import { catalogThumbSources } from "@/lib/catalog/catalogImages";

export function CatalogThumb({
  src,
  alt,
  sizes,
  className = "object-cover",
}: {
  src: string;
  alt: string;
  /** Used for the shop's own pictures only; a stored picture always gets the thumbnail. */
  sizes: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  // Drawn on the cart and on checkout, which belong to different sections: the label follows
  // the foundation, which is released whenever either of them is.
  const { unavailable } = useDictionary().thumb;
  if (failed) {
    return (
      <span
        role="img"
        aria-label={fill(unavailable, { alt })}
        data-catalog-thumb="placeholder"
        className="absolute inset-0 block bg-surface-container"
      />
    );
  }
  const stored = catalogThumbSources(src);
  if (stored) {
    // A cart row gets the 240 px thumbnail (the 480 px file on a sharp screen), never the
    // full picture. A plain <img> so the two files named are exactly the two the route sends;
    // the image optimizer is not used for stored pictures.
    return (
      <picture className="contents">
        <img
          src={stored.src}
          srcSet={stored.srcSet}
          alt={alt}
          loading="lazy"
          decoding="async"
          data-catalog-thumb="stored"
          onError={() => setFailed(true)}
          className={`absolute inset-0 h-full w-full ${className}`}
        />
      </picture>
    );
  }
  return (
    <Image
      src={src}
      alt={alt}
      fill
      sizes={sizes}
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
