/**
 * Lays a ReportModel out on US Letter pages and writes a real PDF. Two themes: Vanta's
 * dark identity, and a print theme (white paper, dark ink). One-page reports are
 * fitted by trimming detail rows and shrinking charts and frames step by step; the
 * header, review status and limitations are never trimmed.
 */

import type { ReportBlock, ReportFact, ReportFrameImage, ReportModel, ReportTheme, ReportTone } from "../types";
import { fitText, PdfWriter, textWidth, wrapText, type PdfFont, type Rgb } from "./writer";

interface Palette {
  page: Rgb;
  panel: Rgb;
  band: Rgb;
  border: Rgb;
  text: Rgb;
  muted: Rgb;
  subtle: Rgb;
  accent: Rgb;
  tone: Record<ReportTone, Rgb>;
}

const PALETTES: Record<ReportTheme, Palette> = {
  dark: {
    page: [10, 10, 12],
    panel: [20, 20, 24],
    band: [16, 16, 19],
    border: [48, 48, 56],
    text: [240, 240, 242],
    muted: [168, 168, 176],
    subtle: [118, 118, 126],
    accent: [69, 123, 157],
    tone: { within: [42, 157, 143], attention: [244, 162, 97], outside: [230, 57, 70], unavailable: [138, 138, 138], neutral: [168, 168, 176] },
  },
  print: {
    page: [255, 255, 255],
    panel: [255, 255, 255],
    band: [242, 242, 244],
    border: [200, 200, 206],
    text: [17, 17, 20],
    muted: [72, 72, 80],
    subtle: [110, 110, 118],
    accent: [40, 90, 125],
    tone: { within: [25, 120, 108], attention: [178, 98, 26], outside: [190, 30, 45], unavailable: [110, 110, 110], neutral: [72, 72, 80] },
  },
};

const PAGE_W = 612;
const PAGE_H = 792;
const M = 32;
const GAP = 12;
const CONTENT_W = PAGE_W - 2 * M;
const FOOTER_H = 22;

export interface RenderOptions {
  theme: ReportTheme;
  frames?: readonly ReportFrameImage[];
}

export interface RenderResult {
  bytes: Uint8Array;
  pages: number;
  /** What was trimmed to fit a one-page report, in plain words. */
  trimmed: string[];
  /** True when a one-page report still needed more than one page. */
  overflowed: boolean;
}

/** How hard the layout squeezes: 0 = full, higher = more trimmed. */
interface Density {
  level: number;
  tableRows: number | null;
  chartH: number;
  frameH: number;
  factsMax: number | null;
  listMax: number | null;
  drillsMax: number | null;
  /** Vertical space between rows of blocks. */
  rowGap: number;
}

const DENSITIES: Density[] = [
  { level: 0, tableRows: null, chartH: 118, frameH: 150, factsMax: null, listMax: null, drillsMax: null, rowGap: 12 },
  { level: 1, tableRows: 6, chartH: 100, frameH: 126, factsMax: 6, listMax: 3, drillsMax: 3, rowGap: 12 },
  { level: 2, tableRows: 4, chartH: 86, frameH: 108, factsMax: 4, listMax: 2, drillsMax: 2, rowGap: 10 },
  { level: 3, tableRows: 3, chartH: 72, frameH: 92, factsMax: 4, listMax: 2, drillsMax: 2, rowGap: 8 },
  { level: 4, tableRows: 3, chartH: 60, frameH: 78, factsMax: 4, listMax: 2, drillsMax: 2, rowGap: 6 },
  { level: 5, tableRows: 3, chartH: 52, frameH: 66, factsMax: 4, listMax: 2, drillsMax: 2, rowGap: 5 },
];

type Draw = (w: PdfWriter, x: number, y: number) => void;
interface Laid {
  h: number;
  draw: Draw;
}

class Ctx {
  constructor(
    readonly p: Palette,
    readonly frames: ReadonlyMap<number, ReportFrameImage>,
    readonly d: Density,
    readonly trimmed: string[],
  ) {}
}

function para(text: string, font: PdfFont, size: number, width: number, maxLines = Infinity): string[] {
  const lines = wrapText(text, font, size, width);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  kept[maxLines - 1] = fitText(`${kept[maxLines - 1]} ${lines.slice(maxLines).join(" ")}`, font, size, width);
  return kept;
}

