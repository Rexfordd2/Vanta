/**
 * A small PDF 1.4 writer for Vanta reports, written in-house so reports need no new
 * dependency. It draws rectangles, lines, text in the two standard Helvetica fonts
 * (WinAnsi), and baseline JPEG images. Coordinates are in points from the top-left of
 * the page; the writer flips them to PDF's bottom-left origin.
 *
 * Text is written as hex strings in WinAnsiEncoding. Characters outside WinAnsi are
 * replaced with "?" so a report never contains an unrenderable glyph.
 */

import { HELVETICA_BOLD_WIDTHS, HELVETICA_WIDTHS } from "./fonts";

export type PdfFont = "regular" | "bold";
export type Rgb = readonly [number, number, number];

export interface PdfJpeg {
  bytes: Uint8Array;
  width: number;
  height: number;
}

/** Unicode code points that WinAnsi places in 0x80–0x9F. */
const WIN_ANSI_EXTRA: Record<number, number> = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87,
  0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91,
  0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98,
  0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f,
};

/** Common characters outside WinAnsi, swapped for the nearest WinAnsi text. */
const SUBSTITUTE: Record<string, string> = {
  "≤": "<=", "≥": ">=", "→": "->", "←": "<-", "−": "-", "≈": "~", "◇": "*", "●": "•", "✓": "+", "✕": "x", " ": " ",
};

/** WinAnsi byte codes for a string. Unknown characters become "?". */
export function winAnsiBytes(text: string): number[] {
  const out: number[] = [];
  for (const ch of text) {
    const sub = SUBSTITUTE[ch];
    if (sub) {
      out.push(...winAnsiBytes(sub));
      continue;
    }
    const cp = ch.codePointAt(0)!;
    if (cp === 0x09) out.push(0x20);
    else if (cp >= 0x20 && cp < 0x7f) out.push(cp);
    else if (cp >= 0xa0 && cp <= 0xff) out.push(cp);
    else if (WIN_ANSI_EXTRA[cp] != null) out.push(WIN_ANSI_EXTRA[cp]);
    else if (cp === 0x0a || cp === 0x0d) continue;
    else out.push(0x3f);
  }
  return out;
}

function widthTable(font: PdfFont): readonly number[] {
  return font === "bold" ? HELVETICA_BOLD_WIDTHS : HELVETICA_WIDTHS;
}

/** Width in points of `text` at `size` in the given font. */
export function textWidth(text: string, font: PdfFont, size: number): number {
  const table = widthTable(font);
  let w = 0;
  for (const b of winAnsiBytes(text)) w += table[b - 32] ?? 556;
  return (w * size) / 1000;
}

/** Cut `text` to fit `maxWidth`, ending with an ellipsis when cut. */
export function fitText(text: string, font: PdfFont, size: number, maxWidth: number): string {
  if (textWidth(text, font, size) <= maxWidth) return text;
  const chars = [...text];
  let lo = 0;
  let hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (textWidth(chars.slice(0, mid).join("").trimEnd() + "…", font, size) <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return lo === 0 ? "…" : chars.slice(0, lo).join("").trimEnd() + "…";
}

/** Word-wrap `text` into lines no wider than `maxWidth`. Long words are cut. */
export function wrapText(text: string, font: PdfFont, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const para of text.split("\n")) {
    const words = para.split(/\s+/).filter(Boolean);
    let line = "";
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (textWidth(next, font, size) <= maxWidth) {
        line = next;
        continue;
      }
      if (line) lines.push(line);
      line = textWidth(word, font, size) <= maxWidth ? word : fitText(word, font, size, maxWidth);
    }
    if (line) lines.push(line);
    else if (!words.length) lines.push("");
  }
  return lines;
}

const num = (n: number): string => {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? "0" : String(r);
};
const colour = (c: Rgb): string => c.map((v) => num(Math.min(1, Math.max(0, v / 255)))).join(" ");

/** Read width and height from a baseline or progressive JPEG's SOF marker. */
export function jpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) return null;
    const marker = bytes[i + 1];
    const len = (bytes[i + 2] << 8) | bytes[i + 3];
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: (bytes[i + 5] << 8) | bytes[i + 6], width: (bytes[i + 7] << 8) | bytes[i + 8] };
    }
    i += 2 + len;
  }
  return null;
}

