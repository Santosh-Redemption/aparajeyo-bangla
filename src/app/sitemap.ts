import type { MetadataRoute } from 'next';
import { SITE_URL } from './seo';

// Canonical, indexable URLs only.
export default function sitemap(): MetadataRoute.Sitemap {
  return [{ url: `${SITE_URL}/` }, { url: `${SITE_URL}/home` }];
}
