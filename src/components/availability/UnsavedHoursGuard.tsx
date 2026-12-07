import { useCallback, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { useLeaveGuard } from "@/hooks/useLeaveGuard";
import { hasInAppHistory } from "@/lib/inAppHistory";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * FTU-0654 / FTU-1401 (fix queue 12-3 Q3-34): weekly hours changed but not saved. Back, an in-app link or closing the
 * tab asks first (useLeaveGuard) instead of dropping the edits without a word. Mounted by HelperAvailability only
 * while the week differs from the saved one, and only inside a router.
 */
export function UnsavedHoursGuard() {
  const navigate = useNavigate();
  const location = useLocation();
  const [ask, setAsk] = useState<{ to: string | null } | null>(null);
  const [leaving, setLeaving] = useState(false);
  const onBlocked = useCallback((to: string | null) => setAsk({ to }), []);
  useLeaveGuard(!ask && !leaving, onBlocked);
  return (
    <BrandConfirmDialog
      open={!!ask}
      onOpenChange={(open) => { if (!open) setAsk(null); }}
      title={wordInLang("jh.a.leaveTitle", "Leave without saving your hours?")}
      description={wordInLang("jh.a.leaveBody", "Your changes to your weekly hours aren't saved yet.")}
      primaryLabel={wordInLang("jh.a.leave", "Leave")}
      onPrimary={() => {
        const to = ask?.to ?? null;
        setLeaving(true);
        setAsk(null);
        // Back (null): step back only onto an in-app entry; a page opened cold from a link goes home instead of
        // walking out of the app (L005, backNeverLeavesTheApp.test.ts).
        if (to) navigate(to);
        else if (hasInAppHistory(location.key)) navigate(-1);
        else navigate("/", { replace: true });
      }}
      secondaryLabel={wordInLang("jh.a.stay", "Keep editing")}
    />
  );
}
