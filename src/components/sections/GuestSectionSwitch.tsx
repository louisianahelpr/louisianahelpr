import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useSectionsOpen } from "@/components/landing/useSectionsOpen";
import { useLanguage } from "@/lib/i18n/language";
import { useGuestJobsCount } from "./guestJobsCount";
import { writeLastSection } from "./lastSection";

type GuestSection = "jobs" | "declutter";
const PATH: Record<GuestSection, string> = { jobs: "/browse", declutter: "/declutter" };
const ORDER: GuestSection[] = ["jobs", "declutter"];

const ROW = "group/tabs flex min-h-11 items-center justify-between border-b border-border/60 has-[[data-search-open]]:border-transparent";
const NAV = "flex min-w-0 items-end gap-5 min-[375px]:gap-7 group-has-[[data-search-open]]/tabs:hidden";
const TAB = "section-tab relative inline-flex h-11 min-h-11 shrink-0 items-center whitespace-nowrap font-sans text-ds-15 min-[375px]:text-ds-17 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--bark))]";
const tabTone = (sel: boolean) => (sel ? "font-semibold text-foreground section-tab-selected" : "font-medium text-muted-foreground");

/**
 * The signed-out tab row, the same on Jobs and Declutter: "Jobs (4)" and "Declutter" at the left, and at the right end
 * (`end`) the page's own search and filter icons.
 *
 * Owner 12-21 (quiet list, DECISIONS.md): the count is said here and nowhere else; search and filter came down from the
 * header. An opened search takes the whole row (the tabs step back while it is open), so the field never squeezes them.
 * The tabs are page links (aria-current), not pressed toggles, and a tapped tab is this device's choice
 * (writeLastSection), so the next open lands on it (guestHomePath).
 *
 * Declutter is offered only while it is open to everyone (the answer DeclutterGate reads). While that answer is out its
 * tab is held invisible, so nothing moves when it lands; closed, it is left out and Jobs and the icons stay.
 * Guards: src/test/quietJobRows1221.test.tsx, src/test/guestFirstScreenSwitch.test.tsx,
 * src/test/homeOpensOnDeclutter1212.test.tsx.
 */
export function GuestSectionSwitch({ at, end, className = "" }: { at: GuestSection; end?: ReactNode; className?: string }) {
  const { t } = useLanguage();
  // Guest Declutter is only drawn while Declutter is open to everyone (DeclutterGate), so it asks nothing.
  const { open, settled } = useSectionsOpen(at !== "declutter");
  const count = useGuestJobsCount();
  const pending = at !== "declutter" && !settled;
  const closed = at !== "declutter" && settled && !open?.has("declutter");
  const label = (v: GuestSection) => (v === "declutter" ? t("nav.declutter") : count ? `${t("nav.jobs")} (${count})` : t("nav.jobs"));
  return (
    <div data-guest-section-switch="" className={`${ROW} ${className}`}>
      <nav aria-label={t("nav.sections")} className={NAV}>
        {ORDER.map((v) => {
          const sel = v === at;
          if (v === "declutter" && closed) return null;
          if (v === "declutter" && pending) {
            return <span key={v} data-guest-section-pending={v} aria-hidden className={`${TAB} invisible ${tabTone(sel)}`}>{label(v)}</span>;
          }
          // The selected tab does nothing when tapped: a push to the bare path would drop the page's query (?q=).
          return (
            <Link
              key={v}
              to={PATH[v]}
              onClick={sel ? (e) => e.preventDefault() : () => writeLastSection(undefined, v)}
              data-guest-section={v}
              aria-current={sel ? "page" : undefined}
              className={`${TAB} ${tabTone(sel)}`}
            >
              {label(v)}
            </Link>
          );
        })}
      </nav>
      {/* The last icon's picture lines up with the prices below it: SectionSearchBar's QUIET_ICONS. */}
      {end && <div data-guest-tabs-end="" className="flex shrink-0 justify-end has-[[data-search-open]]:min-w-0 has-[[data-search-open]]:flex-1 [&_form]:!shadow-[inset_0_0_0_1px_hsl(var(--border))] [&_form]:!ring-0 [&_form:focus-within]:!shadow-[inset_0_0_0_2px_hsl(var(--ring))]">{end}</div>}
    </div>
  );
}
