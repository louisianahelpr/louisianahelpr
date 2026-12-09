/** Spanish for enReferral.ts (FTU-0115, first-time user audit 12-03): the "Referral code" card. */
import type { enReferral } from "./enReferral";

export const esReferral: Record<keyof typeof enReferral, string> = {
  "referral.title": "Código de referido",
  "referral.lineOne": "Agréguelo en el próximo {n} día y cada uno recibe $5 cuando los dos hayan terminado un trabajo o una venta o compra en Declutter.",
  "referral.lineMany": "Agréguelo en los próximos {n} días y cada uno recibe $5 cuando los dos hayan terminado un trabajo o una venta o compra en Declutter.",
  "referral.add": "Agregar",
  "referral.adding": "Agregando…",
  "referral.placeholder": "p. ej. FUHNW3",
  "referral.recorded": "Listo. Cada uno recibe $5 cuando los dos hayan terminado un trabajo o una venta o compra en Declutter.",
  "referral.no_such_code": "No encontramos ese código. Revíselo con su amigo e intente otra vez.",
  "referral.own_code": "Ese es su propio código. Compártalo con sus amigos.",
  "referral.already_referred": "Su cuenta ya tiene un código de referido.",
  "referral.too_late": "Los códigos se pueden agregar en los primeros {n} días después de unirse.",
  "referral.invalid": "Escriba el código que le dio su amigo.",
  "referral.failed": "No se pudo. Revise su conexión e intente otra vez.",
  // Fix queue 12-03 Q3-28 (FTU-0685)
  "referral.bodyOne": "¿Un amigo le dio un código? Agréguelo en el próximo {n} día.",
  "referral.bodyMany": "¿Un amigo le dio un código? Agréguelo en los próximos {n} días.",
};
