import { Link, useInRouterContext, useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/i18n/language";
import { deleteRefusalView, type DeleteRefusal } from "@/lib/deleteRefusal";
import { usePayoutSetupPaused } from "@/hooks/usePayoutSetupPaused";
import "@/lib/i18n/enScreens"; // registers the deleteRefusal.* words

/**
 * SHO-478: why the account can't be deleted yet, inside the dialog: step 1 from the read-only check (FTU-0609), or
 * step 2 where the member pressed Delete (it was a toast that vanished). The same rounded card as step 1's "what happens" list, role="alert", the words in the member's language
 * by the server's code, and one button to the screen that clears it (closing the dialog on the way).
 */
export function DeleteAccountRefusal({ refusal, onLeave }: { refusal: DeleteRefusal; onLeave: () => void }) {
  const { t } = useLanguage();
  const inRouter = useInRouterContext();
  const setupPaused = usePayoutSetupPaused();
  const view = deleteRefusalView(refusal);
  // While payout setup is paused the payout line doesn't tell anyone to set up payouts (they can't).
  const body = setupPaused && view.body === "deleteRefusal.declutterPayout" ? "deleteRefusal.declutterPayoutPaused" : view.body;
  return (
    <div
      role="alert"
      data-delete-refusal={refusal.code ?? "unknown"}
      className="my-1 space-y-2 rounded-2xl px-4 py-3 text-ds-13 leading-snug text-foreground"
      // Inline, not `bg-card`: the T2 card rule makes every .bg-card border transparent (!important).
      style={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }}
    >
      <p className="font-semibold" style={{ color: "hsl(var(--alert-ink))" }}>{t("deleteRefusal.title")}</p>
      <p>{body ? t(body) : refusal.message}</p>
      {view.action && inRouter && <RefusalAction to={view.action.to} label={t(view.action.label)} onLeave={onLeave} />}
    </div>
  );
}

/** Not on /account-banned: every screen it could open bounces a suspended member straight back there. */
function RefusalAction({ to, label, onLeave }: { to: string; label: string; onLeave: () => void }) {
  const { pathname } = useLocation();
  if (pathname.startsWith("/account-banned")) return null;
  return (
    <Button asChild variant="outline" size="sm" className="rounded-full">
      <Link to={to} onClick={onLeave}>{label}</Link>
    </Button>
  );
}
