/**
 * S2-038 (Shops audit 2): a signed-out visitor taps an item on a shared shop page and reads it (photos, price, what it
 * is, description) with one way in: "Sign up to order". Read-only; ordering is the member page's item sheet.
 * FTU-0884: signupTo is null while Shops is not open to everyone; the footer then says ordering opens soon.
 */
import { useNavigate } from "react-router-dom";
import { House, ShoppingBag } from "lucide-react";
import { Sheet, SheetContent, SheetFooter, SheetHero, SheetPrimaryAction, SheetSecondaryAction } from "@/components/ui/sheet";
import { focusSheetItself } from "@/components/declutter/focusSheetItself";
import { formatItemPrice, HOME_KITCHEN_NOTICE, readinessLabel, SHOP_ITEM_TYPE_LABEL } from "@/lib/shops/items";
import { shopWords } from "@/lib/shops/shopWords";
import { publicPhotoUrl, type PublicShop } from "@/lib/shops/publicShop";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";
import { hideUnopenedInApp } from "@/lib/hideUnopenedInApp";
import { PreorderCardLines } from "./ShopPreorderBits";

type PublicItem = PublicShop["items"][number];

export default function PublicShopItemSheet({ item, signupTo, signinTo, onClose }: {
  item: PublicItem | null; signupTo: string | null;
  /** SHO-185: an existing member signs in from the sheet and comes back to this shop. */
  signinTo?: string;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const { t } = useLanguage();
  return (
    <Sheet open={item !== null} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side="bottom" floor onOpenAutoFocus={focusSheetItself} className="max-h-[90dvh] overflow-y-auto" data-public-item-sheet="">
        {item && (
          <>
            <SheetHero title={item.title} />
            <div className="space-y-3 px-1 pb-2">
              {item.photos.length > 0 ? (
                <ul className="-mx-1 flex snap-x snap-mandatory gap-2 overflow-x-auto px-1" aria-label={t("shb.profile.photos")}>
                  {item.photos.map((p) => (
                    <li key={p.id} className="aspect-square w-[78%] shrink-0 snap-center overflow-hidden rounded-xl bg-muted sm:w-64">
                      <img src={publicPhotoUrl(p.id, "item", 640)} alt="" className="h-full w-full object-cover" />
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="flex aspect-[2/1] w-full items-center justify-center rounded-xl bg-muted">
                  <ShoppingBag className="h-8 w-8 text-muted-foreground" aria-hidden />
                </div>
              )}
              <div className="space-y-0.5">
                <p className="text-base font-bold">{item.has_options ? t("shb.sp.from", { price: formatItemPrice(item.price_cents) }) : formatItemPrice(item.price_cents)}</p>
                {/* SHO-171 / SHO-375: a preorder says so (ready-by, goal), as on a member's page, never "Ready the same day". */}
                {item.preorder ? (
                  <>
                    <p className="text-ds-11 text-muted-foreground">{shopWords(SHOP_ITEM_TYPE_LABEL[item.subtype] ?? t("shb.sp.item"))}</p>
                    <PreorderCardLines preorder={item.preorder} />
                  </>
                ) : (
                  <p className="text-ds-11 text-muted-foreground">{shopWords(SHOP_ITEM_TYPE_LABEL[item.subtype] ?? t("shb.sp.item"))} · {readinessLabel(item)}</p>
                )}
              </div>
              {item.description.trim() && <p className="whitespace-pre-line break-words text-ds-13">{item.description}</p>}
              {item.home_kitchen && (
                <p className="flex gap-1.5 text-ds-11 text-muted-foreground">
                  <House className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span>{HOME_KITCHEN_NOTICE}</span>
                </p>
              )}
            </div>
            {signupTo ? (
              <SheetFooter>
                {/* The secondary comes first in the DOM, as it sits first (left) on screen (WCAG 2.4.3, dialogShell). */}
                {signinTo && (
                  <SheetSecondaryAction type="button" onClick={() => navigate(signinTo)}>{t("shb.pub.signIn")}</SheetSecondaryAction>
                )}
                <SheetPrimaryAction type="button" onClick={() => navigate(signupTo)}>{t("shb.sp.signUpToOrder")}</SheetPrimaryAction>
              </SheetFooter>
            ) : (
              <>
                {/* FTU-0884: ordering isn't open to everyone yet, so signing up would not let them order: a note, no button.
                    SHO-032: the note never shows in the iPhone app (owner 10-31: nothing "coming soon" there). */}
                {!hideUnopenedInApp() && (
                  <p className="rounded-xl bg-muted/70 px-3 py-2.5 text-center text-ds-13 text-muted-foreground" data-public-item-soon="">
                    {t("shb.pub.opensSoon")}
                  </p>
                )}
                {signinTo && (
                  <SheetFooter>
                    <SheetSecondaryAction type="button" onClick={() => navigate(signinTo)}>{t("shb.pub.signIn")}</SheetSecondaryAction>
                  </SheetFooter>
                )}
              </>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
