"use client";

import { useState } from "react";
import Link from "@/i18n/Link";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { fill } from "@/i18n/dictionaries";
import { localePath, type Locale } from "@/i18n/locale";
import { useLocale, useSectionDictionary } from "@/i18n/LocaleProvider";
import { artworkColorLabel, artworkShapeLabel } from "@/lib/catalog/artworkColors";
import {
  buildShopFilterHref,
  hasActiveShopFilters,
  type ShopComputedFacets,
  type ShopFacetOption,
  type ShopFilterState,
} from "@/lib/catalog/shopFilters";
import { MAX_SEARCH_QUERY_LENGTH } from "@/lib/catalog/shopSearch";

interface ShopFilterBarProps {
  basePath: string;
  locale: Locale;
  filters: ShopFilterState;
  facets: ShopComputedFacets;
  totalMatching: number;
  /** Optional facet keys hidden on dedicated landing pages (e.g. hide style facet on /shop/style/[style]). */
  omitFacets?: readonly (keyof ShopComputedFacets)[];
}

type FacetSpec = {
  facetKey: keyof ShopComputedFacets;
  filterKey: Exclude<keyof ShopFilterState, "q">;
  heading: string;
  options: ShopFacetOption[];
  activeValue?: string;
};

interface ActiveFilterPill {
  key: keyof ShopFilterState;
  label: string;
  clearHref: string;
}

