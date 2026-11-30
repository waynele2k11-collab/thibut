import { MetadataRoute } from 'next';
import { loadCategoryTree } from '@/lib/catalog/categoryTreeLoader';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = 'https://thibut.com';
  // Visible divisions and subcategories, as managed in the catalog's Categories page.
  const tree = await loadCategoryTree();

  return [
    {
      url: baseUrl,
      lastModified: new Date(),
      changeFrequency: 'weekly',
      priority: 1.0,
      alternates: { languages: { en: baseUrl, vi: `${baseUrl}/vi` } },
    },
    // Vietnamese pages are listed only once a page is fully translated. So far: the home page.
    {
      url: `${baseUrl}/vi`,
      lastModified: new Date(),
      changeFrequency: 'weekly',
      priority: 0.9,
      alternates: { languages: { en: baseUrl, vi: `${baseUrl}/vi` } },
    },
    {
      url: `${baseUrl}/custom`,
      lastModified: new Date(),
      changeFrequency: 'monthly',
      priority: 0.8,
    },
    ...tree.divisions.map((division) => ({
      url: `${baseUrl}/${division.slug}`,
      lastModified: new Date(),
      changeFrequency: 'weekly' as const,
      priority: 0.9,
    })),
    ...tree.divisions.flatMap((division) =>
      division.subcategories.map((sub) => ({
        url: `${baseUrl}/${division.slug}/${sub.slug}`,
        lastModified: new Date(),
        changeFrequency: 'weekly' as const,
        priority: 0.7,
      }))
    ),
    ...['how-it-works', 'verse-library', 'business-partners'].map((page) => ({
      url: `${baseUrl}/${page}`,
      lastModified: new Date(),
      changeFrequency: 'monthly' as const,
      priority: 0.6,
    })),
    // Add dynamically generated product URLs or blog posts here in the future
  ];
}
