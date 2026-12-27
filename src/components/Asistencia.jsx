import { Check, DownloadSimple } from '@phosphor-icons/react';
import { useEffect, useId, useState } from 'react';
import { MOTIVOS_NO_ASISTIO, ROLES, asistio, noAsistio, observacionAsistencia } from '../lib/clinico.js';
import { useApp, useAccion, SdisHead, LeySdis } from './ui.jsx';
import { Selector } from './Selector.jsx';

const OTRA = '__otra__';
const nombreRol = (id) => ((ROLES.find((r) => r.id === id) || {}).nombre || '').split(' / ')[0];
const POR_TABLA = 4; // el formato oficial trae cuatro columnas de actividades por hoja

// Se elige del equipo de la sede. "Otra persona" queda para talleristas invitados, que no tienen cuenta en AuraCare.
const ProfesionalACargo = ({ id, equipo, valor, set }) => {
  const orden = (p) => (p.rolId === 'profesional' ? 0 : 1);
  const opciones = [
    ...[...(equipo || [])].sort((a, b) => orden(a) - orden(b) || a.nombre.localeCompare(b.nombre, 'es')).map((p) => ({ value: p.id, label: p.nombre, detalle: nombreRol(p.rolId) })),
    { value: OTRA, label: 'Otra persona', detalle: 'Tallerista o invitado sin cuenta en AuraCare' },
  ];
  const elegido = valor.externo ? OTRA : valor.profesionalId;
  return (
    <>
      <Selector id={id} etiqueta="Profesional a cargo" titulo="Equipo de la sede" value={elegido} opciones={opciones} placeholder={equipo ? 'Elige a quien dirige la actividad' : 'Cargando equipo…'} disabled={!equipo}
        onChange={(x) => set(x === OTRA ? { externo: true, profesionalId: '', profesional: '' } : { externo: false, profesionalId: x, profesional: equipo.find((p) => p.id === x).nombre })} />
      {equipo && equipo.length === 0 && <p className="form-ayuda" style={{ marginTop: '6px' }}>Esta sede todavía no tiene personal con cuenta activa. Cuando se creen las cuentas en Usuarios, aparecerán aquí.</p>}
      {valor.externo && <input style={{ marginTop: '8px' }} aria-label="Nombre de la persona invitada" autoFocus maxLength={120} value={valor.profesional} onChange={(e) => set({ ...valor, profesional: e.target.value })} placeholder="Nombre y apellido" />}
    </>
  );
};

const VACIA = { nombre: '', linea: '', profesional: '', profesionalId: '', externo: false };

