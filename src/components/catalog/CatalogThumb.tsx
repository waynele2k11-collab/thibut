"use client";

// A small catalog picture for the cart and checkout. A stored catalog image (a Studio sample)
// can stop being served when its design is unpublished or removed; an address kept in a cart
// then answers 404. This shows a neutral placeholder in that case, never a broken image.
import { useState } from "react";
import Image from "next/image";
import { catalogImageLoader, storedCatalogImage } from "@/lib/catalog/catalogImages";

export function CatalogThumb({
  src,
  alt,
  sizes,
  className = "object-cover",
}: {
  src: string;
  alt: string;
  sizes: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span
        role="img"
        aria-label={`${alt} (picture no longer available)`}
        data-catalog-thumb="placeholder"
        className="absolute inset-0 block bg-surface-container"
      />
    );
  }
  return (
    <Image
      src={src}
      alt={alt}
      fill
      sizes={sizes}
      // Stored images are served by our own route with a short cache life, at a fixed width:
      // a cart row gets the thumbnail, never the full picture. The image optimizer would keep
      // its own copy for much longer, so it is not used for them.
      loader={storedCatalogImage(src) !== null ? catalogImageLoader : undefined}
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