function drawLines(w: PdfWriter, x: number, y: number, lines: readonly string[], size: number, color: Rgb, font: PdfFont = "regular", lead = size * 1.3): number {
  lines.forEach((l, i) => w.text(x, y + size + i * lead, l, { size, color, font }));
  return lines.length * lead;
}

const TITLE_SIZE = 8.5;
const TITLE_H = 15;

function titled(c: Ctx, title: string, width: number, body: Laid): Laid {
  return {
    h: TITLE_H + body.h,
    draw: (w, x, y) => {
      w.text(x, y + TITLE_SIZE, fitText(title.toUpperCase(), "bold", TITLE_SIZE, width), { size: TITLE_SIZE, font: "bold", color: c.p.muted });
      w.line(x, y + TITLE_SIZE + 4, x + width, y + TITLE_SIZE + 4, c.p.border, 0.5);
      body.draw(w, x, y + TITLE_H);
    },
  };
}

function emptyText(c: Ctx, text: string, width: number): Laid {
  const lines = para(text, "regular", 8, width, 3);
  return { h: lines.length * 10.4 + 2, draw: (w, x, y) => drawLines(w, x, y, lines, 8, c.p.subtle) };
}

function noteText(c: Ctx, text: string | undefined, width: number, maxLines = 2): Laid | null {
  if (!text) return null;
  const lines = para(text, "regular", 6.8, width, maxLines);
  return { h: lines.length * 8.8 + 3, draw: (w, x, y) => drawLines(w, x, y + 2, lines, 6.8, c.p.subtle) };
}

/** A visible line saying what the one-page squeeze left out, so trimming never reads as "that's all". */
function moreLine(c: Ctx, n: number, one: string, many: string, width: number): Laid | null {
  if (n <= 0) return null;
  return noteText(c, `${n} more ${n === 1 ? one : many} in the coach breakdown.`, width, 1);
}

function stack(parts: Array<Laid | null>): Laid {
  const list = parts.filter((p): p is Laid => !!p);
  return {
    h: list.reduce((a, p) => a + p.h, 0),
    draw: (w, x, y) => {
      let yy = y;
      for (const p of list) {
        p.draw(w, x, yy);
        yy += p.h;
      }
    },
  };
}

function dot(w: PdfWriter, x: number, y: number, color: Rgb): void {
  w.circle(x, y, 2.4, color);
}

function factsBody(c: Ctx, facts: readonly ReportFact[], width: number): Laid {
  let list = facts;
  let factsMore = 0;
  if (c.d.factsMax != null && list.length > c.d.factsMax) {
    factsMore = list.length - c.d.factsMax;
    c.trimmed.push(`${list.length - c.d.factsMax} readout line${list.length - c.d.factsMax === 1 ? "" : "s"}`);
    list = list.slice(0, c.d.factsMax);
  }
  const cols = width > 380 ? 3 : 2;
  const colW = (width - (cols - 1) * 10) / cols;
  const cells = list.map((f) => {
    const value = para(f.value, "bold", 8.6, colW - 8, 2);
    return { f, value, h: 9 + value.length * 10.6 + 4 };
  });
  const rows: (typeof cells)[] = [];
  for (let i = 0; i < cells.length; i += cols) rows.push(cells.slice(i, i + cols));
  const rowH = rows.map((r) => Math.max(...r.map((x) => x.h)));
  const body: Laid = {
    h: rowH.reduce((a, b) => a + b, 0),
    draw: (w, x, y) => {
      let yy = y;
      rows.forEach((r, ri) => {
        r.forEach((cell, ci) => {
          const cx = x + ci * (colW + 10);
          const tone = cell.f.tone ?? "neutral";
          w.text(cx + (tone !== "neutral" ? 7 : 0), yy + 7, fitText(cell.f.label, "regular", 6.8, colW - 8), { size: 6.8, color: c.p.subtle });
          if (tone !== "neutral") dot(w, cx + 2.4, yy + 4.6, c.p.tone[tone]);
          drawLines(w, cx, yy + 9, cell.value, 8.6, tone === "unavailable" ? c.p.muted : c.p.text, "bold", 10.6);
        });
        yy += rowH[ri];
      });
    },
  };
  return stack([body, moreLine(c, factsMore, "readout line", "readout lines", width)]);
}