interface Page {
  ops: string[];
  images: Set<number>;
}

export interface PdfMeta {
  title: string;
  /** Shown as the PDF's Creator. */
  creator?: string;
  /** Fixed creation time, so the same input gives the same bytes. */
  createdAt?: Date;
}

export class PdfWriter {
  readonly width: number;
  readonly height: number;
  private pages: Page[] = [];
  private images: PdfJpeg[] = [];

  constructor(width = 612, height = 792) {
    this.width = width;
    this.height = height;
  }

  get pageCount(): number {
    return this.pages.length;
  }

  addPage(background?: Rgb): void {
    this.pages.push({ ops: [], images: new Set() });
    this.current = this.pages.length - 1;
    if (background) this.rect(0, 0, this.width, this.height, { fill: background });
  }

  private current = -1;

  /** Draw on an earlier page again (used for footers once the page count is known). */
  setPage(index: number): void {
    if (index < 0 || index >= this.pages.length) throw new Error("No such page");
    this.current = index;
  }

  private get page(): Page {
    const p = this.pages[this.current];
    if (!p) throw new Error("addPage() first");
    return p;
  }

  rect(x: number, y: number, w: number, h: number, style: { fill?: Rgb; stroke?: Rgb; lineWidth?: number }): void {
    const ops = this.page.ops;
    const py = this.height - y - h;
    ops.push("q");
    if (style.fill) ops.push(`${colour(style.fill)} rg`);
    if (style.stroke) ops.push(`${colour(style.stroke)} RG ${num(style.lineWidth ?? 0.75)} w`);
    ops.push(`${num(x)} ${num(py)} ${num(w)} ${num(h)} re ${style.fill && style.stroke ? "B" : style.fill ? "f" : "S"}`);
    ops.push("Q");
  }

  line(x1: number, y1: number, x2: number, y2: number, stroke: Rgb, lineWidth = 0.75, dash?: [number, number]): void {
    this.page.ops.push(
      `q ${colour(stroke)} RG ${num(lineWidth)} w ${dash ? `[${num(dash[0])} ${num(dash[1])}] 0 d ` : ""}${num(x1)} ${num(this.height - y1)} m ${num(x2)} ${num(this.height - y2)} l S Q`,
    );
  }

  /** A filled polygon or an open polyline, in page coordinates. */
  path(points: ReadonlyArray<{ x: number; y: number }>, style: { fill?: Rgb; stroke?: Rgb; lineWidth?: number; close?: boolean }): void {
    if (points.length < 2) return;
    const seg = points.map((p, i) => `${num(p.x)} ${num(this.height - p.y)} ${i === 0 ? "m" : "l"}`).join(" ");
    const paint = style.fill ? (style.stroke ? "b" : "f") : style.close ? "s" : "S";
    this.page.ops.push(
      `q ${style.fill ? `${colour(style.fill)} rg ` : ""}${style.stroke ? `${colour(style.stroke)} RG ${num(style.lineWidth ?? 1)} w 1 J 1 j ` : ""}${seg} ${paint} Q`,
    );
  }

  circle(cx: number, cy: number, r: number, fill: Rgb): void {
    const k = 0.5523 * r;
    const y = this.height - cy;
    this.page.ops.push(
      `q ${colour(fill)} rg ${num(cx + r)} ${num(y)} m ${num(cx + r)} ${num(y + k)} ${num(cx + k)} ${num(y + r)} ${num(cx)} ${num(y + r)} c ` +
        `${num(cx - k)} ${num(y + r)} ${num(cx - r)} ${num(y + k)} ${num(cx - r)} ${num(y)} c ` +
        `${num(cx - r)} ${num(y - k)} ${num(cx - k)} ${num(y - r)} ${num(cx)} ${num(y - r)} c ` +
        `${num(cx + k)} ${num(y - r)} ${num(cx + r)} ${num(y - k)} ${num(cx + r)} ${num(y)} c f Q`,
    );
  }

