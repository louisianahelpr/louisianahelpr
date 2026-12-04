/**
 * FTU-0862 (first-time user audit 12-03): what can't be sold on Declutter, said in one place a seller can find before a
 * flag. The Terms row "What you can't sell" (src/pages/info/legal/TermsSection.tsx) is the rule; the photo check's
 * words (supabase/functions/declutter-ai-draft/bannedRule.ts) name the same kinds. The Help answer reads this list,
 * and src/test/fixQueue1203/q4-15.test.tsx fails if it stops matching the Terms row.
 */
export const DECLUTTER_NOT_ALLOWED =
  "Weapons, ammunition and knives made as weapons; alcohol; prescription and illegal drugs; vapes; any recalled product; cribs made before mid-2011; used car seats; counterfeits; adult items; live animals; vehicles and boats; real estate.";

export const DECLUTTER_NOT_ALLOWED_ES =
  "Armas, municiones y cuchillos hechos como armas; alcohol; medicinas con receta y drogas ilegales; vapeadores; cualquier producto retirado del mercado; cunas fabricadas antes de mediados de 2011; asientos de auto usados; falsificaciones; artículos para adultos; animales vivos; vehículos y botes; bienes raíces.";

/** Where "What you can't sell" links: the Help center's Declutter answers (the "What can't I sell?" answer is there). */
export const NOT_ALLOWED_HELP_PATH = "/help#faq-declutter";