function tableBody(c: Ctx, b: Extract<ReportBlock, { kind: "table" }>, width: number): Laid {
  if (!b.rows.length) return emptyText(c, b.empty ?? "Nothing to show.", width);
  let rows = b.rows;
  let more = b.moreRows ?? 0;
  if (c.d.tableRows != null && rows.length > c.d.tableRows) {
    more += rows.length - c.d.tableRows;
    c.trimmed.push(`${rows.length - c.d.tableRows} row${rows.length - c.d.tableRows === 1 ? "" : "s"} of "${b.title}"`);
    rows = rows.slice(0, c.d.tableRows);
  }
  const n = b.columns.length;
  // Wider first column; the rest share what's left, sized by content.
  // Columns are sized by their cells; headers are cut to fit rather than widening a column.
  const natural = b.columns.map((col, i) => Math.max(Math.min(textWidth(col, "bold", 6.8), 46), ...rows.map((r) => textWidth(r.cells[i] ?? "", i === 0 ? "bold" : "regular", 7.6))) + 7);
  const total = natural.reduce((a, x) => a + x, 0);
  const avail = width - 6;
  const widths = total <= avail ? natural.map((x) => x + (avail - total) / n) : natural.map((x) => Math.max(28, (x / total) * avail));
  const scale = avail / widths.reduce((a, x) => a + x, 0);
  const colW = widths.map((x) => x * scale);
  const laid = rows.map((r) => {
    const cells = r.cells.map((cell, i) => para(cell, i === 0 ? "bold" : "regular", 7.6, colW[i] - 5, 3));
    return { r, cells, h: Math.max(1, ...cells.map((l) => l.length)) * 9.6 + 4 };
  });
  const headH = 12;
  const moreNote = more > 0 ? noteText(c, `${more} more row${more === 1 ? "" : "s"} in the coach breakdown.`, width) : null;
  const note = noteText(c, b.note, width);
  const bodyH = headH + laid.reduce((a, l) => a + l.h, 0);
  return stack([
    {
      h: bodyH,
      draw: (w, x, y) => {
        let cx = x + 6;
        b.columns.forEach((col, i) => {
          w.text(cx, y + 8, fitText(col, "bold", 6.8, colW[i] - 4), { size: 6.8, font: "bold", color: c.p.subtle });
          cx += colW[i];
        });
        let yy = y + headH;
        laid.forEach((l, li) => {
          if (li % 2 === 0) w.rect(x, yy, width, l.h, { fill: c.p.band });
          const tone = l.r.tone ?? "neutral";
          if (tone !== "neutral") w.rect(x, yy, 2.5, l.h, { fill: c.p.tone[tone] });
          let xx = x + 6;
          l.cells.forEach((lines, i) => {
            drawLines(w, xx, yy + 2, lines, 7.6, i === 0 ? c.p.text : c.p.muted, i === 0 ? "bold" : "regular", 9.6);
            xx += colW[i];
          });
          yy += l.h;
        });
      },
    },
    moreNote,
    note,
  ]);
}

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

