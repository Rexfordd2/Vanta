import type { Metadata, Viewport } from "next";
import { Barlow_Semi_Condensed, Inter } from "next/font/google";
import "./globals.css";
import { BRAND, BRAND_COLORS } from "@/config/brand";
import { validateEnv } from "@/lib/env";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const barlowDisplay = Barlow_Semi_Condensed({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-display",
  display: "swap",
});

/** The deployed origin when configured, so shared links point at the real site. */
function siteUrl(): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  return configured && URL.canParse(configured) ? configured : BRAND.url;
}

export const metadata: Metadata = {
  title: {
    default: `${BRAND.name} — ${BRAND.tagline}`,
    template: `%s | ${BRAND.name}`,
  },
  description: BRAND.promise,
  keywords: [
    "movement correction",
    "coach athlete platform",
    "football speed power",
    "biomechanics coaching",
    "rep scoring",
    "coach review queue",
    "Vanta Trials",
    "sports coaching technology",
    "Coaching OS",
    "team training",
  ],
  authors: [{ name: "Vanta" }],
  creator: "Vanta",
  metadataBase: new URL(siteUrl()),
  openGraph: {
    title: `${BRAND.name} — ${BRAND.tagline}`,
    description: BRAND.promise,
    type: "website",
    url: siteUrl(),
    siteName: BRAND.name,
    locale: "en_US",
  },
  twitter: {
    card: "summary_large_image",
    title: `${BRAND.name} — ${BRAND.tagline}`,
    description: BRAND.promise,
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  manifest: "/manifest.json",
};

export const viewport: Viewport = {
  themeColor: BRAND_COLORS.black,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  validateEnv();

  return (
    <html lang="en" className={`dark ${inter.variable} ${barlowDisplay.variable}`}>
      <body className="min-h-screen bg-vanta-black text-vanta-white font-sans antialiased">
        {children}
      </body>
    </html>
  );
}
