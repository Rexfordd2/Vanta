import Link from "next/link";
import { BRAND } from "@/config/brand";
import { SkipToContent } from "@/components/shell/skip-to-content";
import { marketingLogoLinkClasses } from "@/components/ui/button";

/**
 * Auth layout — centered card, no app chrome.
 * Intentionally minimal: dark field, logo, form.
 */
export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-vanta-black">
      <SkipToContent
        targetId="auth-main"
        ringOffset="canvas"
        className="focus:bg-vanta-charcoal focus:text-vanta-white focus:ring-offset-vanta-black"
      />
      {/* Top bar — logo only */}
      <header className="flex h-14 items-center border-b border-vanta-steel px-6">
        <Link href="/" className={marketingLogoLinkClasses()}>
          {BRAND.name}
        </Link>
      </header>

      {/* Centered content */}
      <main
        id="auth-main"
        tabIndex={-1}
        className="flex flex-1 items-center justify-center px-4 py-12 outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-blue/80 focus-visible:ring-offset-2 focus-visible:ring-offset-vanta-black"
      >
        <div className="w-full max-w-sm">{children}</div>
      </main>

      <footer className="border-t border-vanta-steel px-6 py-4">
        <p className="text-center font-mono text-xs text-vanta-smoke">
          {BRAND.tagline}
        </p>
      </footer>
    </div>
  );
}
