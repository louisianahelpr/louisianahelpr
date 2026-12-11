/**
 * DEC-020: saved items the member can no longer open. Each greyed row names the item (when it is safe to) and says why
 * it is gone, with a Remove button; two or more get Clear all. The list is declutter_my_watch_gone (caller's own rows).
 */
import { Button } from "@/components/ui/button";
import type { GoneWatch } from "@/lib/declutter/api";
import { wordInLang } from "@/lib/i18n/inLang";

export function WatchingGoneRows({ rows, onRemove }: { rows: readonly GoneWatch[]; onRemove: (ids: string[]) => void }) {
  if (rows.length === 0) return null;
  return (
    <div className="space-y-1" data-watching-gone="">
      <ul className="divide-y divide-border overflow-hidden rounded-[20px] border border-border bg-card">
        {rows.map((r) => (
          <li key={r.item_id} className="flex min-h-11 items-center gap-3 bg-muted/40 px-4 py-3" data-watching-gone-row="">
            <span className="min-w-0 flex-1">
              <span className="block break-words text-ds-15 font-semibold text-muted-foreground">{r.title ?? wordInLang("ip.goneUntitled", "An item you saved")}</span>
              <span className="block text-ds-13 text-muted-foreground">{r.reason === "sold" ? wordInLang("ip.goneSold", "Sold") : wordInLang("ip.goneOff", "No longer listed")}</span>
            </span>
            <Button type="button" variant="link" size="sm" className="px-1 text-ds-13 font-semibold" data-watching-gone-clear="" onClick={() => onRemove([r.item_id])}>
              {wordInLang("ip.goneClearOne", "Remove it")}
            </Button>
          </li>
        ))}
      </ul>
      {rows.length >= 2 && (
        <Button type="button" variant="link" size="sm" className="px-1 text-ds-13 font-semibold" data-watching-gone-clear-all="" onClick={() => onRemove(rows.map((r) => r.item_id))}>
          {wordInLang("ip.goneClearAll", "Clear all")}
        </Button>
      )}
    </div>
  );
}
