/**
 * SHO-255 (Shops audit 12-03): both sides of an open problem on a Shops order, as Declutter's problem cards have.
 *
 *   Shop:  "The buyer reported a problem" (or "Louisiana Helpr is looking at this order" for the 60-day hold and a
 *          Helpr's answer). It may tell its side, with an optional photo (shops_add_problem_side; only Louisiana Helpr
 *          reads it). Sent again before the decision, the new side replaces the old one.
 *   Buyer: "You reported a problem". Their own report can be taken back ("I got it after all",
 *          shops_withdraw_problem), which runs their own "I got it": the shop is paid and the order is final.
 *
 * Kept out of ShopHandoverActions so that card stays under its size ratchet.
 */
import { useId, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { HiddenFileInput } from "@/components/ui/HiddenFileInput";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { ShopsNotice } from "@/components/shops/shopsUi";
import type { ShopOrder } from "@/lib/shops/orders";
import { addProblemSide, problemIsBuyers, withdrawProblem, type ShopHandover } from "@/lib/shops/handover";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { isServiceOrder } from "@/lib/shops/handoverWords";
import "@/lib/i18n/enShopOrders";
import { t as tr } from "@/lib/i18n/language";

const SIDE_MAX = 1000;

/** The shop's card while a problem is open. `canAnswer`: the order is still accepted (the server's own rule). */
export function ShopProblemSide({ order, h, userId, canAnswer, onChanged }: {
  order: ShopOrder; h: ShopHandover | null; userId: string; canAnswer: boolean; onChanged: () => void;
}) {
  const fileId = useId();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const send = useMutation({
    mutationFn: () => addProblemSide(order.id, note, photo ? { userId, file: photo } : null),
    onSuccess: () => {
      toast.success(tr("sho.side.sentToast"));
      setOpen(false);
      setNote("");
      setPhoto(null);
      onChanged();
    },
    onError: (err) => { toast.error(shopsErrorMessage(err)); onChanged(); },
  });
  const sent = !!h?.shop_side_at;
  return (
    <div className="space-y-2" data-testid="shop-handover-problem">
      <ShopsNotice tone="warn" title={problemIsBuyers(h) ? tr("sho.side.titleBuyer") : tr("sho.side.titleHelpr")}>
        <p>{sent ? tr("sho.side.sent") : canAnswer ? tr("sho.side.body") : tr("sho.side.bodyWait")}</p>
      </ShopsNotice>
      {canAnswer && (
        <Button type="button" size="sm" variant={sent ? "outline" : "default"} className={sent ? undefined : "btn-grad-primary"}
          onClick={() => { setNote(""); setPhoto(null); setOpen(true); }} data-testid="shop-problem-side-open">
          {sent ? tr("sho.side.change") : tr("sho.side.tell")}
        </Button>
      )}
      <p className="text-ds-11">
        <Link to="/support" className="font-medium text-foreground underline underline-offset-2" data-shop-problem-support="">{tr("sho.problemSideSupport")}</Link>
      </p>
      <BrandConfirmDialog
        open={open}
        onOpenChange={(o) => { if (!o) setOpen(false); }}
        title={tr("sho.side.tell")}
        description={tr("sho.side.dialogBody")}
        primaryLabel={send.isPending ? tr("sho.side.sending") : tr("sho.side.send")}
        primaryDisabled={send.isPending || !note.trim()}
        onPrimary={(e) => {
          e.preventDefault();
          send.mutate();
        }}
        secondaryLabel={tr("sho.side.notNow")}
      >
        <div className="space-y-1">
          <Label htmlFor={`${fileId}-side`}>{tr("sho.side.noteLabel")}</Label>
          <Textarea id={`${fileId}-side`} value={note} maxLength={SIDE_MAX} onChange={(e) => setNote(e.target.value)} placeholder={tr("sho.side.notePh")} />
        </div>
        <div className="space-y-1" data-testid="shop-problem-side-photo">
          <HiddenFileInput
            id={`${fileId}-side-photo`}
            accept="image/*"
            tabIndex={-1}
            disabled={send.isPending}
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              e.target.value = "";
              if (f) setPhoto(f);
            }}
          />
          {photo ? (
            <p className="flex items-center gap-2 text-ds-11">
              <span className="truncate">{tr("sho.side.photoAdded", { name: photo.name })}</span>
              <Button type="button" size="sm" variant="ghost" disabled={send.isPending} onClick={() => setPhoto(null)}>{tr("sho.side.remove")}</Button>
            </p>
          ) : (
            <Button type="button" size="sm" variant="outline" disabled={send.isPending} asChild>
              <label htmlFor={`${fileId}-side-photo`}>{tr("sho.side.addPhoto")}</label>
            </Button>
          )}
        </div>
      </BrandConfirmDialog>
    </div>
  );
}

/** The buyer's card while a problem is open. Only their own report can be taken back (problemIsBuyers). */
export function BuyerProblemNotice({ order, h, onChanged }: { order: ShopOrder; h: ShopHandover | null; onChanged: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const theirs = problemIsBuyers(h);
  const file = !!order.is_digital;
  const takeBack = useMutation({
    mutationFn: () => withdrawProblem(order.id),
    onSuccess: () => {
      toast.success(tr("sho.withdraw.doneToast"));
      setConfirming(false);
      onChanged();
    },
    onError: (err) => { setConfirming(false); toast.error(shopsErrorMessage(err)); onChanged(); },
  });
  const label = file ? tr("sho.withdraw.file") : isServiceOrder(order) ? tr("sho.withdraw.done") : tr("sho.withdraw.gotIt");
  return (
    <div className="space-y-2" data-testid="shop-handover-problem">
      <ShopsNotice title={theirs ? tr("sho.withdraw.title") : tr("sho.withdraw.titleHelpr")}>
        <p>{tr("sho.withdraw.body")}</p>
      </ShopsNotice>
      {theirs && (
        <Button type="button" size="sm" variant="outline" disabled={takeBack.isPending} onClick={() => setConfirming(true)} data-testid="shop-problem-withdraw">
          {label}
        </Button>
      )}
      <BrandConfirmDialog
        open={confirming}
        onOpenChange={(o) => { if (!o) setConfirming(false); }}
        title={tr("sho.withdraw.confirmTitle")}
        description={file ? tr("sho.withdraw.confirmBodyFile") : tr("sho.withdraw.confirmBody")}
        primaryLabel={takeBack.isPending ? tr("sho.withdraw.saving") : tr("sho.withdraw.confirm")}
        primaryDisabled={takeBack.isPending}
        onPrimary={(e) => {
          e.preventDefault();
          takeBack.mutate();
        }}
        secondaryLabel={tr("sho.withdraw.notNow")}
      />
    </div>
  );
}
