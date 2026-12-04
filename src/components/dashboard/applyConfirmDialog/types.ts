import type { Dispatch, SetStateAction } from "react";
import type { EnrichedJob } from "@/components/dashboard/types";
import type { ApplyTimeSuggestion } from "./ApplyTimeQuestion";

export interface ApplyConfirmDialogProps {
  /** Whether the dialog is open — true once a feed job has been picked. */
  open: boolean;
  /** Closes the dialog (clears the parent's pending-apply job id). */
  onClose: () => void;
  /** The job being applied to, resolved from the loaded feed. May be null
   *  if the pending id isn't in the loaded pages — a generic prompt shows. */
  confirmApplyJob: EnrichedJob | null;
  /** Platform commission percentage, for the take-home breakdown. */
  platformFee: number;
  applyMessage: string;
  setApplyMessage: (value: string) => void;
  applyFiles: File[];
  setApplyFiles: Dispatch<SetStateAction<File[]>>;
  /** True while the application is being submitted — disables the controls. */
  applyLoading: boolean;
  /** The Helpr's answer to "Does <day> at <time> work for you?": null = yes (owner 2026-10-23).
   *  Optional so a host that predates the question still renders (it then never asks). */
  applyTimeSuggestion?: ApplyTimeSuggestion | null;
  setApplyTimeSuggestion?: (value: ApplyTimeSuggestion | null) => void;
  /** Submits the application. */
  handleApplyConfirm: () => void;
  /** FTU-0377: the Dashboard's swipe-to-apply mount has the feed behind it, not the job page, so the sheet names the
   *  job in one quiet line. PageApplySheet leaves it off (the job page sits right behind its sheet). */
  showJobTitle?: boolean;
}
