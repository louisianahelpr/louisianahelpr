/**
 * The tenant's repair request form (Q38: category, description, photos, urgency, when someone may come in, pets on
 * site, OK to enter without me, private gate/lock notes).
 *
 * An EMERGENCY (Q40, HOM-03): what to do right now first (911, the utility), then ONE tap, "I'm safe. Tell my landlord
 * now", tells the landlord with nothing left to type. The screen then says what really went out, and asks for the
 * details after (EmergencyReport.tsx). The app never sends a Helpr on its own.
 */
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { fileRequest, reportEmergency, type EmergencyTold } from "@/lib/rentals/api";
import { URGENCY_LABEL, emergencySteps, rentalsErrorMessage, urgencyLabel, type Urgency } from "@/lib/rentals/copy";
import { confirmConsequential } from "@/lib/toastPolicy";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enHomes";
import { CategorySelect, DetailFields, EMPTY_DETAILS, EmergencyDetailsForm, EmergencyToldCard, type DetailValues } from "./EmergencyReport";

export function MaintenanceRequestForm({ tenancyId, uid, onFiled }: { tenancyId: string; uid: string; onFiled: () => void }) {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState("");
  const [urgency, setUrgency] = useState<Urgency | "">("");
  const [details, setDetails] = useState<DetailValues>(EMPTY_DETAILS);
  const [reported, setReported] = useState<{ requestId: string; told: EmergencyTold | null } | null>(null);

  const close = () => {
    setOpen(false);
    setCategory("");
    setUrgency("");
    setDetails(EMPTY_DETAILS);
    setReported(null);
  };
  const send = useMutation({
    mutationFn: () => fileRequest(uid, { tenancyId, category, urgency: urgency as Urgency, ...details }),
    onSuccess: () => {
      confirmConsequential(t("hm.req.sent"));
      close();
      onFiled();
    },
    onError: (e) => toast.error(rentalsErrorMessage(e)),
  });
  const tell = useMutation({
    mutationFn: () => reportEmergency(uid, tenancyId, category),
    onSuccess: (r) => {
      setReported(r);
      onFiled();
    },
  });

  if (!open) {
    return (
      <Button type="button" size="sm" onClick={() => setOpen(true)}>
        {t("hm.req.open")}
      </Button>
    );
  }
  if (reported) {
    return (
      <div className="space-y-3">
        <EmergencyToldCard told={reported.told} />
        <EmergencyDetailsForm uid={uid} requestId={reported.requestId} category={category} onSent={() => { close(); onFiled(); }} onLater={close} />
      </div>
    );
  }

  const emergency = urgency === "emergency";
  return (
    <form
      className="space-y-3"
      aria-label={t("hm.req.formLabel")}
      onSubmit={(e) => {
        e.preventDefault();
        if (!category || !urgency) return toast.error(t("hm.req.pickBoth"));
        if (emergency) return;
        send.mutate();
      }}
    >
      <CategorySelect value={category} onChange={setCategory} />
      <fieldset className="space-y-1">
        <legend className="text-sm font-medium mb-1">{t("hm.req.howUrgent")}</legend>
        {(Object.keys(URGENCY_LABEL) as Urgency[]).map((u) => (
          <label key={u} className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="radio"
              className="h-4 w-4 min-h-0 min-w-0 shrink-0" style={{ accentColor: "hsl(var(--primary))" }}
              name={`urgency-${tenancyId}`}
              value={u}
              checked={urgency === u}
              onChange={() => setUrgency(u)}
            />
            {urgencyLabel(u)}
          </label>
        ))}
      </fieldset>

      {emergency ? (
        <div role="alert" className="rounded-xl border-2 border-destructive p-3 space-y-2">
          <p className="font-semibold">{t("hm.em.title")}</p>
          <ul className="list-disc pl-5 text-sm space-y-1">
            {emergencySteps().map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
          <Button asChild size="sm" variant="destructive">
            <a href="tel:911">{t("hm.em.call911")}</a>
          </Button>
          {/* HOM-03: this tap IS the alert. Nothing is left to fill in before the landlord hears. */}
          <Button type="button" size="wrap" className="w-full" disabled={tell.isPending} onClick={() => tell.mutate()}>
            {tell.isPending ? t("hm.em.telling") : t("hm.em.tell")}
          </Button>
          {tell.isError && (
            <p className="text-sm font-semibold text-destructive-ink" data-testid="emergency-not-sent">
              {t("hm.em.failed", { why: rentalsErrorMessage(tell.error) })} {t("hm.em.callThem")}
            </p>
          )}
        </div>
      ) : (
        <>
          <DetailFields value={details} onChange={setDetails} />
          <div className="flex gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setOpen(false)}>
              {t("hm.req.cancel")}
            </Button>
            <Button type="submit" size="sm" disabled={send.isPending}>
              {send.isPending ? t("hm.req.sending") : t("hm.req.send")}
            </Button>
          </div>
        </>
      )}
    </form>
  );
}
