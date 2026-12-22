// L7 (iOS design audit 2026-11-16): the native splash PNG's ground was #F1F2F4 (a cool grey; the cold-launch
// shots read #F3F4F6), while the LaunchScreen storyboard, capacitor.config's SplashScreen and the page all use the
// warm #FCFBF8. The launch flashed a grey square before the warm page. This guard reads every splash PNG the
// storyboard can show and checks its ground (corners and edge midpoints) is the SAME colour the storyboard and the
// SplashScreen plugin paint. It ships to phones with the next native build (the PNG is in the .ipa, not the web bundle).
//
// Owner 2026-11-17: the ground is white #FFFFFF now; the PNG grounds were recoloured from #FCFBF8 the same way.
//
// FTU-1576: the launch had ONE appearance, so a phone in dark mode opened on a white screen and then snapped to
// charcoal. The ground is now the LaunchBackground colour set (light white, Dark = the dark #boot-loader's
// hsl(36 10% 9%)), used by the storyboard and the app-switcher cover, and the Splash image has a Dark variant. The
// SplashScreen plugin must NOT set its own fixed backgroundColor: it would paint over the storyboard's.
//
// @mutate capacitor.config.ts |       launchAutoHide: false, |       launchAutoHide: false, backgroundColor: '#FFFFFF',
// @mutate ios/App/App/Assets.xcassets/LaunchBackground.colorset/Contents.json | "red": "0x19" | "red": "0xFF"
// @mutate ios/App/App/AppDelegate.swift | UIColor(named: "LaunchBackground") | UIColor(red: 1, green: 1, blue: 1, alpha: 1)
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import sharp from "sharp";
import { blankComments } from "@/test/helpers/blankNonCode";

const REPO = process.cwd();
const SET = "ios/App/App/Assets.xcassets/Splash.imageset";
const read = (f: string) => fs.readFileSync(path.join(REPO, f), "utf8");

type Rgb = [number, number, number];
type Look = "light" | "dark";
type Entry = { appearances?: { appearance: string; value: string }[] };
const lookOf = (e: Entry): Look => (e.appearances?.some((a) => a.value === "dark") ? "dark" : "light");

/** Both appearances of the LaunchBackground colour set. */
function launchGround(): Record<Look, Rgb> {
  const set = JSON.parse(read("ios/App/App/Assets.xcassets/LaunchBackground.colorset/Contents.json")) as {
    colors: (Entry & { color: { components: Record<"red" | "green" | "blue", string> } })[];
  };
  const out = {} as Record<Look, Rgb>;
  for (const c of set.colors) {
    const k = c.color.components;
    out[lookOf(c)] = [Number(k.red), Number(k.green), Number(k.blue)];
  }
  return out;
}

/** The dark boot shell's first ground in index.html, hsl to rgb. */
function darkBootGround(): Rgb {
  const at = read("index.html").indexOf('[data-theme="dark"] #boot-loader {');
  const m = /background-color:\s*hsl\((\d+) (\d+)% (\d+)%\)/.exec(read("index.html").slice(at));
  expect(m, "no dark #boot-loader ground").not.toBeNull();
  const [h, s, l] = [Number(m![1]), Number(m![2]) / 100, Number(m![3]) / 100];
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [f(0), f(8), f(4)];
}

const close = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]) <= 1);

describe("L7: the splash PNG ground is the launch's ground, in light and in dark", () => {
  const { images } = JSON.parse(read(`${SET}/Contents.json`)) as { images: (Entry & { filename: string; scale: string })[] };

  it("inventories a light and a dark splash PNG at every scale", () => {
    expect(images.map((i) => `${i.scale} ${lookOf(i)}`).sort()).toEqual(["1x dark", "1x light", "2x dark", "2x light", "3x dark", "3x light"]);
    expect(new Set(images.map((i) => i.filename)).size).toBe(6);
  });

  it("the launch ground is white in light and the dark boot shell's charcoal in dark", () => {
    const g = launchGround();
    expect(g.light).toEqual([255, 255, 255]);
    expect(close(g.dark, darkBootGround()), `${g.dark} vs ${darkBootGround()}`).toBe(true);
  });

  it("the storyboard and the app-switcher cover use that colour set, and the plugin sets none of its own", () => {
    expect(read("ios/App/App/Base.lproj/LaunchScreen.storyboard")).toContain('<color key="backgroundColor" name="LaunchBackground"/>');
    expect(blankComments(read("ios/App/App/AppDelegate.swift"))).toMatch(/cover\.backgroundColor = UIColor\(named: /);
    const block = /SplashScreen\s*:\s*\{([\s\S]*?)\}/.exec(blankComments(read("capacitor.config.ts")));
    expect(block, "capacitor.config.ts has no SplashScreen block").not.toBeNull();
    expect(block![1]).not.toContain("backgroundColor");
  });

  it("every splash PNG's corners and edges are its appearance's ground", async () => {
    const ground = launchGround();
    for (const image of images) {
      const f = image.filename;
      const want = ground[lookOf(image)];
      const { data, info } = await sharp(path.join(REPO, SET, f)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      const w = info.width, h = info.height;
      const points = [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1], [w >> 1, 0], [w >> 1, h - 1], [0, h >> 1], [w - 1, h >> 1], [w >> 1, Math.round(h * 0.85)]];
      for (const [x, y] of points) {
        const i = (y * w + x) * 3;
        const got = [data[i], data[i + 1], data[i + 2]];
        expect(close(got, want), `${f} at ${x},${y} is rgb(${got}) not rgb(${want})`).toBe(true);
      }
    }
  });
});
