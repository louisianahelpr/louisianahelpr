import { useRef, useState, type ComponentType, type ComponentProps } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { LifeBuoy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import type HelpEntryPanel from "./HelpEntryPanel";
import { loadModule, ModuleUnavailableError, untilReload } from "@/lib/loadModule";
import { toast } from "sonner";
import { wordInLang } from "@/lib/i18n/inLang";
import { useLanguage } from "@/lib/i18n/language";

// Loaded alone, then called: work chained straight onto import() runs inside Vite's preload wrapper, where a
// failure reads as a broken chunk (dynamicImportThenDoesNoWork).
const helpEntryPanel = () => loadModule(() => import("./HelpEntryPanel"));

const SUPPORT_PATH = "/support?topic=message";

/** The Help screen (You › Talk to a real person, /support, or the Help center /help): the Help button would only open what is already open. */
export function onHelpScreen(pathname: string, search: string): boolean {
  if (pathname === "/support" || pathname === "/help") return true;
  return pathname === "/profile" && new URLSearchParams(search).get("tab") === "support";
}

/**
 * The ONE Help entry (owner approved 2026-10-29, audit page UX-6): a lifebuoy in the signed-in top bars that opens
 * Get help now and its promise, "We usually answer within a few hours." The button goes to /support with "Talk to a
 * real person" chosen, the same form and the same email + Slack + ledger path as the job page's GetHelpNow. That
 * one stays on an active job because it names the job in the subject, which a global entry cannot know.
 *
 * Signed in only (never the guest shell), and not in Admin, where the member IS the support desk.
 * Mounted from DesktopTopNav (every desktop rail route) and PageHeader (phone back-arrow screens); AppTopBar does not
 * mount it (FTU-0179).
 *
 * The panel is a dynamic import on the first tap: this file is on every signed-in screen's first load (lead,
 * 2026-10-30, page speed first). If that chunk cannot load, the tap goes straight to the form instead of doing nothing.
 * Guard: src/test/oneHelpEntry.test.tsx.
 */
export function HelpEntry({ triggerClassName = "h-11 w-11" }: { triggerClassName?: string }) {
  const { user } = useCurrentUser();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [Panel, setPanel] = useState<ComponentType<ComponentProps<typeof HelpEntryPanel>> | null>(null);
  const [open, setOpen] = useState(false);
  // #238 (12-2): re-render on a language switch so the label below follows it (wordInLang reads, never subscribes).
  useLanguage();
  if (!user || pathname.startsWith("/admin")) return null;
  // Design audit area 09 L9: no Help button on the Help screen itself.
  if (onHelpScreen(pathname, search)) return null;

  const onTap = () => {
    if (Panel) {
      setOpen(true);
      return;
    }
    helpEntryPanel()
      .then((mod) => mod ?? untilReload())
      .then(
        (mod) => {
          setPanel(() => mod.default);
          setOpen(true);
        },
        (err: unknown) => {
          // The panel came back empty and no reload followed: say so, and the next tap tries again.
          if (err instanceof ModuleUnavailableError) toast.error("Help didn't open. Tap Help to try again.");
          else navigate(SUPPORT_PATH);
        },
      );
  };

  return (
    <>
      <Button
        ref={triggerRef}
        type="button"
        variant="ghost"
        size="iconCompact"
        aria-label={wordInLang("acct.help.title", "Help")}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid="help-entry"
        onClick={onTap}
        className={cn("shrink-0 text-muted-foreground hover:text-foreground [&_svg]:size-[22px]", triggerClassName)}
      >
        <LifeBuoy aria-hidden="true" />
      </Button>
      {Panel && open && (
        <Panel
          anchorRef={triggerRef}
          onClose={() => setOpen(false)}
          onGetHelp={() => {
            setOpen(false);
            navigate(SUPPORT_PATH);
          }}
        />
      )}
    </>
  );
}
