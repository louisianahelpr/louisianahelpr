import { useEffect, useState, type ReactNode } from "react";
import { resolveParishByZip } from "@/lib/parishLookup";
import { parseLocationIntoFields } from "../post-job/postJobFormHelpers";

// Section heading — a Bodoni-italic chapter label with a trailing hairline
// rule, mirroring the Post-a-Task SectionCard header but light enough for a
// dialog.
export function SectionHeading({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-2.5">
      <span
        className="font-display font-bold whitespace-nowrap text-ds-15"
        style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.012em" }}
      >
        {children}
      </span>
      <span className="flex-1 h-px" style={{ background: "hsl(var(--olivewood) / 0.14)" }} />
    </div>
  );
}

/** The address as Post a job's four fields hold it. */
export interface AddressFields { streetAddress: string; city: string; addrState: string; zipCode: string }
export const addressFieldsOf = (location: string | null | undefined): AddressFields =>
  ({ city: "", addrState: "LA", zipCode: "", ...parseLocationIntoFields(location) });

/** JOB-050's lookup for a changed ZIP: the five digits when Louisiana doesn't have them, else null. */
export function useZipNotFound(changed: boolean, zipCode: string): string | null {
  const [zipNotFound, setZipNotFound] = useState<string | null>(null);
  const zipDigits = zipCode.replace(/\D/g, "");
  useEffect(() => {
    if (!changed || zipDigits.length !== 5) { setZipNotFound(null); return; }
    let live = true;
    void resolveParishByZip(zipDigits).then((r) => { if (live) setZipNotFound(r.status === "unknown-zip" ? r.zip : null); });
    return () => { live = false; };
  }, [changed, zipDigits]);
  return zipNotFound;
}
