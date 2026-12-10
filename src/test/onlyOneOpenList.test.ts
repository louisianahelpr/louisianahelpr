// @mutate docs/audit/launch-2026-09/inbox/seeded-tracker-fixtures.md | # Seeded tracker fixtures — both owner accounts | ## 2026-09-23T04:00:00.000Z — from lh-orchestrator\n\n# Seeded tracker fixtures — both owner accounts
// @mutate docs/GUARD-BURNDOWN.md | - every registered guard carries a real `@mutate`. | - [ ] every registered guard carries a real `@mutate`.
/*
 * ONE open-work list: docs/OPEN.md (owner, 2026-09-23, Q58e: "all tracked in 1
 * place so new sessions can easily pick up and leave").
 *
 * That night open work lived in five places — OPEN.md, docs/audit/OPEN_ITEMS.md
 * (935 commits stale), the audit bus, the alert ledger, nightly-red issues —
 * plus a 2026-08-31 TODO.md nobody had read since. A new list starts the same
 * way every time: a doc that calls itself a todo / open-items / backlog list,
 * or grows `- [ ]` lines. This fails on either, anywhere in the repo except
 * docs/OPEN.md and docs/archive/ (history, never read as open work).
 *
 * The allowlist is TWO-WAY: each entry needs a reason, must exist, and must
 * still trigger — an entry that no longer carries an open list fails too, so
 * it cannot outlive what it excused.
 */
import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(__dirname, "..", "..");
const THE_LIST = "docs/OPEN.md";

/** Docs allowed to carry unchecked boxes or an open-list title, each with why. */
// @two-way src/test/onlyOneOpenList.test.ts:allowlisted but no longer an open list
export const ALLOWED: Record<string, string> = {
  "docs/NOT-LAUNCHED.md":
    "owner rule 2026-11-01: items for an area that has not launched (Homes, Shops, ...) are not open work; they sit here with their text unchanged and move back to docs/OPEN.md when the area launches (scripts/check-open-items-kept.mjs counts them)",
  "docs/audit/launch-2026-09/SURFACE.md":
    "GENERATED coverage checklist (scripts/audit-surface.mjs): one box per surface an audit lane must visit; findings go to the audit bus, not here",
  "docs/APP_STORE_REVIEW_SUBMISSION.md":
    "per-submission run-sheet for App Store review, re-ticked for each build; the submission itself is tracked in docs/OPEN.md",
  "docs/CICD_AND_ASO.md":
    "release checklist template, re-run for every release; not a list of open work",
  "docs/SUPABASE_NEW_TABLE.md":
    "per-table procedure checklist (grants, RLS, policies) followed whenever a table is added",
  "docs/qa/ACCESSIBILITY_AUDIT.md":
    "device-only accessibility test plan, re-run by a human per release",
  "docs/qa/CRASH_RECOVERY.md":
    "force-quit test plan, re-run on a device per release",
  "docs/qa/TESTFLIGHT_SMOKE_TEST.md":
    "TestFlight smoke checklist, walked for every build before promotion",
};

const UNCHECKED = /^\s*[-*+] \[ \]/gm;
/** A title that declares the doc a list of open work. */
const DECLARES = /^#\s+.*\b(to-?do|todos?|open[- ](items?|work|list|tasks?)|backlog|punch[- ]?list)\b/im;

/**
 * A file NAMED like an open list is one, whatever it says inside (2026-09-27:
 * docs/PERF_AUDIT_TODO.md held five ranked open items in prose, no boxes, no
 * list title, and two retired stubs — TODO.md, docs/audit/OPEN_ITEMS.md —
 * still sat beside OPEN.md). Outside docs/archive/, no such name may exist.
 */
const LIST_NAME = /(^|[/_.-])(to-?do|todos|open[_-]?items|backlog|punch[_-]?list)([_.-]|$)/i;
export function listNamed(path: string): boolean {
  const base = path.split("/").pop() ?? "";
  return LIST_NAME.test(base) && /\.(md|txt|markdown)$/i.test(base);
}

/**
 * A retired audit-bus inbox thread (`audit-bus.mjs msg` appended "## <ISO> — from <lane>"
 * blocks to docs/audit/launch-2026-09/inbox/<lane>.md). Those files were a second
 * open-work list; their open item moved to OPEN.md (Q803) and they were deleted
 * 2026-09-27 (owner: "if there are any other open list merge them into open also
 * then delete them").
 */
