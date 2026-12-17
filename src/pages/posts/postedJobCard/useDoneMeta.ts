import { useHelprTakesTips } from "@/hooks/useHelprTakesTips";
import type { PostedJobCardProps } from "./types";

type DoneMeta = PostedJobCardProps["completedJobMeta"][string];

/**
 * JOB-398: an untipped solo done job asks whether the Helpr can take a tip (the face's own cached read), so the
 * line never says a tip is open while the card says a tip can't reach them. PostedJobCard's done-line meta.
 */
export function useDoneMeta(job: PostedJobCardProps["job"], rawMeta: DoneMeta | undefined): (DoneMeta & { tipsBlocked?: boolean }) | undefined {
  const takesTips = useHelprTakesTips(job.helper_id, job.status === "completed" && !job.is_group_job && !!rawMeta && !rawMeta.tipped);
  return rawMeta && takesTips === false ? { ...rawMeta, tipsBlocked: true } : rawMeta;
}
