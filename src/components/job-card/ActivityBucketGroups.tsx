import { ListRow } from "@/components/ui/ListRow";
import { wordInLang } from "@/lib/i18n/inLang";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { ChevronRight } from "lucide-react";
import type { ActivityBucket } from "@/lib/activityBuckets";
import { PagedActivityList } from "@/components/job-card/PagedActivityList";

// The words live in the leaf module so the browser specs read the same list (e2e/prod-audit/activity-tabs-visible).
import { POSTED_GROUP_LABEL, WORKING_GROUP_LABEL } from "@/lib/activityBuckets";
export { POSTED_GROUP_LABEL, WORKING_GROUP_LABEL };
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enJobPoster";

/** Posted's bucket words in the viewer's language (POSTED_GROUP_LABEL's English; esJobPoster.ts's Spanish). */
/** Audit 11-30 High #4: Working's group headings in the reader's language (English as written). */
const WORKING_GROUP_KEY: Record<ActivityBucket, string> = { needs_you: "jh.w.needs_you", waiting: "jh.w.g.waiting", scheduled: "jh.w.g.scheduled", done: "jh.w.completed", cancelled: "jh.w.g.cancelled" };
export function workingGroupWords(): Record<ActivityBucket, string> {
  return Object.fromEntries((Object.keys(WORKING_GROUP_LABEL) as ActivityBucket[]).map((k) => [k, wordInLang(WORKING_GROUP_KEY[k], WORKING_GROUP_LABEL[k])])) as Record<ActivityBucket, string>;
}
export function postedGroupWords(t: (k: "jp.g.needs_you" | "jp.g.waiting" | "jp.g.scheduled" | "jp.g.done" | "jp.g.cancelled") => string): Record<ActivityBucket, string> {
  return { needs_you: t("jp.g.needs_you"), waiting: t("jp.g.waiting"), scheduled: t("jp.g.scheduled"), done: t("jp.g.done"), cancelled: t("jp.g.cancelled") };
}


const OPEN_GROUPS: ActivityBucket[] = ["needs_you", "waiting", "scheduled"];
const PREVIEW = 3;

/**
 * Jobs & Posts > Posted / Working with no status box chosen: the SAME cards
 * the lists always drew, grouped under a header per bucket (count + "See all"
 * when a group holds more than three). Done and Cancelled are terminal, so
 * they start as one summary row each and open on tap.
 */
export function ActivityBucketGroups<T>({
  items,
  getKey,
  bucketOf,
  renderItem,
  labels,
  revealKey = null,
}: {
  items: T[];
  getKey: (item: T) => string;
  bucketOf: (item: T) => ActivityBucket;
  renderItem: (item: T) => ReactNode;
  /** F433 (audit 11-10): the card a notification or link opened. Its group opens (past "See all" or a closed
   *  Done/Cancelled row) once, so the card is drawn and can scroll into view and pulse. */
  revealKey?: string | null;
  labels: Record<ActivityBucket, string>;
}) {
  const { t } = useLanguage();
  const groups = useMemo(() => {
    const acc: Record<ActivityBucket, T[]> = { needs_you: [], waiting: [], scheduled: [], done: [], cancelled: [] };
    for (const it of items) acc[bucketOf(it)].push(it);
    return acc;
  }, [items, bucketOf]);
  const [expanded, setExpanded] = useState<Partial<Record<ActivityBucket, boolean>>>({});
  const toggle = (b: ActivityBucket) => setExpanded((p) => ({ ...p, [b]: !p[b] }));
  const revealedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!revealKey || revealedFor.current === revealKey) return;
    const target = items.find((it) => getKey(it) === revealKey);
    if (!target) return; // not loaded yet (or not on this list): try again when the items change
    revealedFor.current = revealKey;
    const b = bucketOf(target);
    const hidden = OPEN_GROUPS.includes(b) ? groups[b].findIndex((it) => getKey(it) === revealKey) >= PREVIEW : true;
    if (hidden) setExpanded((p) => ({ ...p, [b]: true }));
  }, [revealKey, items, groups, getKey, bucketOf]);

  return (
    <div className="flex flex-col gap-4" data-testid="activity-bucket-groups">
      {OPEN_GROUPS.map((b) => {
        const list = groups[b];
        if (list.length === 0) return null;
        const all = !!expanded[b];
        const shown = all ? list : list.slice(0, PREVIEW);
        return (
          <section key={b} aria-label={labels[b]} data-group={b} className="flex flex-col gap-2">
            <div className="flex min-h-7 items-center justify-between px-1">
              <h2 className="text-ds-12 font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                {labels[b]}
                <span className="ml-1.5 text-foreground/70">{list.length}</span>
              </h2>
              {list.length > PREVIEW && (
                /* The shared text-sized InlineTextButton (Q2709) in a `min-h-7` row: a plain button is at least 44px
                   tall (index.css), which made the heading row 44px instead of its 19px line whenever a group held
                   more than three cards, and the first card sat 25px lower than the loading placeholder's (Q833, mocked
                   harness /posts 201 -> 227). Text-sized, the row is 28px with or without it; its 44px touch overlay
                   reaches 8px past the row: the list's `gap-2` below, half the sections' `gap-4` above, over no card. */
                <InlineTextButton onClick={() => toggle(b)} className="text-ds-13 font-semibold text-primary">
                  {all ? t("jp.showLess") : t("jp.seeAll", { n: list.length })}
                </InlineTextButton>
              )}
            </div>
            {/* JOB-214: an opened group pages 50 at a time (Q372), never the whole bucket at once. */}
            <PagedActivityList items={shown} getKey={getKey} renderItem={renderItem} revealKey={revealKey} />
          </section>
        );
      })}
      {(["done", "cancelled"] as const).map((b) => {
        const list = groups[b];
        if (list.length === 0) return null;
        const open = !!expanded[b];
        return (
          <section key={b} aria-label={labels[b]} data-group={b} className="flex flex-col gap-2">
            <ListRow variant="flush"
              aria-expanded={open}
              onClick={() => toggle(b)}
              className="min-h-11 btn-press liquid-glass w-full flex items-center gap-3 px-3.5 py-2.5 text-left"
            >
              <span className="flex-1 min-w-0 text-ds-15 font-semibold">{labels[b]}</span>
              <span className="text-ds-13 text-muted-foreground">{list.length}</span>
              <ChevronRight className={`w-4 h-4 text-muted-foreground transition-transform ${open ? "rotate-90" : ""}`} aria-hidden />
            </ListRow>
            {open && (
              <PagedActivityList items={list} getKey={getKey} renderItem={renderItem} revealKey={revealKey} />
            )}
          </section>
        );
      })}
    </div>
  );
}
