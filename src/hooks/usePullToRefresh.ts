import { useState, useRef, useCallback, useEffect } from "react";
import { hapticMedium, hapticImpactForce } from "@/lib/haptics";
import { prefersReducedMotion } from "@/lib/accessibility";
import { askServerNow } from "@/lib/serverTrouble";

interface UsePullToRefreshOptions {
  onRefresh: () => Promise<void>;
  threshold?: number;
  disabled?: boolean;
}

/**
 * Minimum time the `refreshing` flag stays true once a refresh fires.
 * A cached or fast refresh resolves in a few ms, which would flip
 * `refreshing` true→false within a single frame and flash the
 * pull-to-refresh indicator and the recommended-section skeleton
 * (both gated on `refreshing`). Holding it for a perceptible floor
 * removes the flicker without delaying content — the job list renders
 * independently of this flag.
 */
const MIN_REFRESH_VISIBLE_MS = 400;

/**
 * Rubber-band resistance curve for the pull translation.
 *
 * Below the threshold the drag maps 1:1 so the indicator tracks the
 * finger exactly. Past the threshold it follows an asymptotic curve
 * (√-based) so the overscroll "gets harder" just like on iOS — the
 * indicator never stops moving entirely, but the rate of gain decays.
 *
 * Formula: threshold + √(excess) * dampFactor
 * The dampFactor keeps the post-threshold growth gentle.
 */
function rubberBand(raw: number, threshold: number): number {
  if (raw <= 0) return 0;
  if (raw <= threshold) return raw;
  const excess = raw - threshold;
  const dampFactor = Math.sqrt(threshold) * 0.8;
  return threshold + Math.sqrt(excess) * dampFactor;
}


/** Where the content rests (px) while the spinner shows and the refresh runs.
 *  PullToRefreshWrapper's indicator is this tall (a literal there, so the
 *  wrapper imports nothing new: a new shared module moved a chunk onto
 *  /profile's critical path; src/test/pullToRefreshReleaseEases.test.tsx pins
 *  the two equal). */
export const PTR_REST_PX = 64;
/** How long the release ease takes (to the resting offset, or back to 0). */
export const PTR_SETTLE_MS = 320;
/** iOS-like ease-out: fast start, long soft landing, no overshoot. */
const PTR_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";

/**
 * The pieces of a PullToRefreshWrapper the gesture moves, found under its root.
 * Children before `[data-ptr-start]` are the wrapper's `top` (they stay put);
 * every child after it except the indicator is content that slides down.
 * Null when the container is not a PullToRefreshWrapper (no indicator): the
 * hook then refreshes without drawing anything.
 */
interface PtrParts {
  indicator: HTMLElement;
  moving: HTMLElement[];
  /** Offset of the content's top edge inside the root, measured once per gesture. */
  base: number;
}
function findParts(root: HTMLElement | null): PtrParts | null {
  if (!root) return null;
  const kids = Array.from(root.children) as HTMLElement[];
  const startAt = kids.findIndex((k) => k.hasAttribute("data-ptr-start"));
  let indicator: HTMLElement | null = null;
  const moving: HTMLElement[] = [];
  for (const k of kids.slice(startAt + 1)) {
    if (k.hasAttribute("data-ptr-indicator")) indicator = k;
    else moving.push(k);
  }
  if (!indicator) return null;
  return { indicator, moving, base: moving[0]?.offsetTop ?? 0 };
}

const translate = (y: number) => `translate3d(0, ${y}px, 0)`;

/**
 * Finger down: transform only, NO transition, so the content follows the
 * finger 1:1 (with the rubber band) on the compositor. No layout property is
 * touched and nothing re-renders.
 */
function paintDrag(p: PtrParts, y: number) {
  for (const el of p.moving) {
    el.style.transition = "none";
    el.style.willChange = "transform";
    el.style.transform = translate(y);
  }
  const ind = p.indicator;
  ind.style.transition = "none";
  ind.style.transform = translate(p.base + y - PTR_REST_PX);
  ind.style.opacity = String(Math.min(y / 40, 1));
  const icon = ind.querySelector<HTMLElement>("[data-ptr-icon]");
  if (icon) icon.style.transform = `rotate(${Math.min(y * 3, 360)}deg)`;
  const label = ind.querySelector<HTMLElement>("[data-ptr-label]");
  if (label) label.style.opacity = String(Math.max(0, Math.min((y - 30) / 30, 1)));
}