export const Asistencia = ({ sede, residentes, asistencias, actividades, puedeEditar, onMarcar, onCrearActividad, onParticipacion, onCargarEquipo, onImprimir }) => {
  const { hoy, jornada, avisar } = useApp();
  const id = useId();
  const [fAct, setFAct] = useState(VACIA);
  const [equipo, setEquipo] = useState(null);
  const [ocupado, ejecutar] = useAccion();
  useEffect(() => {
    if (!puedeEditar || !onCargarEquipo) return undefined;
    let vivo = true; setEquipo(null); setFAct(VACIA);
    onCargarEquipo(sede.id).then((l) => { if (vivo) setEquipo(l); }, (e) => { if (vivo) { setEquipo([]); avisar(e.message, 'error'); } });
    return () => { vivo = false; };
  }, [sede.id, puedeEditar]); // eslint-disable-line react-hooks/exhaustive-deps

  const activos = residentes.filter((r) => r.estado === 'activo');
  const de = (rid) => asistencias[sede.id + '|' + hoy + '|' + rid];
  const vinieron = activos.filter((r) => asistio(de(r.id)?.estado)).length;
  const faltaron = activos.filter((r) => noAsistio(de(r.id)?.estado)).length;
  const actsHoy = actividades.filter((a) => a.sedeId === sede.id && a.fecha === hoy);
  const bloques = []; for (let i = 0; i < Math.max(1, actsHoy.length); i += POR_TABLA) bloques.push(actsHoy.slice(i, i + POR_TABLA));

  const crearAct = () => ejecutar(async () => { await onCrearActividad({ ...fAct, profesionalId: equipo?.find((p) => p.id === fAct.profesionalId)?.sinEnlace ? '' : fAct.profesionalId }); setFAct(VACIA); avisar('Actividad agregada'); });
  const marcar = (rid, estado, motivo) => ejecutar(() => onMarcar(rid, estado, motivo));
  const imprimir = () => { onImprimir?.(sede.id, hoy); window.print(); };

  return (
    <div>
      <div className="topbar no-print" style={{ marginBottom: '16px' }}>
        <div className="titulo"><p>Sección 5 SDIS · Asistencia del día de hoy. Marca si cada persona asistió o no.</p></div>
        <div className="spacer"></div>
        <button className="btn btn-tinta" onClick={imprimir}><DownloadSimple className="ico-txt" aria-hidden="true" />Exportar Sección 5 (PDF)</button>
      </div>

      <div className="dos-col no-print">
        <div className="panel">
          <div className="panel-head"><h3>Asistencia de hoy</h3><span className="panel-sub">{vinieron} asistieron · {faltaron} no · {activos.length - vinieron - faltaron} sin marcar</span></div>
          <div className="panel-body tabla-scroll">
            <table className="op tabla-asistencia">
              <thead><tr><th>Persona mayor</th><th>Asistencia</th></tr></thead>
              <tbody>
                {activos.map((r) => {
                  const a = de(r.id); const si = asistio(a?.estado); const no = noAsistio(a?.estado); const nombre = `${r.nombres} ${r.apellidos}`;
                  return (
                    <tr key={r.id}>
                      <td><b>{nombre}</b><br /><span style={{ fontSize: '12px', color: 'var(--texto-2)' }} className="mono">{r.doc}</span></td>
                      <td>
                        <span className="seg seg-asistencia" role="group" aria-label={`Asistencia de ${nombre}`}>
                          <button disabled={!puedeEditar || ocupado} aria-pressed={si} className={si ? 'si' : ''} onClick={() => { if (!si) marcar(r.id, 'asistio'); }}>Asistió</button>
                          <button disabled={!puedeEditar || ocupado} aria-pressed={no} className={no ? 'nf' : ''} onClick={() => { if (!no) marcar(r.id, 'no_asistio', ''); }}>No asistió</button>
                        </span>
                        {no && (
                          <div className="motivo-asistencia">
                            <Selector etiqueta={`Motivo por el que ${nombre} no asistió`} titulo="Motivo" variante="chico" placeholder="Motivo (opcional)" disabled={!puedeEditar || ocupado} value={a.motivo}
                              onChange={(m) => marcar(r.id, 'no_asistio', m)} opciones={MOTIVOS_NO_ASISTIO.map((m) => ({ value: m, label: m }))} />
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {activos.length === 0 && <div className="vacio">No hay personas mayores activas en esta sede.</div>}
          </div>
        </div>

        <div className="panel">
          <div className="panel-head"><h3>Actividades de hoy</h3></div>
          <div className="panel-body">
            {puedeEditar && (
              <div className="form-grid" style={{ gridTemplateColumns: 'minmax(0,1fr)', gap: '10px', marginBottom: '16px' }}>
                <div className="field" style={{ marginBottom: 0 }}><label htmlFor={id + 'n'}>Nombre de la actividad</label><input id={id + 'n'} maxLength={120} value={fAct.nombre} onChange={(e) => setFAct((p) => ({ ...p, nombre: e.target.value }))} placeholder="Taller de estimulación" /></div>
                <div className="field" style={{ marginBottom: 0 }}><label htmlFor={id + 'l'}>Línea de atención</label><input id={id + 'l'} maxLength={120} value={fAct.linea} onChange={(e) => setFAct((p) => ({ ...p, linea: e.target.value }))} placeholder="Envejecimiento activo" /></div>
                <div className="field" style={{ marginBottom: 0 }}><label htmlFor={id + 'p'}>Profesional a cargo</label><ProfesionalACargo id={id + 'p'} equipo={equipo} valor={fAct} set={(x) => setFAct((p) => ({ ...p, ...x }))} /></div>
                <button className="btn btn-primary" onClick={crearAct} disabled={ocupado || !fAct.nombre.trim() || !fAct.linea.trim() || !fAct.profesional.trim()}>Crear actividad</button>
              </div>
            )}
            {actsHoy.length === 0 ? <div className="vacio">Aún no hay actividades hoy.</div> : actsHoy.map((a) => (
              <div key={a.id} className="tarjeta-turno">
                <b>{a.nombre}</b> <span style={{ fontSize: '12px', color: 'var(--texto-2)' }}>· {a.linea} · {a.profesional}</span>
                <div style={{ margin: '8px 0 4px', fontSize: '12px', color: 'var(--texto-2)' }}>Participantes ({activos.filter((r) => a.participacion[r.id]).length}/{activos.length}). Toca para marcar:</div>
                <div>
                  {activos.map((r) => (
                    <button key={r.id} type="button" disabled={!puedeEditar} aria-pressed={!!a.participacion[r.id]} className={'chip-particip' + (a.participacion[r.id] ? ' on' : '')}
                      onClick={() => ejecutar(() => onParticipacion(a, r.id))}>{a.participacion[r.id] && <Check className="ico-txt" weight="bold" aria-hidden="true" />}{r.nombres.split(' ')[0]} {r.apellidos.split(' ')[0]}</button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div id="zona-print" className="print-only apaisada">
        <div className="sdis">
          <SdisHead titulo="SECCIÓN 5. REGISTRO DE PARTICIPACIÓN EN ACTIVIDADES" sede={sede} jornada={jornada} fecha={hoy} />
          {bloques.map((acts, b) => (
            <table key={b} className="sdis-tabla">
              <thead><tr><th>Ítem</th><th>Documento</th><th>Nombres</th><th>Apellidos</th>{b === 0 && <><th>Asistió</th><th>Firma</th><th>Observaciones</th></>}
                {acts.map((a, i) => <th key={a.id}>Actividad {b * POR_TABLA + i + 1}: {a.nombre}<br />Línea: {a.linea}<br />Profesional: {a.profesional}</th>)}</tr></thead>
              <tbody>
                {activos.map((r, i) => {
                  const a = de(r.id);
                  return (
                    <tr key={r.id}>
                      <td>{i + 1}</td><td>{r.doc}</td><td>{r.nombres}</td><td>{r.apellidos}</td>
                      {b === 0 && <><td>{asistio(a?.estado) ? 'SÍ' : noAsistio(a?.estado) ? 'NO' : 'Sin marcar'}</td><td className="sdis-firma"></td><td>{observacionAsistencia(a)}</td></>}
                      {acts.map((x) => <td key={x.id}>{x.participacion[r.id] ? 'SÍ' : 'NO'}</td>)}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ))}
          <LeySdis />
        </div>
      </div>
    </div>
  );
};
