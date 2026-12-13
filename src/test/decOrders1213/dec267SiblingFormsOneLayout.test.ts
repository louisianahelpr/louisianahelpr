/**
 * DEC-267 (Declutter deep audit 12-03): the problem, side and refund forms on one card used three button layouts and
 * two field styles, and the refund amount, return time and pickup address were hand-made <input>s.
 * Now every form uses the F388 layout (one primary button, a quiet link "Not now" under it), the no-show answer uses
 * the problem form's textarea class, and the raw fields are the shared Input.
 *
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx | <Input id={`${id}-amount`} | <input id={`${id}-amount`}
 * @mutate src/components/declutter/DeclutterRefundReturn.tsx | <Input id={addrId} | <input id={addrId}
 * @mutate src/components/declutter/DeclutterNoShowAnswer.tsx | className="w-full rounded-lg border border-input bg-background px-3 py-2 text-ds-15" /> | className="w-full rounded-2xl border border-input glass-field px-3 py-2 text-ds-15" />
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx | <Button type="button" variant="link" size="sm" className="px-0" disabled={ask.isPending} | <Button type="button" variant="outline" size="sm" disabled={ask.isPending}
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { blankComments } from "@/test/helpers/blankNonCode";

const read = (p: string) => blankComments(readFileSync(resolve(process.cwd(), p), "utf8"));
const FORMS = {
  request: "src/components/declutter/DeclutterRefundRequest.tsx",
  ret: "src/components/declutter/DeclutterRefundReturn.tsx",
  noShow: "src/components/declutter/DeclutterNoShowAnswer.tsx",
  problem: "src/components/declutter/DeclutterProblemForm.tsx",
  sides: "src/components/declutter/DeclutterProblemSides.tsx",
};
const PROBLEM_FIELD = "w-full rounded-lg border border-input bg-background px-3 py-2 text-ds-13";

describe("DEC-267: sibling problem, side and refund forms share one layout and one field look", () => {
  it("no hand-made text <input> is left in the refund ask or the return form (radios and checkboxes aside)", () => {
    let checked = 0;
    for (const f of [FORMS.request, FORMS.ret]) {
      const src = read(f);
      const raw = [...src.matchAll(/<input\b[^>]*>/g)].map((m) => m[0]).filter((tag) => !/type="(radio|checkbox|hidden)"/.test(tag));
      expect(raw, f).toEqual([]);
      checked += (src.match(/<Input\b/g) ?? []).length;
    }
    expect(checked).toBeGreaterThan(2);
  });

  it("the no-show answer textarea uses the problem form's field look, at 16px so iOS does not zoom on focus", () => {
    expect(read(FORMS.problem)).toContain(`const input = "${PROBLEM_FIELD}"`);
    const noShow = read(FORMS.noShow);
    // Same border, background and padding; text-ds-15 (16px), never under it: iOS zooms into a field under 16px.
    expect(noShow).toContain(`className="${PROBLEM_FIELD.replace("text-ds-13", "text-ds-15")}"`);
    expect(noShow).not.toMatch(/glass-field px-3 py-2 text-ds-15/);
  });

  it("the refund ask: one primary Send first, a link-style Not now under it (F388)", () => {
    const src = read(FORMS.request);
    const at = src.indexOf("data-refund-ask-actions");
    expect(at).toBeGreaterThan(0);
    const block = src.slice(src.lastIndexOf("<div", at), src.indexOf("</div>", at));
    expect(block).toContain("flex-col");
    const send = block.indexOf('"drf.sendSeller"');
    const notNow = block.indexOf('"drf.notNow"');
    expect(send).toBeGreaterThan(0);
    expect(notNow).toBeGreaterThan(send);
    expect(block.slice(block.lastIndexOf("<Button", notNow), notNow)).toContain('variant="link"');
    expect(block.slice(block.lastIndexOf("<Button", send), send)).toContain('variant="primary"');
  });

  it("the side form keeps the same F388 layout", () => {
    const src = read(FORMS.sides);
    const notNow = src.indexOf('"dpr.notNow"');
    expect(notNow).toBeGreaterThan(0);
    expect(src.slice(src.lastIndexOf("<Button", notNow), notNow)).toContain('variant="link"');
  });
});