/**
 * Finger up: ease from wherever the content is to `y` (the resting offset, or
 * 0) with a transform transition. Under Reduce Motion the move is instant.
 */
function paintSettle(p: PtrParts, y: number) {
  const ms = prefersReducedMotion() ? 0 : PTR_SETTLE_MS;
  const tr = ms ? `transform ${ms}ms ${PTR_EASE}` : "none";
  // Commit the last drag position as the transition's start value first, so the
  // ease runs from where the finger left it rather than from an older frame.
  if (p.moving[0]) void getComputedStyle(p.moving[0]).transform;
  for (const el of p.moving) {
    el.style.transition = tr;
    el.style.transform = translate(y);
  }
  const ind = p.indicator;
  ind.style.transition = ms ? `${tr}, opacity ${ms}ms ${PTR_EASE}` : "none";
  ind.style.transform = translate(p.base + y - PTR_REST_PX);
  ind.style.opacity = y > 0 ? "1" : "0";
  const label = ind.querySelector<HTMLElement>("[data-ptr-label]");
  if (label) label.style.opacity = "0";
}

/** At rest: drop every inline style, so no transform (or will-change) is left
 *  on the content to become a containing block for its position:fixed children. */
function clearParts(p: PtrParts) {
  for (const el of [...p.moving, p.indicator]) {
    el.style.transition = "";
    el.style.transform = "";
    el.style.willChange = "";
    el.style.opacity = "";
  }
  const icon = p.indicator.querySelector<HTMLElement>("[data-ptr-icon]");
  if (icon) icon.style.transform = "";
}

