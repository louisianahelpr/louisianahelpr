// DeleteUserDialog — fourth extraction in the AdminUsers cleanup.
// Permanent account deletion confirmation. Calls the admin-delete-user
// edge function. Owns its own deleting state.

import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  Dialog,
  DialogContent,
  DialogHero,
  DialogBody,
  DialogFooter,
  DialogSecondaryAction,
  DialogDestructiveAction,
} from "@/components/ui/dialog";
import { AlertTriangle } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { confirmConsequential } from "@/lib/toastPolicy";
import { toast } from "sonner";
import { formatName } from "@/lib/utils";
import type { Database } from "@/integrations/supabase/types";
import { requireBiometric } from "@/lib/biometricGate";
import { formatPriceExact } from "@/lib/format";
import { userFacingError } from "@/lib/userFacingError";
import { functionErrorBody, functionInvokeError } from "@/lib/supabaseResult";

type Profile = Database["public"]["Tables"]["profiles"]["Row"];

interface DeleteUserDialogProps {
  profile: Profile | null;
  onClose: () => void;
  onSuccess?: () => void;
}

const CONFIRM_PHRASE = "DELETE";

export function DeleteUserDialog({ profile, onClose, onSuccess }: DeleteUserDialogProps) {
  const [deleting, setDeleting] = useState(false);
  // Q234: the most irreversible admin action gets the same typed confirm the
  // user's own Delete Account uses (biometry only gates it on device).
  const [confirmText, setConfirmText] = useState("");
  // FTU-1654: emailed to them, so it is required.
  const [reason, setReason] = useState("");
  // SET-01: the member still has referral money (gift card money goes back to whoever bought the card). The server refused once with the amount; pressing Delete
  // again after reading it agrees to that amount and no more.
  const [lostCents, setLostCents] = useState(0);
  const ready = confirmText === CONFIRM_PHRASE && reason.trim().length > 0;

  const handleClose = () => {
    if (deleting) return;
    setConfirmText("");
    setReason("");
    setLostCents(0);
    onClose();
  };

  const submit = async () => {
    if (!profile || !ready) return;
    // Face ID / Touch ID gate: this permanently destroys an account and all its
    // data — the single most irreversible action in the admin console. No-op on
    // web. On device it prompts whenever the device can authenticate its owner at
    // all — falling back to the passcode when biometry is unavailable or locked out
    // (see requireBiometric).
    const ok = await requireBiometric("Confirm permanently deleting this account");
    if (!ok) return;
    setDeleting(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-delete-user", {
        body: { userId: profile.user_id, reason: reason.trim(), ...(lostCents > 0 ? { accepted_loss_cents: lostCents } : {}) },
      });
      const refused = error ? await functionErrorBody(error) : null;
      if (refused?.code === "money_lost" && typeof refused.lost_cents === "number") {
        setLostCents(refused.lost_cents);
        setConfirmText("");
        return;
      }
      if (error) throw await functionInvokeError(error);
      if (data?.error) throw new Error(data.error);
      confirmConsequential(
        data?.email_sent === false
          ? "Account deleted. The email didn't go out, so tell them directly."
          : "Account deleted. They were emailed the reason.",
      );
      onSuccess?.();
      setConfirmText("");
      setReason("");
      setLostCents(0);
      onClose();
    } catch (err) {
      toast.error(userFacingError(err, "Couldn’t delete that account. Try again."));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Dialog open={!!profile} onOpenChange={(open) => !open && handleClose()}>
      <DialogContent>
        <DialogHero
          title="Delete account"
        />
        <div className="space-y-4">
          <DialogBody>
            <p>
              Are you sure you want to permanently delete{" "}
              {/* Design audit area 10 #40: the FULL name (admin sees full names, Q2421), not "Marie B.". */}
              <strong className="text-foreground">{profile?.full_name?.trim() || formatName(profile?.full_name)}</strong>'s account?
            </p>
            {/* FTU-1654: the same kept items the member's own delete lists. */}
            <p data-admin-delete-kept="">
              Kept without their name: payment records (the law requires them), reviews they wrote, and jobs that took a payment, minus the address. Money left on their gift cards goes back to whoever bought them. A ban on this account stays on record.
            </p>
          </DialogBody>
          <div className="rounded-ds-sm bg-destructive/5 border border-destructive/20 p-3">
            <p className="text-ds-11 text-[hsl(var(--destructive-ink))] flex items-center gap-1">
              <AlertTriangle className="w-3 h-3" />
              This can't be undone. Their sign-in, contact details, ID, messages and listings are erased.
            </p>
          </div>
          {lostCents > 0 && (
            <p role="alert" data-admin-delete-money="" className="text-ds-13 font-semibold" style={{ color: "hsl(var(--alert-ink))" }}>
              Nothing was deleted yet. This member still has ${formatPriceExact(lostCents / 100)} in referral bonuses, and deleting loses it for good. Type {CONFIRM_PHRASE} again to delete anyway.
            </p>
          )}
          <div className="space-y-1.5">
            <p className="text-ds-13 font-medium text-muted-foreground">Reason they'll read</p>
            <Textarea
              aria-label="Reason they'll read"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="We email this to them when the account is closed."
              rows={2}
              maxLength={500}
              disabled={deleting}
            />
          </div>
          <p className="text-ds-13 text-muted-foreground">
            Type <span className="font-mono font-semibold">{CONFIRM_PHRASE}</span> below to confirm.
          </p>
          <Input
            aria-label={`Type ${CONFIRM_PHRASE} to confirm deleting this account`}
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            // Design audit area 10 #40: no "DELETE" placeholder, which read as already typed.
            className="h-11 text-center font-mono tracking-wide rounded-ds-md"
            disabled={deleting}
          />
        </div>
        <DialogFooter>
          <DialogSecondaryAction onClick={handleClose} disabled={deleting}>
            Cancel
          </DialogSecondaryAction>
          <DialogDestructiveAction onClick={submit} disabled={deleting || !ready}>
            {deleting ? "Deleting…" : "Delete Permanently"}
          </DialogDestructiveAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
