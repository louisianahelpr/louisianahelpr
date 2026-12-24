/**
 * PR #5291 review: the problem, side and refund forms typed at 13px (text-ds-13), and iOS Safari / WKWebView zooms
 * the page into any field whose text is under 16px when it takes focus. Every text field in these forms (Input,
 * Textarea, select) now resolves to text-ds-15 (16px, tailwind.config.ts) or larger.
 *
 * @mutate src/components/declutter/DeclutterProblemForm.tsx | const input = "w-full rounded-lg border border-input bg-background px-3 py-2 text-ds-15"; | const input = "w-full rounded-lg border border-input bg-background px-3 py-2 text-ds-13";
 * @mutate src/components/declutter/DeclutterProblemSides.tsx | const input = "w-full rounded-lg border border-input bg-background px-3 py-2 text-ds-15"; | const input = "w-full rounded-lg border border-input bg-background px-3 py-2 text-ds-13";
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx | const input = "w-full rounded-lg border border-input bg-background px-3 py-2 text-ds-15"; | const input = "w-full rounded-lg border border-input bg-background px-3 py-2 text-ds-13";
 * @mutate src/components/declutter/DeclutterRefundReturn.tsx | const input = "w-full rounded-lg border border-input bg-background px-3 py-2 text-ds-15"; | const input = "w-full rounded-lg border border-input bg-background px-3 py-2 text-ds-13";
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { blankComments } from "@/test/helpers/blankNonCode";

const FILES = [
  "src/components/declutter/DeclutterProblemForm.tsx",
  "src/components/declutter/DeclutterProblemSides.tsx",
  "src/components/declutter/DeclutterRefundRequest.tsx",
  "src/components/declutter/DeclutterRefundReturn.tsx",
  "src/components/declutter/DeclutterNoShowAnswer.tsx",
];
/** Font-size tokens under 16px (tailwind.config.ts: ds-11 11px, ds-12 12px, ds-13 13px, ds-14 14px; text-xs/sm). */
const SMALL = /\btext-(ds-1[0-4]|xs|sm|\[1[0-5]px\])\b/;

/** The class string a field's className resolves to: a literal, or a module const (const x = "..." / `${y} ...`). */
function fieldClasses(src: string): string[] {
  const consts = new Map<string, string>();
  for (const m of src.matchAll(/^const (\w+) = (?:"([^"]*)"|`([^`]*)`);/gm)) {
    consts.set(m[1], (m[2] ?? m[3] ?? "").replace(/\$\{(\w+)\}/g, (_, n: string) => consts.get(n) ?? ""));
  }
  const out: string[] = [];
  for (const m of src.matchAll(/<(Input|Textarea|textarea|select)\b(?:=>|[^>])*?className=(?:"([^"]*)"|\{`([^`]*)`\}|\{(\w+)\})/g)) {
    const raw = m[2] ?? (m[3] ?? "").replace(/\$\{(\w+)\}/g, (_, n: string) => consts.get(n) ?? "") ?? "";
    out.push(m[4] ? consts.get(m[4]) ?? `<unresolved ${m[4]}>` : raw);
  }
  return out;
}

describe("problem, side and refund form fields are 16px or larger (iOS does not zoom on focus)", () => {
  it("every Input / Textarea / select class in the five forms is at least text-ds-15", () => {
    const read: string[] = [];
    for (const f of FILES) {
      const classes = fieldClasses(blankComments(readFileSync(resolve(process.cwd(), f), "utf8")));
      for (const c of classes) {
        read.push(c);
        expect(c, `${f}: ${c}`).not.toMatch(SMALL);
        expect(c, `${f}: ${c}`).toMatch(/\btext-(ds-1[5-9]|ds-[2-9]\d|base|lg|xl)\b/);
      }
    }
    expect(read.length).toBeGreaterThan(6);
  });
});