function chartBody(c: Ctx, b: Extract<ReportBlock, { kind: "chart" }>, width: number): Laid {
  const points = b.series[0]?.points ?? [];
  const values = points.map((p) => p.value).filter((v): v is number => v != null && Number.isFinite(v));
  if (!values.length) return emptyText(c, b.empty ?? "No values to chart.", width);
  const H = c.d.chartH;
  const lo = Math.min(0, ...values, b.threshold?.value ?? 0);
  const hiRaw = Math.max(...values, b.threshold?.value ?? -Infinity);
  const hi = b.unit === "score" ? 100 : niceMax(hiRaw <= lo ? lo + 1 : hiRaw * 1.08);
  const lo2 = lo < 0 ? -niceMax(-lo * 1.08) : 0;
  const axisW = 30;
  const labelH = 14;
  const note = noteText(c, b.note, width);
  return stack([
    {
      h: H + labelH,
      draw: (w, x, y) => {
        const px = x + axisW;
        const pw = width - axisW;
        const yOf = (v: number) => y + H - ((v - lo2) / (hi - lo2)) * H;
        // Axis and gridlines at 0, mid and top.
        for (const v of [lo2, (lo2 + hi) / 2, hi]) {
          w.line(px, yOf(v), px + pw, yOf(v), c.p.border, 0.4);
          w.text(px - 4, yOf(v) + 2.5, formatAxis(v, b.unit), { size: 6.4, color: c.p.subtle, align: "right" });
        }
        if (lo2 < 0) w.line(px, yOf(0), px + pw, yOf(0), c.p.muted, 0.6);
        const slot = pw / points.length;
        const barW = Math.min(26, slot * 0.6);
        points.forEach((pt, i) => {
          const cx = px + slot * i + slot / 2;
          if (pt.value != null && Number.isFinite(pt.value)) {
            const y0 = yOf(Math.max(0, lo2));
            const y1 = yOf(pt.value);
            const tone = pt.tone && pt.tone !== "neutral" ? c.p.tone[pt.tone] : c.p.accent;
            w.rect(cx - barW / 2, Math.min(y0, y1), barW, Math.max(0.8, Math.abs(y1 - y0)), { fill: tone });
            w.text(cx, Math.min(y0, y1) - 2, formatAxis(pt.value, b.unit), { size: 6.2, color: c.p.muted, align: "center" });
          }
          w.text(cx, y + H + 9, fitText(pt.label, "regular", 6.4, slot - 2), { size: 6.4, color: c.p.subtle, align: "center" });
        });
        if (b.threshold) {
          const ty = yOf(b.threshold.value);
          w.line(px, ty, px + pw, ty, c.p.tone.attention, 0.8, [3, 2]);
        }
      },
    },
    note,
  ]);
}

function formatAxis(v: number, unit: string): string {
  if (unit === "deg") return `${Math.round(v)}°`;
  if (unit === "s") return `${v.toFixed(2)}`;
  if (unit === "ms") return `${Math.round(v)}`;
  if (unit === "score" || unit === "percent") return `${Math.round(v)}`;
  return Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(2);
}

function framesBody(c: Ctx, b: Extract<ReportBlock, { kind: "frames" }>, width: number): Laid {
  if (!b.frames.length) return emptyText(c, b.empty ?? "No frames.", width);
  const n = 3;
  const gap = 8;
  const cellW = (width - gap * (n - 1)) / n;
  const boxH = c.d.frameH;
  const caps = b.frames.map((f) => para(f.caption, "regular", 6.8, cellW - 8, 3));
  const capH = Math.max(...caps.map((l) => l.length)) * 8.6 + 12;
  const note = noteText(c, b.note, width, 1);
  return stack([
    {
      h: boxH + capH,
      draw: (w, x, y) => {
        b.frames.forEach((f, i) => {
          const cx = x + i * (cellW + gap);
          w.rect(cx, y, cellW, boxH, { fill: c.p.band, stroke: c.p.border, lineWidth: 0.5 });
          const img = c.frames.get(f.tMs);
          if (img?.jpeg) {
            const s = Math.min(cellW / img.jpeg.width, boxH / img.jpeg.height);
            const iw = img.jpeg.width * s;
            const ih = img.jpeg.height * s;
            w.image(img.jpeg, cx + (cellW - iw) / 2, y + (boxH - ih) / 2, iw, ih);
          } else {
            const msg = para(img?.failure ?? "Frame not captured on this device.", "regular", 7, cellW - 16, 3);
            drawLines(w, cx + 8, y + boxH / 2 - msg.length * 4.5, msg, 7, c.p.subtle);
          }
          const tone = f.tone === "neutral" ? c.p.accent : c.p.tone[f.tone];
          w.rect(cx, y + boxH - 2, cellW, 2, { fill: tone });
          w.text(cx + 2, y + boxH + 9, `${(f.tMs / 1000).toFixed(2)} s`, { size: 7, font: "bold", color: tone });
          drawLines(w, cx + 2, y + boxH + 11, caps[i], 6.8, c.p.muted, "regular", 8.6);
        });
      },
    },
    note,
  ]);
}

