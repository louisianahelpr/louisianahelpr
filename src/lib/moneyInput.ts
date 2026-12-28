/**
 * DSE-15: the one way to read an amount a person typed, in either language. "8,50" was read as $850 and "12.50" in a
 * whole-dollar box as $125. A comma or a point with one or two digits after it is the cents; a comma before every three
 * digits is thousands ("1,000", "1,000.50", and "1.000,50"). Anything unclear ("1.2.5", "12.505", "0,125") is null, never a
 * guess. No imports, so any screen can use it for free. Guard: src/lib/moneyInput.test.ts.
 *
 * A box keeps what is typed (cleanAmount, wholeDollarsBox) and the amount is READ from it. A box that rewrites itself at
 * each key loses the separator, and the next digits join the dollars: 12. then 5 then 0 became 1250.
 */

/** What a price box keeps while it is typed: digits, points and commas. The amount is read from it, not rewritten. */
export const cleanAmount = (typed: string): string => typed.replace(/[^0-9.,]/g, "");

/** The amount as a plain number string ("8.50", "1000"), or null. */
export function plainAmount(typed: string): string | null {
  const s = typed.replace(/[$\s\u00a0\u202f]/g, "").replace(/(\d)[.,]$/, "$1");
  if (!/^[\d.,]*\d$/.test(s)) return null;
  if (/^[1-9]\d{0,2}(,\d{3})+$/.test(s)) return s.replace(/,/g, "");
  const m = /^([\d.,]*)([.,])(\d{1,2})$/.exec(s);
  if (!m) return /^\d+$/.test(s) ? s : null;
  const [, whole, point, cents] = m;
  if (/^\d*$/.test(whole)) return `${whole || "0"}.${cents}`;
  const group = point === "." ? /^[1-9]\d{0,2}(,\d{3})+$/ : /^[1-9]\d{0,2}(\.\d{3})+$/;
  return group.test(whole) ? `${whole.replace(/[.,]/g, "")}.${cents}` : null;
}

/** The amount in cents, 0 included, or null when it isn't one. */
export function typedCents(typed: string): number | null {
  const n = plainAmount(typed);
  return n === null ? null : Math.round(Number(n) * 100);
}

/** What a whole-dollar box keeps while it is typed: at most `digits` digits, and the comma or point with what follows it. */
export function wholeDollarsBox(typed: string, digits = 5): string {
  const s = cleanAmount(typed);
  return s.slice(0, /[.,]/.test(s) ? digits + 4 : digits);
}

/** The whole dollars in what was typed: the cents are left off, never joined on ("12.50" is 12, "1,250" is 1250). "" when it isn't an amount. */
export function wholeDollarsTyped(typed: string): string {
  const n = plainAmount(typed);
  return n === null ? "" : String(Math.trunc(Number(n)));
}

/** For a whole-dollar box's onBlur: the box shows the dollars that will be used. Something unreadable stays as typed. */
export const wholeDollarsShown = (typed: string): string => wholeDollarsTyped(typed) || typed;
