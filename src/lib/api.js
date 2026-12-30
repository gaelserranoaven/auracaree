import { db } from './supabase.js';
import { mensajeError, limpiar } from './util.js';
import { rangoDesdeFila } from './clinico.js';

/* Toda operación devuelve datos o LANZA Error con mensaje legible.
   La UI solo confirma "guardado" cuando la BD respondió OK (antes era fire-and-forget). */
const ok = ({ data, error }) => {
  if (error) throw new Error(mensajeError(error));
  return data;
};

// PostgREST responde así cuando falta una tabla (PGRST205) o una función (PGRST202)
const sinMigrar = (error) => /^PGRST20[25]$/.test(error?.code || '');

/* ============ Mapeadores fila BD -> objeto de la app ============ */
export const mSede = (s) => ({ id: s.id, nombre: s.nombre, cupos: s.cupos, activa: s.activa !== false, motivoSuspension: s.motivo_suspension || '', suspendidaEn: s.suspendida_en || null });
export const mPerfil = (u) => ({ id: u.id, nombre: u.nombre, email: u.email, rolId: u.rol_id, sedeId: u.sede_id, jornadaPermitida: u.jornada_permitida, estado: u.estado, debeCambiarClave: !!u.debe_cambiar_clave, createdAt: u.created_at });
export const mResidente = (r) => ({
  id: r.id, sedeId: r.sede_id, nombres: r.nombres, apellidos: r.apellidos, doc: r.doc, edad: r.edad, dx: r.dx,
  signos: r.signos || {}, hist: r.hist || {}, estado: r.estado || 'activo', fechaEgreso: r.fecha_egreso, motivoEgreso: r.motivo_egreso, rangos: r.rangos || {},
});
export const mNota = (n) => ({
  id: n.id, sedeId: n.sede_id, personaId: n.persona_id, tipo: n.tipo, jornada: n.jornada, fecha: n.fecha, hora: n.hora,
  descripcion: n.descripcion, signos: n.signos || {}, autor: n.autor, cargo: n.cargo, hash: n.hash, prevHash: n.prev_hash, seq: n.seq, createdAt: n.created_at,
});
export const mAlerta = (a) => ({ id: a.id, sedeId: a.sede_id, personaId: a.persona_id, parametro: a.parametro, valor: a.valor, sev: a.sev, estado: a.estado, hora: a.hora, notaId: a.nota_id, createdAt: a.created_at });
export const mAsistencia = (a) => ({ id: a.id, sedeId: a.sede_id, personaId: a.persona_id, fecha: a.fecha, estado: a.estado, motivo: a.motivo || '' });
export const mActividad = (a) => ({ id: a.id, sedeId: a.sede_id, fecha: a.fecha, nombre: a.nombre, linea: a.linea, profesional: a.profesional, profesionalId: a.profesional_id || null, participacion: a.participacion || {} });
export const mEntrega = (e) => ({ id: e.id, sedeId: e.sede_id, personaId: e.persona_id, elemento: e.elemento, cantidad: e.cantidad, fecha: e.fecha, quien: e.quien, obs: e.obs });
export const mPertenencia = (p) => ({ id: p.id, sedeId: p.sede_id, personaId: p.persona_id, ayudas: p.ayudas, prendas: p.prendas, lenceria: p.lenceria, otros: p.otros, obs: p.obs, fechaRecibo: p.fecha_recibo, estado: p.estado, fechaDev: p.fecha_dev });
export const mTurno = (t) => ({ id: t.id, sedeId: t.sede_id, jornada: t.jornada, fecha: t.fecha, observaciones: t.observaciones, firmadoPor: t.firmado_por_nombre, firmadoPorId: t.firmado_por, cargo: t.firmado_por_cargo || '', createdAt: t.created_at });
export const mRecepcion = (r) => ({ id: r.id, entregaId: r.entrega_id, sedeId: r.sede_id, jornada: r.jornada, fecha: r.fecha, observaciones: r.observaciones || '', recibidoPor: r.recibido_por_nombre, recibidoPorId: r.recibido_por, cargo: r.recibido_por_cargo, createdAt: r.created_at });
export const mElemento = (e) => ({ key: e.key, nombre: e.nombre, regla: e.regla, limPersona: e.lim_persona_mes, limUnidad: e.lim_unidad_mes, enDotacion: e.en_dotacion !== false });
export const mAuditoria = (a) => ({ id: a.id, userId: a.user_id, accion: a.accion, tabla: a.tabla, registroId: a.registro_id, sedeId: a.sede_id, detalle: a.detalle, actor: a.actor || '', objeto: a.objeto || '', createdAt: a.created_at });
export const mExistencia = (i) => ({ id: i.id, sedeId: i.sede_id, elemento: i.elemento, existencias: i.existencias, minimo: i.minimo, actualizadoEn: i.actualizado_en });
export const mMovimiento = (m) => ({ id: m.id, sedeId: m.sede_id, elemento: m.elemento, tipo: m.tipo, cantidad: m.cantidad, saldo: m.saldo, motivo: m.motivo || '', quien: m.quien, fecha: m.fecha, createdAt: m.created_at });

