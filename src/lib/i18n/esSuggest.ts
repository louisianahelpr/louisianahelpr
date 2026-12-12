/** Spanish for enSuggest.ts (design audit r2 #37): "Suggest a category". */
import type { enSuggest } from "./enSuggest";

export const esSuggest: Record<keyof typeof enSuggest, string> = {
  "sug.link": "¿No ve la suya? Sugiera una categoría",
  "sug.title": "Sugerir una categoría",
  "sug.body": "Díganos qué falta y veremos cómo agregarla para todos. Puede elegir “Otra cosa” y publicar ahora mismo.",
  "sug.name": "Nombre de la categoría",
  "sug.placeholder": "p. ej., Tutoría",
  "sug.max": "Hasta {n} caracteres.",
  "sug.cancel": "Cancelar",
  "sug.send": "Enviar sugerencia",
  // Fix queue 1203 Q4-56 (FTU-1233).
  "sug.thanks": "Gracias, revisaremos su sugerencia. Por ahora elija “Otra cosa”.",
  "sug.bodyDeclutter": "Díganos qué falta y veremos cómo agregarla para todos. Puede elegir Otro y publicar ahora mismo.",
  "sug.placeholderDeclutter": "p. ej., Equipo de pesca",
  "sug.thanksDeclutter": "Gracias, revisaremos su sugerencia. Por ahora elija Otro.",
};
