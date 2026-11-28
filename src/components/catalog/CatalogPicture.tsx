// One catalog picture on a page. A stored picture (a sample saved from the Admin Studio) is
// offered at a few fixed widths, so a phone downloads a small file and a desktop a larger
// one; the print original is never sent to the shop. The shop's own `/keepsakes/*.webp`
// pictures go through the image optimizer exactly as before.
import Image from "next/image";
import {
  CATALOG_DEFAULT_WIDTH,
  catalogImageSrcSet,
  catalogImageVariantUrl,
} from "@/lib/catalog/catalogImages";

export function CatalogPicture({
  src,
  alt,
  sizes,
  preload = false,
  className,
}: {
  src: string;
  alt: string;
  /** How wide the picture is drawn at each screen width; the browser picks the file from it. */
  sizes: string;
  /** True for the first picture a visitor sees (loaded at once); the rest load when near. */
  preload?: boolean;
  className?: string;
}) {
  const srcSet = catalogImageSrcSet(src);
  if (srcSet !== null) {
    // A plain <img> (inside a <picture> that takes no space of its own), not next/image:
    // next/image writes its own list of widths (640w, 750w,
    // ...) that would not match the files our route sends. This list names the true width of
    // each file, so the browser's choice is right. The image optimizer is not involved; the
    // route serves each file with its own five-minute cache.
    return (
      <picture className="contents">
        <img
          src={catalogImageVariantUrl(src, CATALOG_DEFAULT_WIDTH)}
          srcSet={srcSet}
          sizes={sizes}
          alt={alt}
          loading={preload ? "eager" : "lazy"}
          fetchPriority={preload ? "high" : "auto"}
          decoding="async"
          data-catalog-picture="stored"
          className={`absolute inset-0 h-full w-full ${className ?? ""}`.trim()}
        />
      </picture>
    );
  }
  return <Image src={src} alt={alt} fill sizes={sizes} preload={preload} className={className} />;
}
