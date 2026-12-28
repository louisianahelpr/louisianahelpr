/**
 * JPO-07: the "Tip:" lines under the job description (categoryTemplates[category].checklist), in Spanish and in the same
 * order. src/test/jobsPost1227/templates.test.ts fails on a category with no list here or one of another length.
 */
export const DESCRIPTION_TIPS_ES: Record<string, readonly string[]> = {
  cleaning: ["¿Qué tan grande es el lugar? (pies cuadrados o número de cuartos)", "¿Limpieza a fondo o de rutina?", "¿Alguna parte en especial: baños, cocina, ventanas?", "¿Tiene productos o deben traerlos?", "¿Para cuándo lo necesita?"],
  yard_work: ["¿Qué tan grande es el patio? (pies cuadrados aproximados)", "¿Qué hay que hacer: cortar, orillar, podar, llevar ramas?", "¿Tiene equipo o deben traerlo?", "¿Una sola vez o seguido?"],
  moving: ["¿Cuántos cuartos o cajas?", "¿Algo pesado: piano, caja fuerte?", "¿Hay escaleras en algún lugar?", "¿Tiene camioneta o la necesitan?", "Día exacto de la mudanza y horario"],
  handyman: ["¿Qué hay que arreglar o instalar exactamente?", "¿Hacen falta materiales? ¿Los tiene o deben traerlos?", "Fotos del lugar o de la pieza (ayudan a calcular el trabajo)", "¿Hay que igualar alguna marca o modelo?"],
  painting: ["¿Interior, exterior o los dos?", "¿Cuántos cuartos o pies cuadrados?", "¿Tiene la pintura o deben traerla?", "Color actual y color que quiere", "¿Molduras, techos o una pared de otro color?"],
  delivery: ["¿Qué se va a entregar? (tamaño y peso)", "Dónde recoger y dónde entregar (basta con el vecindario)", "¿Hay que armarlo al entregar?", "Horario para recoger y entregar"],
  pet_care: ["¿Tipo y raza de la mascota?", "¿Cuántas mascotas?", "¿Paseo, cuidado o visitas?", "¿Algo especial: medicinas, ansiedad, dieta?", "Fechas y horas que necesita"],
  assembly: ["¿Qué marca o nombre tiene el mueble?", "¿Cuántas piezas?", "¿Tiene las instrucciones?", "¿En qué parte de la casa? (¿hay escaleras?)"],
  storm_prep: ["¿Qué preparación hace falta exactamente?", "¿Tiene materiales (madera, sacos de arena) o hay que conseguirlos?", "¿Un piso o varios?", "¿Cuántas ventanas o puertas hay que cubrir?", "¿Para cuándo lo necesita listo?"],
  events: ["¿Qué evento es? (cumpleaños, boda, empresa)", "¿Cuántos invitados?", "¿Qué trabajos: preparar, servir, atender la barra, limpiar?", "Fecha, hora de inicio y hora en que termina", "¿Adentro o al aire libre?"],
  errands: ["¿Qué mandados exactamente?", "¿Qué tiendas o lugares?", "¿Usted da el dinero o ellos pagan y se lo reembolsa?", "Horario en que lo necesita"],
  declutter_help: ["¿Más o menos cuántos artículos y de qué tipo?", "¿Dónde están: casa, garaje, bodega?", "¿Hay que limpiar o probar algo antes de las fotos?", "¿Cuándo puede ir el Helpr?"],
  electrical: ["¿Qué hay que hacer: instalar, cambiar o reparar?", "¿Cuántos contactos, apagadores o lámparas?", "¿Algo echa chispas, zumba o baja el interruptor?", "¿Ya tiene la lámpara o las piezas?", "¿Para cuándo lo necesita?"],
  plumbing: ["¿Cuál es el problema: fuga, tapón, instalar o cambiar?", "¿Qué cuarto y qué mueble de baño o cocina?", "¿Hay una fuga ahora? ¿Puede cerrar el agua?", "¿Ya tiene las piezas?", "¿Para cuándo lo necesita?"],
  hvac: ["¿Qué pasa: no enfría, no calienta, ruido, fuga?", "¿Qué sistema es: central, de ventana, mini-split?", "¿Más o menos cuántos años tiene el sistema?", "¿También hay que cambiar un filtro o termostato?", "¿Para cuándo lo necesita?"],
  roofing: ["¿Cuál es el problema: gotera, tejas que faltan, daño de tormenta?", "¿Qué tipo de techo: teja, metal, plano?", "¿Cuántos pisos tiene el edificio?", "¿Está entrando agua ahora?", "¿Para cuándo lo necesita?"],
  welding: ["¿Qué hay que soldar: una reparación o algo nuevo?", "¿Qué metal es: acero, aluminio, hierro?", "¿Se puede llevar al soldador o se queda en el lugar?", "¿Más o menos qué tamaño tiene la pieza o la grieta?", "¿Para cuándo lo necesita?"],
  carpentry: ["¿Qué hay que construir o reparar?", "¿Tamaño o medidas aproximadas?", "¿Tiene la madera y los herrajes o deben traerlos?", "¿Adentro o al aire libre?", "¿Para cuándo lo necesita?"],
  auto_repair: ["¿Año, marca y modelo (o tipo de motor)?", "¿Qué hace: no arranca, ruido, fuga?", "¿Se puede manejar o mover, o se trabaja donde está?", "¿Ya tiene las piezas?", "¿Para cuándo lo necesita?"],
  appliance_repair: ["¿Qué aparato es, y su marca y modelo?", "¿Qué hace: no prende, gotea, ruido, código de error?", "¿Más o menos cuántos años tiene?", "¿Es de gas o eléctrico?", "¿Para cuándo lo necesita?"],
  flooring: ["¿Qué cuarto y más o menos cuántos pies cuadrados?", "¿Qué piso: loseta, laminado, vinilo, madera?", "¿Hay que quitar primero el piso viejo?", "¿Ya tiene el piso o deben traerlo?", "¿Para cuándo lo necesita?"],
  concrete_masonry: ["¿Qué hay que hacer: colar nuevo, reparar grietas, ladrillo o bloque?", "¿Más o menos qué tamaño tiene el área (largo y ancho)?", "¿Hay que quitar primero el concreto o ladrillo viejo?", "¿Puede llegar una camioneta o carretilla al lugar?", "¿Para cuándo lo necesita?"],
  fencing: ["¿Cerca nueva o reparación? ¿Más o menos cuántos pies?", "¿De qué tipo: madera, malla, vinilo, metal?", "¿Hay puertas que agregar o arreglar?", "¿Hay que quitar primero una cerca vieja?", "¿Para cuándo lo necesita?"],
  pressure_washing: ["¿Qué hay que lavar: entrada, paredes, terraza, patio?", "¿Más o menos qué tamaño tiene el área?", "¿Hay una llave de agua afuera que puedan usar?", "¿Hay superficies delicadas, plantas o carros cerca?", "¿Para cuándo lo necesita?"],
  other: ["¿Qué hay que hacer exactamente?", "¿Cuánto cree que tarde?", "¿Hace falta equipo o materiales?", "¿Para cuándo lo necesita?"],
};

/** The category's tips in the reader's language. */
export function descriptionTips(category: string, english: readonly string[], lang: string): readonly string[] {
  return lang === "es" ? DESCRIPTION_TIPS_ES[category] ?? english : english;
}
