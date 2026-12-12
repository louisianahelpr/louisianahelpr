/**
 * FTU-0703 (fix queue 12-03 Q3-19): a new member's Browse never said what Declutter is (a guest has GuestIntro's line
 * since first launch 12-03). One muted line, no buttons (not a sign-up card, owner 11-27), above Browse's list until
 * the member has seen it 3 times. The count is in safeStorage and goes up once per Browse visit (on mount), so a
 * re-render never counts. Guard: src/test/fixQueue1203/q3-19.test.tsx. VD2 item 5 (owner 12-12): "How it works" opens
 * the short /declutter/how-it-works page, no longer the Help FAQ.
 * FTUD-355: going Browse -> item -> Browse three times in one sitting used all 3 showings. It counts once per app
 * session (a sessionStorage mark), so the 3 showings are 3 separate visits.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { safeStorage } from "@/lib/safeStorage";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclBrowse";
import { DECLUTTER_HOW_IT_WORKS_PATH } from "@/lib/declutter/howItWorksPath";

export const MEMBER_INTRO_SEEN_KEY = "lh.declutter.memberIntroSeen";
/** sessionStorage: set once this session's showing is counted. */
export const MEMBER_INTRO_SESSION_KEY = "lh.declutter.memberIntroCounted";
const MEMBER_INTRO_SHOWS = 3;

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

export function DeclutterMemberIntro() {
  const { t } = useLanguage();
  // Read once: the line stays for this whole visit, even after the count reaches 3.
  const [show] = useState(() => seenCount() < MEMBER_INTRO_SHOWS);
  useEffect(() => {
    if (show && firstThisSession()) safeStorage.setItem(MEMBER_INTRO_SEEN_KEY, String(seenCount() + 1));
  }, [show]);
  if (!show) return null;
  return (
    <p data-declutter-member-intro="" className="text-ds-13 text-muted-foreground [text-wrap:pretty]">
      {t("decl.memberIntro")}{" "}
      <Link to={DECLUTTER_HOW_IT_WORKS_PATH} className="link-standard font-semibold" data-declutter-how-link="">{t("decl.memberIntroHow")}</Link>
    </p>
  );
}
