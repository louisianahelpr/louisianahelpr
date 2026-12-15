import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useFeature } from "@/hooks/useFeature";
import { report } from "@/lib/errorLogger";
import { parseLocationIntoFields } from "./postJobFormHelpers";
import { loadModule, untilReload } from "@/lib/loadModule";
import { t } from "@/lib/i18n/language";
import { getLang } from "@/lib/i18n/currentLang";
import { enPostJob } from "@/lib/i18n/enPostJob";

interface Setters {
  setCategory: (v: string) => void;
  setTitle: (v: string) => void;
  setDescription: (v: string) => void;
  setBudget: (v: string) => void;
  setStreetAddress: (v: string) => void;
  setCity: (v: string) => void;
  setAddrState: (v: string) => void;
  setZipCode: (v: string) => void;
  setRequirePhotoProof: (v: boolean) => void;
  addPrefillImages: (files: File[]) => void;
  /** FTUD-25: the charity a donation haul-away drops at, so Details names it and submit keeps its line. */
  setDonationPartner?: (p: { name: string; address: string } | null) => void;
}

/**
 * The Declutter modules load only when Post a Job is opened for a haul-away:
 * they stay off every other route's critical path (Q178 budget).
 */
// One module, not three: a dynamic import of a module that sits in a shared
// chunk (declutter/api, declutter/errors) puts its whole namespace object
// there, on /posts' critical path (measured 2026-10-17); ./haulAway re-exports
// the two api calls this needs.
const declutter = () => loadModule(() => import("@/lib/declutter/haulAway"));

/** Q1923: `?haulAway=` named no item id this code can read. */
// FTUD-153: every word here comes from the dictionary (Spanish in es.ts); this is the English, for the tests.
export const HAUL_AWAY_BAD_LINK_COPY = enPostJob["postJob.haul.badLink"];

/** A listing photo (public job-photos bucket) as a File the job's upload takes. Null when it can't be read. */
async function photoFile(path: string, photoPublicUrl: (p: string) => string): Promise<File | null> {
  try {
    const res = await fetch(photoPublicUrl(path));
    if (!res.ok) {
      // Q1923: a refused photo read is reported (status only; the path names the seller), as a thrown one is.
      report(new Error(`haul-away listing photo read answered HTTP ${res.status}`), { severity: "warning", tags: { source: "useHaulAwayPrefill.photo" } });
      return null;
    }
    const blob = await res.blob();
    return new File([blob], path.split("/").pop() ?? "photo.jpg", { type: blob.type || "image/jpeg" });
  } catch (err) {
    // A photo that can't be copied only means the job has fewer photos; the
    // seller can add them on the form.
    report(err, { severity: "warning", tags: { source: "useHaulAwayPrefill.photo" } });
    return null;
  }
}

/**
 * Declutter haul-away (docs/specs/declutter-haul-away.md): `?haulAway=<ids>`
 * pre-fills a moving job from the seller's unsold listing(s): title, the list
 * of items with their sizes, the suggested pay, the pickup address, the
 * listing photos, and before/after photos ON (the Helpr's after photo is the
 * proof at drop-off). The seller checks it and pays like any job.
 *
 * Returns the item ids once the prefill loaded, so the submit links exactly
 * those items to the new job (declutter_link_haul_away), or null.
 */