  /** Draw text with its baseline at `y`. `align` positions it against `x`. */
  text(x: number, y: number, text: string, opts: { font?: PdfFont; size: number; color: Rgb; align?: "left" | "right" | "center" }): void {
    const font = opts.font ?? "regular";
    const bytes = winAnsiBytes(text);
    if (!bytes.length) return;
    const w = textWidth(text, font, opts.size);
    const left = opts.align === "right" ? x - w : opts.align === "center" ? x - w / 2 : x;
    const hex = bytes.map((b) => b.toString(16).padStart(2, "0")).join("");
    this.page.ops.push(`BT /${font === "bold" ? "F2" : "F1"} ${num(opts.size)} Tf ${colour(opts.color)} rg ${num(left)} ${num(this.height - y)} Td <${hex}> Tj ET`);
  }

  /** Place a JPEG to fill the box exactly (callers fit the aspect ratio). */
  image(jpeg: PdfJpeg, x: number, y: number, w: number, h: number): void {
    let idx = this.images.indexOf(jpeg);
    if (idx < 0) {
      this.images.push(jpeg);
      idx = this.images.length - 1;
    }
    this.page.images.add(idx);
    this.page.ops.push(`q ${num(w)} 0 0 ${num(h)} ${num(x)} ${num(this.height - y - h)} cm /Im${idx} Do Q`);
  }

  finish(meta: PdfMeta): Uint8Array {
    if (!this.pages.length) this.addPage();
    const enc = new TextEncoder();
    const chunks: Uint8Array[] = [];
    let length = 0;
    const offsets: number[] = [];
    const push = (data: string | Uint8Array) => {
      const b = typeof data === "string" ? enc.encode(data) : data;
      chunks.push(b);
      length += b.length;
    };

    // Object numbers: 1 catalog, 2 pages, 3 info, 4 F1, 5 F2, then images, then page + content pairs.
    const imageBase = 6;
    const pageBase = imageBase + this.images.length;
    const objCount = pageBase + this.pages.length * 2 - 1;
    const begin = (n: number) => {
      offsets[n] = length;
      push(`${n} 0 obj\n`);
    };

    push("%PDF-1.4\n");
    push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

    begin(1);
    push("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
    begin(2);
    const kids = this.pages.map((_, i) => `${pageBase + i * 2} 0 R`).join(" ");
    push(`<< /Type /Pages /Kids [${kids}] /Count ${this.pages.length} >>\nendobj\n`);
    begin(3);
    const d = meta.createdAt ?? new Date(0);
    const pdfDate = `D:${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}${String(d.getUTCHours()).padStart(2, "0")}${String(d.getUTCMinutes()).padStart(2, "0")}${String(d.getUTCSeconds()).padStart(2, "0")}Z`;
    const hexStr = (s: string) => `<${winAnsiBytes(s).map((b) => b.toString(16).padStart(2, "0")).join("")}>`;
    push(`<< /Title ${hexStr(meta.title)} /Creator ${hexStr(meta.creator ?? "Vanta")} /Producer ${hexStr("Vanta report writer")} /CreationDate (${pdfDate}) >>\nendobj\n`);
    begin(4);
    push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n");
    begin(5);
    push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n");

    this.images.forEach((img, i) => {
      begin(imageBase + i);
      push(`<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.bytes.length} >>\nstream\n`);
      push(img.bytes);
      push("\nendstream\nendobj\n");
    });

    this.pages.forEach((page, i) => {
      const pageObj = pageBase + i * 2;
      const contentObj = pageObj + 1;
      const xobjects = [...page.images].map((k) => `/Im${k} ${imageBase + k} 0 R`).join(" ");
      begin(pageObj);
      push(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(this.width)} ${num(this.height)}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >>${xobjects ? ` /XObject << ${xobjects} >>` : ""} >> /Contents ${contentObj} 0 R >>\nendobj\n`,
      );
      const content = enc.encode(page.ops.join("\n"));
      begin(contentObj);
      push(`<< /Length ${content.length} >>\nstream\n`);
      push(content);
      push("\nendstream\nendobj\n");
    });

    const xref = length;
    let table = `xref\n0 ${objCount + 1}\n0000000000 65535 f \n`;
    for (let n = 1; n <= objCount; n++) table += `${String(offsets[n]).padStart(10, "0")} 00000 n \n`;
    push(table);
    push(`trailer\n<< /Size ${objCount + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

    const out = new Uint8Array(length);
    let o = 0;
    for (const c of chunks) {
      out.set(c, o);
      o += c.length;
    }
    return out;
  }
}
