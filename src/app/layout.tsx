import type { Metadata } from "next";
import {
  Anek_Bangla,
  Bricolage_Grotesque,
  Instrument_Serif,
  JetBrains_Mono,
  Tiro_Bangla,
} from "next/font/google";
import localFont from "next/font/local";
import { SITE_URL } from "./seo";
import "./globals.css";

const megazoid = localFont({
  src: "./fonts/Megazoid-Regular-Testing.woff2",
  weight: "400",
  style: "normal",
  variable: "--font-megazoid",
  display: "swap",
  preload: false,
});

const bricolage = Bricolage_Grotesque({
  variable: "--font-display",
  weight: ["400", "500", "600", "700"],
  subsets: ["latin"],
  display: "swap",
  preload: false,
});

const instrumentSerif = Instrument_Serif({
  variable: "--font-serif-latin",
  preload: false,
  weight: ["400"],
  style: ["normal", "italic"],
  subsets: ["latin"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-mono-raw",
  weight: ["400", "500"],
  subsets: ["latin"],
  display: "swap",
  preload: false,
});

const anekBangla = Anek_Bangla({
  variable: "--font-bn-sans",
  weight: ["400", "500", "600", "700"],
  subsets: ["bengali", "latin"],
  display: "swap",
});

const tiroBangla = Tiro_Bangla({
  variable: "--font-bn-serif",
  preload: false,
  weight: ["400"],
  style: ["normal", "italic"],
  subsets: ["bengali", "latin"],
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "অপরাজেয় বাংলা (Aparajeyo Bangla): বাংলাদেশের নাগরিক তথ্য মানচিত্র",
  description:
    "অপরাজেয় বাংলা (Aparajeyo Bangla) বাংলাদেশের ৬৪ জেলার নাগরিক তথ্য মানচিত্র।",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="bn"
      className={`${megazoid.variable} ${bricolage.variable} ${instrumentSerif.variable} ${jetbrainsMono.variable} ${anekBangla.variable} ${tiroBangla.variable} scroll-smooth antialiased`}
    >
      <body className="min-h-screen overflow-x-clip overflow-y-auto">{children}</body>
    </html>
  );
}
