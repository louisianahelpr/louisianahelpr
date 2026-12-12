import { NativeRadio } from "@/components/ui/NativeRadio";
import { useFeature } from "@/hooks/useFeature";
import { t as tr } from "@/lib/i18n/language";
import "@/lib/i18n/enSellForm";
import type { SellerHandover } from "@/lib/declutter/api";
import type { MsgKey } from "@/lib/i18n/en";

/** V-237 (fix queue 12-03, Q3-38): how buyers get a first seller's things, asked before the address. */
export type SetupWay = Extract<SellerHandover, "porch" | "meetup" | "seller_delivery">;

const WAYS: readonly { way: SetupWay; key: MsgKey }[] = [
  { way: "porch", key: "sf.fs.wayHome" },
  { way: "meetup", key: "sf.fs.wayMeetup" },
  { way: "seller_delivery", key: "sf.fs.wayDeliver" },
];

export function SellerSetupWays({ value, onChange }: { value: SetupWay; onChange: (w: SetupWay) => void }) {
  // Like every other place that offers it: "I'll deliver" shows only while seller delivery is open to this member.
  const sellerDeliveryOpen = useFeature("declutter_seller_delivery");
  const shown = WAYS.filter((w) => w.way !== "seller_delivery" || sellerDeliveryOpen);
  return (
    <fieldset className="space-y-2 rounded-[20px] border border-border bg-card p-4" data-setup-ways="">
      <legend className="px-1 text-ds-15 font-semibold text-foreground">{tr("sf.fs.waysTitle")}</legend>
      {shown.map(({ way, key }) => (
        <label key={way} className="flex min-h-[44px] items-start gap-3 text-ds-15 text-foreground">
          <NativeRadio name="setup-way" className="mt-1" checked={value === way} onChange={() => onChange(way)} data-setup-way={way} />
          <span>{tr(key)}</span>
        </label>
      ))}
    </fieldset>
  );
}
