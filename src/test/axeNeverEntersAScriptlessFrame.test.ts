/**
 * axe never enters a frame that runs no script (a11y-webkit-prod #2375, red since 2026-12-03). It runs itself inside
 * each frame and waits for timers there; `sandbox=""` fires none, so analyze() hung on /admin?view=marketing until the
 * test limit, and the serial sweep skipped the 53 screens after it and its own gate, in both browsers, every run.
 *
 * Every sweep that walks the admin screens leaves those frames out, and the one thing axe says about the frame itself
 * (it needs a title) is asked separately, here for every such frame in the app and live by sweepCore.
 *
 * @mutate e2e/happy-path/sweepCore.ts | .exclude(SCRIPTLESS_FRAMES).withTags(AXE_TAGS) | .withTags(AXE_TAGS)
 * @mutate e2e/happy-path/error-state-sweep.spec.ts |       .exclude(SCRIPTLESS_FRAMES)\n |
 * @mutate e2e/axeFrames.ts | 'iframe[sandbox]:not([sandbox~="allow-scripts"])' | 'iframe[sandbox="allow-scripts"]'
 * @mutate src/components/admin/AdminMarketing.tsx |               title="Email preview"\n |
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readdirSync } from "./helpers/trackedFiles";
import { blankComments } from "./helpers/blankNonCode";
import { SCRIPTLESS_FRAMES } from "../../e2e/axeFrames";

const ROOT = join(__dirname, "../..");
const files = (dir: string, ext: RegExp) =>
  (readdirSync(join(ROOT, dir), { recursive: true }) as unknown as string[]).map((f) => `${dir}/${String(f)}`).filter((f) => ext.test(f) && !/\.test\./.test(f));
const read = (f: string) => blankComments(readFileSync(join(ROOT, f), "utf8"));

describe("axe never enters a frame that runs no script", () => {
  const frames = files("src", /\.tsx$/).flatMap((f) => [...read(f).matchAll(/<iframe\b[^]*?\/?>/g)].map((m) => ({ f, tag: m[0] })));
  const scriptless = frames.filter(({ tag }) => /\bsandbox=/.test(tag) && !/allow-scripts/.test(tag));

  it("the selector takes a script-less frame and no other", () => {
    document.body.innerHTML = `<iframe id="a" sandbox=""></iframe><iframe id="b" sandbox="allow-forms"></iframe>
      <iframe id="c" sandbox="allow-forms allow-scripts"></iframe><iframe id="d"></iframe>`;
    expect([...document.querySelectorAll(SCRIPTLESS_FRAMES)].map((e) => e.id)).toEqual(["a", "b"]);
  });

  it("the app has such a frame, and each one is titled", () => {
    expect(scriptless.length).toBeGreaterThan(0);
    expect(scriptless.filter(({ tag }) => !/\btitle=(?:"[^"]+"|\{)/.test(tag)).map(({ f }) => f)).toEqual([]);
  });

  it("every sweep that walks the admin screens leaves them out", () => {
    // A walker takes its screens from the shared list, or names the admin views itself.
    const walkers = files("e2e", /\.ts$/).filter((f) => {
      const src = read(f);
      return /new AxeBuilder\(/.test(src) && /ADMIN_SCREENS|captureScreen|adminRules|\/admin\?view/.test(src);
    });
    expect(walkers).toContain("e2e/happy-path/sweepCore.ts");
    expect(walkers).toContain("e2e/happy-path/error-state-sweep.spec.ts");
    const bare = walkers.flatMap((f) =>
      read(f).split("new AxeBuilder(").slice(1).filter((after) => {
        const chain = after.slice(0, after.indexOf(".analyze(") + 1);
        return !chain.includes(".exclude(SCRIPTLESS_FRAMES)") && !chain.includes(".include(");
      }).map(() => f));
    expect(bare).toEqual([]);
  });
});
