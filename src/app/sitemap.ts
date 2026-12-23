import { MetadataRoute } from 'next';
import {
  loadActiveShopStyleSlugs,
  loadShopFormatDesigns,
} from '@/lib/catalog/artworkAttributeStore';
import { inLocale, loadCategoryTree } from '@/lib/catalog/categoryTreeLoader';
import { listShopDesigns } from '@/lib/catalog/keepsakeCatalog';
import { designEntries } from '@/lib/catalog/sitemapDesigns';
import {
  ARTISTS_APPLY_PATH,
  ARTISTS_PATH,
  SHOP_COUNTER_DISPLAY_PATH,
  SHOP_PATH,
  SHOP_WALL_ART_PATH,
  VERSES_PATH,
  artistProfilePath,
  artistsSpecialtyPath,
  artistsStylePath,
  categoryPath,
  divisionPath,
  shopStylePath,
} from '@/lib/shop-paths';
import { loadVisibleArtists } from '@/lib/artists/artistStore';
import { isValidArtistSlug } from '@/lib/artists/artist';
import { isValidArtListSlug } from '@/lib/artists/artLists';
import { localePath } from '@/i18n/locale';
import { isReleased, type ViSection } from '@/i18n/release';

type Entry = MetadataRoute.Sitemap[number];
type Frequency = NonNullable<Entry['changeFrequency']>;

