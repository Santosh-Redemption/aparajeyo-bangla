import type { Metadata } from 'next';

// Static SEO constants. No API calls: metadata must stay build-time only.
export const SITE_URL = 'https://aparajeyobangla.live';
export const NEWS_PORTAL_URL = 'https://news.aparajeyobangla.live';

const SHARE_IMAGE = {
  url: '/opengraph-image',
  width: 1200,
  height: 630,
  alt: "Aparajeyo Bangla: Bangladesh's 64-district civic information map",
};

export function pageMetadata(path: '/' | '/home', title: string, description: string): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      type: 'website',
      url: path,
      siteName: 'অপরাজেয় বাংলা (Aparajeyo Bangla)',
      locale: 'bn_BD',
      title,
      description,
      images: [SHARE_IMAGE],
    },
    twitter: { card: 'summary_large_image', title, description, images: [SHARE_IMAGE] },
  };
}

const JSON_LD = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'Organization',
      '@id': `${SITE_URL}/#organization`,
      name: 'Aparajeyo Bangla',
      alternateName: 'অপরাজেয় বাংলা',
      url: `${SITE_URL}/`,
      logo: `${SITE_URL}/icon.png`,
      description:
        'A bilingual map of Bangladesh that combines district news, weather, official alerts and local food places.',
    },
    {
      '@type': 'WebSite',
      '@id': `${SITE_URL}/#website`,
      url: `${SITE_URL}/`,
      name: 'Aparajeyo Bangla',
      alternateName: 'অপরাজেয় বাংলা',
      inLanguage: 'bn',
      publisher: { '@id': `${SITE_URL}/#organization` },
    },
  ],
};

export function SiteJsonLd() {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD).replace(/</g, '\\u003c') }}
    />
  );
}
