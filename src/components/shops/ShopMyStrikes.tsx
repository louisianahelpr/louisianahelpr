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
import "@/lib/i18n/enShopOrders";
import { fetchMyShopStrikes, SHOP_STRIKE_LIMIT, shopStrikeReasonWords } from "@/lib/shops/strikes";
import { ShopsNotice } from "./shopsUi";

export default function ShopMyStrikes() {
  const { t, lang } = useLanguage();
  const strikes = useQuery({ queryKey: ["shops", "my-strikes"], queryFn: fetchMyShopStrikes, staleTime: 60_000, retry: false });
  const rows = strikes.data ?? [];
  if (rows.length === 0) return null;

  const paused = rows.length >= SHOP_STRIKE_LIMIT;
  // S046 (Shops audit 11-12): rows come soonest-ending first, and Shops opens once the count is back under the limit,
  // so the day is when strike number (count - limit + 1) ends, not always the first.
  const opensWith = rows.length - SHOP_STRIKE_LIMIT;
  const day = (iso: string) => (lang === "es" ? new Date(iso).toLocaleDateString("es-US", { month: "short", day: "numeric" }) : formatShortDate(iso));
  const title = paused
    ? t("sho.strike.pausedTitle", { date: day(rows[opensWith].expires_at) })
    : t(rows.length === 1 ? "sho.strike.title1" : "sho.strike.title", { n: rows.length });
  return (
    <div data-testid="shop-my-strikes">
      <ShopsNotice title={title} tone={paused ? "warn" : "info"}>
        <p>
          {paused
            ? opensWith === 0 ? t("sho.strike.openFirst", { n: rows.length }) : t("sho.strike.openLater", { n: rows.length, m: opensWith + 1 })
            : t("sho.strike.limit", { n: SHOP_STRIKE_LIMIT })}
        </p>
        <ul className="mt-2 space-y-1">
          {rows.map((s) => (
            <li key={s.id}>
              {t("sho.strike.row", { reason: shopStrikeReasonWords(s.reason), date: day(s.expires_at) })}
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
