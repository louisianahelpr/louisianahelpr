import { Bell, ChevronRight, Gift, Headphones, LogOut, Settings, ShieldAlert, Wallet } from "lucide-react";
import { ListRow, ListRowLink } from "@/components/ui/ListRow";
import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useHomeMoney } from "@/pages/home/homeDashboard/homeMoney";
import { formatCents } from "@/components/profile/earningsTab/earningsTabHelpers";
import "@/lib/i18n/enYourPage";
import { t, useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import { adminPendingTotal, useAdminPendingCounts } from "@/components/admin/adminRailBadges";
import { formatUnreadBadge } from "@/lib/format";

/**
 * BOARD 18's list: Money · Alerts · Settings · Talk to a real person, one card
 * (with Admin above Talk to a real person for a confirmed admin, ADMIN_ROW),
 * then Log out (the clear pill) and Delete account (quiet text) under it
 * (owner, 2026-10-19: "Log Out clear and Delete Account quiet").
 *
 * The Money caption is the same "Coming to you" / "Held for you" the Home
 * money tiles show (useHomeMoney: the Money tab's own reads), in rust because
 * it is money; with nothing real it says nothing (spec v2 §1.5).
 */
export const YOU_ROWS = [
  { key: "earnings", label: "Money" },
  { key: "notifications", label: "Notifications" },
  { key: "settings", label: "Settings" },
  { key: "support", label: "Talk to a real person" },
] as const;

/**
 * ADMINS ONLY: the way into /admin from the phone (owner, 2026-10-21: "I can't
 * find the admin panel"). It sits directly above "Talk to a real person" and is
 * drawn only for a CONFIRMED admin: useCurrentUser's `isAdmin`, the same signal
 * the desktop rail's Admin group reads, which is false while the role is
 * loading and when the role read failed, so it never flashes for anyone else.
 * The skeleton draws no admin row (it cannot know the role yet). Hiding it is
 * not the protection: /admin sits behind AdminRoute and the server's admin checks.
 */
export const ADMIN_ROW = { key: "admin", label: "Admin" } as const;

type RowKey = (typeof YOU_ROWS)[number]["key"] | typeof ADMIN_ROW.key;

/** The rows to draw: YOU_ROWS, plus Admin above "Talk to a real person" for a confirmed admin. */
function youRows(showAdmin: boolean): ReadonlyArray<{ key: RowKey; label: string }> {
  if (!showAdmin) return YOU_ROWS;
  const at = YOU_ROWS.findIndex((r) => r.key === "support");
  return [...YOU_ROWS.slice(0, at), ADMIN_ROW, ...YOU_ROWS.slice(at)];
}

const ICON: Record<RowKey, ReactNode> = {
  earnings: <Wallet className="w-5 h-5" aria-hidden />,
  notifications: <Bell className="w-5 h-5" aria-hidden />,
  settings: <Settings className="w-5 h-5" aria-hidden />,
  support: <Headphones className="w-5 h-5" aria-hidden />,
  admin: <ShieldAlert className="w-5 h-5" aria-hidden />,
};

/** The captions known before any data (the skeleton draws these too). Money's is data, so it is not here. */
export const YOU_STATIC_CAPTIONS: Partial<Record<RowKey, string>> = {
  // Short enough to sit whole beside "Notifications" at 375 (it was cut, audit 2026-10-29 A3-L4).
  notifications: "Alerts and email",
  // V-305 (fix queue 1203): plain words ("look, sections" was jargon; "Talk to a real person: Help" said it twice).
  settings: "Account, password, language",
  support: "Message us. We usually answer in a few hours.",
};

export function youMoneyCaption(money: ReturnType<typeof useHomeMoney>): string | null {
  if (money.coming) return t("yp.you.coming", { amount: formatCents(money.coming.cents) });
  if (money.held) return t("yp.you.held", { amount: formatCents(money.held.cents) });
  return null;
}

/** What the member reads (design audit r2 #31: the You page was English in Spanish). The English constants above stay
 *  the rows' ids for tests and analytics; t() draws them in the member's language. */
const ROW_KEY: Record<RowKey, MsgKey> = {
  earnings: "yp.you.row.earnings",
  notifications: "yp.you.row.notifications",
  settings: "yp.you.row.settings",
  support: "yp.you.row.support",
  admin: "yp.you.row.admin",
};
const CAPTION_KEY: Partial<Record<RowKey, MsgKey>> = {
  notifications: "yp.you.cap.notifications",
  settings: "yp.you.cap.settingsLine",
  support: "yp.you.cap.supportLine",
};
/** The static captions in the member's language. */
export function youStaticCaptions(): Partial<Record<RowKey, string>> {
  const out: Partial<Record<RowKey, string>> = {};
  for (const [k, key] of Object.entries(CAPTION_KEY) as [RowKey, MsgKey][]) out[k] = t(key);
  return out;
}

/**
 * The four rows themselves. With no `onSelect` they are drawn inert (disabled,
 * out of the tab order): that is the landing skeleton's first frame
 * (ProfilePageSkeleton), so the loading frame and the page share one markup.
 */
export function YouMenuList({
  captions,
  onSelect,
  showAdmin = false,
  adminBadge,
  last,
  moneyIsAmount = true,
}: {
  captions?: Partial<Record<RowKey, string | null>>;
  /** V-305: false when Money's caption is the idle line (muted), not an amount (rust). */
  moneyIsAmount?: boolean;
  onSelect?: (key: string) => void;
  showAdmin?: boolean;
  /** FTU-1659: drawn after the Admin label (YouAdminCount, the waiting total as a red pill). */
  adminBadge?: ReactNode;
  /** Polish audit 11-27 #75: one more row at the END of the same list card (the gift guides link), never its own card. */
  last?: ReactNode;
}) {
  useLanguage();
  return (
    <section aria-label={t("yp.you.menu")} className="liquid-glass overflow-hidden" data-testid="you-menu">
      {youRows(showAdmin).map((row, i) => {
        const cap = captions?.[row.key];
        return (
          <ListRow
            variant="flush"
            key={row.key}
            data-you-row={row.key}
            onClick={onSelect ? () => onSelect(row.key) : undefined}
            disabled={!onSelect}
            tabIndex={onSelect ? undefined : -1}
            className="glass-press relative min-h-[56px] gap-3.5 py-3 transition-colors disabled:opacity-100"
          >
            {i > 0 && <span aria-hidden className="hairline pointer-events-none absolute top-0 left-4 right-4" />}
            <span className="shrink-0" style={{ color: "hsl(var(--bark))" }}>{ICON[row.key]}</span>
            {/* V-306 (fix queue 1203): the caption sits right under its label (it was pushed ~900px away on a desktop),
                and every row ends in a chevron. Q2306 still holds: the label never gives way (shrink-0, never
                truncated); the caption takes what is left and truncates. */}
            <span className="flex-1 min-w-0 flex flex-col items-start">
              <span className="flex items-center gap-2 max-w-full">
                <span data-you-label={row.key} className="shrink-0 whitespace-nowrap text-ds-15 font-semibold text-foreground" title={t(ROW_KEY[row.key])}>{t(ROW_KEY[row.key])}</span>
                {row.key === ADMIN_ROW.key && adminBadge}
              </span>
              {cap && (
                <span
                  data-you-caption={row.key}
                  title={cap}
                  className={`flex-1 min-w-0 max-w-full truncate text-left text-ds-13 ${row.key === "earnings" && moneyIsAmount ? "font-bold tabular-nums" : "text-muted-foreground"}`}
                  style={row.key === "earnings" && moneyIsAmount ? { color: "hsl(var(--accent-ink))" } : undefined}
                >
                  {cap}
                </span>
              )}
            </span>
            <ChevronRight data-you-chevron="" className="w-4 h-4 shrink-0 text-muted-foreground" aria-hidden />
          </ListRow>
        );
      })}
      {last}
    </section>
  );
}

/** FTU-1659: on a phone the admin saw waiting work only inside /admin; the desktop rail's red number shows on You > Admin. */
export function YouAdminCountPill({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span
      data-you-admin-count={count}
      className="shrink-0 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-ds-11 font-bold tabular-nums"
      style={{ background: "hsl(var(--alert))", color: "#fff" }}
    >
      <span aria-hidden>{formatUnreadBadge(count)}</span>
      <span className="sr-only">{t("yp.you.adminWaiting", { count })}</span>
    </span>
  );
}

/** The same counts and cache the desktop rail reads (adminRailBadges). Mounted only for an admin, so nobody else fetches. */
function YouAdminCount() {
  return <YouAdminCountPill count={adminPendingTotal(useAdminPendingCounts(true).data)} />;
}

export function YouMenu({
  onSelectTab,
  onRequestLogout,
  onRequestDelete,
}: {
  onSelectTab: (key: string) => void;
  onRequestLogout: () => void;
  onRequestDelete: () => void;
}) {
  const { user, isAdmin } = useCurrentUser();
  const navigate = useNavigate();
  useLanguage();
  const money = useHomeMoney(user);
  const moneyCaption = youMoneyCaption(money);
  const caption: Partial<Record<RowKey, string | null>> = { ...youStaticCaptions(), earnings: moneyCaption ?? t("yp.you.cap.earningsIdle") };

  return (
    <div className="shrink-0 flex flex-col gap-3">
      <YouMenuList
        captions={caption}
        moneyIsAmount={!!moneyCaption}
        showAdmin={isAdmin}
        adminBadge={isAdmin ? <YouAdminCount /> : null}
        onSelect={(key) => (key === ADMIN_ROW.key ? navigate("/admin") : onSelectTab(key))}
        // Owner 11-19 ("make sure the guides can be easily viewed and accessed when signed in or out"): on a phone the
        // signed-in bar has no gift guides link (the public bar's "Guides" is for guests), so You, where the photo leads,
        // carries a row to them. A real link (new tab, the address on long-press). Guard: src/test/giftGuidesSignedIn1119.test.tsx.
        // Polish audit 11-27 #75: the last row of the list card, not alone in a card of its own.
        last={
          <ListRowLink
            variant="flush"
            to="/gift-guides"
            data-testid="you-gift-guides"
            className="glass-press relative min-h-[56px] gap-3.5 py-3 transition-colors"
          >
            <span aria-hidden className="hairline pointer-events-none absolute top-0 left-4 right-4" />
            <Gift className="w-5 h-5 shrink-0" style={{ color: "hsl(var(--bark))" }} aria-hidden />
            <span className="whitespace-nowrap shrink-0 text-ds-15 font-semibold text-foreground">{t("yp.giftGuides")}</span>
          </ListRowLink>
        }
      />

      <div className="pt-1 space-y-1">
        <Button
          type="button"
          variant="ghost"
          size="md"
          onClick={onRequestLogout}
          className="glass-press w-full bg-card px-0 active:scale-[0.99] transition-all font-semibold tracking-normal [&_svg]:size-4"
          style={{ color: "hsl(var(--foreground))", border: "1px solid hsl(var(--border))" }}
        >
          <LogOut className="w-4 h-4" aria-hidden /> {t("yp.you.logOut")}
        </Button>
        {/* Quiet: a small muted text button, never a second pill. Its confirm dialog does the warning.
            F485 (audit 11-10): it sat 4px under Log out, so a thumb meant for Log out could open the delete steps;
            a divider and 32px keep the two apart. */}
        <div className="mt-8 border-t border-border pt-4" data-delete-account-apart="">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onRequestDelete}
            data-testid="profile-delete-account"
            className="w-full px-0 text-ds-13 font-semibold tracking-normal text-muted-foreground"
          >
            {t("yp.you.delete")}
          </Button>
        </div>
      </div>
    </div>
  );
}

