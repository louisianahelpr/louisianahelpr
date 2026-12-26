/**
 * Declutter top 5 #5 (owner 11-19): away mode. On Selling, AwayCard: "Go away" pauses every listing for sale until a
 * day the seller picks (3 days to 2 weeks); while away it says until when, with "I'm back". On the seller's public page,
 * AwayBanner says "Away until Mon, Nov 30". The server pauses with Pause's own steps and puts the listings back up on
 * that day by itself (20261120015456).
 *
 * Post-merge check 11-20 (~/.lh-shots/declutter-top5-1120): #2 "1 week", never "1 weeks"; #8 the sheet is the plain
 * one with Not now and the action side by side, as the Sale and bulk sheets are; #13 while its read is on the way the
 * card holds its place (ShopToolBones), so it never pops in.
 *
 * FTUD-241 (first-time-user audit 12-11): the button says what it does ("Pause while I'm away"), and beside the three
 * quick lengths a "Pick a date" chip opens a date field, from tomorrow to 90 days out (the server's own range,
 * declutter_go_away in 20261120015456), for a trip that is not 3 days, a week or two weeks.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plane } from "lucide-react";
import { Link } from "react-router-dom";
import { fetchMyAway, fetchMyCart, fetchSellerAwayUntil } from "@/lib/declutter/api";
import { calendarDayWords, comeBack, dateInDays, goAway } from "@/lib/declutter/sellerTools";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorState } from "@/components/ui/ErrorState";
import { ToggleChip } from "@/components/ui/ToggleChip";
import { ConfirmSheet } from "./ConfirmSheetOnDemand";
import { SHOP_TOOL_MIN, ShopToolBones } from "./ShopToolBones";
import { useOpenSales } from "./useSalesToHandOver";
import "@/lib/i18n/enDeclTop5";
import { getLang, t } from "@/lib/i18n/language";

const AWAY_CHOICES = [3, 7, 14] as const;
/** declutter_go_away takes tomorrow up to 90 days out. */
const AWAY_MAX_DAYS = 90;

/** A picked YYYY-MM-DD the server will take: tomorrow to 90 days out. Anything else is null. */
export function awayPickedDate(ymd: string, from = new Date()): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  return ymd >= dateInDays(1, from) && ymd <= dateInDays(AWAY_MAX_DAYS, from) ? ymd : null;
}

/** "3 days", "1 week", "2 weeks" (11-20 #2: the chip said "1 weeks"). */
export function awayChoiceWords(days: number): string {
  if (days % 7 !== 0) return t("dt5.away.days", { n: days });
  return days === 7 ? t("dt5.away.week1") : t("dt5.away.weeks", { n: days / 7 });
}

const dayWords = (ymd: string) => calendarDayWords(ymd, getLang() === "es" ? "es" : "en");

