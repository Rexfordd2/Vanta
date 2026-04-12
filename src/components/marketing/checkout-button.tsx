"use client";

import { useState } from "react";
import { track } from "@/lib/analytics";
import { FOUNDING_COACH_PLAN_KEY } from "@/modules/billing/plans";

interface CheckoutButtonProps {
  planKey?: string;
  label?: string;
  source?: string;
  className?: string;
}

export function CheckoutButton({
  planKey = FOUNDING_COACH_PLAN_KEY,
  label = "Start Checkout",
  source = "beta_page",
  className,
}: CheckoutButtonProps) {
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleClick() {
    if (state === "loading") return;

    setState("loading");
    setErrorMsg(null);

    track("checkout_started", {
      planKey,
      planName: "Founding Coach Beta",
      source,
    });

    try {
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan: planKey }),
      });

      const data = (await res.json()) as { url?: string; message?: string; error?: string };

      if (!res.ok || !data.url) {
        const msg =
          data.message ??
          data.error ??
          "Checkout is not available right now. Request early access at /beta instead.";
        setState("error");
        setErrorMsg(msg);
        return;
      }

      window.location.href = data.url;
    } catch {
      setState("error");
      setErrorMsg("Network error. Please try again.");
    }
  }

  const defaultClass =
    "rounded-sm bg-signal-red px-8 py-4 font-mono text-sm font-bold uppercase tracking-widest text-vanta-white transition-colors hover:bg-signal-red/85 disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-blue focus-visible:ring-offset-2 focus-visible:ring-offset-vanta-black";

  const errorId = "checkout-button-error";

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={handleClick}
        disabled={state === "loading"}
        aria-busy={state === "loading"}
        aria-disabled={state === "loading"}
        aria-describedby={state === "error" && errorMsg ? errorId : undefined}
        className={className ?? defaultClass}
      >
        {state === "loading" ? "Redirecting…" : label}
      </button>
      {state === "error" && errorMsg && (
        <p
          id={errorId}
          role="alert"
          className="text-xs text-signal-amber leading-relaxed max-w-sm"
        >
          {errorMsg}
        </p>
      )}
    </div>
  );
}
