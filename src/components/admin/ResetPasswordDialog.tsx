// ResetPasswordDialog — seventh extraction in the AdminUsers cleanup.
// Pure confirmation dialog for emailing a one-time password reset link.
// Calls admin-user-actions with action='reset_password'.

import { useRef, useState } from "react";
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
import { toast } from "sonner";
import { confirmConsequential } from "@/lib/toastPolicy";
import { resetPasswordToast, type AdminEmailResult } from "./adminActionToasts";
import type { Database } from "@/integrations/supabase/types";
import { userFacingError } from "@/lib/userFacingError";
import { functionInvokeError } from "@/lib/supabaseResult";

type Profile = Database["public"]["Tables"]["profiles"]["Row"];

interface ResetPasswordDialogProps {
  profile: Profile | null;
  onClose: () => void;
  onSuccess?: () => void;
}

export function ResetPasswordDialog({ profile, onClose, onSuccess }: ResetPasswordDialogProps) {
  const [busy, setBusy] = useState(false);
  // `busy` is state: two clicks in one frame both read false. The ref sees the first.
  const inFlight = useRef(false);

  const handleClose = () => {
    if (busy) return;
    onClose();
  };

  const submit = async () => {
    if (!profile) return;
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-user-actions", {
        body: {
          action: "reset_password",
          userId: profile.user_id,
          note: "",
          reasonCategory: "",
          bypassStrike: false,
        },
      });
      if (error) throw await functionInvokeError(error);
      // FTU-1639: say what happened, and whether the email queued.
      confirmConsequential(resetPasswordToast(data as AdminEmailResult | null, profile.email));
      onSuccess?.();
      onClose();
    } catch (err) {
      toast.error(userFacingError(err, "Couldn't send the password reset — try again."));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!profile} onOpenChange={(open) => !open && handleClose()}>
      <DialogContent>
        <DialogHero
          title="Send password reset link"
        />
        <div className="space-y-3">
          <DialogBody>
            <p>
              Email a one-time password reset link to{" "}
              <strong className="text-foreground">
                {(profile as { email?: string } | null)?.email || "this user"}
              </strong>
              . The link expires in 1 hour.
            </p>
          </DialogBody>
        </div>
        <DialogFooter>
          <DialogSecondaryAction onClick={handleClose} disabled={busy}>
            Cancel
          </DialogSecondaryAction>
          <DialogPrimaryAction onClick={submit} disabled={busy}>
            {busy ? "Sending…" : "Send reset link"}
          </DialogPrimaryAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
