import Link from "next/link";
import { BRAND } from "@/config/brand";

export default function NotFound() {
  return (
    <main className="min-h-screen bg-vanta-black flex flex-col items-center justify-center px-6 text-center">
      <p className="text-vanta-smoke font-mono text-xs uppercase tracking-widest mb-4">
        404
      </p>
      <h1 className="text-4xl font-bold text-vanta-white mb-4">
        Nothing here.
      </h1>
      <p className="text-vanta-ash text-sm mb-8">
        This rep didn&apos;t find its target.
      </p>
      <Link
        href="/"
        className="px-6 py-3 border border-vanta-steel text-vanta-ash font-mono text-sm uppercase tracking-widest rounded hover:border-vanta-white hover:text-vanta-white transition-colors"
      >
        ← Back to {BRAND.name}
      </Link>
    </main>
  );
}
