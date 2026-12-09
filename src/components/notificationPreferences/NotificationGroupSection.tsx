import { useId, useState, type ReactNode, type Ref } from "react";
import { NotificationGroupHeader } from "./NotificationGroupHeader";

/** Below this width the groups start folded (V-358: about seven phone screens of open switches). */
const PHONE_QUERY = "(max-width: 767px)";

/**
 * Whether a group starts open: always on a wider screen, and on a phone only when a link opens the page at one spot
 * (?show=declutter, ?show=job-alerts and the rest, useShowFollowScroll), so that spot is never folded away.
 */
function groupsStartOpen(): boolean {
  if (typeof window === "undefined") return true;
  if (new URLSearchParams(window.location.search).has("show")) return true;
  return !(typeof window.matchMedia === "function" && window.matchMedia(PHONE_QUERY).matches);
}

/**
 * V-358 review (fix queue Q3-16): one group of switches on Notification settings (Messages, Jobs, Money, Account,
 * News, Job reminders, Declutter, Shops) under a header that folds it and says how many of its switches are off.
 * Folded rows stay in the page, hidden, so nothing a member set is dropped and the switches keep their state.
 * `headerRef`, `testId` and `highlighted` belong to the header block, the target of a ?show= link.
 */
export function NotificationGroupSection({ group, label, off, description, headerRef, testId, highlighted = false, children }: {
  group: string;
  label?: string;
  off: number;
  description?: ReactNode;
  headerRef?: Ref<HTMLDivElement>;
  testId?: string;
  highlighted?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(groupsStartOpen);
  const bodyId = useId();
  return (
    <>
      <div
        ref={headerRef}
        className="px-3 min-[360px]:px-4 pb-1 shrink-0 transition-colors duration-500"
        style={{ borderBottom: "0.5px solid hsl(var(--olivewood) / 0.08)", ...(highlighted ? { background: "hsl(var(--bark) / 0.08)" } : {}) }}
        data-testid={testId}
        data-highlighted={highlighted ? "" : undefined}
      >
        <NotificationGroupHeader group={group} label={label} off={off} open={open} onToggle={() => setOpen((o) => !o)} controls={bodyId} />
        {description && (
          <p className="font-sans -mt-1.5 text-ds-11" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
            {description}
          </p>
        )}
      </div>
      <div id={bodyId} hidden={!open}>
        {children}
      </div>
    </>
  );
}