// Rebuilt at most once an hour, so a design published or hidden in the catalog reaches the
// sitemap without a new deploy (the list is read from the database, not from the request).
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = 'https://thibut.com';
  // Visible divisions and subcategories, as managed in the catalog's Categories page.
  const tree = await loadCategoryTree();
  // The same tree with Vietnamese names. A name that reads the same in both has no
  // Vietnamese wording (none stored that is still current, none built in).
  const vietnameseTree = await inLocale(tree, 'vi');
  const lastModified = new Date();
  // Every design a shopper can open from a list, in both languages. A hidden design, a
  // design in a hidden category, and an uploaded design with nothing to buy are in neither
  // list, so they are never in the sitemap. If the catalog cannot be read, the sitemap still
  // answers with its other pages.
  const [englishDesigns, vietnameseDesigns] = await Promise.all([
    listShopDesigns('en'),
    listShopDesigns('vi'),
  ]).catch(() => [[], []] as [Awaited<ReturnType<typeof listShopDesigns>>, Awaited<ReturnType<typeof listShopDesigns>>]);
  // The artists the shop shows (never a hidden one). Never throws: none when unreadable.
  const artists = (await loadVisibleArtists()).filter((artist) => isValidArtistSlug(artist.slug));
  // The filtered artists pages that have somebody on them: a style or a specialty at least
  // one shown artist carries. (An artist only carries values that are not hidden.) An empty
  // filtered page exists but is kept out of search engines, so it is not listed.
  const wordsOf = (list: 'styles' | 'specialties') =>
    [...new Set(artists.flatMap((artist) => artist[list].map((value) => value.slug)))]
      .filter((word) => isValidArtListSlug(word))
      .sort();
  const styleWords = wordsOf('styles');
  const specialtyWords = wordsOf('specialties');
  // Style and format landing pages are listed only while at least one published visible
  // design matches them (empty landing pages emit noindex — audit W2-M7, W2-L4).
  const [activeShopStyleSlugs, wallArtDesigns, counterDisplayDesigns] = await Promise.all([
    loadActiveShopStyleSlugs(englishDesigns).then((slugs) => slugs.filter((slug) => isValidArtListSlug(slug))),
    loadShopFormatDesigns('wall-art', 'en', englishDesigns).catch(() => []),
    loadShopFormatDesigns('counter-display', 'en', englishDesigns).catch(() => []),
  ]);
  const at = (path: string) => `${baseUrl}${path === '/' ? '' : path}`;

  // A page that is still English only, or whose section is held back: listed once.
  const englishOnly = (path: string, changeFrequency: Frequency, priority: number): Entry => ({
    url: at(path),
    lastModified,
    changeFrequency,
    priority,
  });
  // A page whose every sentence exists in both languages and whose section is released
  // (src/i18n/release.ts): listed at both addresses, each naming the other and the English
  // one as the default. The Vietnamese address is the English one with /vi in front.
  const inBothLanguages = (
    section: ViSection,
    path: string,
    changeFrequency: Frequency,
    priority: number,
    hasVietnamese = true
  ): Entry[] => {
    if (!isReleased(section) || !hasVietnamese) return [englishOnly(path, changeFrequency, priority)];
    const languages = { en: at(path), vi: at(localePath('vi', path)), 'x-default': at(path) };
    return [
      { url: languages.en, lastModified, changeFrequency, priority, alternates: { languages } },
      {
        url: languages.vi,
        lastModified,
        changeFrequency,
        priority: Math.round((priority - 0.1) * 10) / 10,
        alternates: { languages },
      },
    ];
  };

  return [
    ...inBothLanguages('foundation', '/', 'weekly', 1.0),
    ...inBothLanguages('shopping', '/custom', 'monthly', 0.8),
    ...inBothLanguages('shopping', SHOP_PATH, 'weekly', 0.9),
    ...(wallArtDesigns.length > 0 ? inBothLanguages('shopping', SHOP_WALL_ART_PATH, 'weekly', 0.8) : []),
    ...(counterDisplayDesigns.length > 0 ? inBothLanguages('shopping', SHOP_COUNTER_DISPLAY_PATH, 'weekly', 0.8) : []),
    ...activeShopStyleSlugs.flatMap((slug) => inBothLanguages('shopping', shopStylePath(slug), 'weekly', 0.7)),
    ...tree.divisions.flatMap((division, d) =>
      inBothLanguages(
        'shopping',
        divisionPath(division.slug),
        'weekly',
        0.9,
        vietnameseTree.divisions[d]?.name !== division.name
      )
    ),
    ...tree.divisions.flatMap((division, d) =>
      division.subcategories.flatMap((sub, s) =>
        // A category without a Vietnamese name has no /vi entry: its page there would carry
        // an English heading.
        inBothLanguages(
          'shopping',
          categoryPath(division.slug, sub.slug),
          'weekly',
          0.7,
          vietnameseTree.divisions[d]?.subcategories[s]?.name !== sub.name
        )
      )
    ),
    // A design without a Vietnamese title has no /vi entry: its page there would carry an
    // English heading (the same rule as a category above).
    ...designEntries(englishDesigns, vietnameseDesigns).flatMap((design) =>
      inBothLanguages('shopping', design.path, 'weekly', 0.6, design.hasVietnamese)
    ),
    // The artists' pages. The list and the application form are always there (the menu
    // always links to them); a filtered page only while an artist is on it.
    ...inBothLanguages('shopping', ARTISTS_PATH, 'weekly', 0.7),
    ...inBothLanguages('shopping', ARTISTS_APPLY_PATH, 'monthly', 0.5),
    ...styleWords.flatMap((word) => inBothLanguages('shopping', artistsStylePath(word), 'weekly', 0.6)),
    ...specialtyWords.flatMap((word) => inBothLanguages('shopping', artistsSpecialtyPath(word), 'weekly', 0.6)),
    ...artists.flatMap((artist) => inBothLanguages('shopping', artistProfilePath(artist.slug), 'weekly', 0.7)),
    ...inBothLanguages('shopping', '/how-it-works', 'monthly', 0.6),
    ...inBothLanguages('shopping', VERSES_PATH, 'monthly', 0.6),
    // Batch A of docs/LANGUAGE_VERSIONS_CHECKLIST.md. About is not listed: nothing links to it.
    ...inBothLanguages('info', '/business-partners', 'monthly', 0.6),
    ...inBothLanguages('info', '/support', 'monthly', 0.5),
  ];
}
