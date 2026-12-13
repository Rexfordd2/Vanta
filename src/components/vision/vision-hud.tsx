"use client";

import type { HudModel } from "@/lib/vision/hud";
import { VISION_STATUS } from "@/lib/vision/status";

/** Mode readout as text, so screen readers get every value with its status in words. */
export function VisionHud({ hud }: { hud: HudModel }) {
  return (
    <div className="rounded-md border border-edge/60 bg-raised/60 p-3" data-testid="vision-hud">
      <p className="label mb-2">{hud.title}</p>
      <dl className="space-y-1 text-sm">
        {hud.lines.map((line, i) => {
          const st = line.status ? VISION_STATUS[line.status] : null;
          return (
            <div key={`${line.label}-${i}`} className="flex items-baseline justify-between gap-3">
              <dt className="text-fg-muted">{line.label}</dt>
              <dd className="text-right font-medium" style={st ? { color: st.color } : undefined}>
                {st ? (
                  <span aria-label={st.label} className="mr-1">
                    {st.symbol}
                  </span>
                ) : null}
                {line.value}
                {st ? <span className="sr-only"> ({st.label})</span> : null}
              </dd>
            </div>
          );
        })}
      </dl>
      {hud.footnote ? <p className="mt-2 text-xs text-fg-subtle">{hud.footnote}</p> : null}
    </div>
  );
}

export function VisionLegend() {
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-fg-muted" aria-label="Overlay colours">
      {Object.values(VISION_STATUS).map((s) => (
        <li key={s.status} className="flex items-center gap-1">
          <span aria-hidden className="inline-block h-2 w-2 rounded-full" style={{ background: s.color }} />
          <span>
            {s.symbol} {s.label}
          </span>
        </li>
      ))}
    </ul>
  );
}
