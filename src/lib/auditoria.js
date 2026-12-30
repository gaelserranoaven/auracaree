import { ROLES } from './clinico.js';
import { fmtFecha } from './util.js';

/* Convierte una fila de `auditoria` en una frase que entienda cualquier persona del centro. Función pura: sin JSON,
   sin nombres de tablas ni de columnas. Lee los tres formatos que existen:
   - nuevo (migración 08): { cambios: { campo: [antes, después] }, campos: [...], datos: {...}, persona_id }
   - anterior con valores: { campo: valorNuevo }  → no se sabía el valor de antes, así que no se inventa
   - anterior sin valores: { campos: [...] } */

const CAMPOS = {
  nombre: 'Nombre', email: 'Correo', rol_id: 'Rol', sede_id: 'Sede', jornada_permitida: 'Jornada autorizada', estado: 'Estado',
  debe_cambiar_clave: 'Clave temporal', cupos: 'Cupos', activa: 'Estado de la sede', motivo_suspension: 'Motivo de la suspensión',
  glu: 'Glucometría en las notas', dolor: 'Escala de dolor en las notas',
  v_min: 'Vigilancia mínima', v_max: 'Vigilancia máxima', c_min: 'Crítico por debajo de', c_max: 'Crítico desde',
  regla: 'Regla de entrega', lim_persona_mes: 'Máximo al mes por persona', lim_unidad_mes: 'Máximo al mes por sede', en_dotacion: 'Se entrega como dotación',
  minimo: 'Existencia mínima', nombres: 'Nombres', apellidos: 'Apellidos', doc: 'Documento', edad: 'Edad', dx: 'Diagnóstico',
  fecha_egreso: 'Fecha de egreso', motivo_egreso: 'Motivo de egreso', rangos: 'Rangos clínicos personales', motivo: 'Motivo',
  linea: 'Línea de atención', profesional: 'Profesional a cargo', profesional_id: 'Profesional a cargo', obs: 'Observaciones',
  elemento: 'Elemento', cantidad: 'Cantidad', tipo: 'Tipo', saldo: 'Quedaron', fecha_dev: 'Fecha de devolución',
};
const VALORES = {
  jornada_permitida: { ambos: 'Día y Noche', dia: 'Solo Día', noche: 'Solo Noche' },
  estado: {
    activo: 'Activo', pendiente: 'Pendiente de aprobación', suspendido: 'Suspendido', egresado: 'Egresado', en_custodia: 'En custodia', devuelta: 'Devuelta',
    asistio: 'Asistió', no_asistio: 'No asistió', firma: 'Asistió', no_firma: 'Asistió (no firmó)',
  },
  activa: { true: 'Activa', false: 'Suspendida' },
  debe_cambiar_clave: { true: 'Debe crear su contraseña', false: 'Ya creó su contraseña' },
  tipo: { entrada: 'Entrada', salida: 'Salida', baja: 'Baja', conteo: 'Conteo físico', entrega: 'Entrega' },
};
export const nombreCampo = (c) => CAMPOS[c] || 'Otro dato';

const valorLegible = (campo, v, ctx) => {
  if (v === null || v === undefined || v === '') return 'Sin dato';
  if (campo === 'rol_id') return (ROLES.find((r) => r.id === v) || {}).nombre || 'Otro rol';
  if (campo === 'sede_id') return (ctx.sedes.find((s) => s.id === v) || {}).nombre || 'Otra sede';
  if (campo === 'elemento') return (ctx.elementos.find((e) => e.key === v) || {}).nombre || 'Otro elemento';
  if (VALORES[campo] && String(v) in VALORES[campo]) return VALORES[campo][String(v)];
  if (typeof v === 'boolean') return v ? 'Sí' : 'No';
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(v))) return fmtFecha(String(v));
  return typeof v === 'object' ? 'Actualizado' : String(v);
};

const LECTURAS = {
  ver_ficha: 'abrió la ficha clínica', imprimir_sdis: 'exportó el registro diario de salud (Sección 6)', imprimir_sdis_mes: 'exportó el registro mensual de salud (Sección 6)',
  imprimir_asistencia: 'exportó la asistencia (Sección 5)', imprimir_dotacion: 'exportó las entregas de dotación (Sección 1)',
  imprimir_pertenencias: 'exportó las pertenencias (Sección 4)', imprimir_inventario: 'exportó el inventario',
};
const del = (n) => (n ? ' de ' + n : '');
const comillas = (n) => (n ? ` «${n}»` : '');
const periodo = (id) => (/^\d{4}-\d{2}-\d{2}$/.test(id || '') ? ' del ' + fmtFecha(id)
  : /^\d{4}-\d{2}$/.test(id || '') ? ' de ' + new Date(id + '-15T12:00:00').toLocaleDateString('es-CO', { month: 'long', year: 'numeric' }) : '');

