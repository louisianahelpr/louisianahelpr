/**
 * The shop's category in one tap (audit 11-10 F7): the most common kinds of shop first as buttons, then "More" for the
 * full two-step list (the fixed list, L54). A category outside the common few opens straight into the full list with
 * it chosen. The value is the category's own slug, as before.
 */
import { useState } from "react";
import { cn } from "@/lib/utils";
import { TwoStepCategoryPicker } from "@/components/ui/TwoStepCategoryPicker";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopEdit";
import type { KeyboardEvent } from "react";
import type { MsgKey } from "@/lib/i18n/en";

/**
 * The common kinds of shop (audit 11-10 F7). Only those on the server's list show. SHO-054: Plants and garden left the
 * one-tap row (plants can't be listed yet: plant dealer permit, owner L11-L12); Jewelry took its place.
 */
const COMMON_SHOP_CATEGORIES = ["bakery", "crafts_gifts", "jewelry", "cleaning", "lawn_landscaping"] as const;

/**
 * SHO-054: a category whose usual items the item check turns down today (shop_item_text_flag, newest 20261206180247)
 * says so under the picker, before the owner builds a shop around them. Words follow the check exactly: plants and
 * cut flowers (plant dealer permit), soap and skin products, and meat or fish in home-kitchen food (health permit).
 */
const CATEGORY_NOTE: Readonly<Record<string, MsgKey>> = {
  plants_garden: "sed.catNote.plants",
  florist: "sed.catNote.plants",
  // SMA-08: every made item asks "I made this myself", so a boutique of bought stock could list nothing.
  boutique: "sed.catNote.boutique",
  candles_soap: "sed.catNote.soap",
  crawfish_seafood: "sed.catNote.meat",
  bbq: "sed.catNote.meat",
  meal_prep: "sed.catNote.meat",
  catering: "sed.catNote.meat",
};

interface Group { slug: string; label: string; items: { slug: string; label: string }[] }

export function ShopCategoryQuickPick({ id, value, onChange, groups, invalid, describedBy }: {
  id: string;
  value: string;
  onChange: (slug: string) => void;
  groups: Group[];
  invalid?: boolean;
  describedBy?: string;
}) {
  const { t } = useLanguage();
  const all = groups.flatMap((g) => g.items);
  const common = COMMON_SHOP_CATEGORIES.map((slug) => all.find((c) => c.slug === slug)).filter((c): c is Group["items"][number] => !!c);
  const isCommon = common.some((c) => c.slug === value);
  const [more, setMore] = useState(!!value && !isCommon);
  // SHO-054: "More" folds when tapped, even with a category from the full list chosen, so aria-expanded says what shows.
  const showMore = more;
  const note = CATEGORY_NOTE[value];
  // SHO-054: the radios move with Left/Right/Home/End (one tab stop: the chosen one, else the first), and choose as they go.
  const focusIndex = Math.max(0, common.findIndex((c) => c.slug === value));
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const radios = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    const at = radios.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0 || radios.length === 0) return;
    const last = radios.length - 1;
    const next = e.key === "ArrowRight" || e.key === "ArrowDown" ? (at === last ? 0 : at + 1)
      : e.key === "ArrowLeft" || e.key === "ArrowUp" ? (at === 0 ? last : at - 1)
      : e.key === "Home" ? 0 : e.key === "End" ? last : -1;
    if (next < 0) return;
    e.preventDefault();
    radios[next].focus();
    setMore(false);
    onChange(common[next].slug);
  };

  return (
    <div className="space-y-2">
      <div id={id} tabIndex={-1} role="radiogroup" aria-label={t("sed.category")} aria-invalid={invalid || undefined} aria-describedby={describedBy}
        className="flex flex-wrap gap-2" onKeyDown={onKey}>
        {common.map((c, i) => {
          const on = value === c.slug;
          return (
            <button key={c.slug} type="button" role="radio" aria-checked={on} tabIndex={i === focusIndex ? 0 : -1}
              className={cn("min-h-11 rounded-full border px-4 text-ds-13", on ? "btn-grad-primary border-transparent" : "border-border bg-card text-foreground")}
              onClick={() => { setMore(false); onChange(c.slug); }}>
              {c.label}
            </button>
          );
        })}
        <button type="button" aria-expanded={showMore}
          className={cn("min-h-11 rounded-full border px-4 text-ds-13", showMore ? "border-primary text-foreground" : "border-border bg-card text-foreground")}
          onClick={() => setMore((m) => !m)}>
          {t("sed.more")}
        </button>
      </div>
      {showMore && <TwoStepCategoryPicker id={`${id}-more`} value={isCommon ? "" : value} onChange={onChange} groups={groups} placeholder={t("sed.chooseCategory")} />}
      {note && <p className="text-ds-13 text-foreground" data-category-note={value}>{t(note)}</p>}
    </div>
  );
}
