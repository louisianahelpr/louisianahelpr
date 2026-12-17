import { useNavigate } from "react-router-dom";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import AuthShell from "@/components/auth/AuthShellChrome";
import { AuthCardHead } from "@/components/auth/AuthCardHead";
import { useSignOutAction } from "@/hooks/useSignOutAction";
import { useLanguage } from "@/lib/i18n/language";
// Round 2 (12-01): Spanish where the app is in Spanish (enFrontDoor.ts / esFrontDoor.ts `fd.u13.*`); English unchanged.
import { wordInLang } from "@/lib/i18n/inLang";

/** Q1803 (owner 2026-10-21, COPPA): the exact sentence the ruling gives (English; a Spanish reader gets its twin). */
const UNDER_13_MESSAGE = "You must be 13 or older to use Louisiana Helpr";

/**
 * Q1803: shown in place of every protected screen once the account is stamped
 * profiles.under_13_blocked_at (an under-13 birthday was refused; the server
 * never stored it and is deleting the account, under-13-delete). Nothing else
 * is reachable; the only action is signing out.
 */
export function Under13Blocked() {
  const navigate = useNavigate();
  const { signingOut, signOut } = useSignOutAction();
  useLanguage(); // re-render when the language (or its dictionary) changes
  return (
    <AuthShell hideBack hideHeader hideFooter centerColumn maxWidth="sm" noWebChrome>
      {/* FTU-0024: the auth card (H mark row, 16px heading, frameless below 480px) like Log in and Sign up. */}
      <div data-under-13-blocked="" className="liquid-glass auth-card p-5 sm:p-6 lg:p-8 space-y-5 text-center">
        <AuthCardHead noBack title={`${wordInLang("fd.u13.title", UNDER_13_MESSAGE)}.`} sub={wordInLang("fd.u13.body","Your account and its details are being deleted.")} />
        <Button
          variant="ghost"
          size="sm"
          onClick={() => { void signOut({ after: () => navigate("/") }); }}
          disabled={signingOut}
        >
          <LogOut className="w-4 h-4 mr-1" /> {signingOut ? wordInLang("fd.u13.loggingOut", "Logging out…") : wordInLang("fd.u13.logOut", "Log out")}
        </Button>
      </div>
    </AuthShell>
  );
}