export function ShopFilterBar({
  basePath,
  locale,
  filters,
  facets,
  totalMatching,
  omitFacets = [],
}: ShopFilterBarProps) {
  const siteLocale = useLocale();
  const { shop: s } = useSectionDictionary("shopping");
  const [drawerOpen, setDrawerOpen] = useState(false);

  const omitted = new Set(omitFacets);
  const allSpecs: FacetSpec[] = [
    {
      facetKey: "collections",
      filterKey: "collection",
      heading: s.facetCollection,
      options: facets.collections,
      activeValue: filters.collection,
    },
    {
      facetKey: "styles",
      filterKey: "style",
      heading: s.facetStyle,
      options: facets.styles,
      activeValue: filters.style,
    },
    {
      facetKey: "artists",
      filterKey: "artist",
      heading: s.facetArtist,
      options: facets.artists,
      activeValue: filters.artist,
    },
    {
      facetKey: "shapes",
      filterKey: "shape",
      heading: s.facetShape,
      options: facets.shapes,
      activeValue: filters.shape,
    },
    {
      facetKey: "colors",
      filterKey: "color",
      heading: s.facetColor,
      options: facets.colors,
      activeValue: filters.color,
    },
    {
      facetKey: "sizes",
      filterKey: "size",
      heading: s.facetSize,
      options: facets.sizes,
      activeValue: filters.size,
    },
  ];
  const groups = allSpecs.filter((g) => !omitted.has(g.facetKey) && g.options.length > 0);

  // Always-visible active-filter chips (even when a facet has 0 catalog options or mobile drawer
  // is collapsed — audit W2-M6), so shoppers can inspect and clear any active filter individually.
  const activePills: ActiveFilterPill[] = [];
  if (filters.q) {
    activePills.push({
      key: "q",
      label: `“${filters.q}”`,
      clearHref: buildShopFilterHref(basePath, filters, { q: undefined }),
    });
  }
  for (const spec of allSpecs) {
    if (!spec.activeValue || omitted.has(spec.facetKey)) continue;
    const matched = spec.options.find((opt) => opt.value === spec.activeValue);
    let valueLabel = matched?.label ?? spec.activeValue;
    if (!matched && spec.filterKey === "shape" && filters.shape) {
      valueLabel = artworkShapeLabel(filters.shape, locale);
    } else if (!matched && spec.filterKey === "color" && filters.color) {
      valueLabel = artworkColorLabel(filters.color, locale);
    }
    activePills.push({
      key: spec.filterKey,
      label: `${spec.heading}: ${valueLabel}`,
      clearHref: buildShopFilterHref(basePath, filters, { [spec.filterKey]: undefined }),
    });
  }

  const activeFacetCount = activePills.filter((p) => p.key !== "q").length;
  const anyActive = hasActiveShopFilters(filters);
  // Uses request/site locale (`useLocale()`) so submitting stays under `/vi/...` just like `<Link>` (audit W2-L2).
  const formAction = localePath(siteLocale, basePath);
  const countText =
    totalMatching === 1 ? s.oneResultCount : fill(s.resultsCount, { count: totalMatching });

  return (
    <div className="rounded-lg border border-surface-variant bg-surface-container-lowest p-4 md:p-6 space-y-4">
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
        <form action={formAction} method="GET" role="search" className="flex flex-1 gap-2">
          {filters.collection && <input type="hidden" name="collection" value={filters.collection} />}
          {filters.style && <input type="hidden" name="style" value={filters.style} />}
          {filters.artist && <input type="hidden" name="artist" value={filters.artist} />}
          {filters.shape && <input type="hidden" name="shape" value={filters.shape.toLowerCase()} />}
          {filters.color && <input type="hidden" name="color" value={filters.color} />}
          {filters.size && <input type="hidden" name="size" value={filters.size} />}

          <label htmlFor="shop-search-input" className="sr-only">
            {s.searchLabel}
          </label>
          <div className="relative flex-1">
            <Search
              className="w-4 h-4 text-on-surface-variant absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="shop-search-input"
              name="q"
              type="search"
              defaultValue={filters.q ?? ""}
              key={filters.q ?? ""}
              maxLength={MAX_SEARCH_QUERY_LENGTH}
              placeholder={s.searchPlaceholder}
              className="w-full min-h-11 rounded border border-outline-variant bg-background pl-10 pr-3.5 py-2 font-body-md text-body-md text-on-surface placeholder:text-on-surface-variant focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
            />
          </div>
          <button
            type="submit"
            className="inline-flex items-center justify-center min-h-11 px-5 rounded bg-primary text-on-primary font-label-caps text-label-caps uppercase hover:bg-secondary hover:text-on-secondary transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
          >
            {s.searchButton}
          </button>
        </form>

        {groups.length > 0 && (
          <button
            type="button"
            onClick={() => setDrawerOpen((prev) => !prev)}
            aria-expanded={drawerOpen}
            aria-controls="shop-filter-groups"
            className="md:hidden inline-flex items-center justify-center gap-2 min-h-11 px-4 rounded border border-outline text-primary font-label-caps text-label-caps uppercase hover:bg-surface-container-high transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
          >
            <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
            <span>{s.filtersToggle}</span>
            {activeFacetCount > 0 && (
              <span className="rounded-full bg-secondary text-on-secondary px-2 py-0.5 font-label-caps text-label-caps">
                {fill(s.filtersActiveCount, { count: activeFacetCount })}
              </span>
            )}
          </button>
        )}
      </div>

      {activePills.length > 0 && (
        <div className="flex flex-wrap items-center gap-2" aria-label={s.filtersToggle}>
          {activePills.map((pill) => (
            <Link
              key={pill.key}
              href={pill.clearHref}
              className="inline-flex items-center gap-1.5 min-h-11 px-3.5 py-1.5 rounded-full border border-secondary bg-surface-container text-primary font-body-md text-body-md hover:border-primary transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
            >
              <span>{pill.label}</span>
              <X className="w-3.5 h-3.5 text-secondary shrink-0" aria-hidden="true" />
            </Link>
          ))}
        </div>
      )}

      {groups.length > 0 && (
        <div
          id="shop-filter-groups"
          className={`${drawerOpen ? "block" : "hidden"} md:block pt-2 border-t border-surface-variant space-y-4`}
        >
          {groups.map((group) => (
            <div key={group.facetKey} className="space-y-2">
              <p className="font-label-caps text-label-caps uppercase text-on-surface-variant">
                {group.heading}
              </p>
              <div className="flex flex-wrap gap-2">
                {group.options.map((opt) => {
                  const isActive = group.activeValue === opt.value;
                  const href = buildShopFilterHref(basePath, filters, {
                    [group.filterKey]: isActive ? undefined : opt.value,
                  });
                  return (
                    <Link
                      key={opt.value}
                      href={href}
                      aria-current={isActive ? "true" : undefined}
                      className={`inline-flex items-center gap-1.5 min-h-11 px-3.5 py-2 rounded-full border font-body-md text-body-md transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary ${
                        isActive
                          ? "border-primary bg-primary text-on-primary"
                          : "border-surface-variant bg-background text-on-surface hover:border-outline"
                      }`}
                    >
                      <span>{opt.label}</span>
                      <span
                        className={`font-label-caps text-label-caps ${
                          isActive ? "text-on-primary/80" : "text-on-surface-variant"
                        }`}
                      >
                        ({opt.count})
                      </span>
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-surface-variant">
        <p className="font-body-md text-body-md text-on-surface-variant" aria-live="polite">
          {countText}
        </p>
        {anyActive && (
          <Link
            href={basePath}
            className="inline-flex items-center gap-1.5 min-h-11 px-3 rounded font-label-caps text-label-caps uppercase text-secondary hover:text-primary transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
          >
            <X className="w-4 h-4" aria-hidden="true" />
            {s.clearAllFilters}
          </Link>
        )}
      </div>
    </div>
  );
}