/* Las listas con tope se piden de la más nueva a la más vieja y se invierten aquí para pintarlas en orden.
   Pedirlas en orden ascendente con `limit` devolvía las más ANTIGUAS y cortaba las recientes sin avisar
   (tests/consultas.test.mjs lo vigila). */
const enOrden = (filas) => [...filas].reverse();

const restarDias = (iso, n) => {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};

/* ============ Sesión ============ */
// captchaToken solo existe con el CAPTCHA activo (src/lib/captcha.js); si Supabase no lo exige, lo ignora.
const conCaptcha = (captchaToken, opciones = {}) => (captchaToken ? { ...opciones, captchaToken } : opciones);

export async function iniciarSesion(email, password, captchaToken) {
  const { data, error } = await db.auth.signInWithPassword({ email: limpiar(email, 254).toLowerCase(), password, options: conCaptcha(captchaToken) });
  if (error) {
    if (/Invalid login credentials/i.test(error.message)) throw new Error('Correo o contraseña incorrectos.');
    if (/Email not confirmed/i.test(error.message)) throw new Error('Debes confirmar tu correo antes de ingresar (revisa tu bandeja).');
    throw new Error(mensajeError(error));
  }
  return data.user;
}

export async function registrarse({ nombre, email, password, captchaToken }) {
  const { data, error } = await db.auth.signUp({
    email: limpiar(email, 254).toLowerCase(), password, options: conCaptcha(captchaToken, { data: { nombre: limpiar(nombre, 80) } }),
  });
  if (error) throw new Error(mensajeError(error));
  if (data.session) await db.auth.signOut(); // cuenta pendiente: no debe quedar con sesión abierta
  return { requiereConfirmarCorreo: !data.session };
}

export const cerrarSesion = () => db.auth.signOut();
// Cierra solo la sesión de este navegador: no saca a la persona de otros equipos. Si no hay conexión, la sesión guardada se borra igual.
export const cerrarSesionLocal = () => db.auth.signOut({ scope: 'local' });
export const sesionActual = async () => (await db.auth.getSession()).data.session;
export const cambiarPassword = async (password) => { ok(await db.auth.updateUser({ password })); };

export async function cargarMiPerfil(userId) {
  const { data, error } = await db.from('perfiles').select('*').eq('id', userId).maybeSingle();
  if (error) throw new Error(mensajeError(error));
  return data ? mPerfil(data) : null;
}

