import { Button } from "@/components/ui/button";
import { Loader2, Check } from "lucide-react";
import { useDockYield } from "@/components/mobileNav/useDockYield";
import { wordInLang } from "@/lib/i18n/inLang";
import { useLanguage } from "@/lib/i18n/language";

interface SaveBarProps {
  dirty: boolean;
  /** A field holds something the server would refuse (Q2654: an invalid phone): Save stays off. */
  blocked?: boolean;
  /** Audit 11-10 F457: why Save is off, said above the buttons (a grey button with no reason read as broken). */
  reason?: string | null;
  saving: boolean;
  justSaved: boolean;
  /** FTU-1410 (fix queue 1203): puts the fields back as saved and stays on the page (the back chevron leaves). */
  onDiscard: () => void;
  onSave: (e: React.FormEvent) => void;
}

/**
 * Sticky save bar — keeps the primary action one-tap-away whether the user is
 * at the top of the form or scrolled to the ID upload section at the bottom.
 * Flush full-width bar pinned to the screen edge (mirrors MobileNav's own
 * `fixed bottom-0` dock) rather than a rounded card floating with a gap
 * around it. Frosted glass surface so content behind softly blurs through.
 * It takes the dock's strip, so the dock yields while it shows (Q1646).
 */
export function SaveBar({ dirty, blocked = false, reason = null, saving, justSaved, onDiscard, onSave }: SaveBarProps) {
  // Only while there is something to save, a save in flight, or the brief
  // "Saved" confirmation. Owner, 2026-09-14 (VN-40): "i don't like that bottom
  // cancel or up to date" — with nothing changed the bar showed a disabled
  // "Up to Date" button and a Cancel with nothing to cancel.
  useLanguage(); // FTU-1410: "Discard" follows a language switch
  const shown = dirty || saving || justSaved;
  // Q1646: this bar is flush on the screen edge, exactly where the bottom dock
  // (MobileNav, z-50) sits, and its own z-40 cannot lift it over the dock (it
  // is inside <PageTransition>'s stacking context). So the dock yields the
  // strip while the bar shows; see useDockYield.
  useDockYield(shown);
  if (!shown) return null;
  return (
    <div
      data-rail-inset
      className="fixed bottom-0 left-0 right-0 z-40 px-4 pt-3 pb-3 flex flex-col gap-2"
      style={{
        // `var(--safe-area-bottom)`, never a bare `env(safe-area-inset-bottom)`.
        // This bar is `position: fixed` inside <PageTransition>, whose motion.div
        // carries `will-change: transform` permanently — and WebKit resolves
        // env() to 0 for a fixed descendant of a transformed/promoted ancestor.
        // The inset silently vanished and the bar sat flush on the home
        // indicator. The var is resolved once at :root (no transform above it),
        // which is the whole reason it exists — see the note in index.css.
        paddingBottom: "calc(var(--safe-area-bottom, 0px) + 0.75rem)",
        background: "hsl(var(--surface-band) / 0.92)",
        backdropFilter: "blur(24px) saturate(170%)",
        WebkitBackdropFilter: "blur(24px) saturate(170%)",
        borderTop: "1px solid hsla(0, 0%, 100%, 0.6)",
        boxShadow:
          "inset 0 1px 1px 0 rgba(255, 255, 255, 0.4), " +
          "0 -8px 22px -10px hsl(var(--olivewood) / 0.18)",
      }}
    >
      {blocked && reason && (
        <p role="status" data-save-reason="" className="text-ds-12 font-semibold leading-snug" style={{ color: "hsl(var(--burnt-sienna))" }}>
          {reason}
        </p>
      )}
      <div className="flex items-center gap-2">
      {/* FTU-1410: "Discard" undoes the edits here; it no longer leaves Edit profile. */}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={onDiscard}
        data-save-bar-discard=""
        className="flex-1 px-0 text-ds-13 font-semibold tracking-normal text-foreground hover:bg-secondary/40 active:scale-[0.98]"
      >
        {wordInLang("pef.saveBar.discard", "Discard")}
      </Button>
      {/* FTU-0621 / FTU-1410: the shared primary button (btn-grad-primary); its disabled state covers saving and blocked. */}
      <Button
        type="button"
        variant="primary"
        size="sm"
        onClick={(e) => onSave(e as unknown as React.FormEvent)}
        disabled={saving || justSaved || blocked}
        data-save-bar-save=""
        className="flex-[2] px-0 gap-2 text-ds-13 tracking-normal [&_svg]:size-4"
      >
        {saving ? (<><Loader2 className="w-4 h-4 animate-spin" /> {wordInLang("pef.saving", "Saving…")}</>) : justSaved ? (<><Check className="w-4 h-4" /> {wordInLang("pef.saved", "Saved")}</>) : wordInLang("pef.saveChanges", "Save changes")}
      </Button>
      </div>
    </div>
  );
}
