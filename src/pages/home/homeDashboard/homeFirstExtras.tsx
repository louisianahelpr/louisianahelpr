/**
 * Home's first-screen extras (owner polish 11-20), in their own chunk so they never weigh on /home's critical path
 * (Q178 budget): the "Needs you" short list (2-3 to-dos, each with its own action) and the empty "Coming up" buttons
 * (ComingUpCta). HomeDashboard starts this chunk as it mounts (createLazyModule) and, until it lands, draws the single
 * to-do card it already has and a 44px placeholder in Coming up, so nothing moves when it arrives.
 * Guards: src/test/homeBoard7.test.ts, src/test/homeComingUpCta1120.test.tsx.
 */
import { lazy, Suspense, type ComponentType } from "react";
import { isBirthdayToday } from "@/lib/birthdayToday";
import { Button } from "@/components/ui/button";
import type { TodoItem } from "./needsYouTodos";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enHome";

export { ComingUpCta } from "./ComingUpCta";

// Home's Customize sheet (B61: loads the first time it opens). Its lazy import rides here, not in HomeDashboard, so the
// import's file list stays off /home's critical path (Q178 budget, FTU train 2026-12-16).
const CustomizeSheet = lazy(() => import("@/components/sections/CustomizeSheet").then((m) => ({ default: m.CustomizeSheet })));
export function HomeCustomizeSheet(props: { open: boolean; onOpenChange: (open: boolean) => void; userId: string | undefined }) {
  return <Suspense fallback={null}><CustomizeSheet {...props} /></Suspense>;
}

// FTU-0130 (audit 12-16): the birthday greeting lives on Home (was the Jobs tab only); its chunk loads on the birthday
// only. It rides here, not in HomeDashboard, so the lazy import stays off /home's critical path (Q178 budget).
const BirthdayPopup = lazy(() => import("@/components/BirthdayPopup"));

/** Named by the profile's own name, never the email's local part (an Apple relay address read as a name). */
export function BirthdayGreeting({ dateOfBirth, fullName, deferred }: { dateOfBirth?: string | null; fullName?: string | null; deferred: boolean }) {
  if (!isBirthdayToday(dateOfBirth)) return null;
  return (
    <Suspense fallback={null}>
      <BirthdayPopup dateOfBirth={dateOfBirth} firstName={(fullName ?? "").trim().split(" ")[0] ?? ""} deferred={deferred} />
    </Suspense>
  );
}

export function NeedsYouList({ todos, rest, open, onToggle, sectionOf, onGo }: {
  todos: readonly TodoItem[];
  total: number;
  rest: number;
  open: boolean;
  onToggle: () => void;
  sectionOf: (key: string) => { Icon: ComponentType<{ className?: string }>; label: string };
  onGo: (todo: TodoItem) => void;
}) {
  const { t } = useLanguage();
  return (
    <>
      <ul data-next-up-list="" aria-label={t("home.yourTodos")} className="flex flex-col divide-y divide-border/70">
        {todos.map((td, i) => {
          const { Icon, label } = sectionOf(td.section);
          return (
            // V-076 / V-077 (fix queue Q3-05): on a phone the action sits under the words, so the button never squeezes the
            // item or job name; from sm the row is one line again.
            <li key={td.id} data-next-up-row={i} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 first:pt-1 last:pb-0 sm:flex-nowrap">
              <span aria-hidden title={label} className="w-6 h-6 shrink-0 flex items-center justify-center">
                <Icon className="w-5 h-5 text-primary" />
              </span>
              <div className="min-w-0 flex-1 basis-[calc(100%-2.25rem)] sm:basis-0">
                <p data-testid={i === 0 ? "next-up-title" : undefined} className="text-ds-15 font-semibold leading-snug text-foreground line-clamp-2 [overflow-wrap:anywhere]">{td.title}</p>
                <p className="text-ds-13 text-muted-foreground line-clamp-2 [overflow-wrap:anywhere]" data-next-up-meta="">
                  {td.money && <span className="font-bold" style={{ color: "hsl(var(--accent-ink))" }}>{t(td.moneyLabel === "yourPrice" ? "home.yourPrice" : "home.orderTotal", { amount: td.money })}</span>}
                  {td.money && " · "}
                  {td.meta}
                </p>
              </div>
              {/* Home keeps ONE primary action: the most urgent row's; the others are outline. */}
              <Button type="button" size="sm" variant={i === 0 ? "primary" : "outline"} data-testid={i === 0 ? "next-up-action" : undefined} data-next-up-row-action={i} onClick={() => onGo(td)} className="ml-9 px-4 text-ds-14 font-semibold tracking-normal shadow-none shrink-0 sm:ml-0">
                {td.action}
              </Button>
            </li>
          );
        })}
      </ul>
      {rest > 0 && (
        // The shared link Button (owner 11-06 pop-up: switch; 2px narrower, desktop hover underline).
        <Button
          type="button"
          variant="link"
          size="sm"
          data-testid="next-up-see-all"
          aria-expanded={open}
          aria-controls={open ? "home-todo-list" : undefined}
          onClick={onToggle}
          className="self-start px-1 -ml-1 text-ds-13 font-bold text-primary whitespace-nowrap"
        >
          {/* FTU-0080 (fix queue 12-03): it opens the rest, so it says how many more ("See 2 more"), not all 5. */}
          {open ? t("home.hide") : t("home.seeMore", { n: rest })}
        </Button>
      )}
    </>
  );
}
