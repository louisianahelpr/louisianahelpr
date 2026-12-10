import { useState, type ReactNode, type Ref } from "react";
import { motion, useMotionValue, useTransform, animate, useReducedMotion, type PanInfo } from "framer-motion";
import { Pin, PinOff, Archive, Trash2 } from "lucide-react";
import { hapticHeavy, hapticLight } from "@/lib/haptics";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enMessages";
import { Button } from "@/components/ui/button";

// Pull distance at which an action fires. Past the threshold the row
// snaps back; the action is committed without the row sticking open.
const SWIPE_THRESHOLD = 90;
/** How far a left swipe parks the row open over its Archive / Delete actions (two 84px buttons). */
const SWIPE_REVEAL_PX = 168;

/**
 * The swipe gesture of a SwipeableConversationRow: the archive and pin trails
 * and the draggable surface. This file is the inbox row's ONLY framer-motion
 * import, loaded behind `import("./ConversationSwipeLayer")` once the page has
 * settled or on the first touch of a row, so /messages draws its first frame
 * without the framer chunk (Q1299; the same split as SwipeMotionLayer, Q1172).
 * SwipeableConversationRow.tsx explains how the row's content survives the swap.
 *
 * LEFT SWIPE REVEALS TWO ACTIONS (owner-approved polish 2026-11-20): with
 * `onDeleteForMe` given, a left swipe past the threshold parks the row open
 * over Archive and Delete for me, the iOS Mail shape; a tap on either runs it
 * (each opens the page's confirm), a tap on the row or a swipe back closes it.
 * Without `onDeleteForMe` the old one-gesture archive stays. Right swipe still
 * toggles pin.
 */
