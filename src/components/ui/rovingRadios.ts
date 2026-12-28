/**
 * A row of choice pills is ONE stop for the Tab key, and arrow keys move and pick inside it, as a native radio group
 * does (SPQ-19, audit 2026-12-28: Find a Helpr said "a set of 25 choices" and took 25 Tab presses to leave). The pills
 * are drawn one by one by many screens, so the group is read from the page: the nearest role="radiogroup".
 */
const radiosOf = (group: Element) =>
  [...group.querySelectorAll<HTMLButtonElement>('button[role="radio"]:not(:disabled)')]
    .filter((r) => typeof r.checkVisibility !== "function" || r.checkVisibility());

/** Only the chosen pill (else the first) keeps its place in the Tab order. */
export function syncRovingRadios(pill: Element | null) {
  const group = pill?.closest('[role="radiogroup"]');
  if (!group) return;
  const radios = radiosOf(group);
  const stop = radios.find((r) => r.getAttribute("aria-checked") === "true") ?? radios[0];
  for (const r of radios) r.tabIndex = r === stop ? 0 : -1;
}

const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/** Moves and picks. True when the key was one of ours. */
export function moveRovingRadio(pill: HTMLButtonElement, key: string): boolean {
  const group = pill.closest('[role="radiogroup"]');
  if (!group || !(key in STEP || key === "Home" || key === "End")) return false;
  const radios = radiosOf(group);
  const at = radios.indexOf(pill);
  if (at < 0) return false;
  const next = key === "Home" ? radios[0] : key === "End" ? radios[radios.length - 1] : radios[(at + STEP[key] + radios.length) % radios.length];
  next.focus();
  if (next !== pill) next.click();
  return true;
}
