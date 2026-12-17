// FormalWarningDialog — ninth extraction in the AdminUsers cleanup.
// Logs a "manual strike" against a user via admin-user-actions with
// action='formal_warning'. Owns category + note + bypass-strike state.
//
// "Bypass next strike" lets admins record the incident in the audit
// trail without escalating to the next tier — useful when they've
// spoken to the user and decided it's a genuine one-time mistake.

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  Dialog,
  DialogContent,
  DialogHero,
  DialogBody,
  DialogFooter,
  DialogSecondaryAction,
  DialogPrimaryAction,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { confirmConsequential } from "@/lib/toastPolicy";
import { formalWarningToast, type FormalWarningResult } from "./adminActionToasts";
import { formatName } from "@/lib/utils";
import type { Database } from "@/integrations/supabase/types";
import { userFacingError } from "@/lib/userFacingError";
import { functionInvokeError } from "@/lib/supabaseResult";
import { ALREADY_BANNED_MESSAGE, isBannedStanding } from "@/lib/banStatus";

type Profile = Database["public"]["Tables"]["profiles"]["Row"];

interface FormalWarningDialogProps {
  profile: Profile | null;
  onClose: () => void;
  onSuccess?: () => void;
}

/**
 * FTU-1638: what the next strike does, named before the admin presses it. The
 * server counts every warning and final_warning row (automatic ones too), so
 * the dialog reads the same count.
 */
export function strikeOutcome(onRecord: number): { line: string; button: string } {
  const next = onRecord + 1;
  if (next >= 3) return { line: `This will be strike ${next}: a 7-day suspension.`, button: `Issue strike ${next}: suspend 7 days` };
  if (next === 2) return { line: "This will be strike 2: the final warning banner goes on.", button: "Issue strike 2: final warning" };
  return { line: "This will be strike 1: a warning.", button: "Issue strike 1" };
}

export function FormalWarningDialog({ profile, onClose, onSuccess }: FormalWarningDialogProps) {
  const [category, setCategory] = useState("conduct");
  const [note, setNote] = useState("");
  const [bypass, setBypass] = useState(false);
  const [busy, setBusy] = useState(false);
  // `busy` is state: two clicks in one frame both read false. The ref sees the first.
  const inFlight = useRef(false);
  // null = loading, "error" = couldn't read (the server still fails closed).
  const [onRecord, setOnRecord] = useState<number | null | "error">(null);
  const userId = profile?.user_id ?? null;
  useEffect(() => {
    if (!userId) return;
    let live = true;
    setOnRecord(null);
    void (async () => {
      const { count, error } = await supabase
        .from("user_violations")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .in("action_taken", ["warning", "final_warning"]);
      if (live) setOnRecord(error ? "error" : count ?? 0);
    })();
    return () => { live = false; };
  }, [userId]);
  const outcome = typeof onRecord === "number" ? strikeOutcome(onRecord) : null;

  const handleClose = () => {
    if (busy) return;
    setCategory("conduct");
    setNote("");
    setBypass(false);
    onClose();
  };

  // FTU-1636: a strike never lowers a ban. The server refuses it too
  // (admin_apply_account_action: already_banned); this says so up front.
  const banned = isBannedStanding(profile?.ban_status);

  const submit = async () => {
    if (!profile || !note.trim() || banned) return;
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-user-actions", {
        body: {
          action: "formal_warning",
          userId: profile.user_id,
          note,
          reasonCategory: category,
          bypassStrike: bypass,
        },
      });
      if (error) throw await functionInvokeError(error);
      // FTU-1639: the strike number, what it did, and whether the email went.
      confirmConsequential(formalWarningToast(data as FormalWarningResult | null));
      setCategory("conduct");
      setNote("");
      setBypass(false);
      onSuccess?.();
      onClose();
    } catch (err) {
      toast.error(userFacingError(err, "Couldn't send that warning — try again."));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!profile} onOpenChange={(open) => !open && handleClose()}>
      <DialogContent>
        <DialogHero
          title="Formal warning"
        />
        <div className="space-y-5">
          <DialogBody>
            <p>
              Per the Repeat Offender Policy: <strong>1st</strong> = warning, <strong>2nd</strong> = final warning banner, <strong>3rd</strong> = 7-day suspension.
              This logs a strike, emails {formatName(profile?.full_name)}, and adds it to their violation history.
            </p>
            <p className="font-medium text-foreground">
              {onRecord === null
                ? "Checking their strikes…"
                : onRecord === "error"
                  ? "Their strike count didn't come through. The server still checks it before anything is saved."
                  : bypass
                    ? `On record: ${onRecord} strike${onRecord === 1 ? "" : "s"}. No strike is added.`
                    : `On record: ${onRecord} strike${onRecord === 1 ? "" : "s"}. ${outcome?.line ?? ""}`}
            </p>
          </DialogBody>
          {banned && (
            <p role="alert" className="rounded-ds-sm border border-destructive/30 bg-destructive/10 p-3 text-ds-13 text-destructive-ink">
              {ALREADY_BANNED_MESSAGE}
            </p>
          )}
          <div className="space-y-2">
            <p className="text-ds-11 font-medium text-muted-foreground uppercase tracking-wide">Reason category</p>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger aria-label="Reason category">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="conduct">Conduct (rude / disrespectful)</SelectItem>
                <SelectItem value="no_show">No-show / late cancellation</SelectItem>
                <SelectItem value="payment_policy">Payment policy (off-platform)</SelectItem>
                <SelectItem value="inappropriate_content">Inappropriate content</SelectItem>
                <SelectItem value="quality">Poor work quality</SelectItem>
                <SelectItem value="other">Other</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <p className="text-ds-13 font-medium text-muted-foreground">Note to the member (they'll see it)</p>
            <Textarea
              aria-label="Note to the member (they'll see it)"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. You left the poster's gate open. Please close gates when you leave a job."
              rows={3}
            />
          </div>
          <label className="flex items-start gap-2.5 rounded-ds-sm border border-border bg-secondary/30 p-3 cursor-pointer hover:bg-secondary/50 transition-colors">
            <Checkbox
              checked={bypass}
              onCheckedChange={(v) => setBypass(v === true)}
              className="mt-0.5 shrink-0"
            />
            <div className="space-y-1 min-w-0">
              <p className="text-ds-11 font-medium text-foreground">Warn without a strike (one-time courtesy)</p>
              <p className="text-ds-11 text-muted-foreground leading-relaxed">
                Sends your note as a warning but adds no strike, so their count stays where it is. Use when you've talked to them and it was a one-time mistake.
              </p>
            </div>
          </label>
        </div>
        {/* Plain DialogFooter. This carried a full-bleed rule that no other
              popup in the app has, and the bleed arithmetic was wrong: the
              negative margins were written for a `p-5 sm:p-6` container, but
              DialogContent is `p-4 sm:p-5`, so the divider overshot the card
              edge by 4px at every breakpoint and drew across the rounded
              corner radius. */}
          <DialogFooter>
          <DialogSecondaryAction onClick={handleClose} disabled={busy}>
            Cancel
          </DialogSecondaryAction>
          <DialogPrimaryAction
            onClick={submit}
            disabled={busy || !note.trim() || banned}
          >
            {busy ? "Issuing…" : bypass ? "Send warning, no strike" : outcome?.button ?? "Issue strike"}
          </DialogPrimaryAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
