import { useState } from "react";
import { DateTimeField } from "@/components/DateTimeField";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSell";


/** `<input type="datetime-local">` value -> ISO (the device's own time zone). */
function toIso(v: string): string | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/**
 * A day-and-time picker folded behind one button (Declutter deep audit #32, 2026-10-28, shots
 * 44-seller-sold-p2/p3-390: the porch card stacked two full date-and-time pickers and 5 buttons at 390). Closed, it
 * is one outline button ("Move the pickup", "Out until a time…"); tapped, it opens the shared DateTimeField with its
 * own label, the confirm button and Cancel, across the whole row. A confirm sends and folds it again.
 */
export function FoldedTimePicker({ id, openLabel, title, fieldLabel, confirmLabel, pending, onConfirm }: {
  id: string;
  /** The closed button's words. */
  openLabel: string;
  /** The open picker's shown label. */
  title: string;
  /** DateTimeField's own name for the field. */
  fieldLabel: string;
  confirmLabel: string;
  pending: boolean;
  /** DEC-188: return the move's promise and the picker stays open until it is answered; a refusal keeps the chosen time. */
  onConfirm: (iso: string) => void | Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [sending, setSending] = useState(false);
  const close = () => {
    setOpen(false);
    setValue("");
  };
  if (!open) {
    return (
      <Button type="button" variant="outline" size="sm" className="text-ds-13 font-semibold" aria-expanded={false} disabled={pending} onClick={() => setOpen(true)}>
        {openLabel}
      </Button>
    );
  }
  const iso = toIso(value);
  const confirm = async (at: string) => {
    setSending(true);
    try {
      await onConfirm(at);
      close();
    } catch {
      // Refused: the caller has already said why; the picker stays open with the time the seller chose.
    } finally {
      setSending(false);
    }
  };
  return (
    <div className="basis-full space-y-2" data-folded-time="">
      <label htmlFor={id} className="block text-ds-11 font-medium">{title}</label>
      <DateTimeField id={id} label={fieldLabel} value={value} onChange={setValue} />
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" className="text-ds-13 font-semibold" disabled={pending || sending || !iso} onClick={() => { if (iso) void confirm(iso); }}>
          {confirmLabel}
        </Button>
        <Button type="button" variant="outline" size="sm" className="text-ds-13 font-semibold" onClick={close}>{t("dho.foldedCancel")}</Button>
      </div>
    </div>
  );
}
