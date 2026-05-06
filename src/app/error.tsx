"use client";

import { useEffect } from "react";
import Link from "next/link";
import { primaryCtaButtonClasses, secondaryCtaButtonClasses } from "@/components/ui/button";

/**
 * Global error boundary for Next.js App Router.
 * Catches unhandled errors in layout and page components.
 * Design matches Vanta's dark system — minimal, informative, not dramatic.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    if (process.env.NODE_ENV === "development") {
      console.error("[GlobalError]", error);
    }
  }, [error]);

  const message =
    process.env.NODE_ENV === "development"
      ? error.message
      : "Something went wrong. If this keeps happening, the team has been notified.";

  return (
    <main className="min-h-screen bg-vanta-black flex flex-col items-center justify-center px-6 text-center gap-6">
      <div className="flex h-14 w-14 items-center justify-center rounded-full border border-signal-red/30 bg-signal-red/5">
        <span className="font-mono text-xl text-signal-red">!</span>
      </div>

      <div className="flex flex-col gap-2">
        <p className="font-mono text-xs uppercase tracking-widest text-signal-red">
          Error
        </p>
        <h1 className="text-2xl font-bold text-vanta-white">
          Something went wrong.
        </h1>
        <p className="text-sm text-vanta-ash max-w-sm leading-relaxed">
          {message}
        </p>
        {error.digest && (
          <p className="font-mono text-xs text-vanta-smoke mt-1">
            Ref: {error.digest}
          </p>
        )}
      </div>

      <div className="flex flex-wrap gap-3 justify-center">
        <button
          type="button"
          onClick={reset}
          className={primaryCtaButtonClasses({ size: "compact" })}
        >
          Try again
        </button>
        <Link href="/" className={secondaryCtaButtonClasses({ size: "compact" })}>
          ← Home
        </Link>
      </div>
    </main>
  );
}
