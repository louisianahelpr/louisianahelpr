import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enShopEdit";

/**
 * S2-035 (Shops audit 2): a new item's first screen names the steps before Publish (moved out of ShopItemEditor,
 * size ratchet). SHO-140: the line counts the photos already picked.
 */
export function ShopItemNextSteps({ held, digital }: { held: readonly File[]; digital: boolean }) {
  return (
      <p className="text-ds-13 text-muted-foreground" data-testid="item-new-next-steps">
        {/* M10: a download also needs its file (shops_publish_item: 3 to 12 photos, and 1 to 5 files for digital). */}
        {/* SHO-140: the line counts the photos already picked. */}
        {held.length >= 3
          ? (digital
            ? wordInLang("sed.ie.nextHeldDigital", `Saves it as a draft with your ${held.length} photos. Next: add the file, tick the confirmations, then Publish.`, { n: held.length })
            : wordInLang("sed.ie.nextHeld", `Saves it as a draft with your ${held.length} photos. Next: tick the confirmations, then Publish.`, { n: held.length }))
          : held.length > 0
            ? (3 - held.length === 1
              ? wordInLang("sed.ie.nextMore1", `Saves it as a draft with your ${held.length} photos. Next: 1 more photo, then Publish.`, { n: held.length })
              : wordInLang("sed.ie.nextMore", `Saves it as a draft with your ${held.length} photo. Next: ${3 - held.length} more photos, then Publish.`, { n: held.length, more: 3 - held.length }))
            : digital ? wordInLang("sed.ie.nextDigital", "Saves it as a draft. Next: 3 or more photos and the file, then Publish.") : wordInLang("sed.ie.next", "Saves it as a draft. Next: 3 or more photos, then Publish.")}
      </p>
  );
}
