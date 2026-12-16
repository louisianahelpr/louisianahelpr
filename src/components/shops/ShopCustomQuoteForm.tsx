/**
 * Custom orders (20261106205852): the shop answers a buyer's request with a price. It names what it is making (the
 * same kind and type picker as an item, never a rental) and ticks the same seller statements as listing that kind
 * (lead 11-06: e.g. the cottage-food statements for home food), plus this year's home-kitchen confirmation when it
 * has not been given. The server checks every rule again (shops_quote_custom_request); nothing here is the protection.
 */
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
import { safeStorage } from "@/lib/safeStorage";
import "@/lib/i18n/enShopsBrowse";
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
import { SHOP_ITEM_MAX_PRICE_CENTS, shopsErrorMessage } from "@/lib/shops/errors";

/** The kinds a price can be for (shops_quote_custom_request refuses a rental: S5). */
const CUSTOM_QUOTE_KINDS: readonly ShopItemKind[] = ["made", "home_food", "farm", "service"];
const NOTE_MAX = 500;
const dollars = (c: number) => `$${(c / 100).toLocaleString("en-US")}`;

/** "$12.50" -> 1250; null for anything that is not a positive amount with at most 2 decimals. */
export function quoteCents(raw: string): number | null {
  const t = raw.trim().replace(/^\$/, "").replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const c = Math.round(Number(t) * 100);
  return c > 0 ? c : null;
}

/** SHO-345 (fix queue 12-15): the kind and type this shop last priced, kept on the device. */
export const LAST_QUOTE_KIND_KEY = "shops_last_quote_kind";
type KindPick = { kind: ShopItemKind; subtype: string };
const validPick = (p: Partial<KindPick> | null | undefined): p is KindPick =>
  !!p && CUSTOM_QUOTE_KINDS.includes(p.kind as ShopItemKind) && (SHOP_ITEM_TYPES[p.kind as ShopItemKind] as readonly string[]).includes(p.subtype as string);

/**
 * SHO-345: where the kind and type pickers start, so a bakery isn't re-picking "Home-kitchen food" and "Baked goods" on
 * every price: the shop's last price, else the most common kind and type among its live items, else "made". The
 * seller statements are still ticked one by one on every price (lead 11-06); only the picker's start changes.
 */
