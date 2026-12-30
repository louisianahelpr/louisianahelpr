/**
 * The landlord's lease form (LeasePanel.tsx opens it in a sheet): one step at a time, saved on each Next and on Close
 * (HOM-44), then the whole lease to read, a tick for each clause both sides initial, agreement to sign electronically and
 * a typed name: "Sign and send". An answer that can't be true (HOM-09) is named under its own box, stops the step, and
 * stops the signing; the server refuses the same ones.
 */
import { useImperativeHandle, useMemo, useState, type Ref } from "react";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { SheetFooter, SheetPrimaryAction, SheetSecondaryAction } from "@/components/ui/sheet";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { rentalsErrorMessage } from "@/lib/rentals/copy";
import {
  LEASE_FIELDS,
  LEASE_INITIALED,
  LEASE_STEPS,
  LEASE_TEMPLATE_VERSION,
  cleanLeaseFields,
  initialLeaseFields,
  isFieldShown,
  leaseFieldHint,
  leaseFieldLabel,
  leaseInitialKeys,
  leaseInitialLabel,
  leaseOptionLabel,
  leaseStepHint,
  leaseStepTitle,
  missingLeaseFields,
  type LeaseField,
  type LeaseFields,
} from "@/lib/rentals/leaseTemplate";
import { leaseAdults } from "@/lib/rentals/leaseAdults";
import { leaseTermProblems, leaseTermWords } from "@/lib/rentals/leaseTerms";
import { leaseSections, saveLeaseDraft, sendSavedLease, type OpenLease } from "@/lib/rentals/lease";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enHomes";
import { LeaseText } from "./LeaseSigned";

export const leaseKey = (tenancyId: string) => ["rent-lease", tenancyId];

/** A tick per initialed clause, then agreement to sign electronically and a typed name (lead review #3). */
export function SignBlock(props: {
  fields: LeaseFields;
  ticks: Record<string, boolean>;
  setTicks: (f: (t: Record<string, boolean>) => Record<string, boolean>) => void;
  consent: boolean;
  setConsent: (v: boolean) => void;
  name: string;
  setName: (v: string) => void;
  nameId: string;
}) {
  const initialed = LEASE_INITIALED.filter((c) => props.fields[c.key] === true);
  return (
    <div className="space-y-3">
      {initialed.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">{t("hm.lease.initialEach")}</legend>
          {initialed.map((c) => (
            <label key={c.key} className="flex min-h-11 items-start gap-2 text-sm">
              <Checkbox checked={props.ticks[c.key] === true} onCheckedChange={(v) => props.setTicks((cur) => ({ ...cur, [c.key]: v === true }))} aria-label={leaseInitialLabel(c)} />
              <span>{leaseInitialLabel(c)}</span>
            </label>
          ))}
        </fieldset>
      )}
      {/* Consent is not an initial: its own line, with the signature (coordinator, 2026-10-19). */}
      <div className="space-y-3 border-t border-border pt-3">
        <label className="flex min-h-11 items-start gap-2 text-sm font-medium">
          <Checkbox checked={props.consent} onCheckedChange={(v) => props.setConsent(v === true)} aria-label={t("hm.lease.consentAria")} />
          <span>{t("hm.lease.consent")}</span>
        </label>
        <div className="space-y-1">
          <label htmlFor={props.nameId} className="text-sm font-medium">
            {t("hm.lease.typeName")}
          </label>
          <Input id={props.nameId} value={props.name} maxLength={120} autoComplete="name" onChange={(e) => props.setName(e.target.value)} />
        </div>
      </div>
    </div>
  );
}

export function ticked(fields: LeaseFields, ticks: Record<string, boolean>): { keys: string[]; all: boolean } {
  const need = leaseInitialKeys(fields);
  return { keys: need.filter((k) => ticks[k]), all: need.every((k) => ticks[k]) };
}

