import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Heart, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { successToast } from "@/lib/toast";
import { hapticLight, hapticError } from "@/lib/haptics";

interface SaveHelperButtonProps {
  helperId: string;
  customerId: string;
  variant?: "icon" | "full";
  className?: string;
  onChange?: (saved: boolean) => void;
}

/**
 * Heart toggle for posters to save / unsave a helper.
 * Surfaces the previously-unused `favorite_helpers` table so posters
 * can later send Direct Offers from the Saved Helpers page.
 */
const SaveHelperButton = ({
  helperId,
  customerId,
  variant = "icon",
  className = "",
  onChange,
}: SaveHelperButtonProps) => {
  const navigate = useNavigate();
  const [saved, setSaved] = useState<boolean | null>(null);
  const [working, setWorking] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from("favorite_helpers")
        .select("id")
        .eq("customer_id", customerId)
        .eq("helper_id", helperId)
        .maybeSingle();
      if (cancelled) return;
      if (error) {
        console.error("[SaveHelperButton] failed to load saved status:", error);
        // Resolve to a usable (unsaved) state so the button doesn't
        // hang on its loading spinner forever.
        setSaved(false);
        return;
      }
      setSaved(!!data);
    })();
    return () => {
      cancelled = true;
    };
  }, [helperId, customerId]);

  /** The unsave toast's Undo: save the Helpr again, and say so if that fails. */
  const undoUnsave = async () => {
    const { error } = await supabase
      .from("favorite_helpers")
      .insert({ customer_id: customerId, helper_id: helperId });
    // 23505: already back (a second tap, or another tab): that is the goal.
    if (error && error.code !== "23505") {
      hapticError();
      toast.error("Couldn't save Helpr — try again?");
      return;
    }
    setSaved(true);
    onChange?.(true);
  };

  const toggle = async () => {
    if (working || saved === null) return;

    // Optimistic update: flip state immediately so the UI responds on tap.
    const previousSaved = saved;
    const nextSaved = !saved;
    setSaved(nextSaved);
    onChange?.(nextSaved);
    setWorking(true);
    hapticLight();

    // The unsave branch ends in `.select("id")` on purpose: a DELETE that
    // matches zero rows is `{ data: [], error: null }`, so without it the heart
    // stayed un-filled over a row that is still in the table — the helper the
    // poster deliberately dropped from their shortlist is back on the next
    // load, with no error anywhere. `data` is `null` on the insert branch
    // (PostgREST returns no body without a select), which is why the row-count
    // check below is scoped to `previousSaved`.
    const { data, error } = previousSaved
      ? await supabase
          .from("favorite_helpers")
          .delete()
          .eq("customer_id", customerId)
          .eq("helper_id", helperId)
          .select("id")
      : await supabase
          .from("favorite_helpers")
          .insert({ customer_id: customerId, helper_id: helperId });

    const removedNothing = previousSaved && (!data || data.length === 0);
    if (error || removedNothing) {
      // Revert on failure so the persisted state stays consistent.
      setSaved(previousSaved);
      onChange?.(previousSaved);
      hapticError();
      toast.error(previousSaved ? "Couldn't unsave Helpr — try again?" : "Couldn't save Helpr — try again?");
    } else if (nextSaved) {
      successToast("Saved to your Helprs", {
        action: { label: "View", onClick: () => navigate("/profile?tab=saved_helpers") },
      });
    } else {
      // A3-I3: unsaving used to end in silence while saving said so. The
      // toast carries an action because applyToastPolicy drops an actionless
      // success toast; Undo puts the Helpr back.
      successToast("Removed from your Helprs", {
        action: { label: "Undo", onClick: () => undoUnsave() },
      });
    }

    setWorking(false);
  };

  if (saved === null) {
    return (
      <Button
        variant="ghost"
        size={variant === "icon" ? "icon" : "sm"}
        disabled
        // The icon variant's own box (Q169): without `h-10 w-10 shrink-0` the
        // loading button took the Button default size, so the profile header
        // grew 8px while the saved status loaded and shrank back when it
        // landed (CLS 0.039 on /user/:id at 375).
        className={`${variant === "icon" ? "h-10 w-10 shrink-0 " : ""}${className}`}
        aria-label="Save Helpr"
        // V-186: while the saved status loads, the heart shows disabled. A spinner here read as a page stuck loading.
        data-save-helper-loading=""
      >
        <Heart className={`w-4 h-4 text-muted-foreground${variant === "full" ? " mr-1.5" : ""}`} aria-hidden />
        {variant === "full" ? "Save Helpr" : null}
      </Button>
    );
  }

  if (variant === "full") {
    return (
      <Button
        type="button"
        variant={saved ? "secondary" : "outline"}
        size="sm"
        onClick={toggle}
        disabled={working}
        className={className}
      >
        {working ? (
          <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
        ) : (
          <Heart
            className={`w-4 h-4 mr-1.5 ${saved ? "fill-primary text-primary" : ""}`}
          />
        )}
        {saved ? "Saved" : "Save Helpr"}
      </Button>
    );
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      onClick={toggle}
      disabled={working}
      className={`h-10 w-10 shrink-0 ${className}`}
      aria-label={saved ? "Unsave Helpr" : "Save Helpr"}
      // Design audit area 09 L17: the heart says its state to a screen reader too, not only by its fill.
      aria-pressed={saved}
      title={saved ? "Saved — tap to remove" : "Save this Helpr"}
    >
      {working ? (
        <Loader2 className="w-4 h-4 animate-spin" />
      ) : (
        <Heart
          className={`w-4 h-4 ${saved ? "fill-primary text-primary" : "text-muted-foreground"}`}
        />
      )}
    </Button>
  );
};

export default SaveHelperButton;
