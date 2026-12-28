/**
 * Custom orders (20261106205852): the shop answers a buyer's request with a price. It names what it is making (the
 * same kind and type picker as an item, never a rental) and ticks the same seller statements as listing that kind
 * (lead 11-06: e.g. the cottage-food statements for home food), plus this year's home-kitchen confirmation when it
 * has not been given. The server checks every rule again (shops_quote_custom_request); nothing here is the protection.
 */
import { typedCents } from "@/lib/moneyInput";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { DatePickerField } from "@/components/DatePickerField";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";
import "@/lib/i18n/enShopEdit";
import { wordInLang } from "@/lib/i18n/inLang";
import { shopWords } from "@/lib/shops/shopWords";
import {
  confirmCottageYear,
  fetchCottageStatus,
  fetchShopItems,
  requiredStatements,
  serviceTypeHint,
  SHOP_ITEM_KIND_LABEL,
  SHOP_ITEM_STATEMENTS,
  SHOP_ITEM_TYPE_LABEL,
  SHOP_ITEM_TYPES,
  type ShopItem,
  type ShopItemKind,
} from "@/lib/shops/items";
import { quoteCustomRequest } from "@/lib/shops/customRequests";
import { CUSTOM_ORDER_LEAD_DAYS, earliestReadyDate, fetchOrderTerms, readyDateProblem, type OrderTerms } from "@/lib/shops/orders";
import { defaultAtBuyer, ShopItemWhere } from "./ShopItemWhere";
import { untickedWords } from "./shopItemPublishBlockers";
import { SHOP_ITEM_MAX_PRICE_CENTS, shopsErrorMessage } from "@/lib/shops/errors";

/** The kinds a price can be for (shops_quote_custom_request refuses a rental: S5). */
const CUSTOM_QUOTE_KINDS: readonly ShopItemKind[] = ["made", "home_food", "farm", "service"];
const NOTE_MAX = 500;
const dollars = (c: number) => `$${(c / 100).toLocaleString("en-US")}`;

/** "$12.50" -> 1250; null for anything that is not a positive amount with at most 2 decimals. */
export function quoteCents(raw: string): number | null {
  return typedCents(raw) || null;
}

const LAST_KIND_KEY = "lh.shops.quote.lastKind";

/** SHO-345: where a new price starts: the most common kind and type among the shop's live items (that a price can be
 * for), else the last ones this device sent, else "Made by me". The statements are still ticked one by one. */
