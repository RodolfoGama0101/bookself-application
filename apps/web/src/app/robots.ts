import type { MetadataRoute } from 'next';

export const dynamic = 'force-static';

const SITE_ORIGIN = (
  process.env.PRODUCTION_WEB_ORIGIN?.trim() || 'https://bookself-app-3e26b.web.app'
).replace(/\/+$/, '');

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/login', '/privacidade', '/termos'],
        disallow: [
          '/books',
          '/media',
          '/bible',
          '/collections',
          '/achievements',
          '/family',
          '/account',
        ],
      },
    ],
    sitemap: `${SITE_ORIGIN}/sitemap.xml`,
  };
}
