import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { useSectionTabs } from "@/components/mobileNav/useSectionTabs";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { useStartPicks, type StartPick } from "./startPicks";
import { t, useLanguage } from "@/lib/i18n/language";
// FTU-0115 / FTU-1575 (12-03): the tour's words in English and Spanish (registers home.tour.* with t()).
import "@/lib/i18n/enNewMember";

/**
 * THE SHORT TOUR (owner 2026-10-20): four or five coach marks on the REAL chrome (the dock and the top row's
 * Messages on a phone, the sidebar on desktop; owner 11-14), worded for the member's old start picks
 * (./startPicks): one line, dots, Skip and Next, "Done" on the last. Olive actions, sentence case, no rust.
 *
 * It opens ONLY from Help's "Take the tour again" (/home?tour=1, ./TourReplayHost), never by itself (owner
 * 2026-11-24 removed the first-run picker that used to lead into it, C11).
 * Guard: src/test/newMemberHome1114.test.tsx, src/test/whatBringsYouHereRemoved.test.tsx.
 */

type Pick = StartPick;

/** Where each coach mark points: the phone first, then the desktop sidebar (owner 11-14: the phone dock is Home, Jobs,
 *  Declutter, Shops, Homes and Messages is the top row's chat button). Dock tabs and rail rows are found by their path
 *  (`data-dock-tab` / `data-sidebar-item`), never by their words, so a mark finds its tab in Spanish and with a count
 *  badge. Create is Home's floating "+ Create" pill on a phone and the rail's Create button on desktop.
 *  Guard: src/test/newMemberHome1114.test.tsx. */
export const TARGETS = {
  home: ['[data-dock-tab="/home"]', '[data-sidebar-item="/home"]'],
  jobs: ['[data-dock-tab="/jobs"]', '[data-sidebar-item="/jobs"]'],
  declutter: ['[data-dock-tab="/declutter"]', '[data-sidebar-item="/declutter"]'],
  shops: ['[data-dock-tab="/shops"]', '[data-sidebar-item="/shops"]'], // SHO-010
  create: ['[data-testid="section-create-fab"]', '[data-testid="sidebar-create"]'],
  messages: ['[data-testid="top-bar-inbox"]', '[data-sidebar-item="/messages"]'], // the Inbox icon (owner 11-15)
} as const;
type Target = keyof typeof TARGETS;

export function tourSteps(picks: Pick[], declutterOpen: boolean, desktop = false, shopsOpen = false): { target: Target; text: string }[] {
  const sells = declutterOpen;
  const earn = picks.includes("earn");
  const hire = picks.includes("hire");
  const jobs =
    earn && hire ? t("home.tour.jobsBoth")
    : earn ? t("home.tour.jobsEarn")
    : hire ? t("home.tour.jobsHire")
    : t("home.tour.jobsBoth");
  const sell = picks.includes("sell");
  const deal = picks.includes("deal");
  const declutter =
    sell && deal ? t("home.tour.declBoth")
    : sell ? t("home.tour.declSell")
    : deal ? t("home.tour.declDeal")
    : t("home.tour.declAny");
  // A3-I2: someone who came only to earn or to shop still has Create (every
  // account posts; never role-based), but "Post a job" read as if they had
  // picked hiring. With picks and none of them hire/sell, word it for themselves.
  const cameToPost = picks.length === 0 || hire || sell;
  const create = cameToPost
    ? (sells ? t(shopsOpen ? "home.tour.createPostSellShop" : "home.tour.createPostSell") : t("home.tour.createPost"))
    : (sells ? t(shopsOpen ? "home.tour.createHandSellShop" : "home.tour.createHandSell") : t("home.tour.createHand"));
  // The step for the section they came for comes first (owner 11-14: point new members at Jobs or Declutter by their picks).
  const declutterFirst = sells && (sell || deal) && !earn && !hire;
  const sections: { target: Target; text: string }[] = [{ target: "jobs", text: jobs }];
  if (sells) sections[declutterFirst ? "unshift" : "push"]({ target: "declutter", text: declutter });
  // SHO-010: Shops has a tab once it is listed for this member, so the tour points at it too.
  if (shopsOpen) sections.push({ target: "shops", text: t("home.tour.shops") });
  return [
    { target: "home", text: t("home.tour.home") },
    ...sections,
    { target: "create", text: create },
    { target: "messages", text: desktop ? t("home.tour.messagesDesktop") : t("home.tour.messagesPhone") },
  ];
}

