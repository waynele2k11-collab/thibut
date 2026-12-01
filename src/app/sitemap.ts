import { MetadataRoute } from 'next';
import { loadCategoryTree } from '@/lib/catalog/categoryTreeLoader';
import { localePath } from '@/i18n/locale';

type Entry = MetadataRoute.Sitemap[number];
type Frequency = NonNullable<Entry['changeFrequency']>;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = 'https://thibut.com';
  // Visible divisions and subcategories, as managed in the catalog's Categories page.
  const tree = await loadCategoryTree();
  const lastModified = new Date();
  const at = (path: string) => `${baseUrl}${path === '/' ? '' : path}`;

  // A page whose every sentence exists in both languages: listed at both addresses, each
  // naming the other. The Vietnamese address is the English one with /vi in front.
  const inBothLanguages = (path: string, changeFrequency: Frequency, priority: number): Entry[] => {
    const languages = { en: at(path), vi: at(localePath('vi', path)) };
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
  // A page that is still English only: listed once. It joins the list above when translated.
  const englishOnly = (path: string, changeFrequency: Frequency, priority: number): Entry => ({
    url: at(path),
    lastModified,
    changeFrequency,
    priority,
  });

  return [
    ...inBothLanguages('/', 'weekly', 1.0),
    ...inBothLanguages('/custom', 'monthly', 0.8),
    ...tree.divisions.flatMap((division) => inBothLanguages(`/${division.slug}`, 'weekly', 0.9)),
    ...tree.divisions.flatMap((division) =>
      division.subcategories.flatMap((sub) =>
        inBothLanguages(`/${division.slug}/${sub.slug}`, 'weekly', 0.7)
      )
    ),
    ...inBothLanguages('/how-it-works', 'monthly', 0.6),
    ...inBothLanguages('/verse-library', 'monthly', 0.6),
    // Still English only (phase L4 of docs/LANGUAGE_VERSIONS_PLAN.md).
    englishOnly('/business-partners', 'monthly', 0.6),
    // Add dynamically generated product URLs or blog posts here in the future
  ];
}
