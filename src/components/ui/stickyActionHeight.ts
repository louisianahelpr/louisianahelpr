/**
 * Deep audit 11-22 #13: the fixed phone StickyActionBar publishes its painted height on <html> so a toast clears it
 * (ui/sonner.tsx reads the variable). A signed-out visitor has no dock (--bottom-nav-h is 0), so without this a toast
 * ("Link copied") sat on the Make offer / Buy now bar. More than one bar may be mounted for a moment (a route change),
 * so the variable is the tallest live bar, and it is removed when the last one goes.
 */
import { useCallback, useRef } from "react";

export const STICKY_ACTION_H_VAR = "--sticky-action-h";

const heights = new Map<object, number>();

function publish(): void {
  if (typeof document === "undefined") return;
  const tallest = Math.max(0, ...heights.values());
  const style = document.documentElement.style;
  if (tallest > 0) style.setProperty(STICKY_ACTION_H_VAR, `${Math.ceil(tallest)}px`);
  else style.removeProperty(STICKY_ACTION_H_VAR);
}

/** Track one bar's height until the returned cleanup runs. */
export function trackStickyActionHeight(bar: HTMLElement): () => void {
  const key = {};
  const measure = () => {
    heights.set(key, bar.getBoundingClientRect().height);
    publish();
  };
  measure();
  const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
  observer?.observe(bar);
  return () => {
    observer?.disconnect();
    heights.delete(key);
    publish();
  };
}

/**
 * FTU-1623: a bar that floats ABOVE the dock (the bulk Dismiss bar, "Updating…", "Online for deliveries") is not at
 * the bottom edge, so its height alone was not enough: a toast at safe + dock + 12px sat on it. This publishes how far
 * the bar's TOP edge is from the bottom of the window into the same variable, so the toast clears the whole bar.
 */
export function trackStickyActionTop(bar: HTMLElement): () => void {
  const key = {};
  const measure = () => {
    heights.set(key, Math.max(0, window.innerHeight - bar.getBoundingClientRect().top));
    publish();
  };
  measure();
  const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
  observer?.observe(bar);
  window.addEventListener("resize", measure);
  return () => {
    observer?.disconnect();
    window.removeEventListener("resize", measure);
    heights.delete(key);
    publish();
  };
}

/** A callback ref that tracks the element's top edge (trackStickyActionTop) while it is mounted. */
export function useStickyActionTopRef<T extends HTMLElement>(): (el: T | null) => void {
  const stop = useRef<(() => void) | null>(null);
  return useCallback((el: T | null) => {
    stop.current?.();
    stop.current = el ? trackStickyActionTop(el) : null;
  }, []);
}
