import { useEffect, useRef, useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { CardDisclosureHeader } from "@/components/ui/CardDisclosureHeader";

/**
 * Owner 2026-11-20 (ease batch, item 1): on Post a job, photos, details and extras are optional and folded away, so
 * each step shows only what it asks. One card with the shared disclosure row (CardDisclosureHeader); it opens by
 * itself when something in it is already filled (a draft, a template, a repost), so nothing typed is ever hidden.
 * The fold stays mounted while closed (hidden), so its fields keep their state and the submit pass can still find them.
 */
export function OptionalExtras({ icon, title, summary, filled, children, testId }: {
  icon: LucideIcon;
  title: ReactNode;
  summary: ReactNode;
  /** Something inside is already set: start open. */
  filled: boolean;
  children: ReactNode;
  testId?: string;
}) {
  const [open, setOpen] = useState(filled);
  // JOB-046: a repost or a draft fills the form AFTER mount (every step is mounted at once), so the first value of
  // `filled` was false and a reposted "Licensed only" stayed folded away. Opening when it turns true shows it.
  useEffect(() => {
    if (filled) setOpen(true);
  }, [filled]);
  // JOB-062: scrollToField asks a closed fold to open when the field it names is inside.
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onOpen = () => setOpen(true);
    el.addEventListener("lh:open-fold", onOpen);
    return () => el.removeEventListener("lh:open-fold", onOpen);
  }, []);
  return (
    // Polish audit 11-27 #10: a flat group under a hairline, not a card inside the step. Guard: src/test/postJobNoCardsInCards1127.test.ts.
    <section ref={ref} className="border-t border-border [&>button]:px-0" data-flat-group="" data-testid={testId} data-open={open ? "" : undefined}>
      <CardDisclosureHeader icon={icon} title={title} summary={summary} open={open} onToggle={() => setOpen((o) => !o)} />
      <div hidden={!open} className="space-y-section pb-4">
        {children}
      </div>
    </section>
  );
}
