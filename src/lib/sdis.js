import { ORDEN_SIGNOS, rangoEfectivo } from './clinico.js';

export const esNovedad = (n) => n.tipo !== 'evolucion';

// Rango normal de cada parámetro para una persona; `propio` si difiere del general por indicación médica
export const rangosDe = (residente, rangos) => ORDEN_SIGNOS.filter((k) => rangos[k]).map((k) => {
  const r = rangoEfectivo(rangos, k, residente?.rangos);
  return { k, lbl: r.lbl, uni: r.uni, normal: `${r.vMin}–${r.vMax}`, critico: `<${r.cMin} o ≥${r.cMax}`, propio: Object.keys(residente?.rangos?.[k] || {}).length > 0 };
});
