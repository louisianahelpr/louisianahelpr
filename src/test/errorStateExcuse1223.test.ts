// The error-state sweep excuses two screens when only the shell's switch read
// fails (#4733). This keeps that excuse exactly that narrow.
//
// @mutate e2e/happy-path/errorStateExcuse.ts | if (!Object.prototype.hasOwnProperty.call(NO_SWITCH_CONTENT, screen)) return false; | ;
// @mutate e2e/happy-path/errorStateExcuse.ts | reads.every((r) => r === SWITCH_READ \|\| shell.includes(r)) | reads.includes(SWITCH_READ)
// @mutate e2e/happy-path/errorStateExcuse.ts |     shellReads: ["rpc/features_open_to_everyone"],\n |
// @mutate e2e/happy-path/errorStateExcuse.ts |   if (FORM_ONLY.has(screen)) return true;\n |
// @mutate e2e/happy-path/errorStateExcuse.ts | reads.length > 0 && | true &&
// @mutate src/pages/info/GiftGuides.tsx | import { usePageMeta } from "@/hooks/usePageMeta"; | import { usePageMeta } from "@/hooks/usePageMeta"; import "@/hooks/useFeature";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { describe, expect, it } from "vitest";
import { blankComments } from "./helpers/blankNonCode";
import {
  FORM_ONLY,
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

  it("excuses the shell reads each screen names, on that screen only (ui-sweep 52498521540)", () => {
    expect(onlyShellSwitchReadFailed("gift-guides", { "rpc/features_open_to_everyone": 3 })).toBe(true);
    expect(onlyShellSwitchReadFailed("admin-preview-onboarding", { "rpc/features_open_to_everyone": 3 })).toBe(false);
    expect(onlyShellSwitchReadFailed("gift-guides", { member_section_prefs: 1 })).toBe(false);
    for (const [, { page, shellReads = [] }] of Object.entries(NO_SWITCH_CONTENT)) {
      expect(shellReads.length).toBeGreaterThan(0);
      const src = blankComments(readFileSync(page, "utf8"));
      // Read by the page itself, not merely answered by the preview's made-up backend.
      for (const r of shellReads) expect(src).not.toMatch(new RegExp(`(?:from|rpc)\\("${r.replace("rpc/", "")}"`));
    }
  });

  it("the name step shows nothing it fetched: its one read of its own is the notice that is silent on purpose", () => {
    expect([...FORM_ONLY]).toHaveLength(2);
    for (const s of FORM_ONLY) expect(onlyShellSwitchReadFailed(s, { applications: 4, notifications: 1 })).toBe(true);
    const page = readFileSync("src/pages/auth/CompleteProfile.tsx", "utf8");
    expect(page).not.toMatch(/\buseQuery\(|\.rpc\(/);
    expect(page).toContain("userFacingError(");
    expect(readFileSync("src/pages/auth/completeProfile/CompleteProfileIntro.tsx", "utf8")).toContain('Fails CLOSED to "no notice"');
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
