/**
 * The two photo steps of a delivery, shared by the delivery card and "My route" (and its map):
 * "Picked up" (a photo at the pickup point) and "Left at the door" (a photo at the drop-off).
 * The rules are the server's (helpr_task_picked_up / helpr_task_delivered); this only sends them.
 */
import { useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { currentPosition } from "@/lib/declutter/position";
import { markDelivered, markPickedUp, uploadTaskPhoto } from "@/lib/helprTasks/api";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclDeliver";

export function invalidateTasks(qc: ReturnType<typeof useQueryClient>) {
  void qc.invalidateQueries({ queryKey: ["helpr-tasks"] });
  void qc.invalidateQueries({ queryKey: ["declutter", "my-cart"] });
}

/**
 * `handedOver`: the seller tapped "Handed over" for this Helpr (helpr_my_route / helpr_task_view handed_over_at). Then
 * Picked up goes through with location off (DEC-196, Q1-18): helpr_task_picked_up takes the photo with no location once
 * the item was handed over to this Helpr and logs "no location". Otherwise a refused location stops it, as before.
 */
export function useTaskSteps(taskId: string, userId: string, onDelivered?: () => void, handedOver = false) {
  const qc = useQueryClient();
  const done = (msg: string) => { toast(msg); invalidateTasks(qc); };
  // BUY-40: location first (a refusal uploads nothing), then the photo once per file (a retry reuses it).
  const pickedUpPhoto = useRef<{ file: File; path: string } | null>(null);
  const pickedUp = useMutation({
    mutationFn: async (file: File) => {
      const where = await currentPosition().catch((e: unknown) => {
        if (handedOver) return null;
        throw e;
      });
      if (pickedUpPhoto.current?.file !== file) pickedUpPhoto.current = { file, path: await uploadTaskPhoto(userId, taskId, file) };
      await markPickedUp(taskId, pickedUpPhoto.current.path, where);
    },
    onSuccess: () => done(t("ddw.step.pickedToast")),
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  // The drop-off photo is uploaded once: a retry after a refusal reuses it (lh-silent-failure #10).
  const uploaded = useRef<{ file: File; path: string } | null>(null);
  const delivered = useMutation({
    mutationFn: async (file: File | null) => {
      let path: string | null = null;
      if (file) {
        if (uploaded.current?.file !== file) uploaded.current = { file, path: await uploadTaskPhoto(userId, taskId, file) };
        path = uploaded.current.path;
      }
      const where = path ? await currentPosition() : null;
      return markDelivered(taskId, path, where);
    },
    onSuccess: (r) => {
      onDelivered?.();
      done(r.result === "delivered"
        ? r.held
          ? t("ddw.step.leftHeld")
          : t("ddw.step.left")
        : t("ddw.step.beingPaid"));
    },
    onError: (err) => toast.error(err instanceof Error && err.message === "location_required"
      ? t("ddw.step.locDropoff")
      : declutterErrorMessage(err)),
  });
  return { pickedUp, delivered, done };
}
