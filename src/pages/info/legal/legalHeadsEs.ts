/**
 * Audit 11-30 High #1: the policy pages' section heads (the rows a reader sees before opening one) in Spanish. The
 * policy text under them stays English: the English Terms and Privacy Policy are the legal text, and each tab opens
 * with a Spanish summary card that says so (TermsSummaryEs, PrivacySummaryEs). Keyed by the English title, so a renamed
 * English head simply shows in English until this map follows (guard: src/test/frontDoorSpanish1130.test.tsx reads every
 * top-level PolicySection title in the three policy files and requires a Spanish head for each).
 */
export const LEGAL_HEADS_ES: Readonly<Record<string, readonly [title: string, subtitle: string]>> = {
  // Terms
  "Eligibility & accounts": ["Requisitos y cuentas", "Quién puede usar Louisiana Helpr y cómo funcionan las cuentas"],
  "Payment, escrow & fees": ["Pagos, depósito en garantía y tarifas", "Guardamos el dinero hasta que se aprueba el trabajo y luego le pagamos al Helpr"],
  "Photos from jobs": ["Fotos de los trabajos", "Cuándo podemos compartir fotos de trabajos (nunca su dirección) y cómo decir que no"],
  Declutter: ["Declutter", "Comprar y vender artículos usados del hogar"],
  "Disclaimers & limitation of liability": ["Avisos y límite de responsabilidad", "Conectamos a las personas; no somos parte de su trabajo"],
  Shops: ["Tiendas", "Comprar en una tienda local y vender como tienda"],
  "Tax responsibilities": ["Responsabilidades de impuestos", "Quién se encarga de los impuestos: nosotros, quienes contratan y los Helprs"],
  // Privacy
  "Information we collect": ["Información que recopilamos", "Cuenta, identificación, ubicación, pagos y mensajes"],
  "How we use your information": ["Cómo usamos su información", "Prestación del servicio, seguridad y mejoras"],
  "Information sharing": ["Con quién compartimos información", "Con quién la compartimos y lo que nunca compartimos"],
  "Data security": ["Seguridad de los datos", "Cifrado, control de acceso y almacenamiento"],
  "Your rights": ["Sus derechos", "Acceso, corrección, eliminación y portabilidad"],
  "Cookies & tracking": ["Cookies y seguimiento", "Cookies esenciales, de análisis y de anuncios, y cómo apagar las de anuncios"],
  // Community Rules
  "The basics": ["Lo básico", "Respeto, honestidad, seguridad y reportes"],
  "Posting & accepting jobs": ["Publicar y aceptar trabajos", "Cómo se arma el trabajo: límites, cambios y lo que queda fijo"],
  "What you owe each other": ["Lo que se deben unos a otros", "Plazos para cancelar, tiempos de respuesta y presentarse"],
  "Getting paid: how your payout works": ["Cobrar: cómo funciona su pago", "Cómo un trabajo terminado se convierte en un pago"],
  "When something goes wrong": ["Cuando algo sale mal", "Primero pida una corrección, luego abra una disputa y luego decide nuestro equipo"],
  "When trust breaks: strikes & bans": ["Cuando se rompe la confianza: faltas y suspensiones", "Qué pasa si alguien rompe las reglas"],
  "Money & taxes": ["Dinero e impuestos", "Obligaciones federales y del estado de Luisiana"],
};

/** "Nov 2026" -> "nov. 2026" for the "Updated" line (the policy dates are English month abbreviations). */
const MONTHS_ES: Record<string, string> = {
  Jan: "ene.", Feb: "feb.", Mar: "mar.", Apr: "abr.", May: "may.", Jun: "jun.",
  Jul: "jul.", Aug: "ago.", Sep: "sept.", Oct: "oct.", Nov: "nov.", Dec: "dic.",
};
export function policyDateEs(date: string): string {
  // A full date reads day first: "Dec 24, 2026" -> "24 dic. 2026".
  const full = /^([A-Z][a-z]{2}) (\d{1,2}), (\d{4})$/.exec(date);
  if (full && MONTHS_ES[full[1]]) return `${full[2]} ${MONTHS_ES[full[1]]} ${full[3]}`;
  return date.replace(/^([A-Z][a-z]{2})\b/, (m) => MONTHS_ES[m] ?? m);
}
