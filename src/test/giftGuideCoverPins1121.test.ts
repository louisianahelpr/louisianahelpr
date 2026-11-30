/**
 * The owner's own cover picks (scripts/gift-guide-cover-pins.json; owner 2026-11-21: "for the her guide remove the camera
 * and the biodance from the cover. replace those with the hatch alarm clock and the current body red light mask"; later
 * that night, final: "Ember, Lola, Dylan Croc, YETI bag, Depuffi and Theragun", the On Cloud holding the shoe spot until
 * the Crocs Dylan has a non-Amazon link and photo) are
 * exactly what each pinned cover shows: every pinned name is a product in that guide, the cover manifest the cover
 * script writes (scripts/gift-guide-cover-items.json) lists exactly those products in that order, and any stand-in photo
 * for an Amazon-linked pick is a transparent cutout from another store, never Amazon's.
 *
 * @mutate scripts/gift-guide-photo-covers.py |         return first |         return own
 */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CUTOUT_BASE } from "../../scripts/giftGuideCutouts1120.mjs";
import { isAmazonPhoto } from "../../scripts/check-gift-cover-in-guide.mjs";
import { WALMART_SWITCH_1129 } from "../../scripts/giftGuideWalmart1129.mjs";

type Pins = Record<string, { items: string[]; photos?: Record<string, string> }>;
type Pick = { name: string; href: string; store?: string };
const pins = Object.fromEntries(Object.entries(JSON.parse(readFileSync("scripts/gift-guide-cover-pins.json", "utf8")) as Record<string, unknown>).filter(([k]) => !k.startsWith("_"))) as Pins;
const manifest = JSON.parse(readFileSync("scripts/gift-guide-cover-items.json", "utf8")) as Record<string, { items: { name: string; image: string }[] }>;
const picksOf = (slug: string) => (JSON.parse(readFileSync(`src/content/giftGuidePicks/${slug}.json`, "utf8")) as { picks: Pick[] }).picks;
/** The host, not a substring of the URL (CodeQL js/missing-regexp-anchor): amazon.com or a subdomain of it. */
const amazonHost = (href: string) => {
  try {
    return /(^|\.)amazon\.com$/.test(new URL(href).hostname);
  } catch {
    return false; // not an absolute URL, so not an Amazon link
  }
};
const isAmazonPick = (p: Pick) => p.store === "store-amazon" || amazonHost(p.href);
/**
 * Pinned while Amazon-linked, moved to Walmart 11-29 (scripts/giftGuideWalmart1129.mjs): the drawn Kids cover still shows
 * the stand-in cutout of the same product, so its stand-in stays until that cover is redrawn. Exactly these two.
 */
const MOVED_TO_WALMART_1129 = new Set(["Segway Ninebot C2 Go Kids Scooter", "Tickle Me Elmo Giggle Max"]);
const movedToWalmart1129 = (p: Pick) => MOVED_TO_WALMART_1129.has(p.name) && WALMART_SWITCH_1129.some((w) => w.href === p.href);

describe("the owner's pinned cover picks (11-21)", () => {
  it("pins her, him and kids, with four to six products each", () => {
    for (const slug of ["her", "him", "kids"]) expect(Object.keys(pins)).toContain(slug);
    for (const [slug, p] of Object.entries(pins)) {
      expect(p.items.length, slug).toBeGreaterThanOrEqual(4);
      expect(p.items.length, slug).toBeLessThanOrEqual(6);
    }
  });

  it.each(Object.keys(pins))("%s: every pinned name is in the guide, and the cover shows exactly those, in order", (slug) => {
    const names = new Set(picksOf(slug).map((p) => p.name));
    for (const n of pins[slug].items) expect(names.has(n), `${slug}: "${n}" is not in the guide`).toBe(true);
    expect(manifest[slug]?.items.map((i) => i.name)).toEqual(pins[slug].items);
  });

  it("the Walmart 11-29 exception is exactly the two pinned Kids picks that moved, each still a stand-in on the Kids cover", () => {
    for (const name of MOVED_TO_WALMART_1129) {
      expect(name in (pins.kids.photos ?? {}), name).toBe(true);
      const p = picksOf("kids").find((x) => x.name === name);
      expect(p && movedToWalmart1129(p), name).toBe(true);
    }
  });

  it.each(Object.keys(pins))("%s: a stand-in photo is only for an Amazon-linked pick, and is a non-Amazon transparent cutout", (slug) => {
    const picks = picksOf(slug);
    for (const [name, url] of Object.entries(pins[slug].photos ?? {})) {
      const p = picks.find((x) => x.name === name);
      expect(p && (isAmazonPick(p) || movedToWalmart1129(p)), `${slug}: "${name}" is not an Amazon-linked pick in the guide`).toBe(true);
      expect(isAmazonPhoto(url), url).toBe(false);
      expect(url.startsWith(CUTOUT_BASE), url).toBe(true);
      const file = `public/gift-guides/cutouts/${url.slice(CUTOUT_BASE.length)}`;
      expect(existsSync(file), file).toBe(true);
      const head = readFileSync(file).subarray(0, 32);
      expect(head.subarray(12, 16).toString("latin1") === "VP8L" || (head.subarray(12, 16).toString("latin1") === "VP8X" && (head[20] & 0x10) !== 0), `${file} has no alpha`).toBe(true);
    }
  });
});

// Q1816 vacuity (run 46328609073): every case above reads the manifest the cover script already wrote, so the script
// returning the guide's own order instead of the owner's pins stayed green until someone re-ran it. The pinned branch
// of picks_for_cover (scripts/gift-guide-photo-covers.py) must hand back exactly the pinned products.
describe("the cover script's pinned branch returns the owner's picks", () => {
  it("if pins: ... return first", () => {
    const py = readFileSync("scripts/gift-guide-photo-covers.py", "utf8").split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
    expect(py.length).toBeGreaterThan(1000);
    expect(py).toMatch(/\n {4}if pins:[^\n]*\n {8}first = \[q for n in pins for q in own if q\.get\("name"\) == n\]\[:len\(pins\)\]\n {8}return first\n/);
  });
});
