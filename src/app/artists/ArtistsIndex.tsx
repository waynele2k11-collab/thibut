import type { Metadata } from "next";
import Link from "@/i18n/Link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { ArtistPortrait } from "@/components/artists/ArtistPortrait";
import { fill } from "@/i18n/dictionaries";
import { sectionAlternates, sectionCard } from "@/i18n/release";
import { getSectionDictionary } from "@/i18n/server";
import { artistName, artistPlace, type PublicArtist } from "@/lib/artists/artist";
import {
  artListName,
  artListNames,
  artistsFilterChoices,
  artistsFilterPath,
  artistsMatching,
  type ArtListValue,
  type ArtLists,
  type ArtistsFilter,
  type ArtistsFilterChoice,
} from "@/lib/artists/artLists";
import { loadArtListsForShop, loadArtListsStrict } from "@/lib/artists/artListStore";
import { countArtistWorks, loadVisibleArtists, loadVisibleArtistsStrict } from "@/lib/artists/artistStore";
import { ARTISTS_APPLY_PATH, ARTISTS_PATH, SHOP_PATH, artistProfilePath } from "@/lib/shop-paths";

/**
 * The Artists page and its filtered addresses (stage A1 of the artist area,
 * docs/PHASE2_PLAN.md): /artists, /artists/style/<word> and /artists/specialty/<word>, each
 * also under /vi. One view for all three.
 *
 * Only artists switched to "shown" in admin are here, and only list values that are not
 * hidden. The filter row offers a style or a specialty only when a shown artist has it, so
 * it never leads to an empty page. A filtered address for a value that does not exist, or
 * that is hidden, is "not found"; when the records cannot be read just now a filtered page
 * is an error and never "not found".
 */

interface IndexData {
  /** Every shown artist. */
  all: PublicArtist[];
  /** The artists this address shows. */
  shown: PublicArtist[];
  choices: ArtistsFilterChoice[];
  /** The style or specialty of a filtered address. */
  active: ArtListValue | null;
}

async function load(filter: ArtistsFilter): Promise<IndexData> {
  if (filter.kind === "all") {
    const [all, lists] = await Promise.all([loadVisibleArtists(), loadArtListsForShop()]);
    return { all, shown: all, choices: artistsFilterChoices(lists, all), active: null };
  }
  // A filtered address: the value must exist and be visible. Without migration 0023 there is
  // no such page at all.
  const lists: ArtLists | null = await loadArtListsStrict();
  if (!lists) notFound();
  const active = (filter.kind === "style" ? lists.styles : lists.specialties).find((value) => value.slug === filter.slug);
  if (!active) notFound();
  const all = await loadVisibleArtistsStrict();
  return { all, shown: artistsMatching(all, filter), choices: artistsFilterChoices(lists, all), active };
}

/** The value's name inside a sentence: lower case, as "Vietnamese calligraphy artists". */
function inSentence(locale: "en" | "vi", value: ArtListValue): string {
  return artListName(locale, value).toLocaleLowerCase(locale === "vi" ? "vi-VN" : "en-US");
}

export async function artistsIndexMetadata(filter: ArtistsFilter): Promise<Metadata> {
  const { requestLocale, locale, t } = await getSectionDictionary("shopping");
  const a = t.artists;
  const path = artistsFilterPath(filter);
  if (filter.kind === "all") {
    return {
      title: a.metaTitle,
      description: a.metaDescription,
      alternates: sectionAlternates("shopping", requestLocale, ARTISTS_PATH),
      openGraph: sectionCard("shopping", requestLocale, ARTISTS_PATH, a.metaTitle, a.metaDescription),
    };
  }
  const { shown, active } = await load(filter);
  if (!active) return { title: t.pageMeta.notFound, robots: { index: false } };
  const name = inSentence(locale, active);
  const title = fill(filter.kind === "style" ? a.styleMetaTitle : a.specialtyMetaTitle, { name });
  const description = fill(filter.kind === "style" ? a.styleMetaDescription : a.specialtyMetaDescription, { name });
  return {
    title,
    description,
    alternates: sectionAlternates("shopping", requestLocale, path),
    openGraph: sectionCard("shopping", requestLocale, path, title, description),
    // A filter with nobody under it says so and is kept out of search engines.
    ...(shown.length === 0 ? { robots: { index: false, follow: true } } : {}),
  };
}

const CHIP =
  "inline-flex items-center min-h-11 px-4 rounded-full border font-label-caps text-label-caps uppercase transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary";
const CHIP_ON = "bg-primary text-on-primary border-primary";
const CHIP_OFF = "border-outline-variant text-on-surface hover:border-outline";