export const usePullToRefresh = ({
  onRefresh,
  threshold = 80,
  disabled = false,
}: UsePullToRefreshOptions) => {
  // React state changes only at gesture boundaries (indicator out, threshold
  // crossed, refresh started/ended): a handful of renders per pull. The drag
  // itself is painted straight onto the DOM (paintDrag) once per frame.
  const [shown, setShown] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [canTrigger, setCanTrigger] = useState(false);
  const refreshingRef = useRef(false);
  const canTriggerRef = useRef(false);
  const shownRef = useRef(false);
  // Latest pull value awaiting a frame, and the queued frame's id. Refs, not
  // state: writing them must not itself cause a render.
  const pendingDistance = useRef(0);
  const rafId = useRef<number | null>(null);
  const cancelPendingFrame = useCallback(() => {
    if (rafId.current !== null) {
      cancelAnimationFrame(rafId.current);
      rafId.current = null;
    }
  }, []);

  const startY = useRef(0);
  const containerRef = useRef<HTMLDivElement>(null);
  // True between a touchstart at the top and its touchend.
  const tracking = useRef(false);
  const parts = useRef<PtrParts | null>(null);
  // The timer that clears the inline styles once an ease back to 0 has landed.
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settling = useRef(false);

  // Guards the threshold-crossing haptic so it fires exactly once per pull.
  const didFireThresholdHaptic = useRef(false);

  const setTrigger = useCallback((v: boolean) => {
    if (canTriggerRef.current === v) return;
    canTriggerRef.current = v;
    setCanTrigger(v);
  }, []);

  /** Ease the content back to 0, then clear the styles and hide the indicator. */
  const easeHome = useCallback(() => {
    const p = parts.current;
    if (p) paintSettle(p, 0);
    settling.current = true;
    const done = () => {
      settleTimer.current = null;
      settling.current = false;
      if (p) clearParts(p);
      parts.current = null;
      shownRef.current = false;
      setShown(false);
    };
    if (!p || prefersReducedMotion()) {
      done();
      return;
    }
    settleTimer.current = setTimeout(done, PTR_SETTLE_MS + 30);
  }, []);

  const handleTouchStart = useCallback(
    (e: TouchEvent) => {
      if (disabled || refreshingRef.current || settling.current) return;
      const el = containerRef.current;
      if (el && el.scrollTop === 0) {
        startY.current = e.touches[0].clientY;
        pendingDistance.current = 0;
        didFireThresholdHaptic.current = false;
        parts.current = findParts(el);
        tracking.current = true;
      }
    },
    [disabled]
  );

  const handleTouchMove = useCallback(
    (e: TouchEvent) => {
      if (!tracking.current || disabled || refreshingRef.current) return;
      const diff = Math.max(0, e.touches[0].clientY - startY.current);
      // Reduce Motion: skip the rubber-band animation curve and use the
      // linear value.
      const reduceMotion = prefersReducedMotion();
      const translated = reduceMotion ? diff : rubberBand(diff, threshold);
      // Paint at most once per animation frame, straight onto the DOM.
      //
      // touchmove fires 60-120x a second. It used to write React state (first
      // per event, then per frame), and that state lives in the PAGE that owns
      // the hook (Dashboard, the inbox), so every frame of the drag re-rendered
      // the whole feed and then re-laid it out (the indicator's in-flow height
      // pushed everything down). Now a frame is a transform write on a GPU
      // layer: no render, no layout.
      pendingDistance.current = translated;
      if (rafId.current === null) {
        rafId.current = requestAnimationFrame(() => {
          rafId.current = null;
          if (tracking.current && parts.current) paintDrag(parts.current, pendingDistance.current);
        });
      }
      if (translated > 0 && !shownRef.current) {
        shownRef.current = true;
        setShown(true);
      }
      setTrigger(translated >= threshold);

      // Fire a single haptic tick exactly when the pull crosses the
      // threshold — the "click" moment that tells the user "release
      // to refresh".  Guard prevents repeat fires on subsequent frames.
      //
      // Reduce Motion: the threshold-crossing haptic is a passive
      // motion feedback (it punctuates the visual rubber-band), so it
      // is suppressed under `prefers-reduced-motion`. The release
      // haptic below still fires because that's user-initiated action
      // confirmation, not ambient motion.
      if (
        translated >= threshold &&
        !didFireThresholdHaptic.current &&
        !reduceMotion
      ) {
        didFireThresholdHaptic.current = true;
        // Medium at the threshold — more perceptible than light, mirrors
        // iOS's own pull-to-refresh tick.
        hapticMedium();
      }
    },
    [disabled, threshold, setTrigger]
  );

  const handleTouchEnd = useCallback(async () => {
    if (!tracking.current || disabled) return;
    tracking.current = false;
    cancelPendingFrame();
    didFireThresholdHaptic.current = false;
    setTrigger(false);
    const distance = pendingDistance.current;
    const p = parts.current;
    // Land the last finger position before the release ease starts from it.
    if (p && distance > 0) paintDrag(p, distance);

    // Read the REF, not React state: the last touchmove's value is only in
    // `pendingDistance` until its frame lands, so a quick flick-and-release
    // must still refresh. The unit test caught exactly that.
    const fire = pendingDistance.current >= threshold;
    pendingDistance.current = 0;
    if (fire) {
      // Light confirmation tap when the refresh actually fires. This
      // explicit, user-initiated action haptic uses the `Force` variant
      // so it still fires under `prefers-reduced-motion` — the haptic
      // confirms an action the user took, not ambient motion. (See
      // hapticImpactForce in src/lib/haptics.ts.)
      hapticImpactForce();
      refreshingRef.current = true;
      setRefreshing(true);
      // Ease DOWN/UP to the resting offset where the spinner sits. The content
      // used to jump: the indicator was an in-flow box whose height switched
      // from the pull to 64px, and on finish it unmounted from 64px to nothing.
      if (p) paintSettle(p, PTR_REST_PX);
      const startedAt = Date.now();
      try {
        // BDQ-04: a pull is a person asking, and a drag fires no click. While requests are held back, one goes now.
        askServerNow();
        await onRefresh();
      } finally {
        const remaining = MIN_REFRESH_VISIBLE_MS - (Date.now() - startedAt);
        if (remaining > 0) {
          await new Promise((resolve) => setTimeout(resolve, remaining));
        }
        refreshingRef.current = false;
        setRefreshing(false);
        easeHome();
      }
    } else if (distance > 0 || shownRef.current) {
      // Below the threshold: ease back to 0 (it used to unmount, a snap).
      easeHome();
    } else {
      parts.current = null;
    }
  }, [disabled, cancelPendingFrame, threshold, onRefresh, setTrigger, easeHome]);
  // Latest handlers, read through a ref so the listeners below can be bound
  // ONCE for the life of the container instead of being torn down and rebound
  // on every render.
  //
  // Rebinding per render is what wedged the pull. The old cleanup ran on every
  // handler-identity change (i.e. every single frame of the drag, since
  // `pullDistance` state feeds `refreshing`/`pulling` deps) and it called
  // `cancelAnimationFrame(rafId.current)` WITHOUT resetting `rafId.current` to
  // null. Cancel a frame that was queued in the same frame a render landed in,
  // and `rafId.current` stays permanently non-null — so the
  // `if (rafId.current === null)` guard in handleTouchMove never passes again
  // and NO further frame is ever scheduled. Measured: the indicator froze at
  // its 24px floor for all 60 frames of a drag and the hook re-rendered twice
  // total. That is the "laggy / not smooth" pull the owner reported: it wasn't
  // slow, it had stopped tracking the finger altogether.
  const handlers = useRef({ handleTouchStart, handleTouchMove, handleTouchEnd });
  handlers.current = { handleTouchStart, handleTouchMove, handleTouchEnd };

  // The node the listeners are currently attached to, plus their detach fn.
  const bound = useRef<{ el: HTMLDivElement; off: () => void } | null>(null);

  // No dep array on purpose: several callers render the scroll container
  // conditionally (Profile hides it while loading), so `containerRef.current`
  // can be null on the first commit and only appear on a later one. This runs
  // after every render but no-ops unless the node actually changed, so it is
  // an identity check — not a rebind — on the frames that matter.
  useEffect(() => {
    const el = containerRef.current;
    if (bound.current?.el === el) return;
    bound.current?.off();
    bound.current = null;
    if (!el) return;
    const onStart = (e: TouchEvent) => handlers.current.handleTouchStart(e);
    const onMove = (e: TouchEvent) => handlers.current.handleTouchMove(e);
    const onEnd = () => handlers.current.handleTouchEnd();
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: true });
    el.addEventListener("touchend", onEnd, { passive: true });
    // A cancelled touch (incoming call, system gesture) releases the same way.
    el.addEventListener("touchcancel", onEnd, { passive: true });
    bound.current = {
      el,
      off: () => {
        el.removeEventListener("touchstart", onStart);
        el.removeEventListener("touchmove", onMove);
        el.removeEventListener("touchend", onEnd);
        el.removeEventListener("touchcancel", onEnd);
      },
    };
  });

  // Unmount only. Detaching (and cancelling the queued frame) belongs here and
  // NOT in the per-render effect above — that is what used to fire mid-drag.
  useEffect(
    () => () => {
      bound.current?.off();
      bound.current = null;
      if (rafId.current !== null) {
        cancelAnimationFrame(rafId.current);
        rafId.current = null;
      }
      if (settleTimer.current !== null) {
        clearTimeout(settleTimer.current);
        settleTimer.current = null;
      }
    },
    []
  );

  return {
    containerRef,
    /** The resting offset while refreshing, else 0. The live drag distance is
     *  never React state (see handleTouchMove); the wrapper does not read this. */
    pullDistance: refreshing ? PTR_REST_PX : 0,
    refreshing,
    /** True while the indicator is out: from the first downward move until the
     *  release ease has landed back at 0. */
    isPulling: shown,
    /** True once the user has pulled past the trigger threshold — UI can
     *  flip its "Pull to refresh" copy to "Release to refresh." */
    canTrigger,
  };
};
