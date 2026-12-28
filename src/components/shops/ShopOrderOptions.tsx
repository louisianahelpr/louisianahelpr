/**
 * One item with option lists in the order sheet (Shops variants, 20261106165310): one dropdown per list, the picked
 * combination's own price and stock, and a stepper for it. Several combinations of one item can go in one order: the
 * ones already picked are listed under it. The server prices and stock-checks the combination itself
 * (shops_request_order); nothing here is the protection.
 */
import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { NativeSelect } from "@/components/ui/select";
import { formatItemPrice, type ShopItem } from "@/lib/shops/items";
import { findVariant, listValues, variantLabel, type ShopItemOptions, type ShopVariant } from "@/lib/shops/variants";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopOrders";

import { lineKey } from "./shopCart";

/** How many of one order line (a plain item, or one combination). */
export function QuantityStepper({ label, max, value, onChange }: { label: string; max: number; value: number; onChange: (n: number) => void }) {
  const { t } = useLanguage();
  return (
    <div className="flex items-center gap-2" role="group" aria-label={t("sho.opt.howMany", { item: label })}>
      <Button type="button" size="iconMd" variant="outline" aria-label={t("sho.opt.less", { item: label })} disabled={value <= 0} onClick={() => onChange(value - 1)}>
        <Minus className="h-4 w-4" aria-hidden />
      </Button>
      <span className="w-6 text-center text-ds-13 font-semibold" aria-live="polite">{value}</span>
      <Button type="button" size="iconMd" variant="outline" aria-label={t("sho.opt.more", { item: label })} disabled={value >= max} onClick={() => onChange(value + 1)}>
        <Plus className="h-4 w-4" aria-hidden />
      </Button>
    </div>
  );
}

const hasStock = (v: ShopVariant) => v.stock_count == null || v.stock_count > 0;

/** SHO-371: where the lists start: the first combination still in stock (else each list's first value, as before). */
export function firstPick(options: ShopItemOptions): string[] {
  const live = options.variants.find((v) => v.active && v.values.length === options.option_names.length && hasStock(v));
  return live ? [...live.values] : options.option_names.map((_, i) => listValues(options, i)[0] ?? "");
}

/** SHO-371: a choice is sold out when every offered combination with it and the other current picks is sold out. */
export function choiceSoldOut(options: ShopItemOptions, picked: string[], index: number, value: string): boolean {
  const withIt = options.variants.filter((v) => v.active && v.values[index] === value
    && v.values.every((x, j) => j === index || x === picked[j]));
  return withIt.length > 0 && withIt.every((v) => !hasStock(v));
}

/** SSH-05: the combination this item's order already holds (so the sheet opens on what the buyer chose), or null. */
function chosenPick(options: ShopItemOptions, itemId: string, qty: Record<string, number>): string[] | null {
  const v = options.variants.find((x) => x.active && (qty[lineKey(itemId, x.id)] ?? 0) > 0);
  return v ? [...v.values] : null;
}

/** SSH-05: one chosen combination in "Your order": its own name, price, number and Remove. */
export function OrderedOptionLine({ item, variant, count, maxPerLine, onQty }: {
  item: ShopItem;
  variant: ShopVariant;
  count: number;
  maxPerLine: number;
  onQty: (n: number) => void;
}) {
  const { t } = useLanguage();
  const name = `${item.title} (${variantLabel(variant.values)})`;
  return (
    <li className="flex items-center justify-between gap-3" data-order-item={item.id} data-testid="shop-order-option-line">
      <div className="min-w-0">
        <p className="text-ds-13 font-semibold [overflow-wrap:anywhere]">{item.title}</p>
        <p className="text-ds-13 [overflow-wrap:anywhere]">{variantLabel(variant.values)}</p>
        <p className="text-ds-11 text-muted-foreground">{t("sho.sheet.each", { price: formatItemPrice(variant.price_cents) })}</p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <QuantityStepper label={name} max={variant.stock_count == null ? maxPerLine : Math.min(maxPerLine, variant.stock_count)} value={count} onChange={onQty} />
        <InlineTextButton className="tap-44 text-ds-11" onClick={() => onQty(0)} aria-label={t("sho.sheet.removeItem", { item: name })}>
          {t("sho.sheet.remove")}
        </InlineTextButton>
      </div>
    </li>
  );
}

export default function ShopOrderOptions({ item, options, qty, maxPerLine, onQty, locked = false }: {
  item: ShopItem;
  options: ShopItemOptions;
  qty: Record<string, number>;
  maxPerLine: number;
  /** SHO-204: a preorder is in the order, so this item is ordered separately (no stepper, the reason instead). */
  locked?: boolean;
  onQty: (key: string, n: number) => void;
}) {
  const { t } = useLanguage();
  const [picked, setPicked] = useState<string[]>(() => chosenPick(options, item.id, qty) ?? firstPick(options));
  const variant = findVariant(options, picked);
  const inStock = variant && (variant.stock_count == null || variant.stock_count > 0);
  const others = options.variants.filter((v) => v.id !== variant?.id && (qty[lineKey(item.id, v.id)] ?? 0) > 0);
  return (
    <li className="space-y-2" data-testid="shop-order-options" data-order-item={item.id}>
      <p className="text-ds-13 font-semibold [overflow-wrap:anywhere]">{item.title}</p>
      <div className="grid grid-cols-2 gap-2">
        {options.option_names.map((name, i) => (
          // S2-029: each list's name shows above its select ("Scent", "Size"), not only in the aria-label.
          <label key={name} className="block min-w-0 space-y-1">
            <span className="block truncate text-ds-11 font-medium text-muted-foreground" aria-hidden data-option-name="">{name}</span>
            <NativeSelect
              aria-label={t("sho.opt.for", { name, item: item.title })}
              value={picked[i]}
              onChange={(e) => setPicked((p) => p.map((x, j) => (j === i ? e.target.value : x)))}
            >
              {/* SHO-371: sold-out choices are marked, and stay selectable. */}
              {listValues(options, i).map((v) => (
                <option key={v} value={v}>{choiceSoldOut(options, picked, i, v) ? t("sho.opt.soldOutChoice", { value: v }) : v}</option>
              ))}
            </NativeSelect>
          </label>
        ))}
      </div>
      <div className="flex items-center justify-between gap-3">
        <p className="text-ds-11 text-muted-foreground">
          {!variant ? t("sho.opt.notOffered") : !inStock ? t("sho.opt.soldOutIn", { choice: variantLabel(variant.values) }) : t("sho.sheet.each", { price: formatItemPrice(variant.price_cents) })}
        </p>
        {locked ? (
          <p className="text-ds-11 text-muted-foreground" data-testid="shop-order-options-locked">{t("sho.sheet.notWithPreorder")}</p>
        ) : variant && inStock && (
          <QuantityStepper
            label={`${item.title} (${variantLabel(variant.values)})`}
            max={variant.stock_count == null ? maxPerLine : Math.min(maxPerLine, variant.stock_count)}
            value={qty[lineKey(item.id, variant.id)] ?? 0}
            onChange={(n) => onQty(lineKey(item.id, variant.id), n)}
          />
        )}
      </div>
      {others.length > 0 && (
        <p className="text-ds-11 text-muted-foreground">
          {t("sho.opt.also", { list: others.map((v) => `${variantLabel(v.values)} × ${qty[lineKey(item.id, v.id)]}`).join(", ") })}
        </p>
      )}
    </li>
  );
}
