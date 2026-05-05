import { cn } from "@/lib/utils";

/** Shared <main> base — horizontal gutters come from `app-shell-athlete-frame` / `app-athlete-track` in layout. */
const base = "flex min-h-0 w-full flex-1 flex-col";

/** Standard scrolled page: section rhythm via gap token. */
export function athleteMainFlow(className?: string) {
  return cn(base, "gap-7 py-6 sm:gap-8 sm:py-8", className);
}

/** Dashboard-style stacks (home, progress) — room to scan without feeling loose. */
export function athleteMainStack(className?: string) {
  return cn(base, "gap-6 py-6 sm:gap-7 sm:py-8", className);
}

/** Tighter vertical stacks (compare, results). */
export function athleteMainDenseFlow(className?: string) {
  return cn(base, "gap-5 py-6 sm:py-7", className);
}

/** Loader / empty vertical centering — no horizontal padding (layout supplies). */
export function athleteMainCentered(className?: string) {
  return cn(base, "items-center justify-center gap-4 py-12 sm:py-14 text-center", className);
}

/** Sparse pages (settings shells, transitional empty states). */
export function athleteMainSpaced(className?: string) {
  return cn(base, "gap-6 py-9 sm:py-11", className);
}

/** Account / forms — generous vertical inset on small screens */
export function athleteMainComfortable(className?: string) {
  return cn(base, "gap-6 py-7 sm:py-9", className);
}