/* ---- Segundo factor (código de una app como Google Authenticator) ---- */
// true si la cuenta tiene segundo factor y esta sesión todavía no escribió el código
export async function faltaCodigo() {
  const { data, error } = await db.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error) throw new Error(mensajeError(error));
  return data.nextLevel === 'aal2' && data.currentLevel !== 'aal2';
}
export async function factorActivo() {
  const f = ok(await db.auth.mfa.listFactors());
  return f.totp.find((x) => x.status === 'verified') || null;
}
export async function iniciarSegundoFactor() {
  // Un intento anterior sin terminar bloquea el nuevo: se retira
  const previos = ok(await db.auth.mfa.listFactors()).all.filter((x) => x.status !== 'verified');
  for (const f of previos) await db.auth.mfa.unenroll({ factorId: f.id });
  const d = ok(await db.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'AuraCare' }));
  return { id: d.id, qr: d.totp.qr_code, secreto: d.totp.secret };
}
export async function verificarCodigo(codigo, factorId) {
  const id = factorId || (await factorActivo())?.id;
  const { error } = await db.auth.mfa.challengeAndVerify({ factorId: id, code: String(codigo).replace(/\D/g, '') });
  if (error) throw new Error(/invalid|expired/i.test(error.message) ? 'El código no es válido o ya venció. Escribe el que muestra la aplicación ahora.' : mensajeError(error));
}
export const quitarSegundoFactor = async (id) => { ok(await db.auth.mfa.unenroll({ factorId: id })); };

/* ============ Carga inicial ============ */
export async function cargarTodo(perfil, hoy) {
  const desde = restarDias(hoy, 7);
  const mes1 = hoy.slice(0, 7) + '-01';
  const esSuper = perfil.rolId === 'superadmin';
  soySuper = esSuper;
  const res = await Promise.all([
    db.from('sedes').select('*').order('nombre'),
    db.from('residentes').select('*').order('apellidos'),
    db.from('notas').select('*').gte('fecha', desde).order('created_at', { ascending: false }).limit(1000),
    db.from('alertas').select('*').eq('estado', 'activa').order('created_at', { ascending: false }).limit(500),
    db.from('asistencias').select('*').eq('fecha', hoy),
    db.from('actividades').select('*').eq('fecha', hoy),
    db.from('entregas').select('*').gte('fecha', mes1).limit(2000),
    // Primero lo que sigue en custodia ('en_custodia' ordena después de 'devuelta'): si algún día se llega al tope, lo que se corta son devoluciones viejas
    db.from('pertenencias').select('*').order('estado', { ascending: false }).order('fecha_recibo', { ascending: false }).limit(1000),
    db.from('config_sedes').select('*'),
    db.from('rangos_clinicos').select('*'),
    db.from('elementos_dotacion').select('*'),
    db.from('entregas_turno').select('*').order('created_at', { ascending: false }).limit(30),
    db.from('recepciones_turno').select('*').order('created_at', { ascending: false }).limit(120),
    esSuper ? db.from('perfiles').select('*').order('created_at') : Promise.resolve({ data: [] }),
  ]);
  // recepciones_turno es opcional: si la migración 06 aún no está aplicada, la app carga igual sin recibos
  if (res[12].error) res[12] = { data: [] };
  const [sedes, resid, notas, alertas, asist, acts, entregas, pert, cfg, rangos, elems, turnos, recepciones, perfiles] = res.map(ok);

  const asistencias = {};
  asist.forEach((a) => { asistencias[a.sede_id + '|' + a.fecha + '|' + a.persona_id] = mAsistencia(a); });
  const config = {};
  cfg.forEach((c) => { config[c.sede_id] = { glu: c.glu, dolor: c.dolor }; });
  const rangosMap = {};
  rangos.forEach((r) => { rangosMap[r.parametro] = rangoDesdeFila(r); });

  return {
    sedes: sedes.map(mSede),
    residentes: resid.map(mResidente),
    notas: enOrden(notas).map(mNota),
    alertas: alertas.map(mAlerta),
    asistencias,
    actividades: acts.map(mActividad),
    entregas: entregas.map(mEntrega),
    pertenencias: pert.map(mPertenencia),
    config,
    rangos: Object.keys(rangosMap).length ? rangosMap : null,
    elementos: elems.map(mElemento),
    turnos: turnos.map(mTurno),
    recepciones: recepciones.map(mRecepcion),
    perfiles: perfiles.map(mPerfil),
  };
}

