import { SiteJsonLd, pageMetadata } from '../seo';
import HomePageClient from './HomePageClient';

export const metadata = pageMetadata(
  '/home',
  'অপরাজেয় বাংলা কী? ৬৪ জেলার তথ্য এক মানচিত্রে',
  'অপরাজেয় বাংলা (Aparajeyo Bangla) ৬৪ জেলার সংবাদ, আবহাওয়া, সরকারি সতর্কতা ও খাবারের স্থান এক মানচিত্রে যুক্ত করে। কীভাবে কাজ করে জানুন।',
);

export default function Page() {
  return (
    <>
      <SiteJsonLd />
      <HomePageClient />
    </>
  );
}