/** Where the coach card goes for a target's box (exported for the guard). */
export function coachCardPosition(rect: Pick4 | null, vw: number, vh: number): React.CSSProperties {
  const w = Math.min(340, vw - 32);
  if (!rect) return { left: 16, right: 16, bottom: 120 };
  const centred = Math.max(16, Math.min(vw - w - 16, rect.left + rect.width / 2 - w / 2));
  if (rect.top > vh / 2) return { left: centred, width: w, bottom: vh - rect.top + 16 };
  if (rect.right + 16 + 320 <= vw - 16) return { left: rect.right + 16, top: Math.max(16, rect.top + rect.height / 2 - 60), width: 320 };
  return { left: centred, width: w, top: rect.top + rect.height + 16 };
}
type Pick4 = { top: number; left: number; right: number; width: number; height: number };

function findTarget(t: Target): HTMLElement | null {
  for (const sel of TARGETS[t]) {
    for (const el of document.querySelectorAll<HTMLElement>(sel)) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return el;
    }
  }
  return null;
}

/** The tour's screens. Loaded only when Help asks for it (./TourReplayHost). */
export default function ShortTour({ onDone, userId, paused = false }: { onDone: () => void; userId?: string; paused?: boolean }) {
  const picks = useStartPicks(userId);
  useLanguage(); // tourSteps reads t(): redraw when the language changes
  const desktop = useIsWebDesktop();
  const live = useSectionTabs();
  const declutterOpen = !!live.find((t) => t.path === "/declutter")?.on;
  const shopsOpen = live.some((t) => t.path === "/shops" && t.on && t.listed);
  return <CoachMarks steps={tourSteps(picks, declutterOpen, desktop, shopsOpen)} onDone={onDone} paused={paused} />;
}

function CoachMarks({ steps, onDone, paused }: { steps: { target: Target; text: string }[]; onDone: () => void; paused: boolean }) {
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const step = steps[i];
  const last = i === steps.length - 1;
  const nextRef = useRef<HTMLButtonElement>(null);
  const { t: tr } = useLanguage();

  useLayoutEffect(() => {
    const measure = () => setRect(findTarget(step.target)?.getBoundingClientRect() ?? null);
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [step.target]);
  useEffect(() => { nextRef.current?.focus(); }, [i]);

  // The card sits above a bottom-dock target, beside a sidebar target, and below a top-row target (the phone's
  // Messages button), always inside the screen with a 16px gutter.
  const pos = useMemo(() => coachCardPosition(rect, window.innerWidth, window.innerHeight), [rect]);

  if (paused) return null;

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={tr("home.tour.label")} data-tour="coach" className="fixed inset-0 z-[70]">
      {rect ? (
        <div
          aria-hidden
          data-coach-spotlight
          className="fixed rounded-full pointer-events-none transition-all duration-200"
          style={{ left: rect.left - 6, top: rect.top - 6, width: rect.width + 12, height: rect.height + 12, boxShadow: "0 0 0 9999px hsl(30 10% 10% / 0.55)" }}
        />
      ) : (
        <div aria-hidden className="fixed inset-0" style={{ background: "hsl(30 10% 10% / 0.55)" }} />
      )}
      {/* FTU-0127: a tap on the lit tab ends the tour and opens that tab, the coach-mark habit (the overlay used to
          swallow it). Pointer only: keyboard and screen reader users have Next and Skip. */}
      {rect && (
        <InlineTextButton
          aria-hidden
          tabIndex={-1}
          data-coach-hit=""
          className="fixed rounded-full bg-transparent"
          style={{ left: rect.left - 6, top: rect.top - 6, width: rect.width + 12, height: rect.height + 12 }}
          onClick={() => {
            const el = findTarget(step.target);
            onDone();
            el?.click();
          }}
        />
      )}
      <div className="fixed rounded-[20px] bg-card p-4 shadow-[0_4px_18px_rgba(32,30,26,0.06)]" style={pos} data-coach-card={step.target}>
        <p className="text-ds-16 font-bold text-foreground" aria-live="polite">{step.text}</p>
        <div className="mt-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5" aria-label={tr("home.tour.step", { n: i + 1, total: steps.length })} role="img">
            {steps.map((s, n) => (
              <span key={s.target} className="h-1.5 rounded-full transition-all" style={{ width: n === i ? 18 : 6, background: n === i ? "hsl(var(--bark))" : "hsl(var(--muted-foreground) / 0.35)" }} />
            ))}
          </div>
          <div className="flex items-center gap-1">
            {!last && (
              <Button type="button" variant="ghost" size="sm" onClick={onDone} className="px-3 font-semibold text-muted-foreground">{tr("home.tour.skip")}</Button>
            )}
            <Button
              ref={nextRef}
              type="button"
              variant="primary"
              size="sm"
              onClick={() => (last ? onDone() : setI(i + 1))}
              className="px-5"
            >
              {last ? tr("home.tour.done") : tr("home.tour.next")}
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
