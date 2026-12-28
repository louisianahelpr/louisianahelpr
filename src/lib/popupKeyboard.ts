/**
 * Every pop-up stays above the iPhone keyboard, with the box being typed in on show (IPH-07, audit 2026-12-27).
 *
 * @capacitor/keyboard takes over WebKit's own keyboard handling (Keyboard.m removes its observers) and only shortens
 * <body>. A page inside <body> moves up with that; a pop-up is fixed to the screen, so it stayed where it was, behind
 * the keyboard, with nothing to scroll: Change email, Report listing and the ZIP box could not be seen while typing.
 *
 * One listener for the app, started at boot (nativeInit.ts). It puts the keyboard's height on <html>, and the shared
 * pop-up shape (`.popup-centred`, popupFooter.ts, worn by every DialogContent and bottom SheetContent) reads it in
 * index.css. The website needs none of this: the browser moves its own view.
 */
const UP_ATTR = "data-keyboard-up";
const HEIGHT_VAR = "--keyboard-h";
/** The shape's class, as index.css and popupFooter.ts spell it. */
const POPUP = ".popup-centred";

/** Bring the focused box of an open pop-up into the part of it that is still on show. */
function showFocusedBox(): void {
  // Two frames: the pop-up takes its new place first, then the box is scrolled inside it.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const box = document.activeElement;
    // "start", under the room index.css keeps for a title that stays put: in the middle, a tall box went behind the
    // buttons that stay at the bottom of some pop-ups (Report listing).
    if (box instanceof HTMLElement && box.closest(POPUP)) box.scrollIntoView({ block: "start" });
  }));
}

let started = false;

export async function keepPopupsAboveKeyboard(): Promise<void> {
  if (started) return;
  started = true;
  const root = document.documentElement;
  const { Keyboard } = await import("@capacitor/keyboard");
  await Keyboard.addListener("keyboardWillShow", ({ keyboardHeight }) => {
    root.style.setProperty(HEIGHT_VAR, `${Math.round(keyboardHeight)}px`);
    root.setAttribute(UP_ATTR, "");
    showFocusedBox();
  });
  await Keyboard.addListener("keyboardWillHide", () => {
    root.removeAttribute(UP_ATTR);
    root.style.removeProperty(HEIGHT_VAR);
  });
  // The next box, with the keyboard already up.
  document.addEventListener("focusin", () => {
    if (root.hasAttribute(UP_ATTR)) showFocusedBox();
  });
}