/* ---- Notas del SuperAdmin (requisito 3) ----
   El SuperAdmin no lee la tabla de notas directo: pide las notas a una función del servidor que, en la misma
   operación, deja constancia en la auditoría (migración 12). Sin esa migración la función no existe y se lee directo,
   como antes. Devuelve las notas de la más nueva a la más vieja, o null si hay que leer directo. */
let soySuper = false;
let sinFuncionNotas = false;
async function notasSuper({ sedeId, personaId = null, desde = null, hasta = null, tope = 0 }) {
  if (!soySuper || sinFuncionNotas) return null;
  const filas = [];
  for (let antes = null; ;) {
    const { data, error } = await db.rpc('notas_super', { p_sede: sedeId, p_persona: personaId, p_desde: desde, p_hasta: hasta, p_antes_seq: antes, p_limite: tope || PAGINA });
    if (error) { if (sinMigrar(error)) { sinFuncionNotas = true; return null; } throw new Error(mensajeError(error)); }
    filas.push(...data);
    if (tope || data.length < PAGINA) return filas;
    antes = data[data.length - 1].seq;
  }
}
// Notas recientes de la sede activa para el SuperAdmin. null = no aplica (otro rol, o base sin la migración 12).
export async function cargarNotasSede(sedeId, hoy) {
  const filas = await notasSuper({ sedeId, desde: restarDias(hoy, 7), tope: 1000 });
  return filas && enOrden(filas).map(mNota);
}

export async function cargarNotasPersona(personaId, sedeId) {
  const delServidor = await notasSuper({ sedeId, personaId, tope: 500 });
  if (delServidor) return enOrden(delServidor).map(mNota);
  return enOrden(ok(await db.from('notas').select('*').eq('persona_id', personaId).order('seq', { ascending: false }).limit(500))).map(mNota);
}
export async function cargarNotasDia(sedeId, fecha) {
  const delServidor = await notasSuper({ sedeId, desde: fecha, hasta: fecha, tope: 1000 });
  if (delServidor) return enOrden(delServidor).map(mNota);
  return enOrden(ok(await db.from('notas').select('*').eq('sede_id', sedeId).eq('fecha', fecha).order('seq', { ascending: false }).limit(1000))).map(mNota);
}
const finDeMes = (mes) => { const [a, m] = mes.split('-').map(Number); return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10); };
/* Un mes completo puede pasar del tope de filas por respuesta (1000): se pide por páginas hasta que no quede nada.
   Si una página falla, falla todo: un informe a medias que parece completo es peor que un error. */
const PAGINA = 1000;
async function porPaginas(consulta) {
  const filas = [];
  for (let desde = 0; ; desde += PAGINA) {
    const lote = ok(await consulta().range(desde, desde + PAGINA - 1));
    filas.push(...lote);
    if (lote.length < PAGINA) return filas;
  }
}
export async function cargarNotasMes(sedeId, mes) {
  const directo = () => porPaginas(() => db.from('notas').select('*').eq('sede_id', sedeId).gte('fecha', mes + '-01').lte('fecha', finDeMes(mes)).order('seq'));
  const delServidor = await notasSuper({ sedeId, desde: mes + '-01', hasta: finDeMes(mes) });
  return (delServidor ? enOrden(delServidor) : await directo()).map(mNota);
}
export async function cargarEntregasMes(sedeId, mes) {
  return (await porPaginas(() => db.from('entregas').select('*').eq('sede_id', sedeId).gte('fecha', mes + '-01').lte('fecha', finDeMes(mes)).order('created_at').order('id'))).map(mEntrega);
}
export async function cargarAsistenciaDia(sedeId, fecha) {
  return ok(await db.from('asistencias').select('*').eq('sede_id', sedeId).eq('fecha', fecha)).map(mAsistencia);
}
export async function cargarAuditoria(limite = 200) {
  return ok(await db.from('auditoria').select('*').order('created_at', { ascending: false }).limit(limite)).map(mAuditoria);
}
export async function verificarCadena(sedeId) {
  const r = ok(await db.rpc('verificar_cadena_notas', { p_sede: sedeId }));
  return r && r[0] ? r[0] : { total: 0, validas: 0, primera_rota: null };
}

