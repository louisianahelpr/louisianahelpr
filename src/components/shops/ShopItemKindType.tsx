import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/select";
import { SHOP_ITEM_KIND_LABEL, SHOP_ITEM_TYPE_LABEL, SHOP_ITEM_TYPES, serviceTypeHint, type ShopItemKind } from "@/lib/shops/items";
import { shopWords } from "@/lib/shops/shopWords";
import { wordInLang } from "@/lib/i18n/inLang";
import { useFeature } from "@/hooks/useFeature";
import "@/lib/i18n/enShopEdit";
import type { Dispatch, SetStateAction } from "react";
import type { Draft } from "./shopItemEditorInputs";

/**
 * The item's kind and type pickers (moved out of ShopItemEditor, size ratchet). A new pick clears the ticked
 * confirmations and counts as the owner's own choice (onPicked).
 */
export function ShopItemKindType({ d, setD, set, onPicked }: {
  d: Draft;
  setD: Dispatch<SetStateAction<Draft>>;
  set: <K extends keyof Draft>(k: K, v: Draft[K]) => void;
  onPicked: () => void;
}) {
  // SHO-359: a download can be picked only once its own switch is on; an item that already is one keeps its kind.
  const downloads = useFeature("shop_downloads");
  const kinds = (Object.keys(SHOP_ITEM_TYPES) as ShopItemKind[]).filter((k) => k !== "digital" || downloads || d.kind === "digital");
  return (
    <>
      <div className="space-y-1.5">
        <Label htmlFor="item-kind">{wordInLang("sed.ie.kind", "What kind of item")}</Label>
        <NativeSelect
          id="item-kind"
          
          value={d.kind}
          onChange={(e) => {
            const kind = e.target.value as ShopItemKind;
            // SHO-108: a service has no "ready now" count, so switching to one clears it.
            setD((x) => ({ ...x, kind, subtype: SHOP_ITEM_TYPES[kind][0], ...(kind === "service" || kind === "rental" ? { readyNow: false, stock: "" } : {}) }));
            onPicked();
          }}
        >
          {kinds.map((k) => (
            <option key={k} value={k}>{wordInLang(`sed.kind.${k}`, SHOP_ITEM_KIND_LABEL[k])}</option>
          ))}
        </NativeSelect>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="item-type">{wordInLang("sed.ie.type", "Type")}</Label>
        <NativeSelect
          id="item-type"
          
          value={d.subtype}
          onChange={(e) => {
            set("subtype", e.target.value);
            onPicked();
          }}
        >
          {SHOP_ITEM_TYPES[d.kind].map((t) => (
            <option key={t} value={t}>{shopWords(SHOP_ITEM_TYPE_LABEL[t] ?? t)}</option>
          ))}
        </NativeSelect>
        {serviceTypeHint(d.kind, d.subtype) && (
          <p className="text-ds-11 text-muted-foreground">{wordInLang("sed.ie.serviceHint", serviceTypeHint(d.kind, d.subtype) ?? "")}</p>
        )}
        {d.kind === "home_food" && (
          <p className="text-ds-11 text-muted-foreground">
            {wordInLang("sed.ie.homeFoodHint", "Only foods Louisiana allows from a home kitchen, with no meat or fish. Plate lunches and other foods that need a health permit can't be listed yet.")}
          </p>
        )}
      </div>
    </>
  );
}
