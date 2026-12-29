/**
 * After "I'm safe. Tell my landlord now" (HOM-03): what really went out to the landlord, and the details of the
 * problem. The server answers which ways it used (rentals_tell_emergency); nothing here claims one it did not name, or
 * that the landlord has read it. The same two pieces show on the repair page while the details are missing.
 */
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Camera } from "lucide-react";
import { HiddenFileInput } from "@/components/ui/HiddenFileInput";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { addRequestDetails, type EmergencyTold, type RequestDetails } from "@/lib/rentals/api";
import { MAINTENANCE_CATEGORIES, categoryLabel, rentalsErrorMessage } from "@/lib/rentals/copy";
import { confirmConsequential } from "@/lib/toastPolicy";
import { getLang, t } from "@/lib/i18n/language";
import "@/lib/i18n/enHomes";
import { LabeledBox } from "./PropertyForm";
import { NativeSelect } from "@/components/ui/select";

// The private user-documents bucket takes JPEG/PNG/WebP/HEIC/PDF up to 10 MB
// (storage.buckets, measured on prod 2026-10-15): no video yet.
const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

export type DetailValues = Omit<RequestDetails, "category">;
export const EMPTY_DETAILS: DetailValues = { description: "", photos: [], accessWindows: "", petsOnSite: false, okToEnterAlone: false, accessNotes: "" };

export function CategorySelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="block text-sm">
      <span className="block mb-1 font-medium">{t("hm.req.what")}</span>
      <NativeSelect value={value} onChange={(e) => onChange(e.target.value)} required>
        <option value="">{t("hm.req.choose")}</option>
        {MAINTENANCE_CATEGORIES.map((c) => (
          <option key={c.value} value={c.value}>
            {categoryLabel(c.value)}
          </option>
        ))}
      </NativeSelect>
    </label>
  );
}

/** What happened, photos, when to come, pets, entry and the private gate notes: the same boxes for every request. */
export function DetailFields({ value, onChange }: { value: DetailValues; onChange: (v: DetailValues) => void }) {
  const set = <K extends keyof DetailValues>(k: K, v: DetailValues[K]) => onChange({ ...value, [k]: v });
  return (
    <>
      {/* HOM-34: these words become a public job post if the landlord posts one. Said before they are typed. */}
      <LabeledBox label={t("hm.req.describe")} hint={t("hm.req.whoReads")}>
        <Textarea rows={3} maxLength={2000} value={value.description} onChange={(e) => set("description", e.target.value)} required minLength={10} />
      </LabeledBox>
      {/* A button in the app's own look, never the browser's "Choose Files" box (walk 12-29, noRawFilePicker). */}
      <label className="block text-sm">
        <span className="block mb-1 font-medium">{t("hm.req.photos")}</span>
        <span className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-border bg-card px-4 text-ds-14 font-semibold text-foreground focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 ring-offset-background">
          <Camera className="h-4 w-4" aria-hidden />
          {value.photos.length > 0 ? t("hm.req.photosAdded", { n: value.photos.length }) : t("hm.req.photosAdd")}
        <HiddenFileInput
          accept="image/jpeg,image/png,image/webp,image/heic"
          multiple
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            const tooBig = files.find((f) => f.size > MAX_PHOTO_BYTES);
            if (tooBig) toast.error(t("hm.req.photoTooBig", { name: tooBig.name }));
            set("photos", files.filter((f) => f.size <= MAX_PHOTO_BYTES).slice(0, 10));
          }}
        />
        </span>
      </label>
      <label className="block text-sm">
        <span className="block mb-1 font-medium">{t("hm.req.when")}</span>
        <Input maxLength={300} placeholder={t("hm.req.whenExample")} value={value.accessWindows} onChange={(e) => set("accessWindows", e.target.value)} />
      </label>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <Checkbox checked={value.petsOnSite} onCheckedChange={(v) => set("petsOnSite", v === true)} />
        {t("hm.req.pets")}
      </label>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <Checkbox checked={value.okToEnterAlone} onCheckedChange={(v) => set("okToEnterAlone", v === true)} />
        {t("hm.req.enterAlone")}
      </label>
      <label className="block text-sm">
        <span className="block mb-1 font-medium">{t("hm.req.gate")}</span>
        <Input maxLength={500} value={value.accessNotes} onChange={(e) => set("accessNotes", e.target.value)} />
        <span className="block text-xs text-muted-foreground mt-1">{t("hm.req.gateWho")}</span>
      </label>
    </>
  );
}

function timeOf(iso: string): string {
  return new Date(iso).toLocaleTimeString(getLang() === "es" ? "es-US" : "en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" });
}

/** "in the app, to their phone and by email": only the ways the server used. */
function waysWords(told: EmergencyTold): string {
  const ways = [told.app ? t("hm.em.way.app") : "", told.phone ? t("hm.em.way.phone") : "", told.email ? t("hm.em.way.email") : ""].filter(Boolean);
  if (ways.length < 2) return ways[0] ?? "";
  return t("hm.em.and", { first: ways.slice(0, -1).join(", "), last: ways[ways.length - 1] });
}

/**
 * What the server did with the alert. A notice that only waits inside the app rings nothing, so app-only counts as not
 * reached: call them. `told` null: an older server took the report and cannot say which ways it used.
 */
export function EmergencyToldCard({ told }: { told: EmergencyTold | null }) {
  const reached = told === null || told.phone || told.email;
  if (!reached) {
    return (
      <div role="alert" className="rounded-xl border-2 border-destructive p-3 space-y-1" data-testid="emergency-not-reached">
        <p className="font-semibold">{t("hm.em.notReached")}</p>
        <p className="text-sm">{t("hm.em.notReachedBody")}</p>
      </div>
    );
  }
  return (
    <div role="status" className="rounded-xl border border-border bg-muted p-3 space-y-1" data-testid="emergency-told">
      <p className="font-semibold">{told?.at ? t("hm.em.told", { time: timeOf(told.at) }) : t("hm.em.toldPlain")}</p>
      <p className="text-sm">
        {told ? `${t("hm.em.toldHow", { ways: waysWords(told) })} ` : ""}
        {t("hm.em.noReceipt")}
      </p>
    </div>
  );
}

/** The rest of an emergency the landlord already knows about. */
export function EmergencyDetailsForm({ uid, requestId, category: first, onSent, onLater }: {
  uid: string; requestId: string; category: string; onSent: () => void; onLater?: () => void;
}) {
  const [category, setCategory] = useState(first);
  const [details, setDetails] = useState<DetailValues>(EMPTY_DETAILS);
  const m = useMutation({
    mutationFn: () => addRequestDetails(uid, requestId, { category, ...details }),
    onSuccess: () => {
      confirmConsequential(t("hm.em.detailsSent"));
      onSent();
    },
    onError: (e) => toast.error(rentalsErrorMessage(e)),
  });
  return (
    <form
      className="space-y-3"
      aria-label={t("hm.em.addDetails")}
      onSubmit={(e) => {
        e.preventDefault();
        m.mutate();
      }}
    >
      <p className="text-sm font-medium">{t("hm.em.nowDescribe")}</p>
      <CategorySelect value={category} onChange={setCategory} />
      <DetailFields value={details} onChange={setDetails} />
      <div className="flex gap-2">
        {onLater && (
          <Button type="button" size="sm" variant="outline" onClick={onLater}>
            {t("hm.em.later")}
          </Button>
        )}
        <Button type="submit" size="sm" disabled={m.isPending}>
          {m.isPending ? t("hm.req.sending") : t("hm.em.sendDetails")}
        </Button>
      </div>
    </form>
  );
}