/* ============ Escrituras ============ */
export async function crearResidente(sedeId, f) {
  const fila = {
    sede_id: sedeId, nombres: limpiar(f.nombres, 80), apellidos: limpiar(f.apellidos, 80),
    doc: limpiar(f.numDoc || f.doc, 30) || 'CC s/n', edad: f.edad ? Number(f.edad) : null, dx: limpiar(f.dx, 300) || 'Sin registrar',
  };
  return mResidente(ok(await db.from('residentes').insert(fila).select().single()));
}

export async function importarResidentes(sedeId, lista) {
  const creados = []; const omitidos = [];
  for (const v of lista) {
    try { creados.push(await crearResidente(sedeId, v)); }
    catch (e) { omitidos.push(`${v.nombres} ${v.apellidos}: ${e.message}`); }
  }
  return { creados, omitidos };
}

export async function actualizarResidente(id, parche) {
  const fila = {};
  if ('nombres' in parche) fila.nombres = limpiar(parche.nombres, 80);
  if ('apellidos' in parche) fila.apellidos = limpiar(parche.apellidos, 80);
  if ('doc' in parche) fila.doc = limpiar(parche.doc, 30) || 'CC s/n';
  if ('edad' in parche) fila.edad = parche.edad ? Number(parche.edad) : null;
  if ('dx' in parche) fila.dx = limpiar(parche.dx, 300);
  if ('estado' in parche) fila.estado = parche.estado;
  if ('fechaEgreso' in parche) fila.fecha_egreso = parche.fechaEgreso;
  if ('motivoEgreso' in parche) fila.motivo_egreso = limpiar(parche.motivoEgreso, 300);
  if ('rangos' in parche) fila.rangos = parche.rangos;
  return mResidente(ok(await db.from('residentes').update(fila).eq('id', id).select().single()));
}

// jornada: la del centro elegido en la app (Centro Día / Centro Noche); el servidor la valida
export async function guardarNota(sedeId, { personaId, tipo, descripcion, signos, jornada }) {
  const nota = mNota(ok(await db.from('notas').insert({
    sede_id: sedeId, persona_id: personaId || null, tipo, descripcion: String(descripcion).trim(), signos, jornada,
  }).select().single()));
  // El servidor actualizó signos/histórico del residente y generó alertas (triggers): traer el estado real
  let residente = null; let alertas = [];
  if (personaId) {
    residente = mResidente(ok(await db.from('residentes').select('*').eq('id', personaId).single()));
    alertas = ok(await db.from('alertas').select('*').eq('nota_id', nota.id)).map(mAlerta);
  }
  return { nota, residente, alertas };
}

export async function atenderAlerta(id) {
  return mAlerta(ok(await db.from('alertas').update({ estado: 'atendida' }).eq('id', id).select().single()));
}

export async function guardarAsistencia({ sedeId, personaId, fecha, estado, motivo, existe }) {
  const id = `${sedeId}|${fecha}|${personaId}`;
  if (existe) {
    return mAsistencia(ok(await db.from('asistencias').update({ estado, motivo: motivo || '' }).eq('id', id).select().single()));
  }
  return mAsistencia(ok(await db.from('asistencias').insert({ id, sede_id: sedeId, persona_id: personaId, fecha, estado, motivo: motivo || '' }).select().single()));
}

// Equipo de la sede que puede estar a cargo de una actividad (id, nombre y rol; nunca el correo).
// null = la base todavía no tiene la función (migración 08 sin aplicar).
export async function cargarEquipo(sedeId) {
  const { data, error } = await db.rpc('equipo_sede', { p_sede: sedeId });
  if (error) { if (sinMigrar(error)) return null; throw new Error(mensajeError(error)); }
  return data.map((p) => ({ id: p.id, nombre: p.nombre, rolId: p.rol_id }));
}

