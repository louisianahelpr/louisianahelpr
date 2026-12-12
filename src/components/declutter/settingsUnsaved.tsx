/**
 * FTUD-187 (first-time-user audit 12-11): Declutter settings' Back asked first only for an unsaved Listing defaults
 * change. A half-typed pickup place, meet spot, delivery price or meetup times form was dropped without a word. Each of
 * those forms reports whether it holds something unsaved (useReportUnsaved), and the page's Back asks while any does.
 * Outside the settings page there is no provider, so the report does nothing.
 * Guard: src/pages/declutter/declutterSettingsFtud.test.tsx.
 */
import { createContext, useCallback, useContext, useEffect, useState } from "react";

type Report = (key: string, unsaved: boolean) => void;
const UnsavedContext = createContext<Report | null>(null);

export const SettingsUnsavedProvider = UnsavedContext.Provider;

/** Tell the settings page this form holds (or no longer holds) something unsaved. */
export function useReportUnsaved(key: string, unsaved: boolean) {
  const report = useContext(UnsavedContext);
  useEffect(() => {
    report?.(key, unsaved);
    return () => report?.(key, false);
  }, [report, key, unsaved]);
}

/** The page's side: whether any form reported unsaved work, and the report function to provide. */
export function useUnsavedForms(): [boolean, Report] {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const report = useCallback<Report>((key, unsaved) => setOpen((m) => (!!m[key] === unsaved ? m : { ...m, [key]: unsaved })), []);
  return [Object.values(open).some(Boolean), report];
}
