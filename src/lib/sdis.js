import { ORDEN_SIGNOS, estadoSigno, rangoEfectivo } from './clinico.js';

/* Consolidado del mes por persona, a partir de las notas. Los estados (vigilancia, crítico) se calculan con los rangos
   vigentes HOY para cada persona: por eso el impreso lo aclara. */
export function resumenMes(notas, residentes, rangos) {
  const porPersona = new Map();
  notas.forEach((n) => { if (n.personaId) { if (!porPersona.has(n.personaId)) porPersona.set(n.personaId, []); porPersona.get(n.personaId).push(n); } });
  const filas = residentes
    .filter((r) => r.estado === 'activo' || porPersona.has(r.id))
    .map((r) => {
      const suyas = porPersona.get(r.id) || [];
      const signos = {};
      ORDEN_SIGNOS.forEach((k) => {
        const v = suyas.map((n) => n.signos?.[k]).filter((x) => x !== undefined && x !== null && x !== '').map(Number);
        if (!v.length) return;
        const est = v.map((x) => estadoSigno(rangos, k, x, r.rangos));
        signos[k] = { n: v.length, min: Math.min(...v), max: Math.max(...v), ultimo: v[v.length - 1], vigilancia: est.filter((e) => e === 'v').length, critico: est.filter((e) => e === 'c').length };
      });
      return { residente: r, notas: suyas.length, dias: new Set(suyas.map((n) => n.fecha)).size, novedades: suyas.filter(esNovedad).length, signos };
    })
    .sort((a, b) => a.residente.apellidos.localeCompare(b.residente.apellidos, 'es'));
  return { filas, generales: notas.filter((n) => !n.personaId).length };
}

export const esNovedad = (n) => n.tipo !== 'evolucion';
export const fueraDeRango = (n, residente, rangos) => ORDEN_SIGNOS.some((k) => ['v', 'c'].includes(estadoSigno(rangos, k, n.signos?.[k], residente?.rangos)));

// Rango normal de cada parámetro para una persona; `propio` si difiere del general por indicación médica
export const rangosDe = (residente, rangos) => ORDEN_SIGNOS.filter((k) => rangos[k]).map((k) => {
  const r = rangoEfectivo(rangos, k, residente?.rangos);
  return { k, lbl: r.lbl, uni: r.uni, normal: `${r.vMin}–${r.vMax}`, critico: `<${r.cMin} o ≥${r.cMax}`, propio: Object.keys(residente?.rangos?.[k] || {}).length > 0 };
});
