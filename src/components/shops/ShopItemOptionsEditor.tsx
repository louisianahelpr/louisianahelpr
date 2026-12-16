/**
 * The owner's option lists for one saved item (Shops variants, owner 11-05 answer 4; 20261106165310): up to 3 lists
 * (Size, Scent), each with up to 10 choices, and one price, stock and on/off for every combination. Saved as one set
 * by shops_set_item_variants, which holds every limit; while an item has lists, its card shows the lowest price
 * ("From $X") and the summed stock.
 */
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { SHOP_ITEM_MAX_PRICE_CENTS, shopsErrorMessage } from "@/lib/shops/errors";
import { formatItemPrice, priceBoxText } from "@/lib/shops/items";
import { useLanguage } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enShopsBrowse";
import {
  combinations,
  fetchItemOptions,
  MAX_OPTION_LISTS,
  MAX_OPTION_VALUES,
  MAX_VARIANTS,
  saveItemOptions,
  variantLabel,
  type ShopItemOptions,
} from "@/lib/shops/variants";

/** S042 (Shops audit 11-12): "$1,200" or "1,200" is 120000 cents, as the item editor reads a price. */
export const optionPriceCents = (s: string) => Math.round(Number(s.replace(/[$,\s]/g, "")) * 100);
/** The words under a combination's price when the server would refuse it ($1 to $5,000), else null. */
/**
 * S2-009 (Shops audit 2): stock is a whole number from 0 to 9999, or empty (made to order). The box allowed 2.5,
 * which the server refused with a message about prices.
 */
/**
 * SHO-366 (fix queue 12-15): what the item keeps once its options are removed. The rollup (shop_items_variant_rollup)
 * set its price to the lowest active combination and its stock to their sum (none if any is made to order), and
 * clearing leaves both as they are, so the confirm says those exact values.
 */
export function keptAfterClear(initial: ShopItemOptions | undefined): { priceCents: number; stock: number | null } | null {
  const active = (initial?.variants ?? []).filter((v) => v.active);
  if (active.length === 0) return null;
  const priceCents = Math.min(...active.map((v) => v.price_cents));
  const stock = active.some((v) => v.stock_count == null) ? null : Math.min(9999, active.reduce((n, v) => n + (v.stock_count ?? 0), 0));
  return { priceCents, stock };
}

export function optionStockProblem(s: string): string | null {
  const t = s.trim();
  if (t === "") return null;
  if (!/^\d+$/.test(t) || Number(t) > 9999) return wordInLang("sed.io.stockWhole", "A whole number from 0 to 9999, or leave it empty.");
  return null;
}

/**
 * S2-009: the price sent for a row. A switched-off row is never sold, but the server still checks its price ($1 to
 * the most), so a switched-off row with a price that wouldn't pass sends the item's own price instead of failing the
 * whole save with a toast that names no row.
 */
export function optionRowPriceCents(r: { price: string; active: boolean }, basePriceCents: number): number {
  if (r.active || optionPriceProblem(r.price) === null) return optionPriceCents(r.price);
  return basePriceCents;
}

export function optionPriceProblem(s: string): string | null {
  const c = optionPriceCents(s);
  if (s.trim() === "" || !Number.isFinite(c)) return wordInLang("sed.io.typePrice", "Type a price, like 12.50.");
  if (c < 100 || c > SHOP_ITEM_MAX_PRICE_CENTS) {
    const max = (SHOP_ITEM_MAX_PRICE_CENTS / 100).toLocaleString("en-US");
    return wordInLang("sed.io.priceRange", `From $1 to $${max}.`, { max });
  }
  return null;
}

interface ListDraft { name: string; values: string }
interface RowDraft { price: string; stock: string; active: boolean }

/** "Small, Large ,small" -> ["Small", "Large"]: trimmed, blanks and repeats dropped. */
export function splitChoices(s: string): string[] {
  const out: string[] = [];
  for (const raw of s.split(",")) {
    const v = raw.trim();
    if (v && !out.some((x) => x.toLowerCase() === v.toLowerCase())) out.push(v);
  }
  return out;
}

