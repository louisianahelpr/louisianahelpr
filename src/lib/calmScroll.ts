import { prefersReducedMotion } from "@/lib/accessibility";

/**
 * SPQ-21 (audit 2026-12-28): with Reduce Motion on, a form that jumped to a missed field, or "scroll to newest" in a chat,
 * still glided up to 2,500 px. About 50 screens ask for a smooth scroll and a handful checked the setting. Rather than
 * ask every one (and every future one) to remember, the page's own scroll calls are taken here once: a smooth scroll is
 * an instant one while Reduce Motion is on, read at the moment of the scroll. Everything else passes through untouched.
 */
const calm = (arg: unknown): unknown =>
  arg && typeof arg === "object" && (arg as ScrollOptions).behavior === "smooth" && prefersReducedMotion()
    ? { ...arg, behavior: "instant" }
    : arg;

type AnyScroll = (...args: unknown[]) => void;

/** Undo is for tests. */
export function installCalmScroll(): () => void {
  const undo: (() => void)[] = [];
  const wrap = (owner: object, name: string) => {
    const at = owner as Record<string, AnyScroll | undefined>;
    const real = at[name];
    if (typeof real !== "function") return;
    at[name] = function (this: unknown, first?: unknown, ...rest: unknown[]) {
      // Called with exactly what it was given: scrollTo() and scrollTo(undefined) are not the same call.
      return arguments.length === 0 ? real.call(this) : real.call(this, calm(first), ...rest);
    };
    undo.push(() => { at[name] = real; });
  };
  for (const name of ["scrollIntoView", "scrollTo", "scrollBy", "scroll"]) wrap(Element.prototype, name);
  for (const name of ["scrollTo", "scrollBy", "scroll"]) wrap(window, name);
  return () => undo.forEach((f) => f());
}
