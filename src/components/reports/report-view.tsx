"use client";

/**
 * Shows a performance report in the app and saves it as a PDF made on this device.
 * Nothing is uploaded: Download writes the file locally, and Share opens the device's
 * share sheet only when tapped. The in-app view and the PDF come from the same model.
 */

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { downloadExport } from "@/lib/vision/export";
import { fmtValue } from "@/lib/reports/build";
import { renderReportPdf, reportFileName } from "@/lib/reports/pdf/render";
import type { ReportBlock, ReportFrameImage, ReportModel, ReportTheme, ReportTone } from "@/lib/reports/types";

const TONE_TEXT: Record<ReportTone, string> = {
  within: "text-[#2A9D8F]",
  attention: "text-[#F4A261]",
  outside: "text-[#E63946]",
  unavailable: "text-fg-subtle",
  neutral: "text-fg",
};
const TONE_BAR: Record<ReportTone, string> = {
  within: "bg-[#2A9D8F]",
  attention: "bg-[#F4A261]",
  outside: "bg-[#E63946]",
  unavailable: "bg-[#8A8A8A]",
  neutral: "bg-[#457B9D]",
};

async function sharePdf(blob: Blob, fileName: string): Promise<"shared" | "cancelled" | "unsupported"> {
  const file = new File([blob], fileName, { type: "application/pdf" });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (!nav.share || !nav.canShare?.({ files: [file] })) return "unsupported";
  try {
    await nav.share({ files: [file], title: "Vanta performance report" });
    return "shared";
  } catch {
    return "cancelled";
  }
}

function FrameImage({ frame }: { frame: ReportFrameImage | undefined }) {
  const url = useMemo(() => (frame?.jpeg ? URL.createObjectURL(new Blob([frame.jpeg.bytes.slice().buffer as ArrayBuffer], { type: "image/jpeg" })) : null), [frame]);
  useEffect(() => () => (url ? URL.revokeObjectURL(url) : undefined), [url]);
  if (url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" className="w-full rounded border border-edge/60" />;
  }
  return <div className="flex aspect-[4/3] items-center rounded border border-edge/60 p-2 text-xs text-fg-subtle">{frame?.failure ?? "Frame not captured yet."}</div>;
}

