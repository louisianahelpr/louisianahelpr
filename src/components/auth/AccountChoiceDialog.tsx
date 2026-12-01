// Q446 — one account per person. Shown when the auth server found no account
import { userFacingError } from "@/lib/userFacingError";
// for an Apple/Google sign-in and, by design, created none
// (public.hook_one_account_per_person). Before anything exists the person
// chooses: they already have an account (log in to it, then connect this
// provider in Profile > Security), or they are new (the account is made).
// Hide My Email is never refused (App Store guideline 4.8): it gets the same
// one question, with a line saying why we could not match it.
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { hapticError } from "@/lib/haptics";
import { continueAsNewAccount, type AccountChoice } from "@/lib/socialAuth";
import { useLanguage } from "@/lib/i18n/language";
// Round 2 (12-01): Spanish where the app is in Spanish (enFrontDoor.ts / esFrontDoor.ts `fd.choice.*`); English inline.
import { wordInLang as wl } from "@/lib/i18n/inLang";

function providerName(choice: AccountChoice): string {
  if (choice.provider === "apple") return "Apple";
  if (choice.provider === "google") return "Google";
  return wl("fd.choice.either", "Apple or Google");
}

/** Where "I already have an account" goes: log in, then Profile > Security. */
function connectAfterLoginHref(provider: AccountChoice["provider"]): string {
  // A fixed literal, not the value read from the OAuth error: this ends up in
  // storage via the login redirect (CodeQL js/clear-text-storage-of-sensitive-data).
  const connect = provider === "apple" ? "apple" : provider === "google" ? "google" : "any";
  const back = `/profile?tab=security&connect=${connect}`;
  return `/login?connect=${connect}&redirect=${encodeURIComponent(back)}`;
}

export function AccountChoiceDialog({
  choice,
  onDone,
  onChoice,
  redirectTo,
}: {
  choice: AccountChoice | null;
  /** Closes the dialog (choice made or dismissed). */
  onDone: () => void;
  /** A retried sign-in came back needing the choice again (a fresh row). */
  onChoice: (next: AccountChoice) => void;
  redirectTo?: string;
}) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  useLanguage(); // re-render when the language (or its dictionary) changes
  if (!choice) return null;
  const name = providerName(choice);

  const startNew = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault(); // stay open while it runs
    if (busy) return;
    setBusy(true);
    const result = await continueAsNewAccount(choice, { redirectTo });
    switch (result.kind) {
      case "success": {
        onDone();
        navigate(redirectTo ? new URL(redirectTo, window.location.origin).pathname : "/home", { replace: true });
        return;
      }
      case "redirecting":
        return; // the browser is leaving for the provider
      case "marked":
        setBusy(false);
        onDone();
        toast(wl("fd.choice.marked", `Got it. Tap ${name} again to create your account.`, { name }), { id: "account-choice" });
        return;
      case "choose":
        setBusy(false);
        onChoice(result.choice);
        return;
      case "cancelled":
        setBusy(false);
        onDone();
        return;
      case "error":
        hapticError();
        setBusy(false);
        onDone();
        toast.error(userFacingError(result.message, wl("fd.choice.error", "We couldn't finish that sign-in. Tap Apple or Google again to retry.")), { id: "account-choice" });
        return;
    }
  };

  return (
    <BrandConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onDone();
      }}
      title={wl("fd.choice.title", "Is this your first time here?")}
      description={
        <>
          {wl("fd.choice.noAccount", `We didn't find a Louisiana Helpr account for this ${name} sign-in, so we haven't made one.`, { name })}
          {choice.relay
            ? ` ${wl("fd.choice.relay", "You chose Hide My Email, so Apple shared a private address that can't match an account you made with your own email.")}`
            : ""}{" "}
          {wl("fd.choice.haveOne", `If you already have an account, log in to it and connect ${name}, so you keep one account with everything in it.`, { name })}
        </>
      }
      primaryLabel={busy ? wl("fd.choice.creating", "Creating…") : wl("fd.choice.new", "I'm new here")}
      primaryDisabled={busy}
      primaryHaptic="none"
      onPrimary={startNew}
      secondaryLabel={wl("fd.choice.existing", "I already have an account")}
      onSecondary={() => {
        if (busy) return;
        onDone();
        navigate(connectAfterLoginHref(choice.provider));
      }}
    />
  );
}
