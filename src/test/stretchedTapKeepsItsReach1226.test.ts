/**
 * UI-19 follow-up (audit 12-25, review 12-26): a notice opened only when its title was tapped. The title is a button and
 * its `after:absolute after:inset-0` covers the whole row, but index.css pressed every button with a transform, and any
 * transform makes an element the box its own ::after is measured from. So the tap area shrank to the title the moment the
 * finger went down, the release landed on the row, and no click was made (Chromium 375, mouse and touch, Reduce Motion on
 * and off).
 *
 * THE CLASS: a control whose tap area is stretched past itself must not become its own containing block while pressed.
 * jsdom has no layout, so this reads the cascade: every control in src/ with a stretched ::before/::after is built with its
 * exact class words, every `:active` rule in src's CSS is applied to it as if it were pressed, and none may set a property
 * that makes a containing block. The control's own classes are read for the same thing.
 *
 * @mutate src/index.css | [data-activity-card]:active, button:where(:not([class~="after:inset-0"])):active { | [data-activity-card]:active, button:active {
 * @mutate src/index.css |   button:where(:not([class~="after:inset-0"])):active, [data-feed-card]:active |   button:active, [data-feed-card]:active
 * @mutate src/components/ui/RowTitleButton.tsx | className={`block w-full text-left [letter-spacing:inherit] outline-none | className={`block w-full text-left btn-press [letter-spacing:inherit] outline-none
 * @mutate src/components/ui/RowTitleButton.tsx | className={`block w-full text-left [letter-spacing:inherit] outline-none | className={`block w-full text-left active:scale-95 [letter-spacing:inherit] outline-none
 */
import { describe, expect, it } from "vitest";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import postcss from "postcss";
import ts from "typescript";
import { readdirSync } from "./helpers/trackedFiles";

function walk(dir: string, ext: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name !== "test" && name !== "__tests__") walk(p, ext, out);
    } else if (name.endsWith(ext) && !name.endsWith(`.test${ext}`)) out.push(p);
  }
  return out;
}

/** What each control draws. A shared Button is a <button> that wears the shared press class. */
const DRAWN: Record<string, [tag: string, wears: string]> = {
  button: ["button", ""], Button: ["button", "btn-press"], a: ["a", ""], Link: ["a", ""], NavLink: ["a", ""],
  RowTitleButton: ["button", "after:absolute after:inset-0"], // src/components/ui: what a caller adds is read with its own
};
const STRETCHED = /(?:^|\s)(?:after|before):inset-0(?=\s|$)/;
/** Already its own box at rest, so its ::after never reached past it (a shine or a ring, not a tap area). */
const OWN_BOX = /(?:^|\s)(?:relative|absolute|fixed|sticky)(?=\s|$)/;

type Control = { at: string; tag: string; classes: string };
function stretchedControls(): Control[] {
  const found: Control[] = [];
  for (const file of walk("src", ".tsx")) {
    const text = readFileSync(file, "utf8");
    if (!text.includes(":inset-0")) continue;
    const src = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const visit = (n: ts.Node) => {
      if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
        const drawn = DRAWN[n.tagName.getText(src)];
        const attr = n.attributes.properties.find((p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText(src) === "className");
        const words: string[] = [];
        const read = (x: ts.Node) => {
          if (ts.isStringLiteralLike(x) || ts.isTemplateHead(x) || ts.isTemplateMiddleOrTemplateTail(x)) words.push(x.text);
          ts.forEachChild(x, read);
        };
        if (drawn && attr?.initializer) read(attr.initializer);
        const classes = `${words.join(" ")} ${drawn?.[1] ?? ""}`.trim();
        if (drawn && STRETCHED.test(classes) && !OWN_BOX.test(classes)) {
          found.push({ at: `${file}:${src.getLineAndCharacterOfPosition(n.getStart(src)).line + 1}`, tag: drawn[0], classes });
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(src);
  }
  return found;
}

/** Set to anything but these, each makes the element the containing block of its own absolute ::after. */
const MAKES_A_BOX = /^(?:transform|translate|scale|rotate|perspective|filter|backdrop-filter|-webkit-backdrop-filter|contain|will-change)$/;
type Pressed = { selector: string; sets: string };
function pressedRules(): Pressed[] {
  const rules: Pressed[] = [];
  for (const file of walk("src", ".css")) {
    postcss.parse(readFileSync(file, "utf8")).walkRules((rule) => {
      const sets: string[] = [];
      rule.each((d) => {
        if (d.type !== "decl") return;
        if ((MAKES_A_BOX.test(d.prop) && !/^(?:none|auto)$/.test(d.value)) || (d.prop === "position" && d.value !== "static")) sets.push(`${d.prop}: ${d.value}`);
      });
      if (!sets.length) return;
      for (const selector of rule.selectors) if (selector.includes(":active")) rules.push({ selector, sets: sets.join("; ") });
    });
  }
  return rules;
}

/** The pressed rules that reach this control, read as if a finger were on it. */
function whilePressed(c: Pick<Control, "tag" | "classes">, rules: Pressed[]): string[] {
  const el = document.createElement(c.tag);
  el.className = c.classes;
  document.body.append(el);
  const hits = rules.filter((r) => el.matches(r.selector.replace(/:active/g, ""))).map((r) => `${r.selector} { ${r.sets} }`);
  el.remove();
  return hits;
}

describe("a tap area stretched over its row stays that size while pressed (UI-19)", () => {
  const controls = stretchedControls();
  const rules = pressedRules();

  it("finds the notice's title and the stretched links, and the press rules (the scan is not blind)", () => {
    expect(controls.some((c) => c.at.startsWith("src/components/ui/RowTitleButton.tsx") && c.tag === "button")).toBe(true);
    expect(readFileSync("src/components/NotificationPanelView.tsx", "utf8")).toContain("<RowTitleButton data-notif-open=\"\"");
    expect(controls.length).toBeGreaterThan(3);
    expect(rules.length).toBeGreaterThan(7);
    // An ordinary button still dips, in both motion modes: only the stretched one is left alone.
    expect(whilePressed({ tag: "button", classes: "rounded-full" }, rules)).toHaveLength(2);
  });

  it("no pressed rule turns one of them into its own box", () => {
    const bad = controls.flatMap((c) => whilePressed(c, rules).map((r) => `${c.at}  ${r}`));
    expect(bad, `pressed, these lose the part of their tap area outside themselves:\n${bad.join("\n")}`).toEqual([]);
  });

  it("none of them moves, scales or blurs by its own classes", () => {
    const own = /(?:^|\s)(?:active:)?(?:-?translate-|-?rotate-|scale-|transform(?:-gpu)?(?=\s|$)|blur|brightness-|backdrop-)/;
    expect(controls.filter((c) => own.test(c.classes)).map((c) => `${c.at}  ${c.classes}`)).toEqual([]);
  });
});
