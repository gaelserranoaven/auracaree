import { CheckCircle, MagnifyingGlass, Warning, DownloadSimple } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { ORDEN_SIGNOS, TIPO_LBL } from '../lib/clinico.js';
import { esNovedad, fueraDeRango, rangosDe, resumenMes } from '../lib/sdis.js';
import { useApp, useAccion, SdisHead, LeySdis, ChipsSignos } from './ui.jsx';
import { Selector } from './Selector.jsx';
import { nombreMes } from './Dotacion.jsx';

// Rango normal de cada persona. El asterisco marca los que cambió el equipo médico para esa persona.
const RangosPersonas = ({ personas }) => {
  const { rangos } = useApp();
  if (!personas.length) return null;
  const claves = ORDEN_SIGNOS.filter((k) => rangos[k]);
  return (
    <>
      <div className="sdis-titulo">RANGOS CLÍNICOS DE CADA PERSONA (valor normal)</div>
      <table className="sdis-tabla sdis-densa">
        <thead><tr><th>Persona mayor</th>{claves.map((k) => <th key={k}>{rangos[k].lbl}<br />{rangos[k].uni}</th>)}</tr></thead>
        <tbody>{personas.map((r) => <tr key={r.id}><td>{r.nombres} {r.apellidos}</td>{rangosDe(r, rangos).map((x) => <td key={x.k}>{x.propio ? <b>{x.normal}*</b> : x.normal}</td>)}</tr>)}</tbody>
      </table>
      <div className="sdis-pie">* Rango propio de la persona, por indicación médica. Los demás son los generales. Se muestran los rangos vigentes al generar este documento.</div>
    </>
  );
};

const FilaNota = ({ n, persona }) => (
  <tr>
    <td className="mono">{n.fecha}</td><td className="mono">{n.hora}</td>
    <td>{persona && <b>{persona.nombres} {persona.apellidos}. </b>}{esNovedad(n) && <i>{TIPO_LBL[n.tipo]}. </i>}{n.descripcion}<ChipsSignos signos={n.signos} overrides={persona?.rangos} /></td>
    <td>{n.autor}{n.hash && <><br /><small style={{ color: '#595959' }}>Sello: {n.hash.slice(0, 16)}</small></>}</td>
  </tr>
);

const Mensual = ({ sede, mes, notas, residentes, personaId }) => {
  const { rangos } = useApp();
  const de = (id) => residentes.find((r) => r.id === id);
  const { filas, generales } = resumenMes(notas, residentes, rangos);
  const mostradas = personaId ? filas.filter((f) => f.residente.id === personaId) : filas;
  const claves = ORDEN_SIGNOS.filter((k) => rangos[k]);
  // Con una persona elegida va todo su mes. Con todas, el detalle trae novedades y signos fuera de rango, y dice cuántas notas quedaron por fuera.
  const suyas = personaId ? notas.filter((n) => n.personaId === personaId) : notas;
  const detalle = personaId ? suyas : suyas.filter((n) => esNovedad(n) || fueraDeRango(n, de(n.personaId), rangos));
  const omitidas = suyas.length - detalle.length;
  return (
    <div className="sdis">
      <SdisHead titulo="SECCIÓN 6. NOVEDADES DE SALUD · CONSOLIDADO MENSUAL" sede={sede} periodo={nombreMes(mes)} extra={personaId ? <span><b>PERSONA:</b> {de(personaId)?.nombres} {de(personaId)?.apellidos}</span> : null} />
      <table className="sdis-tabla sdis-densa">
        <thead><tr><th>Persona mayor</th><th>Documento</th><th>Días con registro</th><th>Notas</th><th>Novedades</th>{claves.map((k) => <th key={k}>{rangos[k].lbl}<br />mín – máx (último)</th>)}</tr></thead>
        <tbody>
          {mostradas.map((f) => (
            <tr key={f.residente.id}>
              <td>{f.residente.nombres} {f.residente.apellidos}{f.residente.estado === 'egresado' && ' (egresado)'}</td><td>{f.residente.doc}</td><td>{f.dias}</td><td>{f.notas}</td><td>{f.novedades}</td>
              {claves.map((k) => { const s = f.signos[k]; return (
                <td key={k}>{s ? <>{s.min} – {s.max} ({s.ultimo}){s.critico > 0 && <div className="sdis-c">▲ {s.critico} crítico{s.critico > 1 ? 's' : ''}</div>}{s.vigilancia > 0 && <div className="sdis-v">● {s.vigilancia} en vigilancia</div>}</> : '—'}</td>
              ); })}
            </tr>
          ))}
          {mostradas.length === 0 && <tr><td colSpan={5 + claves.length}>Sin personas para mostrar.</td></tr>}
        </tbody>
      </table>
      <RangosPersonas personas={mostradas.map((f) => f.residente)} />
      <div className="sdis-titulo">{personaId ? 'TODAS LAS NOTAS DEL MES' : 'NOVEDADES Y SIGNOS FUERA DE RANGO DEL MES'}</div>
      <table className="sdis-tabla">
        <thead><tr><th>Fecha</th><th>Hora</th><th>Descripción novedades de salud</th><th>Nombre, identificación y firma</th></tr></thead>
        <tbody>
          {detalle.map((n) => <FilaNota key={n.id} n={n} persona={personaId ? null : de(n.personaId)} />)}
          {detalle.length === 0 && <tr><td colSpan="4">Sin novedades en este mes.</td></tr>}
        </tbody>
      </table>
      <div className="sdis-pie">Total del mes: {suyas.length} notas{!personaId && generales > 0 ? `, ${generales} de ellas generales de la jornada` : ''}. {omitidas > 0 && `No se listan ${omitidas} notas de evolución con signos en rango; están completas en el registro diario y en el de cada persona. `}Vigilancia y crítico se calculan con los rangos vigentes al generar este documento.</div>
      <LeySdis />
    </div>
  );
};