function draftsFrom(opts: ShopItemOptions | undefined): { lists: ListDraft[]; rows: Record<string, RowDraft> } {
  if (!opts) return { lists: [], rows: {} };
  const lists = opts.option_names.map((name, i) => ({
    name,
    values: [...new Set(opts.variants.map((v) => v.values[i]))].join(", "),
  }));
  const rows: Record<string, RowDraft> = {};
  for (const v of opts.variants) {
    rows[variantLabel(v.values)] = { price: priceBoxText(v.price_cents), stock: v.stock_count == null ? "" : String(v.stock_count), active: v.active };
  }
  return { lists, rows };
}

export default function ShopItemOptionsEditor({ shopId, itemId, basePriceCents, onDirtyChange, noStock = false }: {
  shopId: string; itemId: string; basePriceCents: number;
  /** SHO-110: a rental has no stock count, per combination too (20261206180247). */
  noStock?: boolean;
  /** SHO-109 (12-03): true while typed options are not saved yet (the item editor holds Publish). */
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const qc = useQueryClient();
  const options = useQuery({ queryKey: ["shops", "item-options", shopId], queryFn: () => fetchItemOptions(shopId) });
  if (options.isLoading) return null;
  if (options.isError) {
    return (
      <div role="alert" className="space-y-2">
        <p className="text-ds-13">{shopsErrorMessage(options.error)}</p>
        <Button type="button" variant="outline" size="sm" onClick={() => void options.refetch()}>{wordInLang("sed.tryAgain", "Try again")}</Button>
      </div>
    );
  }
  return (
    <OptionsForm
      key={itemId}
      itemId={itemId}
      basePriceCents={basePriceCents}
      initial={options.data?.get(itemId)}
      onDirtyChange={onDirtyChange}
      noStock={noStock}
      onSaved={async () => {
        void qc.invalidateQueries({ queryKey: ["shops", "items"] });
        await qc.invalidateQueries({ queryKey: ["shops", "item-options", shopId] });
        // SHO-111: the saved options as the server now holds them, so the form starts again from them.
        return qc.getQueryData<Map<string, ShopItemOptions>>(["shops", "item-options", shopId])?.get(itemId);
      }}
    />
  );
}

function OptionsForm({ itemId, basePriceCents, initial, onSaved, onDirtyChange, noStock }: {
  itemId: string; basePriceCents: number; initial: ShopItemOptions | undefined;
  onSaved: () => Promise<ShopItemOptions | undefined>;
  onDirtyChange?: (dirty: boolean) => void; noStock: boolean;
}) {
  const { t: tr } = useLanguage();
  const start = useMemo(() => draftsFrom(initial), [initial]);
  const clearKeeps = keptAfterClear(initial);
  const [lists, setLists] = useState<ListDraft[]>(start.lists);
  const [rows, setRows] = useState<Record<string, RowDraft>>(start.rows);
  // SHO-111: each combination's count as this form loaded it; the server keeps a count an order moved since.
  const [loaded, setLoaded] = useState<Record<string, RowDraft>>(start.rows);
  const expectedStock = (values: string[]) => {
    const was = loaded[variantLabel(values)];
    return was === undefined ? undefined : was.stock.trim() === "" ? null : Number(was.stock);
  };
  const [confirmRemove, setConfirmRemove] = useState(false);
  const parsed = lists.map((l) => splitChoices(l.values));
  const combos = lists.length > 0 && parsed.every((p) => p.length > 0) ? combinations(parsed) : [];
  const tooMany = combos.length > MAX_VARIANTS || parsed.some((p) => p.length > MAX_OPTION_VALUES);
  const rowFor = (values: string[]): RowDraft =>
    rows[variantLabel(values)] ?? { price: priceBoxText(basePriceCents), stock: "", active: true };
  const setRow = (values: string[], patch: Partial<RowDraft>) =>
    setRows((r) => ({ ...r, [variantLabel(values)]: { ...rowFor(values), ...patch } }));
  // SHO-109 (12-03): what Save would send, compared with what is saved. A blank new list is not a change.
  const sends = (ls: ListDraft[], rs: Record<string, RowDraft>) => {
    const kept = ls.filter((l) => l.name.trim() || l.values.trim());
    const vals = kept.map((l) => splitChoices(l.values));
    const all = kept.length > 0 && vals.every((p) => p.length > 0) ? combinations(vals) : [];
    return JSON.stringify([kept.map((l) => l.name.trim()), vals, all.map((values) => {
      const r = rs[variantLabel(values)] ?? { price: priceBoxText(basePriceCents), stock: "", active: true };
      return [r.price.trim(), r.stock.trim(), r.active];
    })]);
  };
  const dirty = sends(lists, rows) !== sends(start.lists, start.rows);
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  const save = useMutation({
    mutationFn: async (clear: boolean) => {
      if (clear) return saveItemOptions(itemId, [], []);
      return saveItemOptions(itemId, lists.map((l) => l.name.trim()), combos.map((values) => {
        const r = rowFor(values);
        return {
          values,
          price_cents: optionRowPriceCents(r, basePriceCents),
          stock_count: noStock || r.stock.trim() === "" ? null : Number(r.stock),
          active: r.active,
          expected_stock: expectedStock(values),
        };
      }));
    },
    onSuccess: (held, clear) => {
      // toast() renders; toast.info would be a no-op (src/lib/toastPolicy.ts), and the seller must hear the item is hidden.
      if (held) toast(wordInLang("sed.io.savedHeld", "Options saved. A word in them needs a quick check, so the item is hidden until Louisiana Helpr looks at it."));
      // SHO-378: an ordinary save says so too, so the seller knows the press worked.
      else toast(wordInLang("sed.io.saved", "Options saved."));
      if (clear) { setLists([]); setRows({}); }
      void onSaved().then((fresh) => {
        if (clear) return;
        const next = draftsFrom(fresh);
        setLists(next.lists);
        setRows(next.rows);
        setLoaded(next.rows);
      });
    },
    onError: (err) => toast.error(shopsErrorMessage(err)),
  });

  return (
    <section className="space-y-3 rounded-2xl border border-border p-4" aria-labelledby="item-options-title">
      <div className="space-y-1">
        <h4 id="item-options-title" className="text-ds-13 font-semibold">{wordInLang("sed.io.title", "Options (optional)")}</h4>
        <p className="text-ds-11 text-muted-foreground">
          {noStock
            ? tr("shb.options.rentalHint")
            : wordInLang("sed.io.hint", "Like Size or Scent. Each combination gets its own price and stock, and buyers pick one when they order.")}
        </p>
      </div>

      {lists.map((l, i) => (
        <div key={i} className="grid gap-2 sm:grid-cols-[10rem_1fr_auto] sm:items-end">
          <div className="space-y-1">
            <Label htmlFor={`option-name-${i}`}>{wordInLang("sed.io.name", "Option name")}</Label>
            <Input id={`option-name-${i}`} value={l.name} maxLength={30} placeholder={wordInLang("sed.io.namePh", "Size")}
              onChange={(e) => setLists((ls) => ls.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`option-values-${i}`}>{wordInLang("sed.io.values", "Choices, separated by commas")}</Label>
            <Input id={`option-values-${i}`} value={l.values} placeholder={wordInLang("sed.io.valuesPh", "Small, Medium, Large")}
              onChange={(e) => setLists((ls) => ls.map((x, j) => (j === i ? { ...x, values: e.target.value } : x)))} />
          </div>
          <Button type="button" variant="ghost" size="sm" onClick={() => setLists((ls) => ls.filter((_, j) => j !== i))}>
            {wordInLang("sed.io.remove", "Remove")}
          </Button>
        </div>
      ))}
      {lists.length < MAX_OPTION_LISTS && (
        <Button type="button" variant="outline" size="sm" onClick={() => setLists((ls) => [...ls, { name: "", values: "" }])}>
          {wordInLang("sed.io.addList", "Add an option list")}
        </Button>
      )}

      {tooMany && (
        <p role="alert" className="text-ds-13">
          {wordInLang("sed.io.tooMany", `Up to ${MAX_OPTION_VALUES} choices in a list and ${MAX_VARIANTS} combinations in all.`, { values: MAX_OPTION_VALUES, variants: MAX_VARIANTS })}
        </p>
      )}
      {combos.length > 0 && !tooMany && (
        <ul className="space-y-2" aria-label={wordInLang("sed.io.combos", "Combinations")}>
          {combos.map((values) => {
            const label = variantLabel(values);
            const r = rowFor(values);
            const key = label.replace(/[^A-Za-z0-9]+/g, "-");
            const priceProblem = r.active ? optionPriceProblem(r.price) : null;
            const stockProblem = noStock ? null : optionStockProblem(r.stock);
            return (
              <li key={label} className={`grid ${noStock ? "grid-cols-[1fr_5rem]" : "grid-cols-[1fr_5rem_5rem]"} items-end gap-2`}>
                <div className="flex items-center gap-2 pb-3">
                  <Checkbox id={`combo-on-${key}`} checked={r.active} onCheckedChange={(v) => setRow(values, { active: v === true })} />
                  <Label htmlFor={`combo-on-${key}`} className="flex min-h-11 flex-1 items-center [overflow-wrap:anywhere]">{label}</Label>
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`combo-price-${key}`} className="text-ds-11">{wordInLang("sed.io.price", "Price ($)")}</Label>
                  <Input id={`combo-price-${key}`} inputMode="decimal" value={r.price} onChange={(e) => setRow(values, { price: e.target.value })}
                    aria-invalid={priceProblem ? true : undefined} aria-describedby={priceProblem ? `combo-price-err-${key}` : undefined} />
                  {priceProblem && <p id={`combo-price-err-${key}`} className="text-ds-11 text-destructive-ink">{priceProblem}</p>}
                </div>
                {!noStock && <div className="space-y-1">
                  <Label htmlFor={`combo-stock-${key}`} className="text-ds-11">{wordInLang("sed.io.stock", "Stock")}</Label>
                  <Input id={`combo-stock-${key}`} type="number" inputMode="numeric" min={0} max={9999} step={1} value={r.stock} placeholder={wordInLang("sed.io.stockPh", "Made to order")}
                    onChange={(e) => setRow(values, { stock: e.target.value })}
                    aria-invalid={stockProblem ? true : undefined} aria-describedby={stockProblem ? `combo-stock-err-${key}` : undefined} />
                  {stockProblem && <p id={`combo-stock-err-${key}`} className="text-ds-11 text-destructive-ink">{stockProblem}</p>}
                </div>}
              </li>
            );
          })}
        </ul>
      )}

      <div className="flex flex-wrap gap-2">
        {lists.length > 0 && (
          <Button type="button" variant="outline" disabled={save.isPending || combos.length === 0 || tooMany || combos.some((v) => { const row = rowFor(v); return (row.active && optionPriceProblem(row.price) !== null) || (!noStock && optionStockProblem(row.stock) !== null); })} onClick={() => save.mutate(false)}>
            {save.isPending ? wordInLang("sed.io.saving", "Saving…") : wordInLang("sed.io.save", "Save options")}
          </Button>
        )}
        {initial && (
          <Button type="button" variant="ghost" disabled={save.isPending} onClick={() => setConfirmRemove(true)}>
            {wordInLang("sed.io.removeAll", "Remove all options")}
          </Button>
        )}
      </div>
      {!noStock && <p className="text-ds-11 text-muted-foreground">{wordInLang("sed.io.stockBlank", "Leave stock blank if you make each one to order.")}</p>}
      {/* S2-014 (Shops audit 2): removing every combination asks first. */}
      <BrandConfirmDialog
        open={confirmRemove}
        onOpenChange={setConfirmRemove}
        title={wordInLang("sed.io.confirmTitle", "Remove all options?")}
        description={clearKeeps
          ? clearKeeps.stock == null
            ? wordInLang("sed.io.confirmKeepsMade", `Every combination is deleted. The item keeps one price, ${formatItemPrice(clearKeeps.priceCents)} (its lowest combination's), made to order. Change it on this item after.`, { price: formatItemPrice(clearKeeps.priceCents) })
            : wordInLang("sed.io.confirmKeeps", `Every combination is deleted. The item keeps one price, ${formatItemPrice(clearKeeps.priceCents)} (its lowest combination's), and ${clearKeeps.stock} in stock (all of them together). Change them on this item after.`, { price: formatItemPrice(clearKeeps.priceCents), n: clearKeeps.stock })
          : wordInLang("sed.io.confirmBody", "Every combination and its price and stock is deleted. The item goes back to one price.")}
        primaryLabel={wordInLang("sed.io.removeAll", "Remove all options")}
        onPrimary={() => { setConfirmRemove(false); save.mutate(true); }}
        secondaryLabel={wordInLang("sed.io.keep", "Keep them")}
      />
    </section>
  );
}
