/**
 * IPH-07 (audit 2026-12-27): in the iPhone app a pop-up stayed behind the keyboard. @capacitor/keyboard shortens <body>
 * only, and a pop-up is fixed to the screen. src/lib/popupKeyboard.ts puts the keyboard's height on <html>; index.css
 * lifts the shared pop-up shape by it. Measured in WebKit on the real pages with a drawn 336px keyboard; here, the parts
 * that make it so for EVERY pop-up:
 *  - the height goes on with the keyboard and comes off with it, and the focused box is brought into view, each box;
 *  - every DialogContent and bottom SheetContent wears the class the rule reads, and so does the floor sheet;
 *  - the rule lifts by the keyboard and caps the height, over a caller's own (!important), and a stepped dialog, which
 *    hangs from the top, is not moved to the middle.
 *
 * @mutate src/lib/popupKeyboard.ts |     root.setAttribute(UP_ATTR, ""); |
 * @mutate src/lib/popupKeyboard.ts |     root.removeAttribute(UP_ATTR); |
 * @mutate src/lib/popupKeyboard.ts |     if (root.hasAttribute(UP_ATTR)) showFocusedBox(); |
 * @mutate src/lib/nativeInit.ts |     .then((m) => m?.keepPopupsAboveKeyboard()) |     .then(() => undefined)
 * @mutate src/components/ui/popupFooter.ts |   "popup-centred sm:inset-x-auto |   "sm:inset-x-auto
 * @mutate src/index.css |   bottom: var(--keyboard-h, 0px) !important; |   bottom: 0 !important;
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { blankComments, blankCssComments } from "./helpers/blankNonCode";
import { Dialog, DialogContent, DialogHero } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHero } from "@/components/ui/sheet";

const keyboard = vi.hoisted(() => ({} as Record<string, (info: { keyboardHeight: number }) => void>));
vi.mock("@capacitor/keyboard", () => ({
  Keyboard: { addListener: async (name: string, fn: (info: { keyboardHeight: number }) => void) => { keyboard[name] = fn; return { remove: vi.fn() }; } },
}));
import { keepPopupsAboveKeyboard } from "@/lib/popupKeyboard";

const root = document.documentElement;
const scrolled = vi.fn();
const frames = () => new Promise<void>((r) => { setTimeout(r, 60); });
const box = (id: string) => <input aria-label={id} />;

beforeAll(async () => {
  Element.prototype.scrollIntoView = function (this: Element) { scrolled(this.getAttribute("aria-label")); };
  await keepPopupsAboveKeyboard();
});
afterEach(() => {
  keyboard.keyboardWillHide({ keyboardHeight: 0 });
  cleanup();
  scrolled.mockClear();
});

describe("the keyboard comes up over a pop-up", () => {
  it("its height goes on the page, the box in use is brought into view, and so is the next one; it all comes off again", async () => {
    render(<Dialog open><DialogContent><DialogHero title="Change email" />{box("new email")}{box("again")}</DialogContent></Dialog>);
    screen.getByLabelText("new email").focus();
    await frames();
    expect(scrolled, "nothing moves without a keyboard").not.toHaveBeenCalled();
    keyboard.keyboardWillShow({ keyboardHeight: 336.4 });
    expect(root.style.getPropertyValue("--keyboard-h")).toBe("336px");
    expect(root.hasAttribute("data-keyboard-up")).toBe(true);
    await frames();
    expect(scrolled.mock.calls).toEqual([["new email"]]);
    screen.getByLabelText("again").focus();
    await frames();
    expect(scrolled).toHaveBeenLastCalledWith("again");
    keyboard.keyboardWillHide({ keyboardHeight: 0 });
    expect(root.hasAttribute("data-keyboard-up")).toBe(false);
    expect(root.style.getPropertyValue("--keyboard-h")).toBe("");
  });

  it("a box on the page itself is left to the page", async () => {
    render(box("search"));
    screen.getByLabelText("search").focus();
    keyboard.keyboardWillShow({ keyboardHeight: 336 });
    await frames();
    expect(scrolled).not.toHaveBeenCalled();
  });
});

describe("every pop-up is the shape the rule reads", () => {
  it.each([
    ["a dialog", <Dialog open key="d"><DialogContent><DialogHero title="Report listing" /></DialogContent></Dialog>],
    ["a stepped dialog", <Dialog open key="s"><DialogContent stepped><DialogHero title="Report listing" /></DialogContent></Dialog>],
    ["a bottom sheet", <Sheet open key="b"><SheetContent side="bottom"><SheetHero title="Your place" /></SheetContent></Sheet>],
    ["a floor sheet", <Sheet open key="f"><SheetContent side="bottom" floor className="max-h-[80vh]"><SheetHero title="Your place" /></SheetContent></Sheet>],
  ])("%s", (what, ui) => {
    render(ui);
    const popup = screen.getByRole("dialog");
    expect(popup.className.split(/\s+/)).toContain("popup-centred");
    expect(popup.classList.contains("popup-stepped")).toBe(what === "a stepped dialog");
  });

  it("the rule lifts it and caps it, over anything a caller set", () => {
    const css = blankCssComments(readFileSync("src/index.css", "utf8"));
    expect(css.length, "the real stylesheet was read").toBeGreaterThan(50_000);
    const phone = /html\[data-keyboard-up\] \.popup-centred \{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(phone).toMatch(/bottom: var\(--keyboard-h, 0px\) !important;/);
    expect(phone).toMatch(/max-height: calc\(100dvh - var\(--keyboard-h, 0px\)[^;]*\) !important;/);
    expect(css).toMatch(/html\[data-keyboard-up\] \.popup-centred:not\(\.popup-stepped\) \{\s*top: calc\(\(100dvh - var\(--keyboard-h, 0px\)/);
  });

  it("the app starts it before it waits on the phone for anything", () => {
    const init = blankComments(readFileSync("src/lib/nativeInit.ts", "utf8"));
    const at = init.indexOf("keepPopupsAboveKeyboard()");
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(init.indexOf("await clearNativeWebCaches();"));
  });
});
