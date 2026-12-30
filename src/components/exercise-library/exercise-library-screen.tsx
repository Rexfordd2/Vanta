"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { focusRingClass, linkButtonClasses } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  EQUIPMENT_LABELS,
  FIT_LABELS,
  INTENT_LABELS,
  LEVEL_LABELS,
  allExercises,
  filterExercises,
  gradeHref,
  groupLabel,
} from "@/lib/exercise-library/catalog";
import type { CameraFit, ExerciseCategoryId, ExerciseEntry, ExerciseIntent, ExerciseLevel } from "@/lib/exercise-library/types";

const INTENT_FILTERS: readonly ExerciseIntent[] = ["warmup", "technique", "explosive", "strength", "muscle", "conditioning", "mobility"];
const FIT_FILTERS: readonly CameraFit[] = ["full", "partial", "timer"];
const LEVELS: readonly ExerciseLevel[] = [1, 2, 3];

function chip(active: boolean) {
  return cn(
    focusRingClass,
    "min-h-[2.5rem] rounded-sm border px-3 py-2 text-xs font-mono uppercase tracking-[0.12em]",
    active ? "border-signal-red bg-signal-red/10 text-fg" : "border-edge bg-depth text-fg-subtle"
  );
}

function ChipRow<T extends string | number>({
  label,
  id,
  options,
  value,
  onChange,
  text,
}: {
  label: string;
  id: string;
  options: readonly T[];
  value: T | null;
  onChange: (v: T | null) => void;
  text: (v: T) => string;
}) {
  return (
    <div role="group" aria-labelledby={id}>
      <p id={id} className="label mb-2">
        {label}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-pressed={value === null} onClick={() => onChange(null)} className={chip(value === null)}>
          All
        </button>
        {options.map((o) => (
          <button key={String(o)} type="button" aria-pressed={value === o} onClick={() => onChange(value === o ? null : o)} className={chip(value === o)}>
            {text(o)}
          </button>
        ))}
      </div>
    </div>
  );
}

function kitLine(e: ExerciseEntry): string {
  if (e.equipment.length === 1 && e.equipment[0] === "none") return "No kit";
  return e.equipment
    .filter((k) => k !== "none")
    .map((k) => EQUIPMENT_LABELS[k])
    .join(", ");
}

function ExerciseRowView({ e }: { e: ExerciseEntry }) {
  return (
    <li className="flex items-start justify-between gap-3 border-t border-edge py-3 first:border-t-0" data-testid={`exercise-${e.id}`}>
      <div className="min-w-0 space-y-1">
        <p className="text-sm font-semibold text-fg">{e.name}</p>
        <p className="text-xs text-fg-muted">
          {LEVEL_LABELS[e.level]} · {kitLine(e)} · {FIT_LABELS[e.camera.fit]}
        </p>
        <p className="text-xs text-fg-subtle">{e.camera.tip}</p>
      </div>
      <Link href={gradeHref(e)} className={linkButtonClasses({ size: "sm", className: "shrink-0" })} aria-label={`Grade ${e.name}`}>
        Grade it
      </Link>
    </li>
  );
}

/**
 * The exercise library: every exercise in the sheet, searchable and grouped,
 * each with a link that opens it in Movement Lab for a camera grade.
 */
export function ExerciseLibraryScreen() {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<ExerciseCategoryId | null>(null);
  const [level, setLevel] = useState<ExerciseLevel | null>(null);
  const [intent, setIntent] = useState<ExerciseIntent | null>(null);
  const [fit, setFit] = useState<CameraFit | null>(null);

  const results = useMemo(() => filterExercises({ query, category, level, intent, fit }), [query, category, level, intent, fit]);
  const total = allExercises().length;
  const filtering = Boolean(query.trim() || category || level || intent || fit);

  // Category, then group, in the sheet's order. Groups with the same label merge.
  const grouped = useMemo(() => {
    const out: { category: ExerciseCategoryId; groups: { label: string; items: ExerciseEntry[] }[] }[] = [];
    for (const cat of CATEGORY_ORDER) {
      const items = results.filter((e) => e.category === cat);
      if (!items.length) continue;
      const groups = new Map<string, ExerciseEntry[]>();
      for (const e of items) {
        const label = groupLabel(e);
        groups.set(label, [...(groups.get(label) ?? []), e]);
      }
      out.push({ category: cat, groups: [...groups].map(([label, list]) => ({ label, items: list })) });
    }
    return out;
  }, [results]);

  return (
    <div className="space-y-5" data-testid="exercise-library-screen">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold text-fg">Pick an exercise to grade</h2>
        <p className="text-sm text-fg-muted">
          Every exercise opens in Movement Lab. Film it and Vanta grades it on this device. Levels and kit are first estimates for a coach to check.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Link href="/app/grade/movement-lab/builder" className={linkButtonClasses({ size: "sm", variant: "primary" })}>
          Build a workout
        </Link>
      </div>

      <div>
        <label htmlFor="exercise-search" className="label mb-2 block">
          Search
        </label>
        <input
          id="exercise-search"
          type="search"
          value={query}
          onChange={(ev) => setQuery(ev.target.value)}
          placeholder="Squat, sprint, band…"
          className={cn(focusRingClass, "min-h-[2.75rem] w-full rounded-sm border border-edge bg-depth px-3 text-sm text-fg placeholder:text-fg-subtle")}
        />
      </div>

      <ChipRow label="Category" id="lib-cat" options={CATEGORY_ORDER} value={category} onChange={setCategory} text={(c) => CATEGORY_LABELS[c]} />
      <ChipRow label="Level" id="lib-level" options={LEVELS} value={level} onChange={setLevel} text={(l) => LEVEL_LABELS[l]} />
      <ChipRow label="Intent" id="lib-intent" options={INTENT_FILTERS} value={intent} onChange={setIntent} text={(i) => INTENT_LABELS[i]} />
      <ChipRow label="Camera" id="lib-fit" options={FIT_FILTERS} value={fit} onChange={setFit} text={(f) => FIT_LABELS[f]} />

      <p className="text-xs text-fg-subtle" data-testid="library-count" aria-live="polite">
        {filtering ? `${results.length} of ${total} exercises` : `${total} exercises`}
      </p>

      {results.length === 0 ? <p className="text-sm text-fg-muted">Nothing matches. Try fewer filters or another word.</p> : null}

      <div className="space-y-4">
        {grouped.map(({ category: cat, groups }) => (
          <section key={cat} aria-labelledby={`lib-sec-${cat}`} className="space-y-2">
            <h3 id={`lib-sec-${cat}`} className="font-mono text-[11px] uppercase tracking-[0.16em] text-vanta-lime">
              {CATEGORY_LABELS[cat]}
            </h3>
            {groups.map((g) => (
              <details key={g.label} open={filtering} className="rounded-md border border-edge bg-depth px-4 py-2">
                <summary className={cn(focusRingClass, "cursor-pointer py-1 text-sm text-fg")}>
                  {g.label} <span className="text-fg-subtle">({g.items.length})</span>
                </summary>
                <ul>
                  {g.items.map((e) => (
                    <ExerciseRowView key={e.id} e={e} />
                  ))}
                </ul>
              </details>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
