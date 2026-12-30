import test from 'node:test';
import assert from 'node:assert/strict';
import { describirEvento } from '../src/lib/auditoria.js';

const ctx = {
  nombres: { u1: 'Gael', u2: 'Marta' }, sedes: [{ id: 's1', nombre: 'Samper' }, { id: 's2', nombre: 'Norte' }],
  residentes: [{ id: 'r1', nombres: 'Ana', apellidos: 'Pérez' }], elementos: [{ key: 'MEDIAS', nombre: 'Medias' }],
};
const frase = (a) => { const e = describirEvento({ userId: 'u1', detalle: {}, ...a }, ctx); return `${e.quien} ${e.frase}` + (e.cambios.length ? ' | ' + e.cambios.map((c) => `${c.campo}: ${c.antes === null ? '' : c.antes + ' → '}${c.despues}`).join('; ') : '') + (e.sinValor.length ? ' | + ' + e.sinValor.join(', ') : ''); };

test('formato nuevo: dice quién, qué y de qué valor a cuál', () => {
  assert.equal(frase({ accion: 'update', tabla: 'perfiles', registroId: 'u2', actor: 'Gael', objeto: 'Marta', detalle: { cambios: { rol_id: ['auxiliar', 'medico'] } } }),
    'Gael cambió el rol de Marta | Rol: Auxiliar de Enfermería → Médico / Jefe de Enfermería');
  assert.equal(frase({ accion: 'update', tabla: 'perfiles', objeto: 'Marta', detalle: { cambios: { estado: ['suspendido', 'activo'] } } }), 'Gael reactivó la cuenta de Marta | Estado: Suspendido → Activo');
  assert.equal(frase({ accion: 'update', tabla: 'residentes', registroId: 'r1', detalle: { campos: ['dx', 'doc'] } }), 'Gael modificó los datos de Ana Pérez | + Diagnóstico, Documento');
  assert.equal(frase({ accion: 'update', tabla: 'asistencias', detalle: { cambios: { estado: ['asistio', 'no_asistio'] }, campos: ['motivo'], persona_id: 'r1' } }), 'Gael corrigió la asistencia de Ana Pérez | Estado: Asistió → No asistió | + Motivo');
  assert.equal(frase({ accion: 'insert', tabla: 'inventario_movimientos', objeto: 'Medias', detalle: { datos: { tipo: 'entrada', cantidad: 10, saldo: 12, elemento: 'MEDIAS' } } }), 'Gael registró una entrada de 10 en «Medias». Quedaron 12');
  assert.equal(frase({ accion: 'insert', tabla: 'entregas', objeto: 'Medias', detalle: { datos: { elemento: 'MEDIAS', cantidad: 2 }, persona_id: 'r1' } }), 'Gael entregó 2 de «Medias» a Ana Pérez');
});

test('formato anterior: se entiende, sin inventar el valor que no se guardó', () => {
  assert.equal(frase({ accion: 'update', tabla: 'perfiles', registroId: 'u2', detalle: { estado: 'suspendido' } }), 'Gael suspendió el acceso de Marta | Estado: Suspendido');
  assert.equal(frase({ accion: 'update', tabla: 'config_sedes', registroId: 's1', sedeId: 's1', detalle: { glu: false } }), 'Gael cambió la configuración de la sede «Samper» | Glucometría en las notas: No');
  assert.equal(frase({ accion: 'update', tabla: 'residentes', registroId: 'r1', detalle: { campos: ['rangos'] } }), 'Gael cambió los rangos clínicos de Ana Pérez | + Rangos clínicos personales');
  assert.equal(frase({ accion: 'insert', tabla: 'perfiles', userId: null, registroId: 'u2' }), 'El sistema registró la solicitud de acceso de Marta');
  assert.equal(frase({ accion: 'ver_ficha', tabla: 'residentes', registroId: 'r1' }), 'Gael abrió la ficha clínica de Ana Pérez');
  assert.match(frase({ accion: 'imprimir_sdis', registroId: '2026-12-05' }), /exportó el registro diario de salud \(Sección 6\) del 0?5 de diciembre de 2026/);
});

test('lecturas de notas del SuperAdmin (las escribe el servidor): cuántas, de quién y de qué fechas', () => {
  const leer = (detalle) => frase({ accion: 'leer_notas', tabla: 'notas', sedeId: 's1', detalle });
  assert.equal(leer({ cantidad: 1, persona_id: 'r1', notas: ['n1'] }), 'Gael consultó una nota clínica de Ana Pérez');
  assert.match(leer({ cantidad: 12, desde: '2026-12-05', hasta: '2026-12-05' }), /^Gael consultó 12 notas clínicas del 0?5 de diciembre de 2026$/);
  assert.match(leer({ cantidad: 40, desde: '2026-12-01', hasta: '2026-12-31' }), /^Gael consultó 40 notas clínicas del 0?1 de diciembre de 2026 al 31 de diciembre de 2026$/);
  assert.equal(leer({ cantidad: 0 }), 'Gael consultó las notas clínicas (no había ninguna)');
});

test('nada técnico llega a la pantalla, ni con filas desconocidas o dañadas', () => {
  const tablas = ['perfiles', 'residentes', 'sedes', 'config_sedes', 'rangos_clinicos', 'elementos_dotacion', 'actividades', 'entregas', 'pertenencias', 'inventario', 'inventario_movimientos', 'asistencias', 'tabla_rara', null];
  const detalles = [null, {}, { campos: ['campo_raro'] }, { otra_cosa: { a: 1 } }, { cambios: { x_y: [null, { z: 1 }] } }, { datos: {} }];
  for (const tabla of tablas) for (const accion of ['insert', 'update', 'delete', 'algo_raro']) for (const detalle of detalles) {
    const t = frase({ accion, tabla, detalle, registroId: 'zz-99', objeto: 'Cosa' });
    assert.doesNotMatch(t, /[{}[\]]|undefined|null|NaN|zz-99|[a-z]_[a-z]/, `${accion} ${tabla} ${JSON.stringify(detalle)} -> ${t}`);
  }
});