export async function crearActividad(sedeId, { nombre, linea, profesional, profesionalId }) {
  return mActividad(ok(await db.from('actividades').insert({
    sede_id: sedeId, nombre: limpiar(nombre, 120), linea: limpiar(linea, 120), profesional: limpiar(profesional, 120), participacion: {},
    ...(profesionalId && { profesional_id: profesionalId }), // el servidor sella el nombre a partir del id
  }).select().single()));
}
export async function guardarParticipacion(id, participacion) {
  return mActividad(ok(await db.from('actividades').update({ participacion }).eq('id', id).select().single()));
}

export async function registrarEntrega(sedeId, { personaId, elemento, cantidad, obs }) {
  return mEntrega(ok(await db.from('entregas').insert({
    sede_id: sedeId, persona_id: personaId, elemento, cantidad: Number(cantidad), obs: limpiar(obs, 300) || null,
  }).select().single()));
}

/* ---- Inventario (SuperAdmin y Administrador de Sede). Las existencias las calcula el servidor. ---- */
export async function cargarInventario(sedeId) {
  const [inv, mov] = await Promise.all([
    db.from('inventario').select('*').eq('sede_id', sedeId),
    db.from('inventario_movimientos').select('*').eq('sede_id', sedeId).order('created_at', { ascending: false }).limit(100),
  ]);
  if (sinMigrar(inv.error) || sinMigrar(mov.error)) return null;
  return { existencias: ok(inv).map(mExistencia), movimientos: ok(mov).map(mMovimiento) };
}
export async function moverInventario(sedeId, { elemento, tipo, cantidad, motivo }) {
  ok(await db.from('inventario_movimientos').insert({ sede_id: sedeId, elemento, tipo, cantidad: Number(cantidad), motivo: limpiar(motivo, 300) || null }));
}
export async function fijarMinimo(id, minimo) {
  ok(await db.from('inventario').update({ minimo: Number(minimo) }).eq('id', id).select().single());
}
export async function crearElemento({ nombre, regla, enDotacion }) {
  const key = limpiar(nombre, 40).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
  return mElemento(ok(await db.from('elementos_dotacion').insert({ key, nombre: limpiar(nombre, 120), regla: limpiar(regla, 300) || (enDotacion ? 'A necesidad' : 'Insumo de la sede'), en_dotacion: !!enDotacion }).select().single()));
}

export async function registrarPertenencia(sedeId, { personaId, ayudas, prendas, lenceria, otros, obs }) {
  return mPertenencia(ok(await db.from('pertenencias').insert({
    sede_id: sedeId, persona_id: personaId, ayudas: limpiar(ayudas, 300), prendas: limpiar(prendas, 300),
    lenceria: limpiar(lenceria, 300), otros: limpiar(otros, 300), obs: limpiar(obs, 300),
  }).select().single()));
}
export async function devolverPertenencia(id) {
  return mPertenencia(ok(await db.from('pertenencias').update({ estado: 'devuelta' }).eq('id', id).select().single()));
}

export async function firmarEntregaTurno(sedeId, observaciones, jornada) {
  return mTurno(ok(await db.from('entregas_turno').insert({ sede_id: sedeId, observaciones: String(observaciones).trim(), jornada }).select().single()));
}
export async function recibirTurno(sedeId, entregaId, observaciones, jornada) {
  return mRecepcion(ok(await db.from('recepciones_turno').insert({
    sede_id: sedeId, entrega_id: entregaId, observaciones: String(observaciones || '').trim().slice(0, 2000) || null, jornada,
  }).select().single()));
}

export async function guardarConfig(sedeId, parche, existe) {
  if (existe) return ok(await db.from('config_sedes').update(parche).eq('sede_id', sedeId).select().single());
  return ok(await db.from('config_sedes').insert({ sede_id: sedeId, ...parche }).select().single());
}

