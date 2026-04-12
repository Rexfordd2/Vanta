import type { Metadata, Viewport } from "next";
import "./globals.css";
import { BRAND, BRAND_COLORS } from "@/config/brand";
import { validateEnv } from "@/lib/env";

export const metadata: Metadata = {
  title: {
    default: `${BRAND.name} — Coach-first movement feedback`,
    template: `%s | ${BRAND.name}`,
  },
  description:
    "Vanta turns recorded reps into coach-reviewed scores, targeted cues, and proof of improvement. Built for speed-power athletes.",
  keywords: [
    "coach feedback software",
    "athlete movement analysis",
    "sports performance technology",
    "movement correction app",
    "football speed training",
    "coach beta program",
    "rep scoring",
    "movement quality score",
    "athlete improvement tracking",
  ],
  authors: [{ name: "Vanta" }],
  creator: "Vanta",
  metadataBase: new URL(BRAND.url),
  openGraph: {
    title: `${BRAND.name} — Every rep has direction.`,
    description:
      "Give every athlete clearer movement feedback without slowing training down. Coach-first. Rep by rep.",
    type: "website",
    url: BRAND.url,
    siteName: BRAND.name,
    locale: "en_US",
  },
  twitter: {
    card: "summary_large_image",
    title: `${BRAND.name} — Coach-first movement feedback`,
    description:
      "Turn recorded reps into immediate correction, retry, and proof of improvement.",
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
    <html lang="en" className="dark">
      <body className="min-h-screen bg-vanta-black text-vanta-white font-sans">
        {children}
      </body>
    </html>
  );
}
