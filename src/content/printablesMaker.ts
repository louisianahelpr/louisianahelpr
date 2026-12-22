/**
 * The free printables' name maker (owner 2026-11-20, /gift-guides/printables/gift-tags): the sheet math, the name fonts and
 * the page's words. Only the printables pages load it (Printables.tsx, NameMaker.tsx). The list of printables and what
 * the guides and their menu read (counts, links) stay in src/content/printables.ts, so a guide page does not download
 * the maker (Q178 critical-path budget, land #5213).
 */

import { printableGuideLink, type Box, type OverlayDesign, type OverlayProduct, type SheetLayout } from "./printables";
import { inGuideLang } from "./giftGuidesLang";

/** Self-hosted name fonts (public/fonts, never loaded from Google). The tag maker declares the two new faces itself. */
export const NAME_FONTS = [
  { id: "script", label: "Script", family: "LH Dancing Script", style: "normal", weight: 700, file: "/fonts/dancing-script-latin-700.woff2" },
  { id: "festive", label: "Festive", family: "LH Mountains of Christmas", style: "normal", weight: 700, file: "/fonts/mountains-of-christmas-latin-700.woff2" },
  // Already on the site (src/index.css): the landing's serif.
  { id: "classic", label: "Classic", family: "Bodoni Moda", style: "italic", weight: 700, file: null },
] as const;
export type NameFontId = (typeof NAME_FONTS)[number]["id"];

// ---------------------------------------------------------------------------------------------------------------
// The sheet: everything in hundredths of an inch, on the 7.5 x 10 in area inside a letter page's 0.5 in margins.

export const PAGE = { w: 750, h: 1000 } as const;

/** A design's size in inches: its own, else its product's. */
export const designSize = (p: OverlayProduct, d: OverlayDesign) => d.size ?? p.size;

/** The sheet a design prints on: the one it names, else the chosen one (the product's first by default). */
export const layoutFor = (p: OverlayProduct, d: OverlayDesign | undefined, chosen = 0): SheetLayout =>
  p.layouts.find((l) => l.id === d?.layout) ?? p.layouts[chosen] ?? p.layouts[0];

/** Where one item sits on the page: its top-left, its printed size, and whether it is turned a quarter turn. */
export interface Slot {
  x: number;
  y: number;
  /** The slot's size on the page (already turned). */
  w: number;
  h: number;
  rotate: boolean;
  scale: number;
}

/** The slots of one page, row by row, centered in the printable area. Throws when the layout does not fit. */
export function sheetSlots(size: { w: number; h: number }, layout: SheetLayout): Slot[] {
  return pageSlots(Array.from({ length: layout.cols * layout.rows }, () => size), layout);
}

/** An item's place on the page before it is positioned: turned or not, and its printed width and height. */
function footprint(size: { w: number; h: number }, layout: SheetLayout) {
  const rotate = layout.rotate === "portrait" ? size.h > size.w : layout.rotate;
  const iw = size.w * 100 * layout.scale;
  const ih = size.h * 100 * layout.scale;
  return { rotate, w: rotate ? ih : iw, h: rotate ? iw : ih };
}

/**
 * The slots of one page for items of these sizes (one per item, in order): a grid of equal cells as big as the largest
 * item, centered in the printable area, each item centered in its cell (a 3.5 x 2 in tag and a 2 x 3.5 in tag turned
 * take the same cell). Throws when the grid does not fit the page.
 */
export function pageSlots(sizes: { w: number; h: number }[], layout: SheetLayout): Slot[] {
  let feet = sizes.map((s) => footprint(s, layout));
  let scale = layout.scale;
  if (layout.fit && feet.length) {
    const k = Math.min(1, PAGE.w / (Math.max(...feet.map((f) => f.w)) * layout.cols), PAGE.h / (Math.max(...feet.map((f) => f.h)) * layout.rows));
    if (k < 1) {
      scale *= k;
      feet = sizes.map((s) => footprint(s, { ...layout, scale }));
    }
  }
  const cw = Math.max(0, ...feet.map((f) => f.w));
  const ch = Math.max(0, ...feet.map((f) => f.h));
  const gw = cw * layout.cols;
  const gh = ch * layout.rows;
  if (gw > PAGE.w + 0.01 || gh > PAGE.h + 0.01) throw new Error(`printables: layout ${layout.id} does not fit a letter page`);
  const x0 = (PAGE.w - gw) / 2;
  const y0 = (PAGE.h - gh) / 2;
  return feet.slice(0, layout.cols * layout.rows).map((f, i) => {
    const c = i % layout.cols;
    const r = Math.floor(i / layout.cols);
    return { x: x0 + c * cw + (cw - f.w) / 2, y: y0 + r * ch + (ch - f.h) / 2, w: f.w, h: f.h, rotate: f.rotate, scale };
  });
}

