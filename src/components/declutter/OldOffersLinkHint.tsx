/**
 * FTUD-360: an old ?view=offers link (still in sent notices and emails) meant offers on either side; oldDeclutterView
 * opens the side with an offer waiting, else Selling. A member whose offer was on the other side landed on the wrong
 * one with no word about it. Under the tab it opened, one line names the other side with a button to it. Read once,
 * on the first paint (before DeclutterHomeView rewrites ?view= to ?tab=), and gone once the member changes tab.
 */
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclutter";

export function OldOffersLinkHint({ side }: { side: "buying" | "selling" }) {
  const [params, setParams] = useSearchParams();
  // The side this link opened: the hint belongs to that one visit of that tab only.
  const [openedOn, setOpenedOn] = useState(() => (params.get("view") === "offers" ? side : null));
  if (openedOn !== null && openedOn !== side) setOpenedOn(null);
  if (openedOn === null || openedOn !== side) return null;
  const other = side === "buying" ? "selling" : "buying";
  const go = () => setParams((p) => {
    const next = new URLSearchParams(p);
    next.delete("view");
    next.set("tab", other);
    return next;
  }, { replace: true });
  return (
    <p className="text-ds-13 text-muted-foreground" data-old-offers-hint={other}>
      {t(side === "buying" ? "decl.oldOffers.onSelling" : "decl.oldOffers.onBuying")}{" "}
      <Button type="button" variant="link" size="inlineTap" className="text-ds-13 font-semibold" onClick={go}>
        {t(side === "buying" ? "decl.oldOffers.goSelling" : "decl.oldOffers.goBuying")}
      </Button>
    </p>
  );
}
