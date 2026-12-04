/**
 * LEAD-OFFERS-CHOICE (3), owner 2026-10-31: under Listing defaults, turn offers off or on for every listing already
 * up, in one tap each (src/lib/declutter/offersForAll.ts). The defaults above only change NEW listings.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { myItemsQuery } from "./myItemsQuery";
import { listingsToSwitch, setOffersForAll } from "@/lib/declutter/offersForAll";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclutter";

// Audit 12-1 #40: in the reader's language.
const listingsWord = (n: number) => (n === 1 ? t("decl.ofa.one") : t("decl.ofa.many", { n }));

export function OffersForAllListings({ userId }: { userId: string }) {
  useLanguage();
  const qc = useQueryClient();
  const mine = useQuery(myItemsQuery(userId));
  const items = mine.data ?? [];
  const toOff = listingsToSwitch(items, false).length;
  const toOn = listingsToSwitch(items, true).length;
  const run = useMutation({
    mutationFn: (on: boolean) => setOffersForAll(items, on),
    onSuccess: ({ changed, failed }, on) => {
      const done = t(on ? "decl.ofa.doneOn" : "decl.ofa.doneOff", { listings: listingsWord(changed) });
      const notChanged = t("decl.ofa.someFailed", { listings: listingsWord(failed) });
      if (failed > 0) toast.error(changed > 0 ? t(on ? "decl.ofa.someOnSomeFailed" : "decl.ofa.someOffSomeFailed", { listings: listingsWord(changed), failed: listingsWord(failed) }) : notChanged);
      else toast(done);
      void qc.invalidateQueries({ queryKey: ["declutter"] });
    },
    onError: () => toast.error(t("decl.ofa.failed")),
  });
  if (mine.isLoading || mine.isError || (toOff === 0 && toOn === 0)) return null;
  // Audit 11-10 F345: one line says where offers stand across the listings up; the two buttons are short.
  const total = toOff + toOn;
  return (
    <div className="space-y-2 rounded-[20px] border border-border bg-card p-4" role="group" aria-labelledby="offers-for-all" data-offers-for-all="">
      <p id="offers-for-all" className="text-ds-14 font-semibold text-foreground">{t("decl.ofa.heading")}</p>
      <p className="text-ds-13 text-muted-foreground" data-offers-standing="">
        {t("decl.ofa.standing", { on: toOff, total: listingsWord(total) })}
      </p>
      <div className="flex flex-wrap gap-2">
        {toOn > 0 && (
          <Button type="button" size="sm" variant="outline" disabled={run.isPending} onClick={() => run.mutate(true)}>
            {t("decl.ofa.allOnN", { n: total })}
          </Button>
        )}
        {toOff > 0 && (
          <Button type="button" size="sm" variant="outline" disabled={run.isPending} onClick={() => run.mutate(false)}>
            {t("decl.ofa.allOffN", { n: total })}
          </Button>
        )}
      </div>
    </div>
  );
}
