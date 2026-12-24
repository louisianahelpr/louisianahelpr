/**
 * Fix queue 12-03 Q3-49: App Store words, iOS permission prompts and the shared-link preview image.
 * Every check reads the real shipped file (fastlane metadata, Info.plist, i18n, index.html, the PNG).
 * @mutate fastlane/metadata/en-US/subtitle.txt | Hire help, find work, buy/sell | Find work, buy/sell
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { inflateSync } from "node:zlib";
import { enPermission } from "@/lib/i18n/enPermission";
import { esPermission } from "@/lib/i18n/esPermission";

const ROOT = resolve(__dirname, "..", "..", "..");
const read = (f: string) => readFileSync(resolve(ROOT, f), "utf8");

/** A double-quoted value from fastlane/ios_app_metadata.yml's permission_strings block. */
function yamlPermission(key: string): string {
  const m = read("fastlane/ios_app_metadata.yml").match(new RegExp(`^[ \\t]*${key}:[ \\t]+"([^"]+)"\\s*$`, "m"));
  expect(m, `${key} missing from ios_app_metadata.yml`).toBeTruthy();
  return m![1];
}

/** The string iOS actually shows: Info.plist's value for the key, XML entities decoded. */
function plistPermission(key: string): string {
  const m = read("ios/App/App/Info.plist").match(new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`));
  expect(m, `${key} missing from Info.plist`).toBeTruthy();
  return m![1].replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
}

/** Both layers of a prompt string: the source of truth and the built binary's plist. */
function prompt(key: string): string {
  const y = yamlPermission(key);
  expect(plistPermission(key), `${key}: Info.plist is out of sync, run npm run sync:ios-metadata`).toBe(y);
  return y;
}

describe("Q3-49", () => {
  it("FTU-1564: the location prompts only talk about screen-off sharing for a hired person who tapped I'm on my way", () => {
    const whenInUse = prompt("NSLocationWhenInUseUsageDescription");
    expect(whenInUse).toBe(
      "Louisiana Helpr uses your location to show jobs and items near you. If you're hired for a job and tap I'm on my way, it shares where you are with the person who hired you, even with your screen off, until you tap I've arrived.",
    );
    const always = prompt("NSLocationAlwaysAndWhenInUseUsageDescription");
    expect(always).toBe(
      "Louisiana Helpr only uses your location in the background after you tap I'm on my way for a job, and stops when you tap I've arrived.",
    );
    for (const s of [whenInUse, always]) {
      expect(s).not.toMatch(/\bposter\b/i);
      expect(s).not.toContain("never asks for Always access");
      expect(s).not.toContain("—");
    }
    // The localized prompt files say the same: English equals Info.plist, Spanish no longer says "quien lo publicó".
    expect(read("ios/App/App/en.lproj/InfoPlist.strings")).toContain(`"NSLocationWhenInUseUsageDescription" = "${whenInUse}";`);
    const es = read("ios/App/App/es.lproj/InfoPlist.strings");
    expect(es).toContain("Si lo contratan para un trabajo y toca Voy en camino, comparte dónde está con la persona que lo contrató");
    expect(es).not.toContain("quien lo publicó");
    // The in-app sheet's jargon "confirm Helpr arrival" is gone in the hook and both languages.
    const en = enPermission["perm.location.body"];
    expect(en).toContain("and, if you're hired, show the person who hired you that you're on the way.");
    expect(en).not.toContain("Helpr arrival");
    expect(read("src/hooks/permissionRationaleCopy.ts")).toContain(en);
    expect(esPermission["perm.location.body"]).toContain("y, si lo contratan, mostrarle a la persona que lo contrató que va en camino.");
    expect(esPermission["perm.location.body"]).not.toContain("confirmar cuando llega el Helpr");
  });

  it("FTU-1565: the camera and photo prompts name listing photos and never say verification documents", () => {
    const camera = prompt("NSCameraUsageDescription");
    const photos = prompt("NSPhotoLibraryUsageDescription");
    for (const s of [camera, photos]) {
      expect(s).not.toMatch(/verification/i);
      expect(s).not.toMatch(/\bID\b/);
      expect(s).toMatch(/listing/);
    }
  });

  it("FTU-1570: the App Store promotional text leads with what the app does, with no Black Friday or Declutter jargon", () => {
    const promo = read("fastlane/metadata/en-US/promotional_text.txt").trim();
    expect(promo).toBe(
      "Hire local help, find work, and buy or sell used things with neighbors, all in one Louisiana app. Holiday gift guides and free printables are inside too.",
    );
    expect(promo).not.toMatch(/Black Friday|Declutter/);
    expect(promo.length).toBeLessThanOrEqual(170); // App Store Connect's promotional text limit
  });

  it("FTU-1568: the App Store subtitle says you can hire help, inside the 30-character limit", () => {
    const subtitle = read("fastlane/metadata/en-US/subtitle.txt").trim();
    expect(subtitle).toBe("Hire help, find work, buy/sell");
    expect(subtitle.length).toBeLessThanOrEqual(30);
  });

  it("FTU-0046: the shared-link image has a third line under the tagline, inside the centre square, and the alt text says what Helpr is", () => {
    const png = readFileSync(resolve(ROOT, "public/og-image.png"));
    const width = png.readUInt32BE(16);
    const height = png.readUInt32BE(20);
    expect([width, height]).toEqual([1200, 630]);
    expect(png[24]).toBe(8);
    expect(png[25]).toBe(2); // 8-bit RGB, unfiltered rows decoded below
    const idat: Buffer[] = [];
    for (let at = 8; at < png.length; ) {
      const len = png.readUInt32BE(at);
      if (png.subarray(at + 4, at + 8).toString("latin1") === "IDAT") idat.push(png.subarray(at + 8, at + 8 + len));
      at += 12 + len;
    }
    const raw = inflateSync(Buffer.concat(idat));
    // Undo PNG row filters to get real pixels.
    const bpp = 3;
    const stride = width * bpp;
    const px = Buffer.alloc(stride * height);
    for (let y = 0; y < height; y++) {
      const f = raw[y * (stride + 1)];
      const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
      for (let x = 0; x < stride; x++) {
        const a = x >= bpp ? px[y * stride + x - bpp] : 0;
        const b = y > 0 ? px[(y - 1) * stride + x] : 0;
        const c = x >= bpp && y > 0 ? px[(y - 1) * stride + x - bpp] : 0;
        let v = row[x];
        if (f === 1) v += a;
        else if (f === 2) v += b;
        else if (f === 3) v += (a + b) >> 1;
        else if (f === 4) {
          const p = a + b - c;
          const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
          v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        }
        px[y * stride + x] = v & 0xff;
      }
    }
    const ink = (x: number, y: number) => {
      const i = y * stride + x * bpp;
      return px[i] + px[i + 1] + px[i + 2] < 3 * 160;
    };
    // The band under the tagline (y 536-560) holds text, and all of it sits inside the central 630px square.
    let inside = 0;
    let outside = 0;
    for (let y = 536; y <= 560; y++) {
      for (let x = 0; x < width; x++) {
        if (!ink(x, y)) continue;
        if (x >= 285 && x < 915) inside++;
        else outside++;
      }
    }
    expect(inside, "no third line under the tagline").toBeGreaterThan(500);
    expect(outside, "third line spills outside the centre square a square crop keeps").toBe(0);

    const html = read("index.html");
    const alt = "Louisiana Helpr: hire local help, find work, buy and sell used items";
    expect(html).toContain(`<meta property="og:image:alt" content="${alt}" />`);
    expect(html).toContain(`<meta name="twitter:image:alt" content="${alt}" />`);
    expect(html).not.toContain("og-image.png?v=h3");
  });
});