export function defaultQuoteKind(items: readonly Pick<ShopItem, "kind" | "subtype" | "status">[] | undefined, stored: string | null): KindPick {
  try {
    const last = stored ? (JSON.parse(stored) as Partial<KindPick>) : null;
    if (validPick(last)) return { kind: last.kind, subtype: last.subtype };
  } catch {
    // A stored value from an older build that isn't JSON: fall through to the shop's items.
  }
  const counts = new Map<string, number>();
  for (const it of items ?? []) {
    if (it.status !== "live" || !validPick(it)) continue;
    const k = `${it.kind}|${it.subtype}`;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  let best: KindPick | null = null;
  let bestN = 0;
  for (const [k, n] of counts) {
    if (n > bestN) {
      const [kind, subtype] = k.split("|");
      best = { kind: kind as ShopItemKind, subtype };
      bestN = n;
    }
  }
  return best ?? { kind: "made", subtype: SHOP_ITEM_TYPES.made[0] };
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
  // SHO-345: the shop's own items (the dashboard already reads them, so this is the cached copy).
  const items = useQuery({ queryKey: ["shops", "items", shopId], queryFn: () => fetchShopItems(shopId) });
  const [picked, setPicked] = useState<KindPick | null>(null);
  const { kind, subtype } = picked ?? defaultQuoteKind(items.data, safeStorage.getItem(LAST_QUOTE_KIND_KEY));
  const setKind = (k: ShopItemKind) => setPicked({ kind: k, subtype: SHOP_ITEM_TYPES[k][0] });
  const setSubtype = (st: string) => setPicked({ kind, subtype: st });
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
      await quoteCustomRequest({ requestId, cents: cents as number, note, subtype, statements: need, readyFrom });
    },
    onSuccess: () => {
      safeStorage.setItem(LAST_QUOTE_KIND_KEY, JSON.stringify({ kind, subtype }));
      toast("Price sent. The buyer has 7 days to order it; you then accept the order within 24 hours.");
      onDone();
    },
    onError: (err) => toast.error(shopsErrorMessage(err)),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["shops", "custom-requests"] });
      void qc.invalidateQueries({ queryKey: ["shops", "cottage"] });
    },
  });

  const allTicked = need.every((k) => ticked.includes(k));
  const canSend = priceOk && readyFromOk && allTicked && note.length <= NOTE_MAX && !cottageUnknown && !cottageReached
    && (!cottageNeedsTick || underCap) && !send.isPending;
  const id = (s: string) => `quote-${requestId}-${s}`;

  return (
    <div className="space-y-3 border-t border-border pt-3" data-testid="shop-custom-quote-form">
      <div className="space-y-1.5">
        <Label htmlFor={id("kind")}>What kind of order</Label>
        <NativeSelect
          id={id("kind")}
          value={kind}
          onChange={(e) => {
            setKind(e.target.value as ShopItemKind);
            setTicked([]);
          }}
        >
          {CUSTOM_QUOTE_KINDS.map((k) => (
            <option key={k} value={k}>{SHOP_ITEM_KIND_LABEL[k]}</option>
          ))}
        </NativeSelect>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={id("type")}>Type</Label>
        <NativeSelect
          id={id("type")}
          value={subtype}
          onChange={(e) => {
            setSubtype(e.target.value);
            setTicked([]);
          }}
        >
          {SHOP_ITEM_TYPES[kind].map((t) => (
            <option key={t} value={t}>{SHOP_ITEM_TYPE_LABEL[t] ?? t}</option>
          ))}
        </NativeSelect>
        {serviceTypeHint(kind, subtype) && <p className="text-ds-11 text-muted-foreground">{serviceTypeHint(kind, subtype)}</p>}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={id("price")}>Price (dollars)</Label>
        <Input id={id("price")} inputMode="decimal" value={price} placeholder="40" onChange={(e) => setPrice(e.target.value)}
          aria-invalid={price !== "" && !priceOk} aria-describedby={id("price-help")} />
        <p id={id("price-help")} className="text-ds-11 text-muted-foreground">
          {/* SHO-344 (fix queue 12-15): the finding asked to name the service fee here; members never see a fee name (owner
              10-25, membersSeeNoFeeWords), so the line keeps to the price and the tax. */}
          {`From $1 to ${dollars(SHOP_ITEM_MAX_PRICE_CENTS)}. The buyer's total adds any sales tax.`}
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
        <Label htmlFor={id("note")}>Note for the buyer (optional)</Label>
        <Textarea id={id("note")} value={note} maxLength={NOTE_MAX} onChange={(e) => setNote(e.target.value)}
          placeholder="What's included, and how long it takes" />
        <p className="text-ds-11 text-muted-foreground">{note.length}/{NOTE_MAX}. No phone numbers, emails or links.</p>
      </div>
      <fieldset className="space-y-2">
        <legend className="text-ds-13 font-medium">Before you send a price, confirm</legend>
        {need.map((k) => (
          <div key={k} className="flex items-start gap-2">
            <Checkbox
              id={id(`stmt-${k}`)}
              checked={ticked.includes(k)}
              onCheckedChange={(v) => setTicked((t) => (v === true ? [...t, k] : t.filter((x) => x !== k)))}
            />
            <Label htmlFor={id(`stmt-${k}`)} className="block min-h-11 flex-1 font-normal leading-snug">{SHOP_ITEM_STATEMENTS[k]}</Label>
          </div>
        ))}
        {cottageNeedsTick && (
          <div className="flex items-start gap-2">
            <Checkbox id={id("stmt-cottage")} checked={underCap} onCheckedChange={(v) => setUnderCap(v === true)} />
            <Label htmlFor={id("stmt-cottage")} className="block min-h-11 flex-1 font-normal leading-snug">
              {`My home-kitchen food sales this year, in the app and outside it, are under ${dollars(cottage.data?.cap_cents ?? 0)} (the Louisiana limit).`}
            </Label>
          </div>
        )}
        {cottageReached && (
          <p className="text-ds-11 text-destructive-ink">You've reached this year's home-kitchen limit. Home-kitchen prices can be sent again in January.</p>
        )}
        {kind === "home_food" && cottage.isError && (
          <p className="text-ds-11 text-destructive-ink">{shopsErrorMessage(cottage.error)}</p>
        )}
      </fieldset>
      {/* SHO-344: Send price is greyed while this year's home-kitchen total loads; say why. */}
      {kind === "home_food" && cottage.isLoading && (
        <p className="text-ds-11 text-muted-foreground" role="status">Checking this year's home-kitchen total…</p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={send.isPending} onClick={onDone}>Cancel</Button>
        <Button type="button" className="btn-grad-primary" disabled={!canSend} onClick={() => send.mutate()}>
          {send.isPending ? "Sending…" : "Send price"}
        </Button>
      </div>
    </div>
  );
}
