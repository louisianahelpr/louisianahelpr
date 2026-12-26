import { SECTIONS } from "@/components/sections/sectionsConfig";
import { t as tNow } from "@/lib/i18n/language";
import { navKey } from "@/lib/i18n/navLabels";

export const sectionDef = (key: string) => SECTIONS.find((d) => d.key === key) ?? SECTIONS[0];
/** A section's name as the member reads it (F260q: "Ventas" in Spanish); the config keeps its English label. */
export const sectionLabel = (d: { path: string; label: string }) => { const k = navKey(d.path, d.label); return k ? tNow(k) : d.label; };
/** A to-do's section icon and name, for the Needs you list rows (homeFirstExtras). */
export const sectionOf = (key: string) => { const d = sectionDef(key); return { Icon: d.icon, label: sectionLabel(d) }; };
