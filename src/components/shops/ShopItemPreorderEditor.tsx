/**
 * The shop's preorder settings for one saved item (migration 20261108184654; owner 11-08), below the item editor on
 * /shops/mine. Ready-by (tomorrow to 120 days out), an optional goal (a number ordered by a date), an optional limit,
 * and, once buyers have ordered, the one push of ready-by (at most 30 days; every buyer is told and may cancel for a
 * full refund). The server decides every rule (shops_set_item_preorder, shops_push_preorder_date) and this shows its
 * words; settings can't change while preorders are open (preorder_running).
 */
import { useEffect, useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DatePickerField } from "@/components/DatePickerField";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { useLanguage } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enShopsBrowse";
import "@/lib/i18n/enShopEdit";
import {
  addDays,
  fetchItemPreorders,
  goalProgressText,
  louisianaToday,
  PREORDER_LATE_DAYS,
  PREORDER_MAX_DAYS,
  PREORDER_MAX_PUSH_DAYS,
  preorderEnded,
  preorderLabel,
  pushPreorderDate,
  setItemPreorder,
  shortDate,
  type ItemPreorder,
} from "@/lib/shops/preorders";
import type { ShopItem } from "@/lib/shops/items";

const PREORDER_KINDS: readonly string[] = ["made", "home_food", "farm"];

/** The settings the shop is typing (strings, as the boxes hold them). */
interface Form { readyBy: string; withGoal: boolean; goal: string; goalBy: string; withCap: boolean; cap: string }

const formFrom = (p: ItemPreorder | null): Form => ({
  readyBy: p?.ready_by ?? "",
  withGoal: p?.goal != null,
  goal: p?.goal != null ? String(p.goal) : "",
  goalBy: p?.goal_by ?? "",
  withCap: p?.cap != null,
  cap: p?.cap != null ? String(p.cap) : "",
});

/** A whole number from a box, or the server's own refusal code (never a silent 0). */
function whole(s: string, code: string): number {
  if (!/^\d+$/.test(s.trim())) throw new Error(code);
  return Number(s.trim());
}

