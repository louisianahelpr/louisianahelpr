// ManualVerifyDialog — sixth extraction in the AdminUsers cleanup.
// Pure confirmation dialog for the "manually verify this user" admin
// action. Calls admin-user-actions with action='manual_verify'.

import { useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  Dialog,
  DialogContent,
  DialogHero,
  DialogCallout,
  DialogBody,
  DialogFooter,
  DialogSecondaryAction,
  DialogPrimaryAction,
} from "@/components/ui/dialog";
import { ScrollText } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { confirmConsequential } from "@/lib/toastPolicy";
import { manualVerifyToast, type AdminEmailResult } from "./adminActionToasts";
import { formatName } from "@/lib/utils";
import type { Database } from "@/integrations/supabase/types";
import { userFacingError } from "@/lib/userFacingError";
import { functionInvokeError } from "@/lib/supabaseResult";

type Profile = Database["public"]["Tables"]["profiles"]["Row"];

interface ManualVerifyDialogProps {
  profile: Profile | null;
  onClose: () => void;
  onSuccess?: () => void;
}

/** FTU-1643: what the admin checked, required and saved to the audit log (it was sent as an empty note). */
export const MANUAL_VERIFY_NOTE_PROMPT = "What did you check? (e.g. matched the license photo in the Stripe session)";

export function ManualVerifyDialog({ profile, onClose, onSuccess }: ManualVerifyDialogProps) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const checked = note.trim();
  // `busy` is state: two clicks in one frame both read false. The ref sees the first.
  const inFlight = useRef(false);

  const handleClose = () => {
    if (busy) return;
    setNote("");
    onClose();
  };

  const submit = async () => {
    if (!profile || !checked) return;
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-user-actions", {
        body: {
          action: "manual_verify",
          userId: profile.user_id,
          note: checked,
          reasonCategory: "",
          bypassStrike: false,
        },
      });
      if (error) throw await functionInvokeError(error);
      // FTU-1639: say what happened, and whether the email queued.
      confirmConsequential(manualVerifyToast(data as AdminEmailResult | null));
      onSuccess?.();
      onClose();
    } catch (err) {
      toast.error(userFacingError(err, "Couldn't verify that account — try again."));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!profile} onOpenChange={(open) => !open && handleClose()}>
      <DialogContent>
        <DialogHero
          title={`Manually verify ${formatName(profile?.full_name)}`}
        />
        <div className="space-y-3">
          <DialogBody>
            {/* FTU-1643: strangers rely on the verified badge, so this is for an ID you have checked yourself (never
                "someone you know"), and the approval state it used to name no longer exists (Q193). */}
            <p>
              Use this only when you have checked their ID yourself, for example a valid ID Stripe couldn't read.
              Their ID status will be set to <strong className="text-foreground">verified</strong>.
            </p>
          </DialogBody>
          <Textarea
            aria-label={MANUAL_VERIFY_NOTE_PROMPT}
            placeholder={MANUAL_VERIFY_NOTE_PROMPT}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={1000} /* admin-user-actions keeps the first 1000 characters of a note */
            rows={3}
          />
          {/* The SHARED notice box. This was a bespoke accent-tinted card —
              a third notice colour beside the sienna callout every other popup
              uses and the amber one EditJobDialog had. Copy unchanged. */}
          <DialogCallout icon={ScrollText}>
            This action is logged in the admin audit log.
          </DialogCallout>
        </div>
        <DialogFooter>
          <DialogSecondaryAction onClick={handleClose} disabled={busy}>
            Cancel
          </DialogSecondaryAction>
          <DialogPrimaryAction onClick={submit} disabled={busy || !checked}>
            {busy ? "Verifying…" : "Manually Verify"}
          </DialogPrimaryAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
