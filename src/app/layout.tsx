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

export const metadata: Metadata = {
  title: {
    default: `${BRAND.name} — Train smarter. Coach with clarity.`,
    template: `%s | ${BRAND.name}`,
  },
  description:
    "Athletic performance and coaching platform: capture training, grade movement, track readiness, and give coaches a clearer view of progress.",
  keywords: [
    "athletic performance software",
    "coach athlete platform",
    "movement analysis",
    "sports coaching technology",
    "readiness tracking",
    "strength training feedback",
    "coach beta",
    "rep scoring",
    "Coaching OS",
    "team training",
  ],
  authors: [{ name: "Vanta" }],
  creator: "Vanta",
  metadataBase: new URL(BRAND.url),
  openGraph: {
    title: `${BRAND.name} — Train smarter. Coach with clarity.`,
    description:
      "Vanta helps athletes capture training, grade movement, track readiness, and give coaches a clearer view of progress.",
    type: "website",
    url: BRAND.url,
    siteName: BRAND.name,
    locale: "en_US",
  },
  twitter: {
    card: "summary_large_image",
    title: `${BRAND.name} — Train smarter. Coach with clarity.`,
    description:
      "Athletic performance and coaching platform for clearer training decisions.",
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