export default function ShopItemPreorderEditor({ shopId, item, hasOptions, onDirtyChange }: {
  shopId: string; item: ShopItem; hasOptions: boolean;
  /** SHO-109 (12-03): true while typed preorder settings are not saved yet (the item editor holds Publish). */
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const qc = useQueryClient();
  const { t } = useLanguage();
  const headId = useId();
  const today = louisianaToday();
  const preorders = useQuery({ queryKey: ["shops", "item-preorders", shopId], queryFn: () => fetchItemPreorders(shopId) });
  const current = preorders.data?.get(item.id) ?? null;
  // SHO-356: the goal was missed or the ready-by day is over. The shop starts a new one or sells it normally.
  const ended = !!current && preorderEnded(current, today);
  const base = ended ? null : current;
  const [editing, setEditing] = useState(false);
  const [f, setF] = useState<Form>(() => formFrom(null));
  const [pushTo, setPushTo] = useState("");
  const [confirmPush, setConfirmPush] = useState(false);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const refresh = () => void qc.invalidateQueries({ queryKey: ["shops", "item-preorders", shopId] });
  const dirty = editing && JSON.stringify(f) !== JSON.stringify(formFrom(base));
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  const save = useMutation({
    mutationFn: (off: boolean) => setItemPreorder(item.id, off ? null : {
      readyBy: f.readyBy,
      goal: f.withGoal ? whole(f.goal, "preorder_goal") : null,
      goalBy: f.withGoal ? f.goalBy || null : null,
      cap: f.withCap ? whole(f.cap, "preorder_cap") : null,
    }),
    onSuccess: (_v, off) => {
      // SHO-146: "now" only when the item is listed; a draft or a waiting item can't be preordered yet.
      toast(off ? wordInLang("sed.po.toastOff", "Preorder turned off.")
        : item.status === "live" ? wordInLang("sed.po.toastSaved", "Preorder saved. Buyers can preorder it now.")
        : wordInLang("sed.po.toastSavedLater", "Preorder saved. Buyers can preorder it once the item is listed."));
      setEditing(false);
      refresh();
    },
    onError: (err) => toast.error(shopsErrorMessage(err)),
  });
  const push = useMutation({
    mutationFn: () => pushPreorderDate(item.id, pushTo),
    onSuccess: (n) => {
      // SHO-049: plurals split, as ShopItemStartPhotos does.
      toast(n === 1 ? wordInLang("sed.po.toastMoved1", "Date moved. 1 buyer was told.")
        : n > 1 ? wordInLang("sed.po.toastMovedN", `Date moved. ${n} buyers were told.`, { n })
        : wordInLang("sed.po.toastMoved", "Date moved."));
      setConfirmPush(false);
      setPushTo("");
      refresh();
    },
    onError: (err) => {
      toast.error(shopsErrorMessage(err));
      setConfirmPush(false);
    },
  });

  if (!PREORDER_KINDS.includes(item.kind)) return null;
  const blocked = hasOptions ? wordInLang("sed.po.blockedOptions", "Items with options can't be preordered yet.")
    : item.stock_count != null ? wordInLang("sed.po.blockedStock", "Turn off \"I have some ready now\" and save, then you can sell it as a preorder.") : null;
  const pushDay = pushTo ? shortDate(pushTo) : "";
  const busy = save.isPending || push.isPending;
  // SHO-146: with buyers' orders in, the server refuses a change (preorder_running); the line under the buttons says why.
  const running = !!current && !ended && current.ordered > 0;

  return (
    <section className="space-y-3 rounded-2xl border border-border p-4" aria-labelledby={headId} data-testid="shop-item-preorder">
      <div className="space-y-1">
        <h3 id={headId} className="text-base font-semibold">{wordInLang("sed.po.title", "Preorder")}</h3>
        <p className="text-ds-11 text-muted-foreground">
          {wordInLang("sed.po.body", "Sell it before it's made. Buyers pay in full when they order, and you make it by your ready-by date.")}
        </p>
      </div>
      {preorders.isLoading ? (
        <p className="text-ds-13 text-muted-foreground" role="status">{wordInLang("sed.po.loading", "Loading…")}</p>
      ) : preorders.isError ? (
        <div role="alert" className="space-y-2">
          <p className="text-ds-13">{shopsErrorMessage(preorders.error)}</p>
          <Button type="button" size="sm" variant="outline" onClick={() => void preorders.refetch()}>{wordInLang("sed.po.retry", "Try again")}</Button>
        </div>
      ) : current && !editing ? (
        <div className="space-y-2">
          {ended && <p className="text-ds-13 font-semibold" data-testid="shop-item-preorder-ended">{t("shb.pre.ended")}</p>}
          {ended && <p className="text-ds-13">{t("shb.pre.endedBody")}</p>}
          <p className={ended ? "text-ds-13" : "text-ds-13 font-semibold"}>{preorderLabel(current)}</p>
          {goalProgressText(current) && <p className="text-ds-13">{goalProgressText(current)}</p>}
          <p className="text-ds-11 text-muted-foreground">
            {[
              current.cap != null ? wordInLang("sed.po.limit", `Limit: ${current.cap}.`, { n: current.cap }) : null,
              wordInLang("sed.po.ordered", `${current.ordered} ordered so far.`, { n: current.ordered }),
              current.moved ? wordInLang("sed.po.movedOnce", "You moved the date once already.") : null,
            ].filter(Boolean).join(" ")}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" disabled={busy || running} onClick={() => { setF(formFrom(base)); setEditing(true); }}>
              {ended ? t("shb.pre.startNew") : wordInLang("sed.po.change", "Change")}
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={busy || running} onClick={() => save.mutate(true)}>
              {ended ? t("shb.pre.sellNormal") : wordInLang("sed.po.turnOff", "Turn off")}
            </Button>
          </div>
          {/* SHO-360: since S2-019 a buyer can cancel for everything back until the order is marked ready, and the card cost on
              that refund is the shop's (preorder_buyer_cancelled, full_shop_pays_fee). */}
          {!ended && <p className="text-ds-11 text-muted-foreground" data-testid="shop-item-preorder-cancel-note">{wordInLang("sed.po.cancelNote", "Buyers can cancel until you mark their order ready and get everything back. What the card company keeps on that refund comes out of your next payout.")}</p>}
          <p className="text-ds-11 text-muted-foreground">{wordInLang("sed.po.onlyWhileNone", "You can change or turn off a preorder only while nobody has an open order for it.")}</p>
          {!current.moved && !current.goal_missed && current.ordered > 0 && (
            <div className="space-y-1.5 border-t border-border pt-3">
              <Label htmlFor={`${headId}-push`}>{wordInLang("sed.po.pushLabel", "Need more time? Move ready-by once")}</Label>
              <DatePickerField
                id={`${headId}-push`}
                value={pushTo}
                onChange={setPushTo}
                min={addDays(current.ready_by, 1)}
                isDateDisabled={(iso) => iso > addDays(current.ready_by, PREORDER_MAX_PUSH_DAYS)}
                placeholder={wordInLang("sed.po.pushPlaceholder", "Pick the new date")}
              />
              <p className="text-ds-11 text-muted-foreground">
                {wordInLang("sed.po.pushHint", `Up to ${PREORDER_MAX_PUSH_DAYS} days later, once. Every buyer is told and can cancel for a full refund, and what the card company keeps on those refunds comes out of your next payout.`, { n: PREORDER_MAX_PUSH_DAYS })}
              </p>
              <Button type="button" size="sm" variant="outline" disabled={busy || !pushTo} onClick={() => setConfirmPush(true)}>
                {wordInLang("sed.po.moveDate", "Move the date")}
              </Button>
            </div>
          )}
        </div>
      ) : blocked && !current ? (
        <p className="text-ds-13 text-muted-foreground" data-testid="shop-item-preorder-blocked">{blocked}</p>
      ) : !editing ? (
        <Button type="button" size="sm" variant="outline" onClick={() => { setF(formFrom(null)); setEditing(true); }}>
          {wordInLang("sed.po.sell", "Sell as a preorder")}
        </Button>
      ) : (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor={`${headId}-ready`}>{wordInLang("sed.po.readyBy", "Ready by")}</Label>
            <DatePickerField
              id={`${headId}-ready`}
              value={f.readyBy}
              onChange={(v) => set("readyBy", v)}
              min={addDays(today, 1)}
              isDateDisabled={(iso) => iso > addDays(today, PREORDER_MAX_DAYS)}
              placeholder={wordInLang("sed.po.readyPlaceholder", "Pick the day it will be ready")}
            />
            <p className="text-ds-11 text-muted-foreground">{wordInLang("sed.po.readyHint", `Up to ${PREORDER_MAX_DAYS} days out.`, { n: PREORDER_MAX_DAYS })}</p>
          </div>
          <Label htmlFor={`${headId}-goal-on`} className="flex min-h-11 items-start gap-2 font-normal leading-snug">
            <Checkbox id={`${headId}-goal-on`} checked={f.withGoal} onCheckedChange={(v) => set("withGoal", v === true)} />
            <span className="flex-1">{wordInLang("sed.po.goalOn", "Only make it if enough people order (a goal)")}</span>
          </Label>
          {f.withGoal && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor={`${headId}-goal`}>{wordInLang("sed.po.goalCount", "How many need to be ordered")}</Label>
                <Input id={`${headId}-goal`} type="number" inputMode="numeric" min={2} max={1000} value={f.goal}
                  placeholder="20" onChange={(e) => set("goal", e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${headId}-goal-by`}>{wordInLang("sed.po.goalBy", "Reach the goal by")}</Label>
                <DatePickerField
                  id={`${headId}-goal-by`}
                  value={f.goalBy}
                  onChange={(v) => set("goalBy", v)}
                  min={today}
                  isDateDisabled={(iso) => !!f.readyBy && iso > f.readyBy}
                  placeholder={wordInLang("sed.po.goalPlaceholder", "Goal date")}
                />
              </div>
            </div>
          )}
          <Label htmlFor={`${headId}-cap-on`} className="flex min-h-11 items-start gap-2 font-normal leading-snug">
            <Checkbox id={`${headId}-cap-on`} checked={f.withCap} onCheckedChange={(v) => set("withCap", v === true)} />
            <span className="flex-1">{wordInLang("sed.po.capOn", "Limit how many I take")}</span>
          </Label>
          {f.withCap && (
            <div className="space-y-1.5">
              <Label htmlFor={`${headId}-cap`}>{wordInLang("sed.po.capMost", "Most I'll take")}</Label>
              <Input id={`${headId}-cap`} type="number" inputMode="numeric" min={1} max={1000} value={f.cap}
                placeholder="30" onChange={(e) => set("cap", e.target.value)} />
            </div>
          )}
          <div className="space-y-1 rounded-xl bg-muted/60 p-3 text-ds-11 text-muted-foreground" data-testid="shop-item-preorder-rules">
            <p>{wordInLang("sed.po.ruleCharged", "Buyers are charged in full when they order.")}</p>
            {f.withGoal && <p>{wordInLang("sed.po.ruleGoal", "If the goal isn't reached by its date, every buyer gets a full refund automatically, and you don't make it.")}</p>}
            <p>{wordInLang("sed.po.ruleLate", `Mark each order ready by ${PREORDER_LATE_DAYS} days after ready-by, or that buyer gets a full refund automatically.`, { n: PREORDER_LATE_DAYS })}</p>
            <p>{wordInLang("sed.po.ruleCancel", "Buyers can cancel until you mark their order ready and get everything back.")}</p>
            <p>{wordInLang("sed.po.ruleFees", "On those refunds, what the card company keeps comes out of your next payout.")}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="ghost" disabled={busy} onClick={() => setEditing(false)}>{wordInLang("sed.po.cancel", "Cancel")}</Button>
            <Button type="button" className="btn-grad-primary" disabled={busy || !f.readyBy} onClick={() => save.mutate(false)}>
              {save.isPending ? wordInLang("sed.po.saving", "Saving…") : wordInLang("sed.po.save", "Save preorder")}
            </Button>
          </div>
        </div>
      )}
      <BrandConfirmDialog
        open={confirmPush}
        onOpenChange={(o) => { if (!o) setConfirmPush(false); }}
        title={pushTo ? wordInLang("sed.po.pushTitle", `Move ready-by to ${pushDay}?`, { date: pushDay }) : wordInLang("sed.po.pushTitleNoDate", "Move ready-by?")}
        description={wordInLang("sed.po.pushBody", "You can do this only once. Every buyer is told and can cancel for a full refund; what the card company keeps on those refunds comes out of your next payout.")}
        primaryLabel={push.isPending ? wordInLang("sed.po.moving", "Moving…") : wordInLang("sed.po.pushSave", "Save the new date")}
        primaryDisabled={push.isPending}
        onPrimary={(e) => {
          e.preventDefault();
          push.mutate();
        }}
        secondaryLabel={wordInLang("sed.po.pushKeep", "Keep the date")}
      />
    </section>
  );
}
