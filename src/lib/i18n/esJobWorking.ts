/** Spanish for enJobWorking.ts (audit 12-1 High #3 / #10): the job card's expanded parts. Plain, "usted". */
import type { enJobWorking } from "./enJobWorking";

export const esJobWorking: Record<keyof typeof enJobWorking, string> = {
  "jw.more": "Más",
  "jw.moreAria1": "Más — 1 acción más para este trabajo",
  "jw.moreAriaN": "Más — {n} acciones más para este trabajo",
  "jw.moreSheetAria": "Más acciones para este trabajo",
  "jw.moreTitle": "Más opciones",
  "jw.addrLabel": "Dirección del trabajo:",
  "jw.tapOpen": "{city} — toque para abrir este trabajo",
  "jw.tapOpenAddr": "Dirección del trabajo: {city} — toque para abrir este trabajo",
  "jw.holdTitle": "{city} — toque para abrir, mantenga presionado para el mapa",
  "jw.openMaps": "Abrir {city} en Mapas",
  "jw.editApp": "Editar postulación",
  "jw.editAppAria": "Editar su postulación",
  "jw.withdraw": "Retirar",
  "jw.withdrawing": "Retirando…",
  "jw.withdrawAria": "Retirar la postulación",
  "jw.dayPassed": "El día pasó sin confirmar. Envíe un mensaje a {name} o cancele el trabajo.",
  "jw.dayPassedNobody": "la persona que publicó este trabajo",
  "jw.confirmBelow": "Confirme el trabajo abajo para desbloquear el siguiente paso",
  "jw.jobDesc": "Descripción del trabajo",
};
