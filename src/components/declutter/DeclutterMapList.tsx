/**
 * DBR-02 (audit 12-27): the items under a map bubble that zooming can never open. Every item one seller has in one area
 * shares ONE rough point on purpose (declutter_browse_pins: the seller's address is never shown), so 268 of 269 items sat
 * under a bubble that only zoomed. Its press lists them here, as Jobs' map does (browseMap/ClusterList), in Browse's
 * order, each row opening its item. Guard: src/test/declutterMapBubbleList1227.test.tsx.
 */
import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconActionButton } from "@/components/dashboard/IconActionButton";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclBrowse";
import { MapItemLink } from "./DeclutterMapItemLink";
import type { DeclutterMapRow } from "./DeclutterMap";

/** Rows drawn at first and added by each "Show more". */
export const MAP_LIST_PAGE = 24;

export function DeclutterMapList({ rows, cover, approximate, onClose }: { rows: DeclutterMapRow[]; cover: Map<string, string>; approximate: boolean; onClose: () => void }) {
  const { t } = useLanguage();
  const [shown, setShown] = useState(MAP_LIST_PAGE);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  if (rows.length === 0) return null;
  const heading = rows.length === 1 ? t("decl.map.here1") : t("decl.map.hereN", { n: rows.length });
  return (
    <section aria-label={heading} data-map-list="" className="absolute inset-x-2 bottom-2 z-[450] mx-auto flex max-h-[75%] max-w-[28rem] flex-col rounded-2xl border border-border bg-card shadow-lg">
      <div className="flex shrink-0 items-center justify-between gap-2 pl-4 pr-1.5 pt-1.5">
        <h2 className="text-base font-semibold">{heading}</h2>
        <IconActionButton bare ariaLabel={t("decl.map.closeList")} onClick={onClose} icon={<X className="h-4 w-4" aria-hidden />} />
      </div>
      <ul className="min-h-0 flex-1 divide-y divide-border overflow-y-auto overscroll-contain px-2 pb-2">
        {rows.slice(0, shown).map((r) => (
          <li key={r.item.id} className="min-w-0"><MapItemLink row={r} cover={cover} approximate={approximate} className="rounded-xl p-2" /></li>
        ))}
        {rows.length > shown && (
          <li className="flex flex-col items-center gap-1 pt-2">
            <Button type="button" variant="outline" size="sm" className="rounded-full" data-map-list-more="" onClick={() => setShown((n) => n + MAP_LIST_PAGE)}>{t("decl.showMore")}</Button>
            <span className="text-ds-12 text-muted-foreground tabular-nums">{t("decl.showingOf", { shown, total: rows.length })}</span>
          </li>
        )}
      </ul>
    </section>
  );
}