export function AwayCard({ userId }: { userId: string }) {
  const qc = useQueryClient();
  const away = useQuery({ queryKey: ["declutter", "away", userId], queryFn: () => fetchMyAway(userId) });
  const [open, setOpen] = useState(false);
  const back = useMutation({
    mutationFn: () => comeBack(),
    // DEC-348: the toast says what really came back (it said "up again" even when nothing did).
    onSuccess: (n) => { toast(n === 0 ? t("dt5.away.returnedNone") : n === 1 ? t("dt5.away.returned1") : t("dt5.away.returnedN", { n })); void qc.invalidateQueries({ queryKey: ["declutter"] }); },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  if (away.isPending) return <ShopToolBones name="away" />;
  // Audit 11-20 night #9: a failed read said nothing, so an away seller could not see or end away mode. It says so, with a retry.
  if (away.isError) return <ErrorState variant="inline" title={t("dt5.away.loadFailed")} body={declutterErrorMessage(away.error)} onRetry={() => void away.refetch()} />;
  const a = away.data;
  return (
    <section className={`flex ${SHOP_TOOL_MIN} items-start gap-3 rounded-[20px] border border-border bg-card p-4`} aria-label={t("dt5.away.title")} data-away={a ? "on" : "off"}>
      <Plane className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-ds-15 font-semibold">{t("dt5.away.title")}</p>
        <p className="text-ds-13 text-muted-foreground">{a ? t("dt5.away.on", { when: dayWords(a.back_on) }) : t("dt5.away.off")}</p>
        {a ? (
          <Button type="button" size="sm" className="rounded-full" disabled={back.isPending} onClick={() => back.mutate()} data-away-back="">{t("dt5.away.back")}</Button>
        ) : (
          <Button type="button" size="sm" variant="outline" className="rounded-full" onClick={() => setOpen(true)} data-away-go="">{t("dt5.away.go")}</Button>
        )}
      </div>
      {open && <GoAwaySheet onClose={() => setOpen(false)} onDone={() => void qc.invalidateQueries({ queryKey: ["declutter"] })} />}
    </section>
  );
}

function GoAwaySheet({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [days, setDays] = useState<number | "pick">(7);
  const [picked, setPicked] = useState("");
  const pickedOk = awayPickedDate(picked);
  const backOn = days === "pick" ? pickedOk : dateInDays(days);
  // DEC-349: away mode pauses listings, not sales already made. A paid sale still to hand over, or a buyer still paying,
  // is said here before the seller confirms, with a way to the sales (the cart's own read and key: no new request).
  // DEC-157 (owner pick Q5 A): a sale still to hand over holds away mode until it is handed over (the server refuses
  // with finish_sales_first), so Pause is not offered then.
  const handOver = useOpenSales() ?? 0; // SELL-01: every open sale, as the server counts, not only those waiting on the seller
  const cart = useQuery({ queryKey: ["declutter", "my-cart"], queryFn: fetchMyCart });
  const paying = (cart.data ?? []).filter((l) => l.my_side === "seller" && l.status === "in_cart").length;
  const go = useMutation({
    mutationFn: () => goAway(backOn as string),
    onSuccess: () => { toast(t("dt5.away.paused")); onDone(); onClose(); },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  return (
    <ConfirmSheet pair open plain title={t("dt5.away.sheetTitle")} confirmLabel={t("dt5.away.confirm")} pending={go.isPending}
      confirmDisabled={!backOn || handOver > 0} onConfirm={() => { if (backOn && handOver === 0) go.mutate(); }} onClose={onClose} testId="declutter-go-away">
      <span className="block space-y-3">
        <span className="block">{t("dt5.away.sheetBody")}</span>
        {(handOver > 0 || paying > 0) && (
          <span className="block space-y-1 rounded-xl px-3 py-2 font-semibold" style={{ background: "hsl(var(--burnt-sienna) / 0.08)" }} data-away-sales-warn="">
            {handOver > 0 && <span className="block">{handOver === 1 ? t("dt5.away.warnHandover1") : t("dt5.away.warnHandoverN", { n: handOver })}</span>}
            {paying > 0 && <span className="block">{paying === 1 ? t("dt5.away.warnPaying1") : t("dt5.away.warnPayingN", { n: paying })}</span>}
            <Link to={handOver > 0 ? "/declutter?tab=selling&status=sold" : "/declutter?tab=selling&status=waiting"} onClick={onClose} className="block underline underline-offset-2" data-away-sales-link="">
              {handOver > 0 ? t("dt5.away.warnLinkHandover") : t("dt5.away.warnLinkPaying")}
            </Link>
          </span>
        )}
        <span role="group" aria-label={t("dt5.away.sheetTitle")} className="flex flex-wrap gap-2">
          {AWAY_CHOICES.map((d) => (
            <ToggleChip key={d} pressed={days === d} onClick={() => setDays(d)} data-away-days={d}>{awayChoiceWords(d)}</ToggleChip>
          ))}
          <ToggleChip pressed={days === "pick"} onClick={() => setDays("pick")} data-away-days="pick">{t("dt5.away.pickDate")}</ToggleChip>
        </span>
        {days === "pick" && (
          <label className="block space-y-1">
            <span className="block text-ds-13 text-muted-foreground">{t("dt5.away.pickLabel")}</span>
            <Input type="date" look="card" className="min-w-0" value={picked}
              min={dateInDays(1)} max={dateInDays(AWAY_MAX_DAYS)} onChange={(e) => setPicked(e.target.value)} data-away-date="" />
          </label>
        )}
        <span className="block font-semibold text-foreground" data-away-back-on="">
          {backOn ? t("dt5.away.backOn", { when: dayWords(backOn) }) : picked ? t("dt5.away.pickRange") : t("dt5.away.pickFirst")}
        </span>
      </span>
    </ConfirmSheet>
  );
}

/** The public page's line while the seller is away; nothing otherwise. */
export function AwayBanner({ sellerId }: { sellerId: string }) {
  const until = useQuery({ queryKey: ["declutter", "seller-away", sellerId], queryFn: () => fetchSellerAwayUntil(sellerId), staleTime: 60_000 });
  if (!until.data) return null;
  return (
    <p className="flex items-center gap-2 rounded-full border border-border bg-card px-3 py-2 text-ds-13 font-semibold text-foreground" data-away-banner="">
      <Plane className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      {t("dt5.away.banner", { when: dayWords(until.data) })}
    </p>
  );
}