const LANE_MSG = /^## \d{4}-\d{2}-\d{2}T[^\n]* — from /m;

export function openListSignals(text: string): string[] {
  const out: string[] = [];
  if (LANE_MSG.test(text)) out.push("an audit-bus inbox message thread (retired: use SendMessage / an OPEN.md item)");
  const n = (text.match(UNCHECKED) ?? []).length;
  if (n) out.push(`${n} unchecked "- [ ]" line(s)`);
  const h1 = text.split("\n").find((l) => /^#\s/.test(l)) ?? "";
  if (DECLARES.test(h1)) out.push(`title declares an open list: "${h1.trim()}"`);
  return out;
}

function trackedMarkdown(): string[] {
  return execFileSync("git", ["ls-files", "*.md"], { cwd: ROOT, encoding: "utf8" })
    .split("\n")
    .filter(Boolean)
    .filter((f) => !f.startsWith("docs/archive/") && !f.startsWith("node_modules/"));
}

describe("docs/OPEN.md is the only open-work list (Q58e)", () => {
  const files = trackedMarkdown();
  const hits = new Map<string, string[]>();
  for (const f of files) {
    if (f === THE_LIST) continue;
    let text: string;
    try { text = readFileSync(join(ROOT, f), "utf8"); } catch { continue; }
    const s = openListSignals(text);
    if (s.length) hits.set(f, s);
  }

  it("scanned the repo's markdown (cannot pass vacuously)", () => {
    expect(files.length).toBeGreaterThan(100);
    expect(openListSignals(readFileSync(join(ROOT, THE_LIST), "utf8")).length).toBeGreaterThan(0);
  });

  it("no other doc declares itself an open list or carries unchecked boxes", () => {
    const rogue = [...hits].filter(([f]) => !(f in ALLOWED)).map(([f, s]) => `${f}: ${s.join("; ")}`);
    expect(
      rogue,
      "Open work goes in docs/OPEN.md (a queue line), findings on the audit bus. Move these items there " +
        "(or tick them with evidence), or — for a procedure checklist that is re-run, not open work — " +
        "allowlist the file in src/test/onlyOneOpenList.test.ts with the reason.",
    ).toEqual([]);
  });

  it("no file outside docs/archive/ is NAMED like an open list (TODO, OPEN_ITEMS, backlog)", () => {
    const all = execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 26 }).split("\n").filter(Boolean);
    expect(all.length).toBeGreaterThan(1000);
    const named = all.filter((f) => !f.startsWith("docs/archive/") && listNamed(f));
    expect(named, "move its open items into docs/OPEN.md, then git mv it to docs/archive/ or delete it").toEqual([]);
  });

  it("the allowlist does not rot (two-way)", () => {
    const stale = Object.keys(ALLOWED).filter((f) => !existsSync(join(ROOT, f)) || !hits.has(f));
    expect(stale, "allowlisted but no longer an open list (or gone) — remove the entry").toEqual([]);
    for (const [f, why] of Object.entries(ALLOWED)) expect(why.length, `${f} needs a real reason`).toBeGreaterThan(40);
  });

  it("is RED on a planted list", () => {
    expect(openListSignals("# Notes\n\n- [ ] ship it\n")).toHaveLength(1);
    expect(openListSignals("# TODO\n\nnothing yet\n")).toHaveLength(1);
    expect(openListSignals("# Launch backlog\n")).toHaveLength(1);
    expect(openListSignals("# Guide\n\n- [x] done\n")).toHaveLength(0);
    expect(openListSignals("# lane\n\n## 2026-09-23T04:00:00.000Z — from lh-orchestrator\n\nplease re-check\n")).toHaveLength(1);
    expect(listNamed("TODO.md")).toBe(true);
    expect(listNamed("docs/PERF_AUDIT_TODO.md")).toBe(true);
    expect(listNamed("docs/audit/OPEN_ITEMS.md")).toBe(true);
    expect(listNamed("docs/launch-backlog.md")).toBe(true);
    expect(listNamed("docs/OPEN.md")).toBe(false);
    expect(listNamed("src/lib/todoParser.ts")).toBe(false);
    expect(listNamed("docs/TOOLS.md")).toBe(false);
  });
});
