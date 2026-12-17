import { lazy, type ComponentType } from "react";
import { loadModule, untilReload } from "@/lib/loadModule";
import type { JobDetailDialogProps } from "@/components/dashboard/JobDetailDialog";
import type { ReportDialogProps } from "@/components/ReportDialog";
import type { BirthdayPopupProps } from "@/components/BirthdayPopup";

// Dialogs and overlays — none are visible on first paint. Each is code-split
// and only the dialogs the user actually opens get fetched, keeping the
// Dashboard route chunk small.
export const JobDetailDialog = lazy<ComponentType<JobDetailDialogProps>>(() => import("@/components/dashboard/JobDetailDialog"));
export const ApplyBody = lazy(() => import("@/components/dashboard/applyConfirmDialog/ApplyBody").then(m => ({ default: m.ApplyBody })));
export const ApplyConfirmDialog = lazy(() => import("@/components/dashboard/ApplyConfirmDialog").then(m => ({ default: m.ApplyConfirmDialog })));
export const ReportDialog = lazy<ComponentType<ReportDialogProps>>(() => import("@/components/ReportDialog"));
// FTU-0373: the job sheet's report hands over to Block, as the job page's does (ReportJobControl).
export const BlockUserDialog = lazy(() => import("@/components/BlockUserDialog").then((m) => ({ default: m.BlockUserDialog })));
export const BirthdayPopup = lazy<ComponentType<BirthdayPopupProps>>(() => import("@/components/BirthdayPopup"));
// The "Application sent" sheet (Q1158, 11-06): shown only after an apply, so off /jobs' first round.
export const ApplicationSentDialog = lazy(() =>
  loadModule(() => import("@/components/dashboard/ApplicationSentDialog")).then((m) => (m ? { default: m.ApplicationSentDialog } : untilReload())),
);
// The quick-apply deep link (?quickApply=<id>, Q2705 pass 3): renders nothing; mounted only once a link carries one.
export const QuickApplyHandler = lazy(() =>
  loadModule(() => import("./QuickApplyHandler")).then((m) => (m ? { default: m.QuickApplyHandler } : untilReload())),
);
// Map column for the web-desktop two-pane (the map surface pulls Apple's
// MapKit JS from the CDN — lazy so the phone/native feed never pays for it).
export const BrowseMap = lazy(() => import("@/components/BrowseMap").then(m => ({ default: m.BrowseMap })));
