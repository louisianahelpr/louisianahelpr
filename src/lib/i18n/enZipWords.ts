/**
 * The one sentence every ZIP field shows for a ZIP this Louisiana-only app cannot place (useParishForZip.ts
 * UNKNOWN_ZIP_MESSAGE), in English. Only Finish your profile and Edit profile draw it, both through that hook, its one
 * importer, so it rides there (inlined: I18N_PANEL_DICTS), not in enCore, which every page downloads first
 * (land #5223, Q178). Importing this file registers it with t() (enRegistry.ts). Spanish: es.ts.
 */
import { addEnglish } from "./enRegistry";

export const enZipWords = {
  "zip.unknown": "We don't recognize that as a Louisiana ZIP code. What shows near you goes by parish, so double-check it, or nearby posts won't reach you.",
} as const;

addEnglish(enZipWords);