function listBody(c: Ctx, items: readonly ReportFact[], width: number, empty: string | undefined, title: string): Laid {
  if (!items.length) return emptyText(c, empty ?? "Nothing to show.", width);
  let list = items;
  let listMore = 0;
  if (c.d.listMax != null && list.length > c.d.listMax) {
    listMore = list.length - c.d.listMax;
    c.trimmed.push(`${list.length - c.d.listMax} item${list.length - c.d.listMax === 1 ? "" : "s"} of "${title}"`);
    list = list.slice(0, c.d.listMax);
  }
  const laid = list.map((it) => {
    const label = fitText(it.label, "bold", 8.2, width - 8);
    const value = para(it.value, "regular", 8, width - 8, 4);
    const detail = it.detail ? para(it.detail, "regular", 7.4, width - 8, 2) : [];
    return { it, label, value, detail, h: 11 + value.length * 10.2 + detail.length * 9.4 + 4 };
  });
  const body: Laid = {
    h: laid.reduce((a, l) => a + l.h, 0),
    draw: (w, x, y) => {
      let yy = y;
      for (const l of laid) {
        const tone = l.it.tone ?? "neutral";
        if (tone !== "neutral") dot(w, x + 2.4, yy + 5.4, c.p.tone[tone]);
        w.text(x + 8, yy + 8.2, l.label, { size: 8.2, font: "bold", color: c.p.text });
        let ly = yy + 11;
        ly += drawLines(w, x + 8, ly, l.value, 8, c.p.muted, "regular", 10.2);
        drawLines(w, x + 8, ly, l.detail, 7.4, c.p.text, "regular", 9.4);
        yy += l.h;
      }
    },
  };
  return stack([body, moreLine(c, listMore, "item", "items", width)]);
}

function drillsBody(c: Ctx, b: Extract<ReportBlock, { kind: "drills" }>, width: number): Laid {
  const note = (() => {
    const lines = para(b.reviewNote, "regular", 6.8, width - 6, 4);
    return { h: lines.length * 8.6 + 6, draw: ((w, x, y) => drawLines(w, x, y + 3, lines, 6.8, c.p.tone.attention)) as Draw };
  })();
  if (!b.drills.length) return stack([emptyText(c, b.empty ?? "No drills.", width)]);
  let drills = b.drills;
  let drillsMore = 0;
  if (c.d.drillsMax != null && drills.length > c.d.drillsMax) {
    drillsMore = drills.length - c.d.drillsMax;
    c.trimmed.push(`${drills.length - c.d.drillsMax} drill${drills.length - c.d.drillsMax === 1 ? "" : "s"}`);
    drills = drills.slice(0, c.d.drillsMax);
  }
  return stack([
    listBody(c, drills.map((d) => ({ label: `${d.name} · ${d.dose}`, value: d.purpose })), width, undefined, b.title),
    moreLine(c, drillsMore, "drill", "drills", width),
    note,
  ]);
}

function blockLaid(c: Ctx, b: ReportBlock, width: number): Laid {
  switch (b.kind) {
    case "facts":
      return titled(c, b.title, width, stack([factsBody(c, b.facts, width), noteText(c, b.note, width)]));
    case "table":
      return titled(c, b.title, width, tableBody(c, b, width));
    case "chart":
      return titled(c, b.title, width, chartBody(c, b, width));
    case "frames":
      return titled(c, b.title, width, framesBody(c, b, width));
    case "list":
      return titled(c, b.title, width, stack([listBody(c, b.items, width, b.empty, b.title), noteText(c, b.note, width)]));
    case "drills":
      return titled(c, b.title, width, drillsBody(c, b, width));
    case "text": {
      const lines = para(b.body, "regular", 8.4, width, 8);
      const tone = b.tone && b.tone !== "neutral" ? c.p.tone[b.tone] : c.p.text;
      return titled(c, b.title, width, { h: lines.length * 11 + 2, draw: (w, x, y) => drawLines(w, x, y, lines, 8.4, tone, "regular", 11) });
    }
  }
}