export const RegistroSdis = ({ sede, residentes, onCargarDia, onCargarMes, onVerificar, onImprimir, modoInicial = 'dia' }) => {
  const { hoy, jornada, avisar } = useApp();
  const [modo, setModo] = useState(modoInicial);
  const [fecha, setFecha] = useState(hoy);
  const [mes, setMes] = useState(hoy.slice(0, 7));
  const [personaId, setPersonaId] = useState('');
  const [filas, setFilas] = useState(null); // null = cargando
  const [error, setError] = useState('');
  const [cadena, setCadena] = useState(null);
  const [ocupado, ejecutar] = useAccion();
  const clave = modo === 'dia' ? fecha : mes;

  useEffect(() => {
    let vivo = true;
    setFilas(null); setCadena(null); setError('');
    (modo === 'dia' ? onCargarDia : onCargarMes)(sede.id, clave).then((n) => { if (vivo) setFilas(n); }, (e) => { if (vivo) { setError(e.message); avisar(e.message, 'error'); } });
    return () => { vivo = false; };
  }, [sede.id, modo, clave]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setPersonaId(''), [sede.id]);

  const de = (id) => residentes.find((x) => x.id === id);
  const verificar = () => ejecutar(async () => setCadena(await onVerificar(sede.id)));
  const imprimir = () => { onImprimir(modo === 'dia' ? 'imprimir_sdis' : 'imprimir_sdis_mes', sede.id, clave); window.print(); };
  const conSignos = residentes.filter((r) => (filas || []).some((n) => n.personaId === r.id && Object.keys(n.signos || {}).length));

  return (
    <div>
      <div className="tabs no-print">
        <button className={modo === 'dia' ? 'on' : ''} onClick={() => setModo('dia')}>Registro diario</button>
        <button className={modo === 'mes' ? 'on' : ''} onClick={() => setModo('mes')}>Registro mensual</button>
      </div>
      <div className="topbar no-print" style={{ marginBottom: '16px' }}>
        <div className="titulo"><p>Sección 6 SDIS · Novedades de salud (FOR-PSS-729)</p></div>
        <div className="spacer"></div>
        <div className="field" style={{ marginBottom: 0 }}>
          {modo === 'dia' ? <input type="date" aria-label="Fecha del registro" max={hoy} value={fecha} onChange={(e) => e.target.value && setFecha(e.target.value)} />
            : <input type="month" aria-label="Mes del registro" max={hoy.slice(0, 7)} value={mes} onChange={(e) => { if (/^\d{4}-\d{2}$/.test(e.target.value) && e.target.value <= hoy.slice(0, 7)) setMes(e.target.value); }} />}
        </div>
        {modo === 'mes' && <div className="sdis-persona"><Selector etiqueta="Persona" titulo="Persona" value={personaId} onChange={setPersonaId} opciones={[{ value: '', label: 'Todas las personas' }, ...residentes.map((r) => ({ value: r.id, label: `${r.nombres} ${r.apellidos}`, detalle: r.doc }))]} /></div>}
        <button className="btn btn-ghost" disabled={ocupado} onClick={verificar}><MagnifyingGlass className="ico-txt" aria-hidden="true" />Verificar integridad</button>
        <button className="btn btn-tinta" disabled={!filas} onClick={imprimir}><DownloadSimple className="ico-txt" aria-hidden="true" />Exportar PDF</button>
      </div>

      {cadena && (
        <div className={'resultado-cadena no-print ' + (cadena.total === cadena.validas ? 'ok' : 'mal')}>
          {cadena.total === cadena.validas
            ? <><CheckCircle className="ico-txt" weight="fill" aria-hidden="true" /> Cadena íntegra: {cadena.validas} de {cadena.total} notas de {sede.nombre} verificadas (sellos SHA-256 encadenados recalculados por el servidor).</>
            : <><Warning className="ico-txt" weight="fill" aria-hidden="true" /> Se detectaron alteraciones: {cadena.validas} de {cadena.total} notas válidas. Primera nota afectada: <span className="mono">{cadena.primera_rota}</span>. Reportar al administrador.</>}
        </div>
      )}

      {!filas ? <div className="panel"><div className="vacio" role="status">{error || 'Cargando…'}</div></div> : (
        <div id="zona-print" className={'tabla-scroll' + (modo === 'mes' ? ' apaisada' : '')} style={{ marginTop: '14px' }}>
          {modo === 'mes' ? <Mensual sede={sede} mes={mes} notas={filas} residentes={residentes} personaId={personaId} /> : (
            <div className="sdis">
              <SdisHead titulo="SECCIÓN 6. REGISTRO DIARIO NOVEDADES SALUD" sede={sede} jornada={fecha === hoy ? jornada : null} fecha={fecha} />
              <table className="sdis-tabla">
                <thead><tr><th>Fecha</th><th>Hora</th><th>Descripción novedades de salud</th><th>Nombre, identificación y firma</th></tr></thead>
                <tbody>
                  {filas.length === 0 && <tr><td colSpan="4">Sin novedades registradas para esta fecha.</td></tr>}
                  {filas.map((n) => <FilaNota key={n.id} n={n} persona={de(n.personaId)} />)}
                </tbody>
              </table>
              <RangosPersonas personas={conSignos} />
              <LeySdis />
            </div>
          )}
        </div>
      )}
    </div>
  );
};
