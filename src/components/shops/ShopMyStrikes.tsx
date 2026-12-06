/**
 * Q2110: the member's own Shops strikes and when each ends. Shows nothing while loading, with no strikes, or when
 * the read fails (it is a side note; the screen's own refusal, shop_strikes_blocked, still shows its words). At the
 * limit it says the day Shops opens again: the day the soonest strike ends.
 * Mounted on the shop dashboard (the shop side) and on a shop's order section (the buyer side).
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { formatShortDate } from "@/lib/format";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";
import { fetchMyShopStrikes, SHOP_STRIKE_LIMIT, shopStrikeReasonWords } from "@/lib/shops/strikes";
import { ShopsNotice } from "./shopsUi";

export default function ShopMyStrikes() {
  const { t } = useLanguage();
  const strikes = useQuery({ queryKey: ["shops", "my-strikes"], queryFn: fetchMyShopStrikes, staleTime: 60_000, retry: false });
  const rows = strikes.data ?? [];
  if (rows.length === 0) return null;

  const paused = rows.length >= SHOP_STRIKE_LIMIT;
  // S046 (Shops audit 11-12): rows come soonest-ending first, and Shops opens once the count is back under the limit,
  // so the day is when strike number (count - limit + 1) ends, not always the first.
  const opensWith = rows.length - SHOP_STRIKE_LIMIT;
  const title = paused
    ? `Shops is paused for you until ${formatShortDate(rows[opensWith].expires_at)}`
    : `You have ${rows.length} Shops strike${rows.length === 1 ? "" : "s"}`;
  return (
    <div data-testid="shop-my-strikes">
      <ShopsNotice title={title} tone={paused ? "warn" : "info"}>
        <p>
          {paused
            ? `You have ${rows.length} Shops strikes. Shops opens again when ${opensWith === 0 ? "the first one ends" : `${opensWith + 1} of them have ended`}.`
            : `At ${SHOP_STRIKE_LIMIT} strikes Shops pauses for you until one ends.`}
        </p>
        <ul className="mt-2 space-y-1">
          {rows.map((s) => (
            <li key={s.id}>
              {shopStrikeReasonWords(s.reason)}. Ends {formatShortDate(s.expires_at)}.
              {/* SHO-418: an admin strike says why, in the admin's own note. */}
              {s.member_note && <span className="block [overflow-wrap:anywhere]" data-testid="shop-strike-note">{t("shb.strike.note", { note: s.member_note })}</span>}
            </li>
          ))}
        </ul>
        {/* SHO-418: the one appeal path, to a person. */}
        <p className="mt-2">
          <Link to={`/support?topic=message&subject=${encodeURIComponent(t("shb.strike.supportSubject"))}`} className="underline" data-testid="shop-strike-support">
            {t("shb.strike.wrong")}
          </Link>
        </p>
      </ShopsNotice>
    </div>
  );
}