function headerLaid(c: Ctx, m: ReportModel): Laid {
  const h = m.header;
  const H = 104;
  return {
    h: H + c.d.rowGap,
    draw: (w, x, y) => {
      w.rect(0, 0, PAGE_W, y + H, { fill: c.p.band });
      w.rect(0, y + H - 2, PAGE_W, 2, { fill: c.p.accent });
      w.text(x, y + 14, "VANTA", { size: 13, font: "bold", color: c.p.text });
      w.text(x + 52, y + 14, h.formatLabel.toUpperCase(), { size: 8, font: "bold", color: c.p.accent });
      w.text(x, y + 38, fitText(h.athleteName, "bold", 19, CONTENT_W - 170), { size: 19, font: "bold", color: c.p.text });
      const when = h.periodText ?? (h.assessedAt ? h.assessedAt.slice(0, 10) : "Date not recorded");
      const line2 = [when, h.movement, h.modeLabel, h.objective].filter(Boolean).join("  ·  ");
      w.text(x, y + 54, fitText(line2, "regular", 8.6, CONTENT_W - 170), { size: 8.6, color: c.p.muted });
      // Status pill and confidence.
      const st = h.status.label;
      const sw = textWidth(st, "bold", 7.6) + 14;
      const tone = c.p.tone[h.status.tone];
      w.rect(x, y + 64, Math.min(sw, CONTENT_W - 180), 15, { stroke: tone, lineWidth: 0.8 });
      w.text(x + 7, y + 74.5, fitText(st, "bold", 7.6, CONTENT_W - 194), { size: 7.6, font: "bold", color: tone });
      w.text(x, y + 92, fitText(`Measurement confidence: ${h.confidence.label}`, "regular", 7.6, CONTENT_W - 170), { size: 7.6, color: c.p.tone[h.confidence.tone === "neutral" ? "neutral" : h.confidence.tone] });
      // Score on the right.
      const rx = x + CONTENT_W;
      if (h.score.value != null) {
        w.text(rx - 34, y + 54, `${Math.round(h.score.value)}`, { size: 40, font: "bold", color: c.p.text, align: "right" });
        w.text(rx, y + 54, `/${h.score.outOf}`, { size: 11, color: c.p.muted, align: "right" });
      } else {
        w.text(rx, y + 50, "No score", { size: 18, font: "bold", color: c.p.muted, align: "right" });
      }
      const sl = para(h.score.text, "regular", 7, 160, 3);
      sl.forEach((l, i) => w.text(rx, y + 68 + i * 9, l, { size: 7, color: c.p.subtle, align: "right" }));
    },
  };
}

function reviewLaid(c: Ctx, m: ReportModel): Laid {
  const r = m.reviewStatus;
  const note = r.note ? para(`Coach note: ${r.note}`, "regular", 7.6, CONTENT_W - 12, 4) : [];
  return {
    h: 16 + note.length * 9.6 + GAP / 2,
    draw: (w, x, y) => {
      dot(w, x + 3, y + 6.2, c.p.tone[r.tone]);
      w.text(x + 10, y + 9, `Coach review: ${r.label}`, { size: 8, font: "bold", color: c.p.text });
      drawLines(w, x + 10, y + 13, note, 7.6, c.p.muted, "regular", 9.6);
    },
  };
}

function limitationsLaid(c: Ctx, m: ReportModel, compact: boolean): Laid {
  const size = compact ? 6.4 : 7;
  const lead = size * 1.28;
  const text = m.limitations.map((l) => `• ${l}`);
  const half = (CONTENT_W - GAP) / 2;
  const twoCol = compact && text.length > 3;
  const colW = twoCol ? half : CONTENT_W;
  // Whole bullets go to one column, so no sentence is split across columns.
  const wrapped = text.map((t) => wrapText(t, "regular", size, colW));
  const totalLines = wrapped.reduce((a, l) => a + l.length, 0);
  const left: string[] = [];
  const right: string[] = [];
  for (const item of wrapped) {
    if (!twoCol || left.length + item.length <= Math.ceil(totalLines / 2) || left.length === 0) left.push(...item);
    else right.push(...item);
  }
  if (twoCol && right.length === 0 && wrapped.length > 1) {
    // Everything landed left; move the last bullet across.
    const last = wrapped[wrapped.length - 1];
    left.splice(left.length - last.length, last.length);
    right.push(...last);
  }
  const prov = wrapText(m.provenance.join(" "), "regular", 6, CONTENT_W);
  const h = TITLE_H + Math.max(left.length, right.length) * lead + 4 + prov.length * 7.6 + 2;
  return {
    h,
    draw: (w, x, y) => {
      w.text(x, y + TITLE_SIZE, "MEASUREMENT LIMITATIONS", { size: TITLE_SIZE, font: "bold", color: c.p.muted });
      w.line(x, y + TITLE_SIZE + 4, x + CONTENT_W, y + TITLE_SIZE + 4, c.p.border, 0.5);
      drawLines(w, x, y + TITLE_H - 2, left, size, c.p.muted, "regular", lead);
      if (right.length) drawLines(w, x + half + GAP, y + TITLE_H - 2, right, size, c.p.muted, "regular", lead);
      drawLines(w, x, y + TITLE_H + Math.max(left.length, right.length) * lead + 2, prov, 6, c.p.subtle, "regular", 7.6);
    },
  };
}