export function quoteDefaults(items: readonly Pick<ShopItem, "kind" | "subtype" | "status">[] | undefined): { kind: ShopItemKind; subtype: string } {
  const valid = (k: unknown, t: unknown): k is ShopItemKind =>
    typeof k === "string" && (CUSTOM_QUOTE_KINDS as readonly string[]).includes(k) && (SHOP_ITEM_TYPES[k as ShopItemKind] as readonly string[]).includes(t as string);
  const counts = new Map<string, number>();
  for (const i of items ?? []) {
    if (i.status === "live" && valid(i.kind, i.subtype)) counts.set(`${i.kind}|${i.subtype}`, (counts.get(`${i.kind}|${i.subtype}`) ?? 0) + 1);
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (top) {
    const [kind, subtype] = top.split("|");
    return { kind: kind as ShopItemKind, subtype };
  }
  try {
    const last = JSON.parse(localStorage.getItem(LAST_KIND_KEY) ?? "null") as { kind?: unknown; subtype?: unknown } | null;
    if (last && valid(last.kind, last.subtype)) return { kind: last.kind, subtype: last.subtype as string };
  } catch {
    // Private mode or a bad value: start at the first kind.
  }
  return { kind: "made", subtype: SHOP_ITEM_TYPES.made[0] };
}

/** SHO-323: a day the shop can promise: tomorrow to 90 days out, on an open day. A full one is fine (the buyer picks later). */
function canBeReadyFrom(iso: string, terms: OrderTerms): boolean {
  const problem = readyDateProblem(iso, terms, CUSTOM_ORDER_LEAD_DAYS);
  return problem === null || problem === "full";
}

export default function ShopCustomQuoteForm({ requestId, shopId, wantedDate, onDone }: {
  requestId: string; shopId: string;
  /** The buyer's need-by day, where the ready-from day starts. */
  wantedDate: string | null;
  onDone: () => void;
}) {
  const qc = useQueryClient();
  const { t: words } = useLanguage();
  // SHO-323 (owner L19): the price comes with the first day it can be ready. The shop's own open days.
  const terms = useQuery({ queryKey: ["shops", "order-terms", shopId], queryFn: () => fetchOrderTerms(shopId) });
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const readyFrom = pickedDay ?? (wantedDate && terms.data && canBeReadyFrom(wantedDate, terms.data) ? wantedDate : "");
  const readyFromOk = !!readyFrom && !!terms.data && canBeReadyFrom(readyFrom, terms.data);
  // SHO-345: start on what this shop usually makes, until the shop picks.
  const shopItems = useQuery({ queryKey: ["shops", "items", shopId], queryFn: () => fetchShopItems(shopId) });
  const start = quoteDefaults(shopItems.data);
  const [pickedKind, setKind] = useState<ShopItemKind | null>(null);
  const [pickedSubtype, setSubtype] = useState<string | null>(null);
  const kind = pickedKind ?? start.kind;
  const subtype = pickedSubtype ?? (pickedKind ? SHOP_ITEM_TYPES[pickedKind][0] : start.subtype);
  // SHO-328: a service says where the work is done. Starts where that type usually is, until the shop picks.
  const [pickedWhere, setWhere] = useState<boolean | null>(null);
  const atBuyer = kind === "service" && (pickedWhere ?? defaultAtBuyer(subtype));
  const [price, setPrice] = useState("");
  const [note, setNote] = useState("");
  const [ticked, setTicked] = useState<string[]>([]);
  const [underCap, setUnderCap] = useState(false);
  const cottage = useQuery({ queryKey: ["shops", "cottage"], queryFn: fetchCottageStatus, enabled: kind === "home_food" });
  const need = requiredStatements(kind, subtype);
  const cents = quoteCents(price);
  const priceOk = cents !== null && cents >= 100 && cents <= SHOP_ITEM_MAX_PRICE_CENTS;
  const cottageNeedsTick = kind === "home_food" && !!cottage.data && !cottage.data.confirmed;
  // Home food cannot be priced until the yearly status is known (as the item editor's Publish).
  const cottageUnknown = kind === "home_food" && !cottage.data;
  const cottageReached = kind === "home_food" && !!cottage.data?.reached;

  const send = useMutation({
    mutationFn: async () => {
      if (cottageNeedsTick) await confirmCottageYear();
      await quoteCustomRequest({ requestId, cents: cents as number, note, subtype, statements: need, readyFrom, atBuyer });
    },
    onSuccess: () => {
      try {
        localStorage.setItem(LAST_KIND_KEY, JSON.stringify({ kind, subtype }));
      } catch {
        // Private mode: the next price starts from the shop's items.
      }
      toast(words("shb.cq.sent"));
      onDone();
    },
    onError: (err) => toast.error(shopsErrorMessage(err)),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["shops", "custom-requests"] });
      // SHO-241: a priced request leaves the badge and Home's To-do (my_badge_reads 'shop_requests').
      void qc.invalidateQueries({ queryKey: ["needs-you", "badge-reads"] });
      void qc.invalidateQueries({ queryKey: ["shops", "cottage"] });
    },
  });

  const allTicked = need.every((k) => ticked.includes(k));
  const canSend = priceOk && readyFromOk && allTicked && note.length <= NOTE_MAX && !cottageUnknown && !cottageReached
    && (!cottageNeedsTick || underCap) && !send.isPending;
  const id = (s: string) => `quote-${requestId}-${s}`;
  // SMA-21: what Send price still waits for, in the item editor's own words (publishBlockers).
  const missing = [
    ...(!priceOk ? [cents === null ? wordInLang("sed.ie.needPrice", "Enter a price.")
      : wordInLang("sed.ie.priceRange", `Set a price from $1 to ${dollars(SHOP_ITEM_MAX_PRICE_CENTS)}.`, { max: dollars(SHOP_ITEM_MAX_PRICE_CENTS) })] : []),
    ...(!readyFromOk && terms.data ? [words("shb.cq.needDay")] : []),
    ...(!allTicked || (cottageNeedsTick && !underCap) ? [untickedWords(need.filter((k) => !ticked.includes(k)).length + (cottageNeedsTick && !underCap ? 1 : 0))] : []),
  ];

  return (
    <div className="space-y-3 border-t border-border pt-3" data-testid="shop-custom-quote-form">
      <div className="space-y-1.5">
        <Label htmlFor={id("kind")}>{words("shb.cq.kind")}</Label>
        <NativeSelect
          id={id("kind")}
          value={kind}
          onChange={(e) => {
            const k = e.target.value as ShopItemKind;
            setKind(k);
            setSubtype(SHOP_ITEM_TYPES[k][0]);
            setWhere(null);
            setTicked([]);
          }}
        >
          {CUSTOM_QUOTE_KINDS.map((k) => (
            <option key={k} value={k}>{wordInLang(`sed.kind.${k}`, SHOP_ITEM_KIND_LABEL[k])}</option>
          ))}
        </NativeSelect>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={id("type")}>{words("sed.ie.type")}</Label>
        <NativeSelect
          id={id("type")}
          value={subtype}
          onChange={(e) => {
            setKind(kind);
            setSubtype(e.target.value);
            setWhere(null);
            setTicked([]);
          }}
        >
          {SHOP_ITEM_TYPES[kind].map((t) => (
            <option key={t} value={t}>{shopWords(SHOP_ITEM_TYPE_LABEL[t] ?? t)}</option>
          ))}
        </NativeSelect>
        {serviceTypeHint(kind, subtype) && <p className="text-ds-11 text-muted-foreground">{wordInLang("sed.ie.serviceHint", serviceTypeHint(kind, subtype) ?? "")}</p>}
      </div>
      {kind === "service" ? <ShopItemWhere id={id("where")} value={atBuyer} disabled={send.isPending} onChange={setWhere} /> : null}
      <div className="space-y-1.5">
        <Label htmlFor={id("price")}>{words("shb.cq.price")}</Label>
        <Input id={id("price")} inputMode="decimal" value={price} placeholder="40" onChange={(e) => setPrice(e.target.value)}
          aria-invalid={price !== "" && !priceOk} aria-describedby={id("price-help")} />
        <p id={id("price-help")} className="text-ds-11 text-muted-foreground">
          {/* SHO-344: whether anything comes out of the shop's price (nothing does; the buyer's total adds to it). */}
          {words("shb.cq.priceHelp", { max: dollars(SHOP_ITEM_MAX_PRICE_CENTS) })}
        </p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={id("ready")}>{words("shb.custom.readyFrom")}</Label>
        {terms.data ? (
          <DatePickerField
            id={id("ready")}
            value={readyFrom}
            onChange={setPickedDay}
            min={earliestReadyDate(terms.data, CUSTOM_ORDER_LEAD_DAYS)}
            isDateDisabled={(iso) => !terms.data || !canBeReadyFrom(iso, terms.data)}
            placeholder={words("shb.custom.readyFromPick")}
            aria-describedby={id("ready-help")}
          />
        ) : terms.isError ? (
          <div role="alert" className="space-y-2">
            <p className="text-ds-13">{shopsErrorMessage(terms.error)}</p>
            <Button type="button" size="sm" variant="outline" disabled={terms.isFetching} onClick={() => void terms.refetch()}>
              {words("shb.custom.tryAgain")}
            </Button>
          </div>
        ) : (
          <Skeleton className="h-11 w-full rounded-xl" role="status" aria-label={words("shb.custom.readyFromLoading")} />
        )}
        <p id={id("ready-help")} className="text-ds-11 text-muted-foreground">{words("shb.custom.readyFromHelp")}</p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={id("note")}>{words("shb.cq.note")}</Label>
        <Textarea id={id("note")} value={note} maxLength={NOTE_MAX} onChange={(e) => setNote(e.target.value)}
          placeholder={words("shb.cq.noteHint")} />
        <p className="text-ds-11 text-muted-foreground">{words("shb.cq.noteCount", { n: note.length, max: NOTE_MAX })}</p>
      </div>
      <fieldset className="space-y-2">
        <legend className="text-ds-13 font-medium">{words("shb.cq.confirm")}</legend>
        {need.map((k) => (
          <div key={k} className="flex items-start gap-2">
            <Checkbox
              id={id(`stmt-${k}`)}
              checked={ticked.includes(k)}
              onCheckedChange={(v) => setTicked((t) => (v === true ? [...t, k] : t.filter((x) => x !== k)))}
            />
            <Label htmlFor={id(`stmt-${k}`)} className="block min-h-11 flex-1 font-normal leading-snug">{wordInLang(`sed.stmt.${k}`, SHOP_ITEM_STATEMENTS[k])}</Label>
          </div>
        ))}
        {cottageNeedsTick && (
          <div className="flex items-start gap-2">
            <Checkbox id={id("stmt-cottage")} checked={underCap} onCheckedChange={(v) => setUnderCap(v === true)} />
            <Label htmlFor={id("stmt-cottage")} className="block min-h-11 flex-1 font-normal leading-snug">
              {words("sed.stmt.cottageYear", { cap: dollars(cottage.data?.cap_cents ?? 0) })}
            </Label>
          </div>
        )}
        {cottageReached && (
          <p className="text-ds-11 text-destructive-ink">{words("shb.cq.capReached")}</p>
        )}
        {kind === "home_food" && cottage.isError && (
          <p className="text-ds-11 text-destructive-ink">{shopsErrorMessage(cottage.error)}</p>
        )}
      </fieldset>
      {/* SHO-344: Send price waits on this year's home-kitchen total; say so while it loads. */}
      {kind === "home_food" && cottage.isLoading && (
        <p className="text-ds-11 text-muted-foreground" role="status">{words("shb.cq.checking")}</p>
      )}
      {missing.length > 0 && !send.isPending ? (
        <div className="space-y-1 text-ds-13" id={id("missing")} data-testid="shop-quote-missing">
          <p className="font-medium">{words("shb.cq.toSend")}</p>
          <ul className="list-disc space-y-0.5 pl-5">{missing.map((m) => <li key={m}>{m}</li>)}</ul>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={send.isPending} onClick={onDone}>{words("shb.cr.cancel")}</Button>
        <Button type="button" className="btn-grad-primary" disabled={!canSend} aria-describedby={missing.length > 0 ? id("missing") : undefined} onClick={() => send.mutate()}>
          {words(send.isPending ? "shb.cq.sending" : "shb.cq.send")}
        </Button>
      </div>
    </div>
  );
}
