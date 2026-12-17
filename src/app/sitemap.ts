import { MetadataRoute } from 'next';
import { inLocale, loadCategoryTree } from '@/lib/catalog/categoryTreeLoader';
import { localePath } from '@/i18n/locale';
import { isReleased, type ViSection } from '@/i18n/release';

type Entry = MetadataRoute.Sitemap[number];
type Frequency = NonNullable<Entry['changeFrequency']>;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = 'https://thibut.com';
  // Visible divisions and subcategories, as managed in the catalog's Categories page.
  const tree = await loadCategoryTree();
  // The same tree with Vietnamese names. A name that reads the same in both has no
  // Vietnamese wording (none stored that is still current, none built in).
  const vietnameseTree = await inLocale(tree, 'vi');
  const lastModified = new Date();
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
    ...tree.divisions.flatMap((division, d) =>
      inBothLanguages(
        'shopping',
        `/${division.slug}`,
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
          `/${division.slug}/${sub.slug}`,
          'weekly',
          0.7,
          vietnameseTree.divisions[d]?.subcategories[s]?.name !== sub.name
        )
      )
    ),
    ...inBothLanguages('shopping', '/how-it-works', 'monthly', 0.6),
    ...inBothLanguages('shopping', '/verse-library', 'monthly', 0.6),
    // Batch A of docs/LANGUAGE_VERSIONS_CHECKLIST.md. About is not listed: nothing links to it.
    ...inBothLanguages('info', '/business-partners', 'monthly', 0.6),
    ...inBothLanguages('info', '/support', 'monthly', 0.5),
    // Add dynamically generated product URLs or blog posts here in the future
  ];
}
