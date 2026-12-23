/**
 * FTU-0703 (fix queue 12-03 Q3-19): a new member's Browse never said what Declutter is (a guest has GuestIntro's line
 * since first launch 12-03). One muted line above Browse's list, for the member's first visit only, with a close button
 * (D-050, design audit 12-21; it was three visits and could not be closed). The seen mark is in safeStorage. Guard: src/test/fixQueue1203/q3-19.test.tsx. VD2 item 5 (owner 12-12): "How it works" opens
 * the short /declutter/how-it-works page, no longer the Help FAQ.
 * FTUD-355: a visit is one app session (a sessionStorage mark), so Browse -> item -> Browse in the first sitting keeps
 * the line until it is closed.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { safeStorage } from "@/lib/safeStorage";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclBrowse";
import { DECLUTTER_HOW_IT_WORKS_PATH } from "@/lib/declutter/howItWorksPath";

export const MEMBER_INTRO_SEEN_KEY = "lh.declutter.memberIntroSeen";
/** sessionStorage: set once this session's showing is counted. */
export const MEMBER_INTRO_SESSION_KEY = "lh.declutter.memberIntroCounted";
const MEMBER_INTRO_SHOWS = 1;

function seenCount(): number {
  const n = Number.parseInt(safeStorage.getItem(MEMBER_INTRO_SEEN_KEY) ?? "0", 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** True the first time it is asked in this app session, then false until the session ends. */
function firstThisSession(): boolean {
  try {
    if (sessionStorage.getItem(MEMBER_INTRO_SESSION_KEY)) return false;
    sessionStorage.setItem(MEMBER_INTRO_SESSION_KEY, "1");
  } catch {
    // No sessionStorage (private mode, a locked-down WebView): count this visit, as before FTUD-355.
  }
  return true;
}

/** This is still the first visit: the line was counted earlier in this same session and not closed. */
function openThisSession(): boolean {
  try {
    return sessionStorage.getItem(MEMBER_INTRO_SESSION_KEY) === "1";
  } catch {
    // No sessionStorage (private mode): nothing was counted, so the line simply stays off.
    return false;
  }
}

export function DeclutterMemberIntro() {
  const { t } = useLanguage();
  // Read once: the line stays for this whole visit, even after it is counted.
  const [show, setShow] = useState(() => seenCount() < MEMBER_INTRO_SHOWS || openThisSession());
  useEffect(() => {
    if (show && firstThisSession()) safeStorage.setItem(MEMBER_INTRO_SEEN_KEY, String(seenCount() + 1));
  }, [show]);
  const close = () => {
    safeStorage.setItem(MEMBER_INTRO_SEEN_KEY, String(MEMBER_INTRO_SHOWS));
    try {
      sessionStorage.setItem(MEMBER_INTRO_SESSION_KEY, "closed");
    } catch {
      // No sessionStorage: the seen mark above is enough.
    }
    setShow(false);
  };
  if (!show) return null;
  return (
    <div data-declutter-member-intro="" className="flex items-start gap-1">
    <p className="min-w-0 flex-1 text-ds-13 text-muted-foreground [text-wrap:pretty]">
      {t("decl.memberIntro")}{" "}
      <Link to={DECLUTTER_HOW_IT_WORKS_PATH} className="link-standard font-semibold" data-declutter-how-link="">{t("decl.memberIntroHow")}</Link>
    </p>
    <Button type="button" variant="ghost" size="icon" className="ctl-exit -mr-2 -mt-3 shrink-0 text-muted-foreground" aria-label={t("decl.memberIntroClose")} onClick={close}>
      <X className="h-4 w-4" aria-hidden />
    </Button>
    </div>
  );
}
