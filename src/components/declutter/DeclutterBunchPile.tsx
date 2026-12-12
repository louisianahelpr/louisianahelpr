/**
 * Photos that aren't sorted yet on Sell a bunch (owner 2026-10-30: "bulk upload added it as each picture a separate
 * item and don't even write the listing with ai"). They stay together with the reason, never one item per photo, and
 * can't be listed until the seller chooses: sort them again, say they're all one item, or leave them out.
 *
 * OWN-9 (owner 12-11, "Fill it in myself" on Sell a bunch): no photo tool. The seller taps the photos of one thing and
 * "These are one item", again with the rest; each item starts blank, with "Write my listing" on its card if they want it.
 */
import { useState } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { PhotoTileButton } from "@/components/ui/PhotoTileButton";
import { DECLUTTER_MAX_PHOTOS } from "@/lib/declutter/photoRules";
import type { BunchItem } from "@/lib/declutter/bunch";
import "@/lib/i18n/enListingParts";
import "@/lib/i18n/enSellForm";
import { t } from "@/lib/i18n/language";

export { itemFromPile, useBunchByHand } from "./useBunchByHand";

/**
 * OWN-9: the same plain choice as the one-item form ("Fill it in myself"), beside Add photos, and the line under it
 * that says what is sent (F339: small grey, under the button). By hand nothing goes to the photo tool.
 */
export function BunchByHandChoice({ on, disabled, onChange }: { on: boolean; disabled: boolean; onChange: (on: boolean) => void }) {
  return (
    <>
      <label className="flex min-h-11 items-center gap-3 text-ds-15 font-medium" data-bunch-by-hand="">
        <Checkbox checked={on} disabled={disabled} onCheckedChange={(v) => onChange(v === true)} />
        {t("sf.fillMyself")}
      </label>
      <p className="text-ds-11 text-muted-foreground" data-bunch-privacy="">{t(on ? "lp.bv.byHandPrivacy" : "lp.bv.privacy")}</p>
    </>
  );
}

interface BunchPileCardProps {
  item: BunchItem;
  urls: Map<string, string>;
  /** Sorting or listing is going: nothing here can start another. */
  busy: boolean;
  /** Not given by hand (OWN-9): sorting again would send the photos to the photo tool. */
  onSortAgain?: () => void;
  onOneItem: () => void;
  /** OWN-9, by hand: the photos are chosen, and the chosen ones become one item. */
  onPick?: (photoKeys: string[]) => void;
  onDrop: () => void;
  /** FTUD-93: false while the page's top note already says why (it was said up to three times). */
  showReason?: boolean;
}

export function BunchPileCard({ item, urls, busy, onSortAgain, onOneItem, onPick, onDrop, showReason = true }: BunchPileCardProps) {
  const n = item.photoKeys.length;
  const [chosen, setChosen] = useState<string[]>([]);
  const picked = chosen.filter((k) => item.photoKeys.includes(k));
  const toggle = (k: string) => setChosen((c) => (c.includes(k) ? c.filter((x) => x !== k) : [...c, k]));
  const heading = n === 1 ? t("lp.bp.pile1") : t("lp.bp.pileN", { n });
  return (
    <li className="space-y-3 rounded-[20px] border border-border bg-card p-4" data-bunch-item="" data-bunch-not-sorted="">
      <h3 className="min-w-0 break-words text-ds-15 font-semibold">{heading}</h3>
      {showReason && <p className="text-ds-13 text-foreground" role="alert" data-bunch-not-sorted-reason="">{onPick ? t("lp.bp.byHand") : item.sortReason}</p>}
      <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6">
        {item.photoKeys.map((k, i) => {
          const url = urls.get(k);
          return (
            <li key={k} className="relative block aspect-square w-full overflow-hidden rounded-xl bg-photo-empty">
              {url?.startsWith("blob:") && <img loading="lazy" src={url} alt={onPick ? "" : t("lp.bp.pileAlt", { n: i + 1 })} decoding="async" className="aspect-square w-full bg-photo-empty object-cover" data-bunch-thumb="" />}
              {onPick && (
                <PhotoTileButton className={`absolute inset-0 rounded-xl bg-transparent ${picked.includes(k) ? "ring-[3px] ring-inset ring-primary" : ""}`}
                  aria-pressed={picked.includes(k)} aria-label={t("lp.bp.chooseAlt", { n: i + 1 })} disabled={busy} onClick={() => toggle(k)} data-bunch-pick={k}>
                  {picked.includes(k) && <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground"><Check aria-hidden className="h-3.5 w-3.5" /></span>}
                </PhotoTileButton>
              )}
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
        {onPick && (
          <Button type="button" size="sm" className="rounded-full" disabled={busy || picked.length === 0 || picked.length > DECLUTTER_MAX_PHOTOS}
            onClick={() => { onPick(picked); setChosen([]); }} data-bunch-make-item="">{t("lp.bp.chosenOne")}</Button>
        )}
        {onSortAgain && <Button type="button" size="sm" className="rounded-full" disabled={busy} onClick={onSortAgain}>{t("lp.bp.sortAgain")}</Button>}
        {!onPick && n <= DECLUTTER_MAX_PHOTOS && (
          <Button type="button" variant="outline" size="sm" className="rounded-full" disabled={busy} onClick={onOneItem}>{n === 1 ? t("lp.bp.oneItem1") : t("lp.bp.oneItemN")}</Button>
        )}
        <Button type="button" variant="outline" size="sm" className="rounded-full" disabled={busy} onClick={onDrop}>{n === 1 ? t("lp.bc.drop") : t("lp.bp.dropN")}</Button>
      </div>
    </li>
  );
}