export function useHaulAwayPrefill(searchParams: URLSearchParams, s: Setters): string[] | null {
  const on = useFeature("declutter_haul_away");
  const raw = searchParams.get("haulAway");
  const donate = searchParams.get("donate") === "1";
  const [itemIds, setItemIds] = useState<string[] | null>(null);
  // Applied once per link: the switch can read false then true again (a failed
  // refetch), and re-applying would overwrite the seller's edits and add the
  // photos twice.
  const applied = useRef<string | null>(null);

  useEffect(() => {
    if (!on || !raw || applied.current === raw) return;
    applied.current = raw;
    let live = true;
    const failed = (err: unknown, errorMessage: (e: unknown) => string) => {
      report(err, { severity: "warning", tags: { source: "useHaulAwayPrefill" } });
      if (live) toast.error(t("postJob.haul.loadFailed", { why: errorMessage(err) }));
    };
    declutter().then(async (loaded) => {
      // `applied` is already set: an empty module must not drop the prefill silently. It waits for the reload,
      // or fails into failed() below (reported, and the seller is told).
      const d = loaded ?? (await untilReload());
      // Parsed with the lazily loaded code: Post a Job imports nothing the
      // Declutter screen also imports (Q178).
      const ids = d.parseHaulAwayParam(raw);
      if (ids.length === 0) {
        // Q1923: a broken link must not leave a plain job form that posts with no haul-away link.
        if (live) toast.error(t("postJob.haul.badLink"));
        return;
      }
      let rows;
      try {
        rows = await d.fetchHaulAwayState(ids);
      } catch (err) {
        // Not silent: failed() reports it and tells the seller.
        failed(err, d.haulAwayErrorMessage);
        return;
      }
      if (!live) return;
      // FTUD-153: the job is written in the poster's language.
      const lang = getLang();
      let p = d.buildHaulAwayPrefill(rows, lang);
      // Q2428: `&donate=1` is the haul-away to the charity the seller picked on the card; its name and address go
      // in the job (the receipt is written only when the completed job names it). No pick found: the plain haul-away.
      if (p && donate) {
        const picked = await d.fetchMyDonations(p.itemIds).then((m) => d.oneDonationPartner(m, p!.itemIds)).catch((err) => {
          report(err, { severity: "warning", tags: { source: "useHaulAwayPrefill.donate" } });
          return null;
        });
        if (!live) return;
        // FTUD-104: what the charity takes goes in the job too (read from the partners near these items; none is fine).
        const takes = picked ? await d.fetchDonationPartnersNear(p.itemIds).then(
          (list) => list.find((x) => x.name === picked.name && x.address === picked.address)?.takes ?? null,
          (err: unknown) => {
            report(err, { severity: "warning", tags: { source: "useHaulAwayPrefill.donateTakes" } });
            return null;
          },
        ) : null;
        if (!live) return;
        const plain = p;
        if (picked) p = d.buildDonationPrefill(rows, { ...picked, takes }, lang) ?? p;
        else toast(t("postJob.haul.noCharity"));
        // FTUD-25: the form names the charity as a fixed line, receipt included.
        if (picked && p && p !== plain) s.setDonationPartner?.({ name: picked.name, address: picked.address });
      }
      if (!p) {
        // DEC-521: when the server says when the first of them opens, the toast gives that day.
        const opens = rows.filter((r) => r.state === "too_soon" && r.eligible_at).map((r) => Date.parse(r.eligible_at as string))
          .filter((n) => !Number.isNaN(n)).sort((a, b) => a - b)[0];
        toast(rows.some((r) => r.state === "booked" || r.state === "paying")
          ? t("postJob.haul.alreadyBooked")
          : opens !== undefined
            ? t("postJob.haulOpensOn", { date: new Date(opens).toLocaleDateString(lang === "es" ? "es-US" : "en-US", { timeZone: "America/Chicago", month: "short", day: "numeric" }) })
            : t("postJob.haulNotNow"));
        return;
      }
      const left = rows.length - p.itemIds.length;
      if (left > 0) toast(left === 1 ? t("postJob.haul.leftOne") : t("postJob.haul.leftMany", { n: left }));
      s.setCategory("moving");
      s.setTitle(p.title);
      s.setDescription(p.description);
      s.setBudget(p.budget);
      s.setRequirePhotoProof(true);
      setItemIds(p.itemIds);
      const priv = await d.fetchMyItemPrivate(p.itemIds[0]).catch((err) => {
        report(err, { severity: "warning", tags: { source: "useHaulAwayPrefill.address" } });
        if (live) toast.error(t("postJob.haul.noAddress"));
        return null;
      });
      if (!live) return;
      if (priv?.pickup_address) {
        const loc = parseLocationIntoFields(priv.pickup_address);
        if (loc.city !== undefined) {
          s.setStreetAddress(loc.streetAddress);
          s.setCity(loc.city);
          s.setAddrState(loc.addrState ?? "LA");
          s.setZipCode(loc.zipCode ?? "");
        } else {
          // Not split into parts: the whole address in the street line, and
          // no city left over from the profile's smart default.
          s.setStreetAddress(priv.pickup_address);
          s.setCity("");
        }
      }
      const files = (await Promise.all(p.photoPaths.map((path) => photoFile(path, d.photoPublicUrl)))).filter((f): f is File => !!f);
      if (live && files.length > 0) s.addPrefillImages(files);
    // .catch, not then's second argument: it also takes a rejection from inside the callback (an empty module).
    }).catch((err: unknown) => failed(err, () => "please try again."));
    return () => { live = false; };
    // The setters are stable; the switch and the params are the triggers.
  }, [on, raw, donate]);

  return itemIds;
}