function FieldInput({ field, value, error, onChange }: { field: LeaseField; value: LeaseFields[string] | undefined; error: string | null; onChange: (v: string | boolean) => void }) {
  const id = `lease-${field.key}`;
  const label = leaseFieldLabel(field);
  const hint = leaseFieldHint(field);
  if (field.kind === "yes") {
    return (
      <div>
        <label htmlFor={id} className="flex min-h-11 items-center justify-between gap-3 py-1 text-sm">
          <span>{label}</span>
          <Switch id={id} checked={value === true} onCheckedChange={(c) => onChange(c)} />
        </label>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
    );
  }
  const str = typeof value === "string" ? value : "";
  return (
    <div className="space-y-1">
      <label htmlFor={field.kind === "choice" ? undefined : id} id={field.kind === "choice" ? id : undefined} className="text-sm font-medium">
        {label}
      </label>
      {field.kind === "choice" ? (
        <div className="flex flex-wrap gap-2" role="group" aria-labelledby={id}>
          {field.options?.map((o) => (
            <Button key={o.value} type="button" size="wrapSm" variant={str === o.value ? "default" : "outline"} aria-pressed={str === o.value} className="rounded-full" onClick={() => onChange(o.value)}>
              {leaseOptionLabel(field, o)}
            </Button>
          ))}
        </div>
      ) : field.kind === "long" ? (
        <Textarea id={id} value={str} maxLength={4000} rows={3} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <Input
          id={id}
          className="min-w-0"
          value={str}
          maxLength={field.kind === "text" ? 400 : 40}
          type={field.kind === "date" ? "date" : "text"}
          inputMode={field.kind === "money" ? "decimal" : field.kind === "number" ? "numeric" : undefined}
          placeholder={field.kind === "money" ? "$" : undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      {error && <p id={`${id}-error`} role="alert" className="text-xs text-destructive-ink">{error}</p>}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** What the sheet around the form calls when someone closes it any other way (the X, a tap outside, a swipe). */
export interface LeaseEditorHandle {
  close: () => void;
}

export function LeaseEditor({ tenancyId, adultsHere = null, draft, prefill, onClose, handle }: { tenancyId: string; adultsHere?: number | null; draft: OpenLease | null; prefill?: LeaseFields; onClose: () => void; handle: Ref<LeaseEditorHandle> }) {
  const qc = useQueryClient();
  const [fields, setFields] = useState<LeaseFields>(() => ({ ...initialLeaseFields(), ...prefill, ...(draft?.fields ?? {}) }));
  // What the server has (or, for a new lease, what the form opened with): anything else is not saved yet.
  const [saved, setSaved] = useState<string>(() => JSON.stringify(cleanLeaseFields(fields)));
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [consent, setConsent] = useState(false);
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const [lost, setLost] = useState<string | null>(null);
  const reviewing = step === LEASE_STEPS.length;
  // HOM-10: each adult the lease names signs in their own account, so each has joined this home before it can be sent.
  const adults = leaseAdults(typeof fields.tenant_names === "string" ? fields.tenant_names : "");
  const notAll = adults.length > 1 && adultsHere !== null && adultsHere !== adults.length
    ? rentalsErrorMessage({ message: adultsHere < adults.length ? "lease_adults_not_joined" : "lease_adults_missing" })
    : null;
  const missing = useMemo(() => missingLeaseFields(fields), [fields]);
  const problems = useMemo(() => leaseTermProblems(cleanLeaseFields(fields)), [fields]);
  // The words as they will be stored (normalised), so what the landlord reads is what is hashed.
  const sections = useMemo(() => (reviewing ? leaseSections(LEASE_TEMPLATE_VERSION, cleanLeaseFields(fields)) ?? [] : []), [reviewing, fields]);
  const refresh = () => void qc.invalidateQueries({ queryKey: leaseKey(tenancyId) });
  const initials = ticked(fields, ticks);
  const now = JSON.stringify(cleanLeaseFields(fields));

  const save = useMutation({
    mutationFn: () => saveLeaseDraft(tenancyId, fields),
    onSuccess: () => {
      setSaved(now);
      refresh();
      setStep((s) => s + 1);
    },
    onError: (e) => toast.error(rentalsErrorMessage(e)),
  });
  // HOM-44: closing keeps what was typed.
  const saveAndClose = useMutation({
    mutationFn: () => saveLeaseDraft(tenancyId, fields),
    onSuccess: () => {
      toast(t("hm.lease.draftSaved"));
      refresh();
      onClose();
    },
    onError: (e) => setLost(rentalsErrorMessage(e)),
  });
  const send = useMutation({
    // Saved, read back and re-hashed before anything is sent (lead review round 3 M1a).
    mutationFn: () => sendSavedLease(tenancyId, fields, name, consent, initials.keys),
    onSuccess: () => {
      toast(t("hm.lease.sent"));
      refresh();
      onClose();
    },
    onError: (e) => toast.error(rentalsErrorMessage(e)),
  });
  const close = () => {
    if (save.isPending || saveAndClose.isPending || send.isPending) return;
    if (now === saved) onClose();
    else saveAndClose.mutate();
  };
  useImperativeHandle(handle, () => ({ close }));

  const stepFields = reviewing ? [] : LEASE_FIELDS.filter((f) => f.step === LEASE_STEPS[step].id && isFieldShown(f, fields));
  const stepBlocked = stepFields.some((f) => problems.includes(f.key));
  const set = (k: string, v: string | boolean) => setFields((cur) => ({ ...cur, [k]: v }));
  const fixList = [
    ...problems.map((k) => LEASE_FIELDS.find((f) => f.key === k)).filter((f): f is LeaseField => !!f).map((f) => ({ f, why: leaseTermWords(f.key) })),
    ...missing.filter((f) => !problems.includes(f.key)).map((f) => ({ f, why: "" })),
  ];

  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground" aria-live="polite">
        {reviewing ? t("hm.lease.readThenSign") : t("hm.lease.step", { n: step + 1, of: LEASE_STEPS.length, hint: leaseStepHint(LEASE_STEPS[step]) })}
      </p>
      <p className="text-xs text-muted-foreground" data-testid="lease-in-english">{t("hm.lease.inEnglish")}</p>
      {draft?.change_request && (
        <p className="rounded-lg bg-muted p-2 text-xs" data-testid="lease-change-request">
          {t("hm.lease.tenantAsked", { what: draft.change_request })}
        </p>
      )}
      {!reviewing ? (
        <div className="space-y-3">
          <h3 className="text-base font-semibold">{leaseStepTitle(LEASE_STEPS[step])}</h3>
          {stepFields.map((f) => (
            <FieldInput key={f.key} field={f} value={fields[f.key]} error={problems.includes(f.key) ? leaseTermWords(f.key) : null} onChange={(v) => set(f.key, v)} />
          ))}
          {LEASE_STEPS[step].id === "parties" && adults.length > 1 && !stepBlocked && (
            <p className="rounded-lg bg-muted p-2 text-xs" data-testid="lease-adults">
              {notAll ?? t("hm.lease.eachAdultSigns", { names: adults.join(", ") })}
            </p>
          )}
        </div>
      ) : (
        <>
          {fixList.length > 0 ? (
            <div role="alert" className="space-y-1 rounded-lg bg-muted p-2 text-xs">
              <p className="font-medium">{t("hm.lease.fixFirst")}</p>
              <ul className="list-disc pl-5">
                {fixList.slice(0, 8).map(({ f, why }) => (
                  <li key={f.key}>
                    <InlineTextButton className="underline" onClick={() => setStep(LEASE_STEPS.findIndex((s) => s.id === f.step))}>
                      {leaseFieldLabel(f)}
                    </InlineTextButton>
                    {why ? `: ${why}` : ""}
                  </li>
                ))}
              </ul>
              {fixList.length > 8 && <p>{t("hm.lease.andMore", { n: fixList.length - 8 })}</p>}
            </div>
          ) : null}
          {notAll && fixList.length === 0 && <p role="alert" className="rounded-lg bg-muted p-2 text-xs" data-testid="lease-adults">{notAll}</p>}
          <div className="max-h-[45dvh] overflow-y-auto rounded-lg border border-border p-3">
            <LeaseText sections={sections} />
          </div>
          <SignBlock fields={fields} ticks={ticks} setTicks={setTicks} consent={consent} setConsent={setConsent} name={name} setName={setName} nameId="lease-landlord-name" />
          <p className="text-xs text-muted-foreground">{t("hm.lease.tenantGets")}</p>
        </>
      )}
      <SheetFooter>
        <SheetSecondaryAction type="button" onClick={() => (step === 0 ? close() : setStep((s) => s - 1))}>
          {step === 0 ? (now === saved ? t("hm.close") : t("hm.lease.saveClose")) : t("hm.back")}
        </SheetSecondaryAction>
        {!reviewing ? (
          <SheetPrimaryAction type="button" disabled={save.isPending || stepBlocked} onClick={() => save.mutate()}>
            {save.isPending ? t("hm.saving") : step === LEASE_STEPS.length - 1 ? t("hm.lease.saveRead") : t("hm.lease.saveNext")}
          </SheetPrimaryAction>
        ) : (
          <SheetPrimaryAction
            type="button"
            disabled={send.isPending || fixList.length > 0 || notAll !== null || name.trim().length < 2 || !consent || !initials.all}
            onClick={() => send.mutate()}
          >
            {send.isPending ? t("hm.req.sending") : t("hm.lease.signSend")}
          </SheetPrimaryAction>
        )}
      </SheetFooter>
      <BrandConfirmDialog
        open={lost !== null}
        onOpenChange={(o) => { if (!o) setLost(null); }}
        title={t("hm.lease.lostTitle")}
        description={`${lost ?? ""} ${t("hm.lease.lostBody")}`}
        primaryLabel={t("hm.lease.closeAnyway")}
        primaryTone="sienna"
        primaryHaptic="warning"
        onPrimary={() => {
          setLost(null);
          onClose();
        }}
        secondaryLabel={t("hm.lease.keepEditing")}
      />
    </div>
  );
}
