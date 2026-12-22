import { useId, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import BackButton from "@/components/BackButton";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { useDesktopTitleSlot } from "./desktopTitleSlot";

/**
 * THE ONE PAGE HEADER ROW (owner, 2026-10-21): back arrow, page title, page
 * actions. On the DESKTOP WEBSITE it is drawn INSIDE the global top bar
 * (DesktopTopNav), title on the left level with the bell and photo, the page's
 * actions immediately left of the bell, so a page never adds a second row under
 * the bar. On a phone (and native) it is the page's own single row.
 *
 * Every signed-in page header goes through here: PageHeader (every sub-screen,
 * Profile tab and AppPage) and AppTopBar (the sections). Guard:
 * src/test/oneHeaderRow.test.ts.
 *
 * The slot is a DOM node DesktopTopNav registers; a page portals into it. With
 * no slot (phone, native, a route without the desktop bar) the row renders in
 * place, so nothing is ever lost.
 */
export { registerDesktopTitleSlot } from "./desktopTitleSlot";

/*
 * Only the FIRST mounted title bar goes up into the desktop bar. A screen opened
 * on top of a page (Applicants over Jobs) draws its own back + title row at the
 * top of its own content, under the bar (owner, 2026-10-28: "applicants and back
 * arrow go under jobs"; two titles side by side squeezed the page's "+" and gear
 * into the middle, and the overlay covered the bar so its back arrow could not be
 * clicked).
 */
let mounted: string[] = [];
const stackListeners = new Set<() => void>();
function useIsFirstTitleBar(id: string): boolean {
  useLayoutEffect(() => {
    mounted = [...mounted, id];
    stackListeners.forEach((l) => l());
    return () => {
      mounted = mounted.filter((m) => m !== id);
      stackListeners.forEach((l) => l());
    };
  }, [id]);
  return useSyncExternalStore(
    (l) => {
      stackListeners.add(l);
      return () => stackListeners.delete(l);
    },
    () => mounted.length === 0 || mounted[0] === id,
    () => true,
  );
}

/*
 * Jobs audit 11-21 (L24): with a screen open on top (Applicants over Jobs), the page underneath still painted its
 * title as an h1 in the desktop bar, so the screen read two h1s ("Jobs", "Applicants"). The page's title keeps its
 * place and look in the bar (owner 10-28: "applicants and back arrow go under jobs") as a plain line, and the screen
 * on top holds the one h1. Guard: src/components/header/pageTitleBarNested.test.tsx.
 */
function useIsCovered(id: string): boolean {
  return useSyncExternalStore(
    (l) => {
      stackListeners.add(l);
      return () => stackListeners.delete(l);
    },
    () => mounted.length > 1 && mounted[0] === id,
    () => false,
  );
}

export interface PageTitleBarProps {
  /** The page title, the one `h1`. */
  title: ReactNode;
  /** A back arrow before the title (sub-screens). */
  back?: { onBack?: () => void; backTo?: string; label?: string };
  /** Page actions ("+", gear, menus): on desktop right before the bell and photo. */
  actions?: ReactNode;
  /** The page's own row on a phone / native / a route without the desktop bar, unchanged. */
  phone: ReactNode;
  /**
   * Desktop: the shell's gap between the bar and the page's first content.
   * False where the page sits in PageScaffold's title card, which pads itself.
   */
  desktopGap?: boolean;
  /** A MOMENT title (Home's greeting; same face as every title since 2026-10-25). */
  moment?: boolean;
  /**
   * Desktop: the h1 stays for screen readers but is not painted, because the page paints its own title in its body
   * (the Declutter item page, owner mockup 11-01: the title with Save and Share in the right column). Back and the
   * actions stay in the bar.
   */
  titleHidden?: boolean;
  /**
   * "p" paints the same title as a plain line, not the page's h1, for a page whose own body holds its h1 (the gift
   * guides: the guide's name in its banner is the h1, live audit 11-18 r3 #7); a plain one-line title (no moment
   * face, never hidden). Default "h1".
   */
  titleTag?: "h1" | "p";
}

/** The desktop bar's row: back, title, then the actions pushed right. */
function DesktopRow({ title, back, actions, moment, titleHidden, inset = 0, titleTag = "h1" }: Pick<PageTitleBarProps, "title" | "back" | "actions" | "moment" | "titleHidden" | "titleTag"> & { inset?: number }) {
  return (
    <div className="flex items-center gap-3 min-w-0 w-full" data-page-title-row="" style={inset > 0 ? { paddingLeft: inset } : undefined}>
      {back && (
        <div className="shrink-0">
          <BackButton onClick={back.onBack} to={back.backTo} label={back.label} />
        </div>
      )}
      {titleTag === "p" ? (
        <p className={`${titleHidden ? "sr-only " : ""}${moment ? "font-moment " : ""}text-page-title leading-tight min-w-0 truncate text-foreground`}>{title}</p>
      ) : (
        <h1 className={`${moment ? "font-moment " : ""}text-page-title leading-tight min-w-0 truncate text-foreground${titleHidden ? " sr-only" : ""}`}>{title}</h1>
      )}
      {actions && <div className="ml-auto flex items-center gap-1.5 shrink-0 pr-1">{actions}</div>}
    </div>
  );
}

/*
 * FTU-1791 (audit 12-21): a narrow page (AppPage `narrow`: Sell an item, List a bunch, ...) centers its form in the
 * page, but its title stayed at the bar's far left (at 1440, title x 320 over a form at x 556). The title row starts
 * where the page's own column starts, so back and title sit in the form's column; every other page is untouched.
 * Measured, not guessed: the bar and the page have different containers, and the scrollbar and the rail move them.
 * Guard: src/components/header/pageTitleBarNarrow.test.tsx.
 */
function useNarrowColumnInset(marker: HTMLElement | null, target: HTMLElement | null): number {
  const [inset, setInset] = useState(0);
  useLayoutEffect(() => {
    const column = marker?.closest<HTMLElement>("[data-app-page-narrow]");
    if (!column || !target) {
      setInset(0);
      return;
    }
    const measure = () => setInset(Math.max(0, Math.round(column.getBoundingClientRect().left - target.getBoundingClientRect().left)));
    measure();
    window.addEventListener("resize", measure);
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    watch?.observe(target);
    // The column keeps its width while the page around it grows, so the page is watched too.
    if (column.parentElement) watch?.observe(column.parentElement);
    return () => {
      window.removeEventListener("resize", measure);
      watch?.disconnect();
    };
  }, [marker, target]);
  return inset;
}

/** True while page headers are drawn in the desktop bar (a page drops its own top inset). */
export function useHeaderInDesktopBar(): boolean {
  const isWebDesktop = useIsWebDesktop();
  const target = useDesktopTitleSlot();
  return isWebDesktop && !!target;
}

export function PageTitleBar({ title, back, actions, phone, desktopGap = true, moment = false, titleHidden = false, titleTag = "h1" }: PageTitleBarProps) {
  const isWebDesktop = useIsWebDesktop();
  const target = useDesktopTitleSlot();
  const id = useId();
  const first = useIsFirstTitleBar(id);
  const covered = useIsCovered(id);
  // Mounted only while the title is up in the bar: it says which column the page is drawn in.
  const [marker, setMarker] = useState<HTMLElement | null>(null);
  const inset = useNarrowColumnInset(marker, target);
  if (isWebDesktop && target && !first) {
    // A screen on top of a page: its own row, under the bar, inside the screen.
    return (
      <div className="pt-5 pb-5" data-page-title-nested="">
        <DesktopRow title={title} back={back} actions={actions} moment={moment} titleHidden={titleHidden} titleTag={titleTag} />
      </div>
    );
  }
  if (isWebDesktop && target) {
    return (
      <>
        {createPortal(<DesktopRow title={title} back={back} actions={actions} moment={moment} titleHidden={titleHidden} inset={inset} titleTag={covered ? "p" : titleTag} />, target)}
        {/* The ONE gap between the bar and a page's first content, every page: 8px under the 70px bar, so a
            section's tabs row is level with the rail's Create (src/lib/desktopBar.ts). */}
        {desktopGap && <div aria-hidden className="h-2 shrink-0" data-page-title-gap="" />}
        <span ref={setMarker} hidden />
      </>
    );
  }
  return <>{phone}</>;
}
