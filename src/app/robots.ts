import type { MetadataRoute } from 'next';
import { SITE_URL } from './seo';

// Policy: every crawler, search and AI alike, may fetch every page; only /api/ is off limits.
// /docs is deliberately not disallowed: crawlers must fetch it to see its noindex tag.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/', disallow: '/api/' },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
