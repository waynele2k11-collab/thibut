"use client";

// One catalog picture on a page. A stored picture (a sample saved from the Admin Studio) is
// asked for at one of a few fixed widths, so a phone downloads a small file and a desktop a
// larger one; the print original is never sent to the shop. The shop's own
// `/keepsakes/*.webp` pictures go through the image optimizer exactly as before.
//
// A client component because `next/image` takes its `loader` as a function, and a function
// cannot be passed from a server page.
import Image from "next/image";
import { catalogImageLoader, storedCatalogImage } from "@/lib/catalog/catalogImages";

export function CatalogPicture({
  src,
  alt,
  sizes,
  priority = false,
  className,
}: {
  src: string;
  alt: string;
  /** How wide the picture is drawn at each screen width; the browser picks the file from it. */
  sizes: string;
  /** True for the first picture a visitor sees (loaded at once); the rest load when near. */
  priority?: boolean;
  className?: string;
}) {
  const stored = storedCatalogImage(src) !== null;
  return (
    <Image
      src={src}
      alt={alt}
      fill
      sizes={sizes}
      priority={priority}
      // Stored pictures: our own route, at a fixed width, with its five-minute cache. The
      // image optimizer would keep its own copy for much longer, so it is not used for them.
      loader={stored ? catalogImageLoader : undefined}
      className={className}
    />
  );
}