/** Blocks in rows: two half-width blocks share a row; anything else takes the full width. */
function rowsOf(c: Ctx, m: ReportModel): Laid[] {
  const rows: Laid[] = [];
  const half = (CONTENT_W - GAP) / 2;
  for (const s of m.sections) {
    let pending: (typeof s.blocks)[number] | null = null;
    const flush = () => {
      if (!pending) return;
      const l = blockLaid(c, pending, CONTENT_W);
      rows.push({ h: l.h + c.d.rowGap, draw: l.draw });
      pending = null;
    };
    for (const b of s.blocks) {
      if (b.span === "half") {
        if (pending) {
          const a = blockLaid(c, pending, half);
          const z = blockLaid(c, b, half);
          rows.push({ h: Math.max(a.h, z.h) + c.d.rowGap, draw: (w, x, y) => (a.draw(w, x, y), z.draw(w, x + half + GAP, y)) });
          pending = null;
        } else pending = b;
      } else {
        flush();
        const l = blockLaid(c, b, CONTENT_W);
        rows.push({ h: l.h + c.d.rowGap, draw: l.draw });
      }
    }
    flush();
  }
  return rows;
}

function layout(m: ReportModel, opts: RenderOptions, d: Density): { writer: PdfWriter; trimmed: string[] } {
  const p = PALETTES[opts.theme];
  const frames = new Map((opts.frames ?? []).map((f) => [f.tMs, f]));
  const trimmed: string[] = [];
  const c = new Ctx(p, frames, d, trimmed);
  const w = new PdfWriter(PAGE_W, PAGE_H);
  const bottom = PAGE_H - M - FOOTER_H;
  w.addPage(p.page);
  let y = M;
  const head = headerLaid(c, m);
  // Header band reaches the top edge of the page.
  head.draw(w, M, y);
  y += head.h;
  const place = (l: Laid) => {
    if (y + l.h > bottom && y > M + 1) {
      w.addPage(p.page);
      y = M;
    }
    l.draw(w, M, y);
    y += l.h;
  };
  place(reviewLaid(c, m));
  for (const r of rowsOf(c, m)) place(r);
  place(limitationsLaid(c, m, m.onePage));

  const total = w.pageCount;
  const stamp = `${m.header.formatLabel} · ${m.header.athleteName} · generated ${m.generatedAt.slice(0, 10)}`;
  for (let i = 0; i < total; i++) {
    w.setPage(i);
    w.line(M, PAGE_H - M - 8, PAGE_W - M, PAGE_H - M - 8, p.border, 0.4);
    w.text(M, PAGE_H - M + 2, fitText(stamp, "regular", 6.6, CONTENT_W - 80), { size: 6.6, color: p.subtle });
    w.text(PAGE_W - M, PAGE_H - M + 2, `Page ${i + 1} of ${total}`, { size: 6.6, color: p.subtle, align: "right" });
  }
  return { writer: w, trimmed };
}

export function renderReportPdf(model: ReportModel, opts: RenderOptions): RenderResult {
  const levels = model.onePage ? DENSITIES : [DENSITIES[0]];
  let last: { writer: PdfWriter; trimmed: string[] } | null = null;
  for (const d of levels) {
    last = layout(model, opts, d);
    if (!model.onePage || last.writer.pageCount === 1) break;
  }
  const { writer, trimmed } = last!;
  const title = `Vanta ${model.header.formatLabel} - ${model.header.athleteName}`;
  return {
    bytes: writer.finish({ title, creator: "Vanta", createdAt: new Date(model.generatedAt) }),
    pages: writer.pageCount,
    trimmed: [...new Set(trimmed)],
    overflowed: model.onePage && writer.pageCount > 1,
  };
}

/** File name for a downloaded report. Uses the format and date only; no name or id. */
export function reportFileName(model: ReportModel, theme: ReportTheme): string {
  const date = (model.header.assessedAt ?? model.generatedAt).slice(0, 10);
  return `vanta-${model.format.replace(/_/g, "-")}-${date}${theme === "print" ? "-print" : ""}.pdf`;
}
