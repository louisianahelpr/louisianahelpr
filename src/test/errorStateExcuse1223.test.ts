// The error-state sweep excuses two screens when only the shell's switch read
// fails (#4733). This keeps that excuse exactly that narrow.
//
// @mutate e2e/happy-path/errorStateExcuse.ts | if (!Object.prototype.hasOwnProperty.call(NO_SWITCH_CONTENT, screen)) return false; | ;
// @mutate e2e/happy-path/errorStateExcuse.ts | reads.every((r) => r === SWITCH_READ) | reads.includes(SWITCH_READ)
// @mutate e2e/happy-path/errorStateExcuse.ts | reads.length > 0 && | true &&
// @mutate src/pages/info/GiftGuides.tsx | import { usePageMeta } from "@/hooks/usePageMeta"; | import { usePageMeta } from "@/hooks/usePageMeta"; import "@/hooks/useFeature";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { describe, expect, it } from "vitest";
import {
  NO_SWITCH_CONTENT,
  SWITCH_READ,
  onlyShellSwitchReadFailed,
} from "../../e2e/happy-path/errorStateExcuse";

const SWITCH_READER = "src/hooks/useFeature.ts";

function resolveImport(from: string, spec: string): string | null {
  const base = spec.startsWith("@/")
    ? join("src", spec.slice(2))
    : spec.startsWith(".")
      ? normalize(join(dirname(from), spec))
      : null;
  if (!base) return null;
  for (const end of ["", ".tsx", ".ts", "/index.tsx", "/index.ts"]) {
    const p = base + end;
    if (existsSync(p) && statSync(p).isFile()) return p;
  }
  return null;
}

/** Every app file the page pulls in directly (lazy screens are other screens). */
function staticTree(root: string): Set<string> {
  const seen = new Set([root]);
  for (const file of seen) {
    if (!/\.tsx?$/.test(file)) continue;
    const src = readFileSync(file, "utf8");
    for (const m of src.matchAll(/\bfrom\s+"([^"]+)"|(?:^|;)\s*import\s+"([^"]+)"/gm)) {
      const p = resolveImport(file, m[1] ?? m[2]);
      if (p) seen.add(p);
    }
  }
  return seen;
}

describe("error-state sweep: the switch-read excuse", () => {
  it("covers exactly these two screens", () => {
    expect(Object.keys(NO_SWITCH_CONTENT).sort()).toEqual(["admin-preview-onboarding", "gift-guides"]);
  });

  it("excuses a named screen when only the switch read failed", () => {
    expect(onlyShellSwitchReadFailed("gift-guides", { [SWITCH_READ]: 3 })).toBe(true);
  });

  it("still reports any other failed read, any other screen, and a failure with no read named", () => {
    expect(onlyShellSwitchReadFailed("gift-guides", { [SWITCH_READ]: 1, profiles: 1 })).toBe(false);
    expect(onlyShellSwitchReadFailed("gift-guides", { profiles: 1 })).toBe(false);
    expect(onlyShellSwitchReadFailed("customer-rentals", { [SWITCH_READ]: 1 })).toBe(false);
    expect(onlyShellSwitchReadFailed("gift-guides", {})).toBe(false);
    expect(onlyShellSwitchReadFailed("gift-guides", undefined)).toBe(false);
  });

  it.each(Object.entries(NO_SWITCH_CONTENT))("%s reads no switch of its own", (_name, { page }) => {
    const tree = staticTree(page);
    // The walk really followed imports (261 and 141 files on 2026-12-23).
    expect(tree.size).toBeGreaterThan(50);
    expect([...tree]).not.toContain(SWITCH_READER);
  });

  it("is what the sweep asks before it reports a silent failure", () => {
    const sweep = readFileSync("e2e/happy-path/error-state-sweep.spec.ts", "utf8");
    expect(sweep).toMatch(/!probe\.hasRecoveryControl &&\s*!onlyShellSwitchReadFailed\(meta\.name, result\.failedReads\)/);
  });
});
