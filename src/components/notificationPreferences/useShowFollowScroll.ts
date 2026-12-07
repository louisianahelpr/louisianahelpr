import { useEffect, useRef, useState } from "react";

/** How long, and how often, a ?show= scroll follows its target while the rows above it load (Q2566). */
const FOLLOW_MS = 6000;
const FOLLOW_EVERY_MS = 150;
/** FTU-0487: how long the target stays lit after it is scrolled to. */
const HIGHLIGHT_MS = 2000;

/** The element's distance from the top of its scrolling page: unchanged by scrolling, changed by content above it. */
function pagePosition(el: HTMLElement): number {
  let scroller: HTMLElement | null = el.parentElement;
  while (scroller && !(scroller.scrollHeight > scroller.clientHeight && /(auto|scroll)/.test(getComputedStyle(scroller).overflowY))) {
    scroller = scroller.parentElement;
  }
  const top = el.getBoundingClientRect().top;
  return scroller ? top - scroller.getBoundingClientRect().top + scroller.scrollTop : top + window.scrollY;
}

/**
 * Open the Notifications screen at one spot: a link that carries ?show=<show> scrolls to the element this returns a
 * ref for. Moved here from DeclutterNotificationGroup (Q2566, ?show=declutter), which ShopsNotificationGroup had
 * copied (SHO-498, ?show=shops); FTU-0487 adds the job alerts row (?show=job-alerts) and the Job reminders group
 * (?show=job-reminders).
 *
 * Q2566 (Auditor 1, audit 1102a): one scroll was not enough, because the rows ABOVE the target (job reminders, the
 * text alerts card) load afterwards and push it ~1500 px down. So the target is followed: while it keeps moving down
 * the page (its position in the page, not on screen), it is scrolled to again, for up to FOLLOW_MS, and never after
 * the member touches, scrolls with a wheel or presses a key (their own scroll always wins).
 *
 * `highlighted` is true for HIGHLIGHT_MS after the first scroll, so a caller can light the row it opened at.
 */
export function useShowFollowScroll<T extends HTMLElement>(show: string | null, enabled: boolean) {
  const ref = useRef<T>(null);
  const [highlighted, setHighlighted] = useState(false);
  useEffect(() => {
    if (!enabled || !show || new URLSearchParams(window.location.search).get("show") !== show) return;
    const el = ref.current;
    if (!el) return;
    const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView?.({ block: "start", behavior: reduce ? "auto" : "smooth" });
    setHighlighted(true);
    const unlight = window.setTimeout(() => setHighlighted(false), HIGHLIGHT_MS);
    let last = pagePosition(el);
    const started = Date.now();
    const timer = window.setInterval(() => {
      const now = pagePosition(el);
      if (Math.abs(now - last) > 2) el.scrollIntoView?.({ block: "start", behavior: "auto" });
      last = now;
      if (Date.now() - started > FOLLOW_MS) stop();
    }, FOLLOW_EVERY_MS);
    const userMoved = () => stop();
    const events = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    function stop() {
      window.clearInterval(timer);
      for (const e of events) window.removeEventListener(e, userMoved, true);
    }
    for (const e of events) window.addEventListener(e, userMoved, { capture: true, passive: true });
    return () => {
      stop();
      window.clearTimeout(unlight);
    };
  }, [show, enabled]);
  return { ref, highlighted };
}
