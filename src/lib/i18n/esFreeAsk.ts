/** Spanish for enFreeAsk.ts (F260q): the "Ask for it" sheet of a free item. */
import type { enFreeAsk } from "./enFreeAsk";

export const esFreeAsk: Record<keyof typeof enFreeAsk, string> = {
  "fask.today": "Hoy",
  "fask.tomorrow": "Mañana",
  "fask.todayAt": "Hoy {time}",
  "fask.tomorrowAt": "Mañana {time}",
  "fask.changed": "Hora cambiada. Quien lo regala ve su nueva hora.",
  "fask.asked": "Listo, lo pidió. {name} elige quién se lo lleva, y le avisaremos.",
  "fask.changeTitle": "Cambiar su hora de recogida",
  "fask.title": "Pedirlo",
  "fask.free": "Gratis",
  "fask.when": "¿Cuándo puede recogerlo?",
  "fask.fromGiver": "Del horario de recogida de quien lo regala. Se recoge en {where}.",
  "fask.fromName": "Del horario de recogida de {name}. Se recoge en {where}.",
  "fask.or": " o ",
  "fask.loadFailed": "No pudimos cargar los horarios de recogida.",
  "fask.loading": "Cargando los horarios de recogida…",
  "fask.noTimes": "{name} no tiene horarios de recogida la próxima semana. Guárdelo y vuelva a revisar, o hágale a {name} una pregunta.",
  "fask.dayAria": "Día de recogida",
  "fask.timeAria": "Hora de recogida el {day}",
  "fask.noteLead": "{name} elige quién se lo lleva. Si es usted, ",
  "fask.theTimeYouPick": "la hora que elija",
  "fask.noteTail": " ya queda fijada, y recibirá la dirección.",
  "fask.changeTo": "Cambiar a {time}",
  "fask.askAt": "Pedirlo · {time}",
  "fask.pickNew": "Elija una nueva hora",
  "fask.pickToAsk": "Elija una hora para pedirlo",
  "fask.upTo3": "Puede pedir hasta 3 artículos gratis a la vez. Si le eligen y falta a la recogida, le damos una nueva hora. Si vuelve a faltar, no podrá pedir artículos gratis por 30 días.",
  // Fix queue 1203 Q4-33 (DEC-394).
  "fask.askQuestion": "Hacerle una pregunta a {name}",
  "fask.askQuestionGiver": "Hacerle una pregunta a quien lo regala",
  // FTU-0714.
  "fask.saveIt": "Guardarlo",
  "fask.savedIt": "Guardado",
  // FTU-1301.
  "fask.noteIfNot": "Si {name} no ha elegido para entonces, su pedido termina.",
};
