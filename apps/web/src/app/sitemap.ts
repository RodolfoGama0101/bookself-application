import type { MetadataRoute } from 'next';

export const dynamic = 'force-static';

const SITE_ORIGIN = (
  process.env.PRODUCTION_WEB_ORIGIN?.trim() || 'https://bookself-app-3e26b.web.app'
).replace(/\/+$/, '');

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date('2026-12-25T00:00:00.000Z');
  return [
    {
      url: `${SITE_ORIGIN}/login`,
      lastModified: now,
      changeFrequency: 'monthly',
      priority: 1,
    },
    {
      url: `${SITE_ORIGIN}/privacidade`,
      lastModified: now,
      changeFrequency: 'yearly',
      priority: 0.4,
    },
    {
      url: `${SITE_ORIGIN}/termos`,
      lastModified: now,
      changeFrequency: 'yearly',
      priority: 0.4,
    },
  ];
}
