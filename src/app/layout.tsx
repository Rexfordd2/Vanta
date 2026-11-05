import type { Metadata, Viewport } from "next";
import { ClerkProvider } from "@clerk/nextjs";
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
  metadataBase: new URL(BRAND.url),
  openGraph: {
    title: `${BRAND.name} — ${BRAND.tagline}`,
    description: BRAND.promise,
    type: "website",
    url: BRAND.url,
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

  const clerkKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? "";
  const clerkReady = clerkKey.startsWith("pk_test_") || clerkKey.startsWith("pk_live_");

  return (
    <html lang="en" className={`dark ${inter.variable} ${barlowDisplay.variable}`}>
      <body className="min-h-screen bg-vanta-black text-vanta-white font-sans antialiased">
        {clerkReady ? (
          <ClerkProvider publishableKey={clerkKey}>{children}</ClerkProvider>
        ) : (
          children
        )}
      </body>
    </html>
  );
}
