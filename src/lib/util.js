// Fechas y horas SIEMPRE en zona horaria de Bogotá (la jornada noche cruza la medianoche UTC).
export const TZ = 'America/Bogota';

const fmtISO = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const fmtHora = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export const hoyBogota = (d = new Date()) => fmtISO.format(d);
export const horaBogota = (d = new Date()) => fmtHora.format(d);

// Día: 06:00–17:59 · Noche: 18:00–05:59 (misma regla que private.jornada_actual() en la BD)
export const jornadaDe = (d = new Date()) => {
  const h = Number(horaBogota(d).slice(0, 2));
  return h >= 6 && h < 18 ? 'dia' : 'noche';
};

// Próximo cambio de jornada (06:00 o 18:00 en Bogotá, UTC-5 fijo: Colombia no usa horario de verano)
export const proximoCambioJornada = (d = new Date()) => {
  const OFFSET = 5 * 3600e3;
  const b = new Date(d.getTime() - OFFSET);
  const h = b.getUTCHours();
  b.setUTCMinutes(0, 0, 0);
  if (h < 6) b.setUTCHours(6);
  else if (h < 18) b.setUTCHours(18);
  else { b.setUTCDate(b.getUTCDate() + 1); b.setUTCHours(6); }
  return new Date(b.getTime() + OFFSET);
};

export const fmtFecha = (iso) =>
  new Date(iso + 'T12:00:00').toLocaleDateString('es-CO', { day: '2-digit', month: 'long', year: 'numeric' });

export const fmtFechaHora = (ts) =>
  new Date(ts).toLocaleString('es-CO', { timeZone: TZ, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });

export const mesDe = (iso) => iso.slice(0, 7);

// Mensajes de error entendibles (los triggers de la BD ya devuelven texto en español).
export const mensajeError = (error) => {
  if (!error) return 'Error desconocido';
  const m = error.message || String(error);
  if (/row-level security|permission denied|42501/i.test(m) && !/inmutable|SuperAdmin/i.test(m)) return 'No tienes permiso para realizar esta acción.';
  if (/duplicate key|23505/i.test(m)) return 'Ya existe un registro con esos datos.';
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Sin conexión con el servidor. Los cambios NO se guardaron.';
  if (/captcha/i.test(m)) return 'No se pudo comprobar la verificación. Márcala de nuevo y vuelve a intentarlo.';
  if (/JWT expired|invalid.*token/i.test(m)) return 'Tu sesión expiró. Inicia sesión de nuevo.';
  return m;
};

export const nuevoId = () =>
  (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 10));

export const limpiar = (s, max = 200) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

// Correo con forma válida: algo@dominio.tld, sin espacios ni una segunda arroba.
// Es el mismo patrón de la Edge Function crear-usuario: si cambias uno, cambia el otro.
export const correoValido = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s ?? '').trim());

// Antispam de "Solicitar acceso" en el cliente. Es una defensa débil (un bot que ejecute JS la salta);
// la de verdad es el CAPTCHA y los límites de Supabase Auth. Las dos señales fallan distinto a propósito:
// - 'trampa': se llenó el campo oculto. Una persona no lo ve, así que se finge éxito sin llamar a Supabase.
// - 'rapido': se envió antes de ENVIO_MINIMO_MS desde que se abrió el formulario. Puede ser una persona con
//   autocompletado, así que nunca se finge éxito: se le pide reintentar.
export const ENVIO_MINIMO_MS = 3000;
export const revisarEnvio = ({ trampa, abiertoEn, ahora = Date.now() }) => {
  if (String(trampa ?? '').trim()) return 'trampa';
  if (!Number.isFinite(abiertoEn) || ahora - abiertoEn < ENVIO_MINIMO_MS) return 'rapido';
  return null;
};
