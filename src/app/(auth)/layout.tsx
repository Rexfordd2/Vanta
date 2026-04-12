import Link from "next/link";
import { BRAND } from "@/config/brand";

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
    <div className="min-h-screen bg-vanta-black flex flex-col">
      {/* Top bar — logo only */}
      <header className="px-6 h-14 flex items-center border-b border-vanta-steel">
        <Link
          href="/"
          className="font-mono font-bold text-sm uppercase tracking-widest text-vanta-white"
        >
          {BRAND.name}
        </Link>
      </header>

      {/* Centered content */}
      <main className="flex-1 flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-sm">{children}</div>
      </main>

      <footer className="px-6 py-4 border-t border-vanta-steel">
        <p className="text-vanta-smoke font-mono text-xs text-center">
          {BRAND.tagline}
        </p>
      </footer>
    </div>
  );
}