export default function ConversationSwipeLayer({
  surfaceRef,
  isPinned,
  onArchive,
  onDeleteForMe,
  onTogglePin,
  onDragStart,
  onDragEnd,
  onRevealChange,
}: {
  /** Attaches the row content to the draggable surface. */
  surfaceRef: Ref<HTMLDivElement>;
  isPinned: boolean;
  onArchive: () => void;
  onDeleteForMe?: () => void;
  onTogglePin?: () => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  /** True while the row is parked open over its actions (taps on the row content are blocked then). */
  onRevealChange?: (open: boolean) => void;
}): ReactNode {
  const reducedMotion = useReducedMotion();
  const x = useMotionValue(0);
  const [revealed, setRevealed] = useState(false);
  // Archive trail (left swipe → negative x): sienna gradient
  const archiveOpacity = useTransform(x, [-160, -40, 0], [1, 0.55, 0]);
  const archiveScale = useTransform(x, [-160, -80, 0], [1.15, 0.85, 0.5]);
  // Pin trail (right swipe → positive x). Was a gold-warm gradient; gold is
  // reserved for prestige (P1), so the trail now uses the bark accent below.
  const pinOpacity = useTransform(x, [0, 40, 160], [0, 0.55, 1]);
  const pinScale = useTransform(x, [0, 80, 160], [0.5, 0.85, 1.15]);

  const snapTo = (to: number) => {
    if (reducedMotion) x.set(to);
    else animate(x, to, { type: "spring", stiffness: 500, damping: 35 });
  };
  const setOpen = (open: boolean) => {
    setRevealed(open);
    onRevealChange?.(open);
    snapTo(open ? -SWIPE_REVEAL_PX : 0);
  };

  const handleDragEnd = (_: unknown, info: PanInfo) => {
    const offset = info.offset.x;
    if (revealed) {
      // Parked open: a swipe back (or a small nudge right) closes; anything else stays open.
      setOpen(offset < SWIPE_THRESHOLD / 3 && offset <= 0);
      onDragEnd();
      return;
    }
    if (offset < -SWIPE_THRESHOLD && onDeleteForMe) {
      hapticLight();
      setOpen(true);
      onDragEnd();
      return;
    }
    if (offset < -SWIPE_THRESHOLD) {
      hapticHeavy();
      onArchive();
    } else if (offset > SWIPE_THRESHOLD && onTogglePin) {
      hapticHeavy();
      onTogglePin();
    }
    // Always snap back — the callbacks own any "row removed" / "row
    // moved to top" reflow. Snap before the next paint so the trail
    // doesn't linger after the row reaches its commit position.
    snapTo(0);
    onDragEnd();
  };

  const run = (action: () => void) => {
    hapticHeavy();
    setOpen(false);
    action();
  };

  return (
    <>
      {onDeleteForMe ? (
        /* The two actions a left swipe parks the row over. Real buttons, reachable only while the row is open. */
        <motion.div
          data-swipe-actions=""
          className="absolute inset-y-0 right-0 flex items-stretch gap-1 p-1"
          style={{ opacity: archiveOpacity, width: SWIPE_REVEAL_PX }}
          aria-hidden={!revealed}
        >
          <Button
            type="button"
            variant="ghost"
            tabIndex={revealed ? 0 : -1}
            onClick={() => run(onArchive)}
            className="h-full flex-1 flex-col gap-1 px-1 text-ds-11 font-sans text-foreground"
            style={{ background: "hsl(var(--olivewood) / 0.14)" }}
          >
            <Archive className="w-5 h-5" aria-hidden />
            {t("msg.archive")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            tabIndex={revealed ? 0 : -1}
            onClick={() => run(onDeleteForMe)}
            className="h-full flex-1 flex-col gap-1 px-1 text-ds-11 font-sans text-destructive-foreground bg-destructive"
          >
            <Trash2 className="w-5 h-5" aria-hidden />
            {t("msg.deleteForMe")}
          </Button>
        </motion.div>
      ) : (
      /* Archive trail (revealed by a left swipe). */
      <motion.div
        className="absolute inset-y-0 right-0 flex items-center justify-end pr-5 rounded-2xl"
        style={{ opacity: archiveOpacity }}
        aria-hidden="true"
      >
        <motion.div
          className="flex flex-col items-center gap-1 px-3 py-2 rounded-ds-md"
          style={{
            scale: archiveScale,
            /* Neutral, not rust (rust is money only): archiving is
               reversible. Ink is --foreground, legible on both canvases. */
            background: "hsl(var(--olivewood) / 0.10)",
            border: "0.5px solid hsl(var(--olivewood) / 0.28)",
          }}
        >
          <Archive className="w-5 h-5" style={{ color: "hsl(var(--foreground))" }} />
          <span
            className="text-ds-10 font-sans uppercase tracking-[0.18em]"
            style={{ color: "hsl(var(--foreground))" }}
          >
            {t("msg.archive")}
          </span>
        </motion.div>
      </motion.div>
      )}

      {/* Pin trail (revealed by a right swipe). */}
      {onTogglePin && (
      <motion.div
        className="absolute inset-y-0 left-0 flex items-center justify-start pl-5 rounded-2xl"
        style={{ opacity: pinOpacity }}
        aria-hidden="true"
      >
        <motion.div
          className="flex flex-col items-center gap-1 px-3 py-2 rounded-ds-md"
          style={{
            scale: pinScale,
            background: "hsl(var(--bark) / 0.14)",
            border: "0.5px solid hsl(var(--bark) / 0.36)",
          }}
        >
          {isPinned ? (
            <PinOff className="w-5 h-5" style={{ color: "hsl(var(--foreground))" }} />
          ) : (
            <Pin className="w-5 h-5" style={{ color: "hsl(var(--foreground))" }} />
          )}
          <span
            className="text-ds-10 font-sans uppercase tracking-[0.18em]"
            style={{ color: "hsl(var(--foreground))" }}
          >
            {isPinned ? t("msg.unpin") : t("msg.pin")}
          </span>
        </motion.div>
      </motion.div>
      )}

      <motion.div
        ref={surfaceRef}
        style={{ x }}
        drag="x"
        dragDirectionLock
        dragConstraints={{ left: -180, right: onTogglePin ? 180 : 0 }}
        dragElastic={0.18}
        onDragStart={() => {
          hapticLight();
          onDragStart();
        }}
        onDragEnd={handleDragEnd}
        // Parked open: a tap on the row closes it rather than opening the thread
        // (the row content's own taps are blocked by SwipeableConversationRow meanwhile).
        onClick={revealed ? () => setOpen(false) : undefined}
        className="relative z-10"
      />
    </>
  );
}