// ctx: { nombres: {id: nombre}, sedes: [], residentes: [], elementos: [] }
export function describirEvento(a, ctx) {
  const d = a.detalle && typeof a.detalle === 'object' ? a.detalle : {};
  const nuevo = 'cambios' in d || 'datos' in d;
  const datos = d.datos || {};
  const persona = (id) => { const r = ctx.residentes.find((x) => x.id === id); return r ? `${r.nombres} ${r.apellidos}` : ''; };
  const quien = a.actor || (a.userId ? ctx.nombres[a.userId] || 'Una persona que ya no está en la lista' : 'El sistema');

  const cambios = [];
  if (nuevo) Object.entries(d.cambios || {}).forEach(([c, [antes, despues]]) => cambios.push({ campo: nombreCampo(c), antes: valorLegible(c, antes, ctx), despues: valorLegible(c, despues, ctx) }));
  else if (a.accion === 'update') Object.entries(d).filter(([c]) => c !== 'campos' && c !== 'persona_id').forEach(([c, v]) => cambios.push({ campo: nombreCampo(c), antes: null, despues: valorLegible(c, v, ctx) }));
  // De estos solo se guardó que cambiaron, no el valor (dato clínico o personal)
  const sinValor = [...new Set((d.campos || []).filter((c) => !['signos', 'hist'].includes(c)).map(nombreCampo))];

  // Valor nuevo de un campo, en cualquiera de los formatos (undefined si no cambió)
  const paso = (c) => (nuevo ? (d.cambios || {})[c]?.[1] : d[c]);
  const cambio = (c) => cambios.length + sinValor.length === 1 && paso(c) !== undefined;
  const nom = a.objeto;
  const quienPersona = persona(d.persona_id);

  let frase; let tono = 'cambio';
  if (a.accion === 'leer_notas') {
    // La escribe el servidor cuando el SuperAdmin consulta notas (migración 12): cuántas, de quién y de qué fechas
    tono = 'lectura';
    const n = Number(d.cantidad) || 0;
    const fechas = d.desde && d.desde === d.hasta ? ' del ' + fmtFecha(d.desde)
      : d.desde && d.hasta ? ` del ${fmtFecha(d.desde)} al ${fmtFecha(d.hasta)}`
        : d.desde ? ' desde el ' + fmtFecha(d.desde) : '';
    frase = (n === 0 ? 'consultó las notas clínicas (no había ninguna)' : n === 1 ? 'consultó una nota clínica' : `consultó ${n} notas clínicas`)
      + del(persona(d.persona_id)) + fechas;
  } else if (LECTURAS[a.accion]) {
    tono = 'lectura';
    frase = LECTURAS[a.accion] + (a.accion === 'ver_ficha' ? del(persona(a.registroId) || 'una persona mayor') : periodo(a.registroId));
  } else if (a.accion === 'insert') {
    tono = 'alta';
    const n = datos.cantidad;
    frase = {
      perfiles: a.userId ? `creó la cuenta${del(nom || ctx.nombres[a.registroId])}` : `registró la solicitud de acceso${del(nom || ctx.nombres[a.registroId])}`,
      residentes: `registró a ${persona(a.registroId) || 'una persona mayor'}`,
      sedes: `creó la sede${comillas(nom || (ctx.sedes.find((s) => s.id === a.registroId) || {}).nombre)}`,
      config_sedes: 'definió la configuración inicial de la sede',
      elementos_dotacion: `agregó el elemento${comillas(nom)}`,
      actividades: `creó la actividad${comillas(nom)}${datos.profesional ? `, a cargo de ${datos.profesional}` : ''}`,
      entregas: `entregó ${n ?? ''} de «${nom || 'dotación'}»${quienPersona ? ` a ${quienPersona}` : ''}`.replace('  ', ' '),
      pertenencias: `recibió en custodia las pertenencias${del(quienPersona || 'una persona mayor')}`,
      inventario_movimientos: n === undefined || datos.saldo === undefined ? `registró un movimiento de inventario${comillas(nom)}`
        : datos.tipo === 'conteo' ? `contó el inventario de «${nom}»: hay ${datos.saldo}`
          : `registró ${{ entrada: 'una entrada', salida: 'una salida', baja: 'una baja' }[datos.tipo] || 'un movimiento'} de ${n} en «${nom}». Quedaron ${datos.saldo}`,
    }[a.tabla] || 'agregó un registro';
  } else if (a.accion === 'update') {
    const de = nom || ctx.nombres[a.registroId];
    const sede = nom || (ctx.sedes.find((s) => s.id === (a.tabla === 'config_sedes' ? a.sedeId : a.registroId)) || {}).nombre;
    const res = persona(a.registroId) || 'una persona mayor';
    const estado = paso('estado');
    frase = {
      perfiles: estado === 'suspendido' ? `suspendió el acceso${del(de)}`
        : estado === 'activo' ? `${nuevo && d.cambios.estado[0] === 'suspendido' ? 'reactivó' : 'activó'} la cuenta${del(de)}`
          : cambio('debe_cambiar_clave') && a.userId === a.registroId ? 'creó su contraseña personal'
            : cambio('rol_id') ? `cambió el rol${del(de)}` : cambio('sede_id') ? `cambió de sede a ${de || 'un usuario'}`
              : cambio('nombre') ? `cambió el nombre${del(de)}` : `modificó la cuenta${del(de)}`,
      residentes: estado === 'egresado' ? `registró el egreso de ${res}` : estado === 'activo' ? `reingresó a ${res}`
        : sinValor.length === 1 && d.campos.includes('rangos') ? `cambió los rangos clínicos de ${res}` : `modificó los datos de ${res}`,
      sedes: paso('activa') === false ? `suspendió la sede${comillas(sede)}` : paso('activa') === true ? `reactivó la sede${comillas(sede)}` : `modificó la sede${comillas(sede)}`,
      config_sedes: `cambió la configuración de la sede${comillas(sede)}`,
      rangos_clinicos: `cambió los rangos generales${del(nom)} para todas las sedes`,
      elementos_dotacion: `modificó el elemento${comillas(nom)}`,
      asistencias: `corrigió la asistencia${del(quienPersona || 'una persona mayor')}`,
      actividades: `modificó la actividad${comillas(nom)}`,
      pertenencias: estado === 'devuelta' ? `devolvió las pertenencias${del(quienPersona || 'una persona mayor')}` : `modificó las pertenencias${del(quienPersona || 'una persona mayor')}`,
      inventario: `cambió la existencia mínima de «${nom}»`,
    }[a.tabla] || 'modificó un registro';
  } else {
    frase = 'hizo un cambio';
  }
  return { quien, frase, cambios, sinValor, tono };
}
