import { Bell, ChevronRight, Gift, Headphones, LogOut, Settings, ShieldAlert, Wallet } from "lucide-react";
import { ListRow, ListRowLink } from "@/components/ui/ListRow";
import { Suspense, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useHomeMoney } from "@/pages/home/homeDashboard/homeMoney";
import { formatCents } from "@/components/profile/earningsTab/earningsTabHelpers";
import "@/lib/i18n/enYourPage";
import { t, useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import { optionalLazy } from "@/lib/optionalLazy";
import { formatUnreadBadge } from "@/lib/format";
import { guideSeasonOver } from "@/lib/guideSeason.mjs";

/**
 * BOARD 18's list: Money · Alerts · Settings · Help, one card
 * (with Admin above Help for a confirmed admin, ADMIN_ROW),
 * then Log out (the clear pill) and Delete account (quiet text) under it
 * (owner, 2026-10-19: "Log Out clear and Delete Account quiet").
 *
 * The Money caption is the same "Coming to you" / "Held for you" the Home
 * money tiles show (useHomeMoney: the Money tab's own reads), in rust because
 * it is money; with nothing real it says nothing (spec v2 §1.5).
 */
export const YOU_ROWS = [
  { key: "earnings", label: "Money" },
  { key: "notifications", label: "Notification settings" }, // FTU-0604: not the bell
  { key: "settings", label: "Settings" },
  // FTU-0603 (Q3-39): the row carries the title of the screen it opens (FTU-0927: "Contact support", as on /support).
  { key: "support", label: "Contact support" },
] as const;

/**
 * ADMINS ONLY: the way into /admin from the phone (owner, 2026-10-21: "I can't
 * find the admin panel"). It sits directly above "Contact support" and is
 * drawn only for a CONFIRMED admin: useCurrentUser's `isAdmin`, the same signal
 * the desktop rail's Admin group reads, which is false while the role is
 * loading and when the role read failed, so it never flashes for anyone else.
 * The skeleton draws no admin row (it cannot know the role yet). Hiding it is
 * not the protection: /admin sits behind AdminRoute and the server's admin checks.
 */
export const ADMIN_ROW = { key: "admin", label: "Admin" } as const;

type RowKey = (typeof YOU_ROWS)[number]["key"] | typeof ADMIN_ROW.key;

/** The rows to draw: YOU_ROWS, plus Admin above "Contact support" for a confirmed admin. */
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
  // FTU-0604: no caption beside "Notification settings": the name says what it is, and the one caption ("What we tell
  // you, and how", Settings) would be cut at 375 beside it.
  // Fix queue 1203 V-304: names bigger text and dark mode (Settings > Color and text), so someone who needs them finds them.
  settings: "Bigger text, dark mode, account",
  support: "Messages to our team",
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
  settings: "yp.you.cap.settingsLook",
  support: "yp.you.cap.support",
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
}: {
  captions?: Partial<Record<RowKey, string | null>>;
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
        // V-305 (visual audit 12-3): with nothing coming or held, Money says what it holds (muted), like the other rows.
        const figure = captions?.[row.key];
        const moneyFigure = row.key === "earnings" && !!figure;
        const cap = figure ?? (row.key === "earnings" ? t("yp.you.cap.money") : undefined);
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
            {/* Q2306: the label never gives way (shrink-0, never truncated); the caption takes what is left and
                truncates. At 375 the old flex-1 label + shrink-0 caption cut "Notifications" to "Notificat…". */}
            <span data-you-label={row.key} className="shrink-0 whitespace-nowrap text-ds-15 font-semibold text-foreground" title={t(ROW_KEY[row.key])}>{t(ROW_KEY[row.key])}</span>
            {row.key === ADMIN_ROW.key && adminBadge}
            {cap && (
              <span
                data-you-caption={row.key}
                title={cap}
                // V-306 (visual audit 12-3): on the desktop website the caption sat ~900px right of its label; there it
                // follows the label. A phone keeps it at the right edge (Q2306's measured 375 layout).
                className={`flex-1 min-w-0 truncate text-right [.web-desktop_&]:text-left text-ds-13 ${moneyFigure ? "font-bold tabular-nums" : "text-muted-foreground"}`}
                style={moneyFigure ? { color: "hsl(var(--accent-ink))" } : undefined}
              >
                {cap}
              </span>
            )}
            {/* V-306: every row ends in a chevron, so it reads as something that opens. */}
            {!cap && <span className="flex-1" aria-hidden />}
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

/**
 * The same counts and cache the desktop rail reads (adminRailBadges), in YouAdminCount.tsx. Mounted only for an admin,
 * so nobody else fetches, and loaded only for an admin, so nobody else downloads the queue reads (land #5223, Q178).
 * Optional: a failed load draws no pill, never an error screen over You.
 */
const YouAdminCountLazy = optionalLazy(() => import("./YouAdminCount"), "YouAdminCount");
function YouAdminCount() {
  return (
    <Suspense fallback={null}>
      <YouAdminCountLazy />
    </Suspense>
  );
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
  const caption: Partial<Record<RowKey, string | null>> = { ...youStaticCaptions(), earnings: moneyCaption };

  return (
    <div className="shrink-0 flex flex-col gap-3">
      <YouMenuList
        captions={caption}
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
            <span className="whitespace-nowrap shrink-0 text-ds-15 font-semibold text-foreground">{t(guideSeasonOver() ? "nav.giftGuides" : "yp.giftGuides")}</span>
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