/** The SVG transform that draws an item (in its own design units) into its slot. */
export function slotTransform(s: Slot): string {
  return s.rotate ? `translate(${s.x + s.w} ${s.y}) rotate(90) scale(${s.scale})` : `translate(${s.x} ${s.y}) scale(${s.scale})`;
}

export type Names = Record<string, string>;
export interface SheetItem {
  design: OverlayDesign;
  names: Names;
}

/** Names as typed, trimmed and cut to fit (no control or direction characters; React escapes the rest). */
export const MAX_NAME = 40;
export function cleanName(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "").slice(0, MAX_NAME);
}

/**
 * The items of the whole printout, page by page. Same names: one full page of copies. A different name on each: one
 * item per filled row (empty rows skipped), pages filled in order. Designs: the chosen one, or every design in turn.
 */
export function sheetPages(p: OverlayProduct, perPage: number, opts: { mode: "same" | "each"; same: Names; rows: Names[]; designId: string; mixDesigns: boolean }): SheetItem[][] {
  const chosen = p.designs.find((d) => d.id === opts.designId) ?? p.designs[0];
  if (!chosen) return [];
  // Mixing cycles only the designs that print on the same sheet at the same size as the chosen one.
  const size = designSize(p, chosen);
  const group = p.designs.filter((d) => d.layout === chosen.layout && designSize(p, d).w === size.w && designSize(p, d).h === size.h);
  // A set (#19) prints its own tags in turn, as the sheet they were cut from did.
  const set = chosen.set ? p.designs.filter((d) => d.set === chosen.set) : [];
  const designAt = (i: number) =>
    opts.mixDesigns && group.length > 1 ? group[(group.indexOf(chosen) + i) % group.length]
    : set.length > 1 ? set[(set.indexOf(chosen) + i) % set.length]
    : chosen;
  const filled = (n: Names) => p.fields.some((f) => (n[f.key] ?? "").trim() !== "");
  const names: Names[] = opts.mode === "same" ? Array.from({ length: perPage }, () => opts.same) : opts.rows.filter(filled);
  const items = names.map((n, i) => ({ design: designAt(i), names: n }));
  const pages: SheetItem[][] = [];
  for (let i = 0; i < items.length; i += perPage) pages.push(items.slice(i, i + perPage));
  return pages.length ? pages : [[{ design: chosen, names: {} }]];
}

/** How one line of text is drawn in its box: font size, baseline, anchor x, and a squeeze when even the smallest size is too wide. */
export interface FittedLine {
  x: number;
  y: number;
  size: number;
  prefixSize: number;
  anchor: "start" | "middle";
  /**
   * Under 1 when even the smallest size is too wide: the line is drawn narrower by this much, about its anchor (a
   * transform, not SVG textLength, which Safari ignores on text holding a <tspan>).
   */
  squeeze: number;
}

/** The prefix ("To:") is drawn at this share of the name's size, in Montserrat. */
const PREFIX_SHARE = 0.5;
const PREFIX_GAP = 0.25;

/**
 * Fit "prefix name" in a box (design units = hundredths of an inch): as large as the box height allows, smaller until it
 * fits the width, never under 45% of that; past that it is squeezed to the box width (`squeeze`).
 * `measure(text, size, isPrefix)` returns the drawn width at that font size.
 */