export async function ArtistsIndexView({ filter }: { filter: ArtistsFilter }) {
  const { locale, t } = await getSectionDictionary("shopping");
  const a = t.artists;
  const { all, shown, choices, active } = await load(filter);
  const works = await countArtistWorks(shown.map((artist) => artist.id));
  const styles = choices.filter((choice) => choice.kind === "style");
  const specialties = choices.filter((choice) => choice.kind === "specialty");
  const isOn = (choice: ArtistsFilterChoice) => filter.kind === choice.kind && filter.slug === choice.value.slug;

  return (
    <main className="min-h-screen bg-background text-on-background pb-16 md:pb-24">
      <section className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop pt-8 md:pt-16 pb-8 text-center flex flex-col items-center gap-3">
        <p className="font-label-caps text-label-caps uppercase text-secondary">{a.eyebrow}</p>
        <h1 className="font-display-lg-mobile text-display-lg-mobile md:font-display-lg md:text-display-lg text-primary">
          {active ? fill(a.filteredHeading, { name: artListName(locale, active) }) : a.title}
        </h1>
        <p className="font-body-lg text-body-lg text-on-surface-variant max-w-2xl">{a.lead}</p>
      </section>

      {choices.length > 0 && (
        <nav
          aria-label={a.filterLabel}
          data-artists-filter
          className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop pb-8 flex flex-col gap-3"
        >
          <ul className="flex flex-wrap items-center gap-2">
            <li>
              <Link
                href={ARTISTS_PATH}
                aria-current={filter.kind === "all" ? "page" : undefined}
                className={`${CHIP} ${filter.kind === "all" ? CHIP_ON : CHIP_OFF}`}
              >
                {`${a.filterAll} (${all.length})`}
              </Link>
            </li>
          </ul>
          {[
            { label: a.filterStyles, list: styles },
            { label: a.filterSpecialties, list: specialties },
          ]
            .filter((group) => group.list.length > 0)
            .map((group) => (
              <div key={group.label} className="flex flex-wrap items-center gap-2">
                <span className="font-label-caps text-label-caps uppercase text-on-surface-variant mr-1">{group.label}</span>
                <ul className="flex flex-wrap items-center gap-2">
                  {group.list.map((choice) => (
                    <li key={`${choice.kind}-${choice.value.id}`}>
                      <Link
                        href={artistsFilterPath({ kind: choice.kind, slug: choice.value.slug })}
                        aria-current={isOn(choice) ? "page" : undefined}
                        className={`${CHIP} ${isOn(choice) ? CHIP_ON : CHIP_OFF}`}
                      >
                        {`${artListName(locale, choice.value)} (${choice.count})`}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
        </nav>
      )}

      <section className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop">
        {all.length === 0 ? (
          <div className="rounded-lg border border-surface-variant bg-surface-container-lowest p-8 md:p-12 text-center flex flex-col items-center gap-4">
            <p className="font-body-lg text-body-lg text-on-surface-variant max-w-md">{a.empty}</p>
            <Link
              href={SHOP_PATH}
              className="inline-flex items-center justify-center gap-2 min-h-12 bg-primary text-on-primary px-8 py-3 rounded font-label-caps text-label-caps uppercase hover:bg-secondary hover:text-on-secondary transition-colors motion-reduce:transition-none"
            >
              {a.browseShop}
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>
        ) : shown.length === 0 ? (
          <p className="font-body-lg text-body-lg text-on-surface-variant text-center">
            {fill(a.filteredEmpty, { name: active ? artListName(locale, active) : "" })}
          </p>
        ) : (
          <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-gutter">
            {shown.map((artist) => {
              const name = artistName(locale, artist);
              const place = artistPlace(artist);
              const count = works.get(artist.id) ?? 0;
              return (
                <li key={artist.id}>
                  <Link
                    href={artistProfilePath(artist.slug)}
                    className="group flex h-full flex-col gap-3 rounded-lg border border-surface-variant bg-surface-container-lowest p-4 hover:border-outline transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                  >
                    <ArtistPortrait
                      picturePath={artist.picturePath}
                      name={name}
                      sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
                    />
                    <div className="flex flex-col gap-1">
                      <h2 className="font-headline-sm text-headline-sm text-primary">{name}</h2>
                      {artist.styles.length > 0 && (
                        <p className="font-label-caps text-label-caps uppercase text-secondary">
                          {artListNames(locale, artist.styles)}
                        </p>
                      )}
                      {artist.specialties.length > 0 && (
                        <p className="font-body-md text-body-md text-on-surface-variant">
                          {artListNames(locale, artist.specialties)}
                        </p>
                      )}
                      {place && <p className="font-body-md text-body-md text-on-surface-variant">{place}</p>}
                      <p className="font-body-md text-body-md text-on-surface-variant">
                        {count === 0 ? a.noWorksYet : count === 1 ? a.oneWork : fill(a.works, { count })}
                      </p>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section
        data-artists-apply
        className="max-w-container-max mx-auto px-margin-mobile md:px-margin-desktop mt-12 md:mt-16"
      >
        <div className="rounded-lg border border-surface-variant bg-surface-container-lowest p-6 md:p-8 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <p className="font-body-lg text-body-lg text-on-surface max-w-2xl">{a.applyLead}</p>
          <Link
            href={ARTISTS_APPLY_PATH}
            className="inline-flex shrink-0 items-center justify-center gap-2 min-h-12 border border-primary text-primary px-8 py-3 rounded font-label-caps text-label-caps uppercase hover:bg-primary hover:text-on-primary transition-colors motion-reduce:transition-none"
          >
            {a.applyCta}
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </div>
      </section>
    </main>
  );
}
