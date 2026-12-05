import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { moneyViewFromSearch, type MoneyView } from "@/components/profile/earningsTab/MoneyViewSwitcher";

/**
 * Which half of Money is on screen (Earned by default, Spent on `?view=spent`, read once at mount and never written
 * back) and the scroll to the payout account. Lifted out of EarningsTab (componentSizeRatchet).
 *
 * FTU-1347 / FTU-0671: "Payout settings", "Check your bank details", "Set up payouts" and the failed-payout card's
 * "Update payout account" open the payout account itself (?tab=payment, ?focus=bank or #payout-account), not the top.
 * The scroll runs once per navigation that asks for it, as soon as `bankBlockReady` says that block is on screen.
 *
 * FTU-1371: with no ?view, a member who only spends opens on Spent. `viewDecided` stays false until OpenOnSpent
 * answers through `decideOpenView`; a tap on the switch (`chooseView`) wins.
 */
export function useMoneyOpenView(bankBlockReady: boolean) {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const [view, setView] = useState<MoneyView>(() => moneyViewFromSearch(searchParams));
  const wantsBank = searchParams.get("tab") === "payment" || searchParams.get("focus") === "bank" || location.hash === "#payout-account";
  const [viewDecided, setViewDecided] = useState(() => searchParams.has("view") || wantsBank);
  const chooseView = useCallback((v: MoneyView) => { setViewDecided(true); setView(v); }, []);
  const decideOpenView = useCallback((spent: boolean) => { setViewDecided(true); if (spent) setView("spent"); }, []);

  /* The payout account is the connect card at the top while not set up, and the floor of the Earned half once it is.
     Either way it is on this tab, so the item scrolls to it. */
  const scrollToPayoutAccount = useCallback(() => {
    chooseView("earned");
    requestAnimationFrame(() =>
      // The connected account (Earned floor) or, before connecting, the connect card at the top (A0-L1: two ids).
      (document.getElementById("earnings-bank-account") ?? document.getElementById("earnings-bank-connect"))?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  }, [chooseView]);

  const bankScrolledFor = useRef<string | null>(null);
  useEffect(() => {
    if (!wantsBank || !bankBlockReady || bankScrolledFor.current === location.key) return;
    bankScrolledFor.current = location.key;
    scrollToPayoutAccount();
  });

  return { view, setView, chooseView, decideOpenView, viewDecided, scrollToPayoutAccount };
}
