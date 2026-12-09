import { useEffect, useRef, useState } from "react";
import { JOB_CATEGORY_GROUPS, type JobCategoryGroupId } from "@/lib/jobCategoryGroups";

/**
 * JOB-061 (deep audit 12-03): Post a job's first screen holds its column until every primary read is in (owner hold,
 * Q1654 P1), and the real grid it shows meanwhile ignored taps (inert). A first tap now counts: while the screen
 * waits, a tap on a group or a category is kept (the tile shows it pressed), and when the screen is ready it runs
 * through the same handlers a tap on the ready grid uses, which still stop at the open-job cap.
 */
type QueuedTap =
  | { kind: "group"; group: JobCategoryGroupId }
  | { kind: "category"; category: string; title?: string };

export type EntryTapHandlers = {
  setCategory: (v: string) => void;
  setTitle: (v: string) => void;
  setGroup: (g: JobCategoryGroupId | null) => void;
  onPicked: () => void;
};

export function useQueuedEntryTap(ready: boolean, live: EntryTapHandlers) {
  const [queued, setQueued] = useState<QueuedTap | null>(null);
  // The category a queued tap picked, until its onPicked (the grid calls setCategory, then onPicked, then setTitle).
  const picking = useRef<string | null>(null);
  const liveRef = useRef(live);
  liveRef.current = live;

  /** The handlers the waiting grid gets: they only remember the tap. */
  const waiting: EntryTapHandlers = {
    setCategory: (v) => {
      picking.current = v;
    },
    setTitle: (v) => setQueued((q) => (q && q.kind === "category" ? { ...q, title: v } : q)),
    setGroup: (g) => {
      if (g) setQueued({ kind: "group", group: g });
    },
    onPicked: () => {
      const category = picking.current;
      picking.current = null;
      if (category) setQueued({ kind: "category", category });
    },
  };

  useEffect(() => {
    if (!ready || !queued) return;
    const tap = queued;
    setQueued(null);
    const h = liveRef.current;
    if (tap.kind === "group") {
      h.setGroup(tap.group);
      return;
    }
    h.setCategory(tap.category);
    h.onPicked();
    if (tap.title) h.setTitle(tap.title);
  }, [ready, queued]);

  /** What the waiting grid shows as picked: the queued category, or the first category of the queued group. */
  const pressedCategory = queued?.kind === "category"
    ? queued.category
    : queued?.kind === "group"
      ? JOB_CATEGORY_GROUPS.find((g) => g.id === queued.group)?.items[0]?.value ?? null
      : null;
  return { waiting, queued, pressedCategory };
}