export function fitLine(box: Box, prefix: string, name: string, measure: (text: string, size: number, isPrefix: boolean) => number): FittedLine {
  const x = box.x * 100;
  const y = box.y * 100;
  const w = box.w * 100;
  const h = box.h * 100;
  const max = h * 0.78;
  const widthAt = (size: number) => (prefix ? measure(prefix, size * PREFIX_SHARE, true) + size * PREFIX_GAP : 0) + (name ? measure(name, size, false) : 0);
  let size = max;
  const at = widthAt(size);
  if (at > w && at > 0) size = Math.max(max * 0.45, size * (w / at));
  const final = widthAt(size);
  const anchor = box.align === "left" ? "start" : "middle";
  return {
    x: anchor === "start" ? x : x + w / 2,
    // The baseline: the box's middle, lowered by about a third of the size so the letters sit centred.
    y: y + h / 2 + size * 0.32,
    size,
    prefixSize: size * PREFIX_SHARE,
    anchor,
    squeeze: final > w + 0.5 ? w / final : 1,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Words

const PRINTABLES_WORDS_EN = {
  title: "Free holiday printables",
  lead: "Gift tags with names and more, made by Louisiana Helpr. Type the names, see them on the design, and print at home. Free, no sign-up, nothing saved.",
  tile: { title: "Free printables", body: "Gift tags with names and more, free to print." },
  guideLink: printableGuideLink,
  make: "Make yours",
  making: "Making",
  moreTitle: "More free printables",
  /** FTU-1032: the busy words on the download link while its file comes down. */
  downloading: "Downloading\u2026",
  /** Section headings on the page (owner 2026-11-21). */
  sectionTags: "Gift tags",
  // Each kind's own page (owner 2026-11-21: "coloring book and banner should have their own page").
  tagsTitle: "Free gift tags",
  coloringTitle: "Free coloring books",
  bannersTitle: "Free banners",
  sectionColoring: "Coloring books",
  sectionBanners: "Banners",
  design: "Design",
  designHint: "Pick a design. Press and hold one, or use its magnifier, to see it bigger.",
  // V-038 (visual audit 12-03): no press and hold with a mouse.
  designHintDesktop: "Pick a design. Click its magnifier to see it bigger.",
  zoom: (name: string) => `Bigger look at ${name}`,
  useDesign: "Use this design",
  close: "Close",
  font: "Name style",
  names: "Names",
  modeSame: (unit: string) => (unit === "page" ? "One name" : `Same names on every ${unit}`),
  modeEach: (unit: string) => (unit === "page" ? "Several names, a page for each" : `A different name on each ${unit}`),
  addRow: (unit: string) => `Add another ${unit}`,
  removeRow: (n: number) => `Remove ${n}`,
  rowLabel: (unit: string, n: number) => `${unit[0].toUpperCase()}${unit.slice(1)} ${n}`,
  // V-538 (audit 12-3): say what the box does (sheetPages: each item on the page takes the next design of the same size).
  mixDesigns: (unit: string) => (unit === "page" ? "Mix it up: each page gets a different design" : `Mix it up: each ${unit} on the page gets a different design`),
  designSetHint: "A set prints its looks in turn, a different one on each tag.",
  layout: "How many per page",
  preview: "Preview",
  sheet: "Your page",
  pages: (n: number) => (n === 1 ? "1 page" : `${n} pages`),
  print: "Print",
  savePdf: "Save as PDF",
  saving: "Making your PDF…",
  printTip: (unit: string) => `Print at 100% (actual size) on letter paper.${unit === "page" ? "" : " Cardstock works best."}`,
  pdfError: "We couldn't make the PDF. Try Print instead, or try again.",
  loading: "Loading the maker…",
  free: "Free",
  site: "louisianahelpr.com",
  // V-535 (audit 12-3): the boxes are hints, blank prints a line to write on, and the preview shows the name style.
  blankHint: "Leave blank to write names by hand.",
  sampleName: "Name",
  sampleNote: "Sample name shown so you can see the style. Blank boxes print blank.",
};
/** FTU-1026: in the reader's language (Spanish twin: giftGuidesEs.ts "printables"). */
export const PRINTABLES_WORDS: typeof PRINTABLES_WORDS_EN = inGuideLang(PRINTABLES_WORDS_EN, "printables");
export type PrintablesWords = typeof PRINTABLES_WORDS_EN;
