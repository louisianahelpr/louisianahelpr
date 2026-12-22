/**
 * "Permit on file" for the shop owner (docs/NOT-LAUNCHED.md Q1952; spec L47, L52; migration 20261110195956).
 * Optional. A shop that holds a food permit sends a copy and
 * its expiry date; once an admin checks it, the shop page shows "Permit on file" until that date. A turned-down copy
 * shows the admin's reason and can be sent again. Saves on its own, outside the shop form (like the pickup address).
 */
import { useId, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useReportUnsaved } from "./unsavedSections";
import { getLang, t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";
import "@/lib/i18n/enShopEdit";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { HiddenFileInput } from "@/components/ui/HiddenFileInput";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { heicToJpeg, isHeicFile } from "@/lib/heicToJpeg";
import type { MsgKey } from "@/lib/i18n/en";
import { fetchMyPermits, PERMIT_DOC_EXT_BY_TYPE, submitPermit, type MyPermit, type PermitKind } from "@/lib/shops/permits";

const KEY = ["shops", "my-permits"] as const;

/** SHO-049: each kind's name in the member's language (PERMIT_KIND_LABEL keeps the English, enShopEdit holds both). */
const PERMIT_KIND_KEY: Record<PermitKind, MsgKey> = {
  food_permit: "sed.pm.kind.food_permit",
  inflatable_registration: "sed.pm.kind.inflatable_registration",
};

function dateLabel(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1).toLocaleDateString(getLang() === "es" ? "es-US" : undefined, { month: "long", day: "numeric", year: "numeric" });
}

/** SHO-422: a renewal sits next to the checked permit it will replace, so the two lines say which is which. */
function statusLine(p: MyPermit, all: MyPermit[]): string {
  const renewing = p.status === "pending" && all.some((o) => o.kind === p.kind && o.status === "verified" && !o.expired);
  if (renewing) return t("sed.pm.renewalSent");
  if (p.status === "verified") return t(p.expired ? "sed.pm.expired" : "sed.pm.checked", { date: dateLabel(p.expires_on) });
  // SHO-426 (fix queue 12-03): the admin's note ends in one period before the next sentence ("blurry photo. Send...").
  if (p.status === "rejected") return t("sed.pm.rejected", { note: (p.review_note ?? t("sed.pm.noReason")).trim().replace(/\.+$/, "") });
  return t("sed.pm.sent");
}

/** Today in the member's own calendar, as YYYY-MM-DD, the earliest expiry the date input offers (SHO-426). */
function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function ShopPermitSection({ userId, lockedNote = null }: { userId: string; lockedNote?: string | null }) {
  const qc = useQueryClient();
  const { t: tp } = useLanguage();
  const ids = { file: useId(), date: useId() };
  const fileInput = useRef<HTMLInputElement>(null);
  const current = useQuery({ queryKey: KEY, queryFn: fetchMyPermits });
  // SHO-425/SHO-438: only a food permit can be sent for now. Inflatables can't be listed yet (Q1949), so offering their
  // registration confused newcomers; the kind stays on the server, and a registration already sent still shows above.
  const kind: PermitKind = "food_permit";
  const [file, setFile] = useState<File | null>(null);
  const [expires, setExpires] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  // SHO-039: a chosen copy or date not sent yet is named before the main save leaves the page, like the other parts.
  useReportUnsaved(tp("shb.unsaved.permit"), !!file || expires !== "");

  const send = useMutation({
    mutationFn: async () => {
      // SHO-466: a HEIC photo can't be drawn in Chrome or Firefox, so the admin would see nothing. It goes up as a JPEG,
      // or, when this browser can't read it either, the owner is told to send another format.
      let doc = file as File;
      if (isHeicFile(doc)) {
        const jpg = await heicToJpeg(doc);
        if (!jpg) throw Object.assign(new Error("heic_unreadable"), { userMessage: tp("sed.pm.heicFailed") });
        doc = jpg;
      }
      await submitPermit(userId, kind, doc, expires);
    },
    onSuccess: () => {
      toast(tp("sed.pm.sentToast"));
      setFile(null);
      setExpires("");
      void qc.invalidateQueries({ queryKey: KEY });
    },
    onError: (err) => setProblem(shopsErrorMessage(err)),
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!file) return setProblem(tp("sed.pm.needFile"));
    if (!PERMIT_DOC_EXT_BY_TYPE[file.type]) return setProblem(tp("sed.pm.badFile"));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expires)) return setProblem(tp("sed.pm.needDate"));
    setProblem(null);
    send.mutate();
  };

  return (
    <section className="space-y-3 rounded-2xl border border-border bg-card p-4" aria-labelledby="shop-permit-heading" data-testid="shop-permit">
      <div className="space-y-1">
        <h2 id="shop-permit-heading" className="text-base font-semibold">{tp("sed.pm.title")}</h2>
        <p className="text-ds-13 text-muted-foreground">
          {tp("sed.pm.help")}
        </p>
      </div>
      {current.isError ? (
        <ErrorState variant="inline" title={tp("sed.pm.loadFailed")} body={shopsErrorMessage(current.error)} onRetry={() => void current.refetch()} />
      ) : current.isLoading ? (
        <div role="status" aria-label={tp("sed.pm.loading")}><Skeleton className="h-10 w-full rounded-xl" /></div>
      ) : (
        <>
          {(current.data ?? []).length > 0 && (
            <ul className="space-y-2">
              {(current.data ?? []).map((p) => (
                <li key={`${p.kind}-${p.status}`} className="text-ds-13" data-testid="shop-permit-row">
                  <span className="font-medium">{tp(PERMIT_KIND_KEY[p.kind])}:</span> {statusLine(p, current.data ?? [])}
                </li>
              ))}
            </ul>
          )}
          <form className="space-y-3" onSubmit={onSubmit} noValidate>
            <div className="space-y-1.5">
              <Label htmlFor={ids.file}>{tp("sed.pm.file")}</Label>
              {/* SHO-438: the app's own button in place of the browser's "Choose File / No file chosen". */}
              <HiddenFileInput ref={fileInput} id={ids.file} tabIndex={-1}
                accept="application/pdf,image/png,image/jpeg,image/webp,image/heic"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              <Button type="button" variant="outline" className="w-full" onClick={() => fileInput.current?.click()} aria-describedby={file ? `${ids.file}-chosen` : undefined}>
                {tp("sed.pm.choose")}
              </Button>
              {file && <p id={`${ids.file}-chosen`} className="text-ds-13 text-muted-foreground [overflow-wrap:anywhere]" data-testid="shop-permit-chosen">{tp("sed.pm.chosen", { name: file.name })}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={ids.date}>{tp("sed.pm.expires")}</Label>
              <Input id={ids.date} type="date" className="min-w-0" min={todayIso()} value={expires} onChange={(e) => setExpires(e.target.value)} />
            </div>
            {problem && <p className="text-ds-13 text-destructive-ink" role="alert">{problem}</p>}
            <Button type="submit" className="w-full" variant="outline" disabled={send.isPending || !!lockedNote}>
              {send.isPending ? tp("sed.pm.sending") : tp("sed.pm.send")}
            </Button>
            {lockedNote && <p className="text-ds-11 text-muted-foreground" data-testid="shop-permit-locked">{lockedNote}</p>}
          </form>
        </>
      )}
    </section>
  );
}