export async function crearSede({ nombre, cupos }) {
  const id = 'sede_' + Math.random().toString(36).slice(2, 8);
  const sede = mSede(ok(await db.from('sedes').insert({ id, nombre: limpiar(nombre, 120), cupos: Number(cupos) || 30 }).select().single()));
  await db.from('config_sedes').insert({ sede_id: id, glu: true, dolor: true });
  return sede;
}
export async function actualizarSede(id, { nombre, cupos }) {
  return mSede(ok(await db.from('sedes').update({ nombre: limpiar(nombre, 120), cupos: Number(cupos) }).eq('id', id).select().single()));
}

// Las sedes nunca se eliminan (trigger en la BD): solo se suspenden con motivo, o se reactivan
export async function suspenderSede(id, motivo) {
  return mSede(ok(await db.from('sedes').update({ activa: false, motivo_suspension: String(motivo || '').trim().slice(0, 500) }).eq('id', id).select().single()));
}
export async function reactivarSede(id) {
  return mSede(ok(await db.from('sedes').update({ activa: true }).eq('id', id).select().single()));
}

export async function actualizarRango(parametro, r) {
  const fila = { v_min: r.vMin, v_max: r.vMax, c_min: r.cMin, c_max: r.cMax };
  ok(await db.from('rangos_clinicos').update(fila).eq('parametro', parametro).select().single());
}

/* ---- Perfiles (administración) ---- */
export async function actualizarPerfil(id, parche) {
  const fila = {};
  if ('nombre' in parche) fila.nombre = limpiar(parche.nombre, 80);
  if ('rolId' in parche) fila.rol_id = parche.rolId;
  if ('sedeId' in parche) fila.sede_id = parche.sedeId || null;
  if ('jornadaPermitida' in parche) fila.jornada_permitida = parche.jornadaPermitida;
  if ('estado' in parche) fila.estado = parche.estado;
  if ('debeCambiarClave' in parche) fila.debe_cambiar_clave = !!parche.debeCambiarClave;
  return mPerfil(ok(await db.from('perfiles').update(fila).eq('id', id).select().single()));
}

/* ---- Alta directa por el SuperAdmin (Edge Function crear-usuario: crea la cuenta con clave temporal) ---- */
export async function crearUsuario({ nombre, email, rolId, sedeId, jornadaPermitida }) {
  const { data, error } = await db.functions.invoke('crear-usuario', {
    body: { nombre: limpiar(nombre, 80), email: limpiar(email, 254).toLowerCase(), rolId, sedeId: sedeId || null, jornadaPermitida },
  });
  if (error) {
    // Siempre se dice qué pasó: un "no se pudo" sin motivo no le sirve a quien está creando la cuenta
    const codigo = error.context?.status;
    let msg = codigo ? `No se pudo crear la cuenta (código ${codigo}). Inténtalo de nuevo; si sigue igual, reporta ese código.`
      : 'No hubo respuesta del servidor. Revisa tu conexión y que hayas abierto AuraCare desde su dirección oficial.';
    try { const cuerpo = await error.context.json(); if (cuerpo?.error) msg = cuerpo.error; } catch { /* la respuesta no traía explicación */ }
    throw new Error(msg);
  }
  return { perfil: mPerfil(data.perfil), clave: data.clave };
}

/* ---- Auditoría de lectura (best-effort: nunca bloquea la UI) ---- */
export function auditarLectura(accion, tabla, registroId, sedeId) {
  db.from('auditoria').insert({ accion, tabla, registro_id: registroId || null, sede_id: sedeId || null, detalle: {} })
    .then(() => {}, () => {});
}

/* ---- Realtime (respeta RLS: solo llegan filas visibles para el usuario) ---- */
export function suscribir(tablas, onCambio) {
  let canal = db.channel('auracare-' + Math.random().toString(36).slice(2, 8));
  tablas.forEach((tabla) => {
    canal = canal.on('postgres_changes', { event: '*', schema: 'public', table: tabla }, (p) => onCambio(tabla, p));
  });
  canal.subscribe();
  return () => { db.removeChannel(canal); };
}
