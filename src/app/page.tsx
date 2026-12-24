import type { Viewport } from 'next';
import MapPageClient from './MapPageClient';
import { NEWS_PORTAL_URL, SiteJsonLd, pageMetadata } from './seo';
import { DISTRICT_GEO_URL } from '@/lib/loadDistrictGeo';
import { MAP_THEME_COLOR } from '@/lib/themeColor';

export const metadata = pageMetadata(
  '/',
  'বাংলাদেশের জেলা মানচিত্র: সংবাদ, আবহাওয়া ও সতর্কতা | অপরাজেয় বাংলা',
  'অপরাজেয় বাংলা (Aparajeyo Bangla): ৬৪ জেলার ইন্টারঅ্যাক্টিভ মানচিত্রে স্থানীয় সংবাদ, ৪৮ ঘণ্টার আবহাওয়া, সরকারি সতর্কতা ও খাবারের স্থান দেখুন।',
);

// Only the full-screen map draws under the notch and home indicator; its HUD pads with
// `env(safe-area-inset-*)`. Other routes keep the default viewport tag.
// `themeColor` follows the OS until MapShell rewrites it to the app's own theme.
export const viewport: Viewport = {
  viewportFit: 'cover',
  // The page shrinks above the on-screen keyboard instead of being covered by it
  interactiveWidget: 'resizes-content',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: MAP_THEME_COLOR.light },
    { media: '(prefers-color-scheme: dark)', color: MAP_THEME_COLOR.dark },
  ],
};

export default function Page() {
  return (
    <>
      <SiteJsonLd />
      {/* The district borders are asked for with the page, ahead of the map code that draws them */}
      <link rel="preload" as="fetch" href={DISTRICT_GEO_URL} crossOrigin="anonymous" />
      {/* Screen-reader and no-JS summary of the map. Links skip the tab order so focus never lands off-screen. */}
      <section className="sr-only" aria-labelledby="site-summary-heading">
        <h1 id="site-summary-heading">অপরাজেয় বাংলা: বাংলাদেশের ৬৪ জেলার নাগরিক তথ্য মানচিত্র</h1>
        <p>
          অপরাজেয় বাংলা (Aparajeyo Bangla) বাংলাদেশের ৬৪ জেলার একটি অনলাইন নাগরিক তথ্য মানচিত্র। এটি
          স্থানীয় সংবাদ, আবহাওয়া, সরকারি সতর্কতা ও খাবারের স্থান এক জায়গায় দেখায়।
        </p>
        <a href="/home" tabIndex={-1}>
          অপরাজেয় বাংলা সম্পর্কে জানুন
        </a>{' '}
        <a href={NEWS_PORTAL_URL} tabIndex={-1}>
          অপরাজেয় বাংলা সংবাদ পোর্টাল
        </a>
      </section>
      <MapPageClient />
    </>
  );
}
