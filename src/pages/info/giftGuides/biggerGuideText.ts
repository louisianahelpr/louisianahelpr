/**
 * SPQ-08 (audit 2026-12-28): the gift guides and the Holiday Hub set their own 10 to 15 px letters in their own styles, so
 * "Bigger text and buttons" changed nothing there. This reads a guide's styles and answers one rule per small size,
 * at 16 px, for a member with the setting on, so a new guide style is covered the day it is written.
 *
 * Nothing for everyone else: the setting is on <html> before the page draws (simpleMode.ts), and is not changed here.
 */
/** Worked out once per style sheet (the guides' own public styles; nothing about the member). */
const made: Record<string, string> = {};

export function biggerGuideText(css: string): string {
  if (typeof document === "undefined" || !document.documentElement.classList.contains("senior-mode")) return "";
  if (css in made) return made[css];
  const small = new Set<string>();
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!/font-size:\s*1[0-5](?:\.\d+)?px/.test(body) || selectors.includes("@")) continue;
    small.add(selectors.trim());
  }
  // One rule each: a browser that cannot read one selector drops only that one.
  made[css] = [...small].map((s) => `html.senior-mode :is(${s}){font-size:16px;line-height:1.4}`).join("\n");
  return made[css];
}