function Block({ block, frames }: { block: ReportBlock; frames: Map<number, ReportFrameImage> }) {
  switch (block.kind) {
    case "facts":
      return (
        <div className="space-y-1">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
            {block.facts.map((f) => (
              <div key={f.label}>
                <dt className="text-xs text-fg-subtle">{f.label}</dt>
                <dd className={`font-medium ${TONE_TEXT[f.tone ?? "neutral"]}`}>{f.value}</dd>
              </div>
            ))}
          </dl>
          {block.note ? <p className="text-xs text-fg-subtle">{block.note}</p> : null}
        </div>
      );
    case "table":
      if (!block.rows.length) return <p className="text-sm text-fg-muted">{block.empty ?? "Nothing to show."}</p>;
      return (
        <div className="space-y-1 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-fg-subtle">
              <tr>
                {block.columns.map((c) => (
                  <th key={c} className="py-1 pr-2 font-medium">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="text-fg-muted">
              {block.rows.map((r, i) => (
                <tr key={i} className="border-t border-edge/40">
                  {r.cells.map((cell, j) => (
                    <td key={j} className={`py-1 pr-2 ${j === 0 ? `font-medium ${TONE_TEXT[r.tone ?? "neutral"]}` : ""}`}>
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {block.moreRows ? <p className="text-xs text-fg-subtle">{block.moreRows} more rows in the coach breakdown.</p> : null}
          {block.note ? <p className="text-xs text-fg-subtle">{block.note}</p> : null}
        </div>
      );
    case "chart": {
      const pts = block.series[0]?.points ?? [];
      const max = Math.max(1e-9, ...pts.map((p) => (p.value == null ? 0 : Math.abs(p.value))), block.threshold != null ? Math.abs(block.threshold.value) : 0);
      if (!pts.some((p) => p.value != null)) return <p className="text-sm text-fg-muted">{block.empty ?? "Nothing to chart."}</p>;
      return (
        <div className="space-y-1">
          <div className="flex h-24 items-end gap-2" role="img" aria-label={block.title}>
            {pts.map((p, i) => (
              <div key={i} className="flex flex-1 flex-col items-center justify-end gap-0.5">
                <span className="text-[10px] text-fg-muted">{p.value == null ? "–" : fmtValue(p.value, block.unit)}</span>
                <div className={`w-full rounded-sm ${TONE_BAR[p.tone ?? "neutral"]}`} style={{ height: `${p.value == null ? 0 : Math.max(2, (Math.abs(p.value) / max) * 72)}px` }} />
                <span className="text-[10px] text-fg-subtle">{p.label}</span>
              </div>
            ))}
          </div>
          {block.note ? <p className="text-xs text-fg-subtle">{block.note}</p> : null}
        </div>
      );
    }
    case "frames":
      if (!block.frames.length) return <p className="text-sm text-fg-muted">{block.empty ?? "No frames."}</p>;
      return (
        <div className="space-y-1">
          <div className="grid grid-cols-3 gap-2">
            {block.frames.map((f) => (
              <figure key={f.tMs} className="space-y-1">
                <FrameImage frame={frames.get(f.tMs)} />
                <figcaption className="text-[11px] text-fg-muted">
                  <span className={TONE_TEXT[f.tone]}>{(f.tMs / 1000).toFixed(2)} s</span> {f.caption}
                </figcaption>
              </figure>
            ))}
          </div>
          {block.note ? <p className="text-xs text-fg-subtle">{block.note}</p> : null}
        </div>
      );
    case "list":
      if (!block.items.length) return <p className="text-sm text-fg-muted">{block.empty ?? "Nothing to show."}</p>;
      return (
        <ul className="space-y-1 text-sm">
          {block.items.map((it, i) => (
            <li key={i}>
              <span className={`font-medium ${TONE_TEXT[it.tone ?? "neutral"]}`}>{it.label}</span>
              <span className="block text-fg-muted">{it.value}</span>
              {it.detail ? <span className="block text-xs text-fg">{it.detail}</span> : null}
            </li>
          ))}
          {block.note ? <li className="text-xs text-fg-subtle">{block.note}</li> : null}
        </ul>
      );
    case "drills":
      return (
        <div className="space-y-1 text-sm">
          {block.drills.length ? (
            <ul className="space-y-1">
              {block.drills.map((d) => (
                <li key={d.name}>
                  <span className="font-medium text-fg">
                    {d.name} · {d.dose}
                  </span>
                  <span className="block text-fg-muted">{d.purpose}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-fg-muted">{block.empty ?? "No drills."}</p>
          )}
          {block.drills.length ? <p className="text-xs text-[#F4A261]">{block.reviewNote}</p> : null}
        </div>
      );
    case "text":
      return <p className={`text-sm ${TONE_TEXT[block.tone ?? "neutral"]}`}>{block.body}</p>;
  }
}

export function ReportView({ model, frames, onRefresh }: { model: ReportModel; frames?: readonly ReportFrameImage[]; onRefresh?: () => void }) {
  const [theme, setTheme] = useState<ReportTheme>("dark");
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const frameMap = useMemo(() => new Map((frames ?? []).map((f) => [f.tMs, f])), [frames]);
  const h = model.header;

  function makePdf(): { blob: Blob; name: string } | null {
    try {
      const out = renderReportPdf(model, { theme, frames });
      return { blob: new Blob([out.bytes.slice().buffer as ArrayBuffer], { type: "application/pdf" }), name: reportFileName(model, theme) };
    } catch {
      setNote("The PDF couldn't be made on this device.");
      return null;
    }
  }

  return (
    <div className="space-y-3" data-testid="report-view" data-format={model.format}>
      <header className="space-y-1 rounded-md bg-raised p-3">
        <p className="text-[10px] font-semibold uppercase tracking-wide text-[#457B9D]">{h.formatLabel}</p>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-lg font-semibold text-fg">{h.athleteName}</p>
            <p className="text-xs text-fg-muted">{[h.periodText ?? h.assessedAt?.slice(0, 10) ?? "Date not recorded", h.movement, h.modeLabel, h.objective].filter(Boolean).join(" · ")}</p>
            <p className={`mt-1 text-xs font-medium ${TONE_TEXT[h.status.tone]}`}>{h.status.label}</p>
            <p className={`text-xs ${TONE_TEXT[h.confidence.tone]}`}>Measurement confidence: {h.confidence.label}</p>
          </div>
          <div className="text-right">
            <p className="text-3xl font-bold text-fg">{h.score.value != null ? Math.round(h.score.value) : "–"}</p>
            <p className="max-w-[12rem] text-[11px] text-fg-subtle">{h.score.value != null ? `/${h.score.outOf} · ${h.score.text}` : h.score.text}</p>
          </div>
        </div>
      </header>
      <p className={`text-xs ${TONE_TEXT[model.reviewStatus.tone]}`}>
        Coach review: {model.reviewStatus.label}
        {model.reviewStatus.note ? <span className="block text-fg-muted">Coach note: {model.reviewStatus.note}</span> : null}
      </p>
      {model.sections.flatMap((s) => s.blocks).map((b) => (
        <section key={b.id} className="space-y-1">
          <p className="label">{b.title}</p>
          <Block block={b} frames={frameMap} />
        </section>
      ))}
      <section className="space-y-1">
        <p className="label">Measurement limitations</p>
        <ul className="list-disc space-y-0.5 pl-4 text-xs text-fg-muted">
          {model.limitations.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
        <p className="text-[11px] text-fg-subtle">{model.provenance.join(" ")}</p>
      </section>

      <div className="flex flex-wrap items-center gap-2 border-t border-edge/60 pt-3">
        <div role="group" aria-label="PDF style" className="flex gap-1">
          {(["dark", "print"] as const).map((t) => (
            <button key={t} type="button" aria-pressed={theme === t} onClick={() => setTheme(t)} className={`rounded border px-2 py-1 text-xs ${theme === t ? "border-fg text-fg" : "border-edge text-fg-muted"}`}>
              {t === "dark" ? "Dark" : "Print-friendly"}
            </button>
          ))}
        </div>
        <Button
          size="sm"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            setNote(null);
            const pdf = makePdf();
            if (pdf) downloadExport(pdf.blob, pdf.name);
            setBusy(false);
          }}
        >
          Download PDF
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={async () => {
            const pdf = makePdf();
            if (!pdf) return;
            const r = await sharePdf(pdf.blob, pdf.name);
            setNote(r === "unsupported" ? "Sharing isn't available in this browser. Download it, then share from your device." : null);
          }}
        >
          Share…
        </Button>
        {onRefresh ? (
          <Button size="sm" variant="ghost" onClick={onRefresh}>
            Rebuild
          </Button>
        ) : null}
      </div>
      {note ? <p className="text-xs text-fg-subtle">{note}</p> : null}
      <p className="text-xs text-fg-subtle">Made on this device and never uploaded. Check what&apos;s in a copy before you share it.</p>
    </div>
  );
}
