import { ListRow } from "@/components/ui/ListRow";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useQuery } from "@tanstack/react-query";
import { Sheet, SheetContent, SheetHero } from "@/components/ui/sheet";
import { SECTIONS, type SectionKey } from "@/components/sections/sectionsConfig";
import { useSectionPrefs } from "@/components/sections/useSectionPrefs";
import { useSectionIsListed, useSectionIsOn, useSectionIsPreview } from "@/components/sections/ExploreSwitcher";
import { sayComingSoon } from "@/components/mobileNav/useSectionTabs";
import { useAgeGate } from "@/hooks/useAgeGate";
import { useFeature } from "@/hooks/useFeature";
import { SELL_START_PATH, SELL_FREE_PATH, WANTED_POST_PATH } from "@/lib/declutter/sellChooser";
import { leaveIsGuarded } from "@/lib/leaveGuardRegistry";
import { hapticLight } from "@/lib/haptics";
import { SoonPill } from "@/components/sections/SoonPill";
import { PreviewPill } from "@/components/sections/PreviewPill";
import { loadModule, untilReload } from "@/lib/loadModule";
import { focusSheetItself } from "@/components/declutter/focusSheetItself";
import "@/lib/i18n/enCreateSheets";
import { t, useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";

/** A section's name in the viewer's language (nav.* words: Trabajos, Ventas...; design audit area 02 #2). */
export function sectionName(key: SectionKey): string {
  return t(`nav.${key}` as MsgKey);
}

interface CreateAction {
  label: string;
  path: string;
  /** Post a job keeps the under-18 gate its own entry point has. */
  gated?: boolean;
  /** SHO-021: the words depend on a read still out; a fixed-width bone holds the button's place instead. */
  pending?: boolean;
}

/**
 * The actions per section, only paths that EXIST today (measured 2026-10-20):
 * - Jobs: Post a job. "Get quotes" is a choice inside the post-job form with
 *   no entry route yet, so it is not offered here until one exists.
 * - Declutter: Sell an item (the "What do you want to sell?" chooser, owner 2026-10-30), then Give away free and Post
 *   a Wanted as outline buttons (owner UI audit 11-09, F135: "Add 'Give away free' and 'Post a Wanted' under
 *   Declutter"; it supersedes the 10-31 LEAD-CREATE-SHEET-TRIM one-button rule for Declutter's row). Moving out sale
 *   is one of the chooser's choices, so it still has no button of its own here.
 * - Shops: Open a shop, or, once the member has one, Add an item (the item editor)
 *   (both /shops/mine, whose items section adds them).
 * - Homes: List for rent (Owning's add property, the first step of a rent listing). "List for
 *   sale" needs a property id (/rentals/listings/new?sell=<id>), so not here yet.
 */
// Only the import goes through Vite's preload wrapper: a read made INSIDE `import(...).then(...)` runs inside it, so
// its failure is dispatched as vite:preloadError (a chunk-reload) and, prevented, resolves undefined (Sentry
// JAVASCRIPT-54, '["shops","mine"] data is undefined'). Guard: src/test/dynamicImportThenDoesNoWork.test.ts.
const shopsApi = () => loadModule(() => import("@/lib/shops/api"));

function useCreateRows(open: boolean) {
  const isOn = useSectionIsOn();
  const isPreview = useSectionIsPreview();
  const shopsOn = useFeature("shops");
  // FTU-0175: the Declutter page opens ?tab=wanted only while this switch is on; never offer a button into nothing.
  const wantedOn = useFeature("declutter_wanted");
  // The Shops data code loads with this query (only when Shops is on), not with the dock on every screen (/home cut).
  // Asked only while the sheet is OPEN (Q104, loading-states-refresh 42123572431: shops_my_shop_id x92, one per phone
  // page load, because the phone dock keeps this sheet mounted closed). The desktop rail mounts it only when open, so
  // both now read it at the same moment; the answer is then cached for the next open.
  const myShop = useQuery({ queryKey: ["shops", "mine"], queryFn: () => shopsApi().then((m) => (m ? m.fetchMyShopId() : untilReload())), enabled: shopsOn && open });
  const hasShop = !!myShop.data;
  const actions: Record<SectionKey, CreateAction[]> = {
    jobs: [{ label: t("cs.postJob"), path: "/post-job", gated: true }],
    declutter: [
      { label: t("cs.sellItem"), path: SELL_START_PATH },
      { label: t("cs.giveFree"), path: SELL_FREE_PATH },
      ...(wantedOn ? [{ label: t("cs.postWanted"), path: WANTED_POST_PATH }] : []),
    ],
    // SHO-021: with a shop, "Add an item" opens the item editor (/shops/mine#add-item), as every other add-item entry
    // does; while the read is out the row draws a bone, so the words never flip under the member's thumb.
    shops: [{
      label: hasShop ? t("cs.addProduct") : t("cs.openShop"),
      path: hasShop ? "/shops/mine#add-item" : "/shops/mine",
      pending: shopsOn && open && myShop.isPending,
    }],
    homes: [{ label: t("cs.listRent"), path: "/rentals?tab=own&add=1" }],
  };
  return { isOn, isPreview, actions };
}

/**
 * THE CENTER "+" SHEET (owner-approved mock-up 20, 2026-10-20; HELPR-DESIGN-SPEC
 * v2 §6): "What are we doing?" and ONE ROW PER SECTION in the member's
 * Customize order: the section's icon and name, its main action (olive) and a
 * second action (outline) when one really exists. A section closed to the
 * viewer shows its row greyed with "Coming soon" and no actions; it never
 * routes into a closed section. Owner 10-31 (LEAD-CREATE-SHEET-TRIM): each row keeps only its main button; no
 * "Moving out sale" (Sell an item's chooser has it), no "No shop yet" beside Shops, no "or describe it" under Jobs
 * (Post a job offers it). Guard: src/test/centerCreateNav.test.tsx.
 */
const WAYS: Record<number, MsgKey> = { 2: "cs.ways2", 3: "cs.ways3", 4: "cs.ways4" };
/** "One account, two ways to get things done." from the number of sections listed (M8, owner 11-16). */
export function waysLine(n: number): string {
  return t(WAYS[n] ?? "cs.ways1");
}

export function CreateSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const navigate = useNavigate();
  useLanguage();
  const gate = useAgeGate();
  const { visible: shownSections, prefs, setHidden } = useSectionPrefs();
  const { isOn, isPreview, actions } = useCreateRows(open);
  // In the iPhone app a section not open to everyone has no row (owner 10-31, src/lib/hideUnopenedInApp.ts).
  const isListed = useSectionIsListed();
  const visible = shownSections.filter(isListed);
  // A3-C13: a member who hid every OPEN section (allowed before the rule
  // counted open sections) saw only "Coming soon" rows here, with no reason.
  // Say why, and offer to show them again.
  const hiddenOpen = visible.some(isOn) ? [] : SECTIONS.filter((s) => isOn(s) && prefs.hidden.includes(s.key));
  const go = (path: string) => {
    hapticLight();
    onOpenChange(false);
    if (!leaveIsGuarded(path)) navigate(path); // SHO-046: a form with unsaved edits asks first
  };
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" floor data-testid="create-sheet" onOpenAutoFocus={focusSheetItself}>
        <SheetHero moment title={t("cs.title")} />
        {/* M8 (owner 11-16): the count is the sections this viewer is shown, so a member reads "two ways". */}
        <p className="text-ds-14 text-muted-foreground">{waysLine(visible.length)}</p>
        {hiddenOpen.length > 0 && (
          <div className="mt-4 liquid-glass px-4 py-3 flex flex-col items-start gap-2" data-testid="create-all-hidden">
            <p className="text-ds-14 text-foreground">
              {t("cs.hidAll", { names: hiddenOpen.map((s) => sectionName(s.key)).join(` ${t("cs.and")} `) })}
            </p>
            <div className="flex flex-wrap gap-2">
              {hiddenOpen.map((s) => (
                <Button
                  key={s.key}
                  type="button"
                  variant="primary"
                  size="sm"
                  data-create-unhide={s.key}
                  onClick={() => setHidden(s.key, false)}
                >
                  {t("cs.show", { name: sectionName(s.key) })}
                </Button>
              ))}
            </div>
          </div>
        )}
        <ul className="mt-4 liquid-glass overflow-hidden">
          {visible.map((s, i) => {
            // L13 (iOS design audit 11-16): two solid olive buttons competed (Post a job, Sell an item). ONE primary
            // in the sheet: the first live row's first action; every other action is the outline pill.
            const primaryRow = visible.find((v) => isOn(v) && !isPreview(v))?.key;
            const on = isOn(s);
            // F134 (owner UI audit 11-09): a section open only to testers wears "Coming soon", so its buttons must not
            // look live: they are drawn grey and disabled, and a tap says it is coming soon.
            const soon = on && isPreview(s);
            const Icon = s.icon;
            return (
              <li
                key={s.key}
                data-create-row={s.key}
                aria-disabled={on ? undefined : true}
                className={`px-4 py-3 flex flex-col gap-2.5 ${i === visible.length - 1 ? "" : "border-b border-border/70"}`}
              >
                <div className="flex items-center gap-2.5 min-h-6">
                  <Icon className="w-5 h-5 shrink-0" aria-hidden style={{ color: on ? "hsl(var(--bark))" : "hsl(var(--muted-foreground))" }} />
                  <span className={`flex-1 min-w-0 text-ds-16 font-bold truncate ${on ? "text-foreground" : "text-muted-foreground"}`}>{sectionName(s.key)}</span>
                  {on && isPreview(s) && <PreviewPill data-create-preview={s.key} />}
                  {!on && (
                    <ListRow variant="flush"
                      data-create-soon={s.key}
                      onClick={() => sayComingSoon(sectionName(s.key))}
                      className="w-auto py-0 gap-0 text-center min-h-11 -my-2.5 px-1 flex items-center"
                    >
                      <SoonPill />
                    </ListRow>
                  )}
                </div>
                {/* FTU-0167: the section's one plain line under its name, so "Declutter" never reads as a service to book. */}
                <p className="-mt-1.5 pl-[30px] text-ds-13 text-muted-foreground" data-create-invite={s.key}>{t(`cz.inv.${s.key}` as MsgKey)}</p>
                {on && (
                  <div className="flex flex-col items-start gap-1">
                  <div className="flex flex-wrap gap-2">
                    {actions[s.key].map((a, j) => (
                      a.pending && !soon ? (
                        <Skeleton key={a.label} className="h-11 w-36 rounded-full" aria-hidden data-create-action-pending={`${s.key}:${j}`} />
                      ) : soon ? (
                        <Button
                          key={a.label}
                          type="button"
                          variant="ghost"
                          size="wrapSm"
                          aria-disabled
                          data-create-action={`${s.key}:${j}`}
                          data-create-action-soon=""
                          onClick={() => sayComingSoon(sectionName(s.key))}
                          className="rounded-full px-3 min-[360px]:px-4 text-ds-13 min-[360px]:text-ds-14 font-semibold tracking-normal border text-muted-foreground cursor-not-allowed shadow-none"
                          style={{ borderColor: "hsl(var(--border))", background: "hsl(var(--muted))" }}
                        >
                          {a.label}
                        </Button>
                      ) : (
                      <button
                        key={a.label}
                        type="button"
                        data-create-action={`${s.key}:${j}`}
                        onClick={a.gated ? gate.gate("post", () => go(a.path)) : () => go(a.path)}
                        {...(a.gated ? gate.gatedProps("post") : {})}
                        className={`btn-press rounded-full min-h-11 px-3 min-[360px]:px-4 text-ds-13 min-[360px]:text-ds-14 font-semibold whitespace-nowrap ${
                          j === 0 && s.key === primaryRow ? "btn-grad-primary" : "border text-foreground"
                        }`}
                        // No `bg-card` on the outline pill: index.css T2 strips a .bg-card border (looked: it vanished).
                        style={j === 0 && s.key === primaryRow ? { color: "hsl(var(--primary-foreground))" } : { borderColor: "hsl(var(--border))", background: "hsl(var(--card))" }}
                      >
                        {a.label}
                      </button>
                      )
                    ))}
                  </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </SheetContent>
    </Sheet>
  );
}
