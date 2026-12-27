import { useEffect, useId, useState } from 'react';
import { DownloadSimple } from '@phosphor-icons/react';
import { errorDotacion } from '../lib/clinico.js';
import { fmtFecha } from '../lib/util.js';
import { useApp, useAccion, IconoAviso, SdisHead, LeySdis } from './ui.jsx';
import { Selector } from './Selector.jsx';

export const nombreMes = (mes) => { const t = new Date(mes + '-15T12:00:00').toLocaleDateString('es-CO', { month: 'long', year: 'numeric' }); return t[0].toUpperCase() + t.slice(1); };
const dm = (iso) => (iso ? iso.split('-').reverse().join('/') : '');

/* Sección 1: una fila por persona y, por cada elemento, fecha y cantidad (como el formato oficial). La firma se deja en
   blanco: la SDIS la pide a mano. */
const ImpresoSeccion1 = ({ sede, mes, entregas, residentes, elementos }) => {
  const usados = new Set(entregas.map((e) => e.elemento));
  const cols = elementos.filter((e) => e.enDotacion !== false || usados.has(e.key));
  const conEntrega = new Set(entregas.map((e) => e.personaId));
  const personas = residentes.filter((r) => conEntrega.has(r.id)).sort((a, b) => a.apellidos.localeCompare(b.apellidos, 'es'));
  const sinPersona = entregas.filter((e) => !residentes.some((r) => r.id === e.personaId));
  const fila = (clave, i, doc, nombres, apellidos, suyas) => (
    <tr key={clave}>
      <td>{i}</td><td>{doc}</td><td>{nombres}</td><td>{apellidos}</td><td className="sdis-firma"></td>
      {cols.map((c) => { const l = suyas.filter((e) => e.elemento === c.key); return [<td key={c.key + 'f'}>{l.map((e) => <div key={e.id}>{dm(e.fecha)}</div>)}</td>, <td key={c.key + 'c'}>{l.map((e) => <div key={e.id}>{e.cantidad}</div>)}</td>]; })}
      <td>{[...new Set(suyas.map((e) => e.quien))].join(', ')}</td><td>{suyas.map((e) => e.obs).filter(Boolean).join(' · ')}</td>
    </tr>
  );
  return (
    <div className="sdis">
      <SdisHead titulo="SECCIÓN 1. REGISTRO ENTREGA DE ELEMENTOS ASEO Y PRENDAS A BENEFICIARIOS DEL SERVICIO" sede={sede} periodo={nombreMes(mes)} />
      <table className="sdis-tabla sdis-densa">
        <thead>
          <tr><th rowSpan="2">Ítem</th><th rowSpan="2">Documento</th><th rowSpan="2">Nombres</th><th rowSpan="2">Apellidos</th><th rowSpan="2">Firma</th>{cols.map((c) => <th key={c.key} colSpan="2">{c.nombre}</th>)}<th rowSpan="2">Quien entrega</th><th rowSpan="2">Observaciones</th></tr>
          <tr>{cols.map((c) => [<th key={c.key + 'f'}>Fecha</th>, <th key={c.key + 'c'}>Cant.</th>])}</tr>
        </thead>
        <tbody>
          {personas.map((r, i) => fila(r.id, i + 1, r.doc, r.nombres, r.apellidos, entregas.filter((e) => e.personaId === r.id)))}
          {sinPersona.length > 0 && fila('sin', personas.length + 1, '', 'Sin persona asociada', '', sinPersona)}
          {entregas.length === 0 && <tr><td colSpan={7 + cols.length * 2}>Sin entregas en este mes.</td></tr>}
        </tbody>
      </table>
      <LeySdis />
    </div>
  );
};

const ImpresoSeccion4 = ({ sede, hoy, pertenencias, residentes }) => (
  <div className="sdis">
    <SdisHead titulo="SECCIÓN 4. REGISTRO ENTREGA PERTENENCIAS INGRESO BENEFICIARIOS AL SERVICIO" sede={sede} fecha={hoy} />
    <table className="sdis-tabla sdis-densa">
      <thead>
        <tr><th rowSpan="2">N.º</th><th rowSpan="2">Nombres y apellidos</th><th rowSpan="2">Documento</th><th colSpan="4">Elementos / cantidad</th><th rowSpan="2">Observación</th><th rowSpan="2">Fecha de recibo</th><th rowSpan="2">Entregué a satisfacción</th><th rowSpan="2">Fecha de devolución</th><th rowSpan="2">Recibí a satisfacción</th></tr>
        <tr><th>Ayudas técnicas</th><th>Prendas de vestir</th><th>Lencería</th><th>Otros elementos</th></tr>
      </thead>
      <tbody>
        {pertenencias.map((p, i) => {
          const r = residentes.find((x) => x.id === p.personaId);
          return <tr key={p.id}><td>{i + 1}</td><td>{r ? `${r.nombres} ${r.apellidos}` : 'Sin persona asociada'}</td><td>{r?.doc}</td><td>{p.ayudas}</td><td>{p.prendas}</td><td>{p.lenceria}</td><td>{p.otros}</td><td>{p.obs}</td><td>{dm(p.fechaRecibo)}</td><td className="sdis-firma"></td><td>{dm(p.fechaDev)}</td><td className="sdis-firma"></td></tr>;
        })}
        {pertenencias.length === 0 && <tr><td colSpan="12">Sin pertenencias registradas.</td></tr>}
      </tbody>
    </table>
    <LeySdis />
  </div>
);

const PERT_VACIA = { personaId: '', ayudas: '', prendas: '', lenceria: '', otros: '', obs: '' };

export const Dotacion = ({ sede, residentes, entregas, pertenencias, elementos, puedeEditar, onEntrega, onPertenencia, onDevolucion, onCargarMes, onImprimir }) => {
  const { hoy, avisar, confirmar } = useApp();
  const id = useId();
  const [tab, setTab] = useState('aseo');
  const deDotacion = elementos.filter((e) => e.enDotacion !== false);
  const [fE, setFE] = useState({ personaId: '', elemento: deDotacion[0]?.key || '', cantidad: 1, obs: '' });
  const [fP, setFP] = useState(PERT_VACIA);
  const [ocupado, ejecutar] = useAccion();
  const mesActual = hoy.slice(0, 7);
  const [mes, setMes] = useState(mesActual);
  const [otroMes, setOtroMes] = useState(null); // entregas de un mes anterior; null mientras cargan

  useEffect(() => {
    if (mes === mesActual) return undefined;
    let vivo = true; setOtroMes(null);
    onCargarMes(sede.id, mes).then((l) => { if (vivo) setOtroMes(l); }, (e) => { if (vivo) { avisar(e.message, 'error'); setMes(mesActual); } });
    return () => { vivo = false; };
  }, [mes, mesActual, sede.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const activos = residentes.filter((r) => r.estado === 'activo');
  const cargandoMes = mes !== mesActual && otroMes === null;
  const entregasMes = mes === mesActual ? entregas.filter((e) => e.sedeId === sede.id && e.fecha.slice(0, 7) === mes) : otroMes || [];
  const nombreDe = (pid) => { const r = residentes.find((x) => x.id === pid); return r ? r.nombres + ' ' + r.apellidos : 'Sin persona'; };
  const elLbl = Object.fromEntries(elementos.map((e) => [e.key, e.nombre]));
  const elegido = elementos.find((e) => e.key === fE.elemento);
  const errRegla = fE.personaId ? errorDotacion({ elemento: elegido, cantidad: fE.cantidad, personaId: fE.personaId, sedeId: sede.id, entregas, hoy }) : null;
  const pertsSede = pertenencias.filter((p) => p.sedeId === sede.id);

  const registrarEntrega = () => ejecutar(async () => {
    await onEntrega(fE);
    setFE((p) => ({ ...p, personaId: '', cantidad: 1, obs: '' }));
    avisar('Entrega registrada');
  });
  const registrarPert = () => ejecutar(async () => { await onPertenencia(fP); setFP(PERT_VACIA); avisar('Pertenencias registradas en custodia'); });
  const personas = activos.map((r) => ({ value: r.id, label: `${r.nombres} ${r.apellidos}`, detalle: r.doc }));
  const imprimir = () => { onImprimir?.(tab === 'aseo' ? 'imprimir_dotacion' : 'imprimir_pertenencias', sede.id, tab === 'aseo' ? mes : hoy); window.print(); };

  return (
    <div>
      <div className="tabs no-print">
        <button className={tab === 'aseo' ? 'on' : ''} onClick={() => setTab('aseo')}>Aseo y prendas · Sección 1</button>
        <button className={tab === 'pert' ? 'on' : ''} onClick={() => setTab('pert')}>Pertenencias ingreso · Sección 4</button>
      </div>
      <div className="topbar no-print" style={{ marginBottom: '16px' }}>
        <div className="titulo"><p>{tab === 'aseo' ? 'Entregas de dotación por mes, en el formato de la Sección 1' : 'Todas las pertenencias de la sede, en el formato de la Sección 4'}</p></div>
        <div className="spacer"></div>
        {tab === 'aseo' && <div className="field" style={{ marginBottom: 0 }}><input type="month" aria-label="Mes de las entregas" max={mesActual} value={mes} onChange={(e) => { if (/^\d{4}-\d{2}$/.test(e.target.value) && e.target.value <= mesActual) setMes(e.target.value); }} /></div>}
        <button className="btn btn-tinta" disabled={cargandoMes} onClick={imprimir}><DownloadSimple className="ico-txt" aria-hidden="true" />Exportar Sección {tab === 'aseo' ? '1' : '4'} (PDF)</button>
      </div>

      {tab === 'aseo' && (
        <div className="dos-col no-print">
          {puedeEditar && (
            <div className="panel">
              <div className="panel-head"><h3>Registrar entrega de dotación</h3></div>
              <div className="panel-body">
                <div className="form-grid" style={{ gridTemplateColumns: 'minmax(0,1fr)', gap: '10px' }}>
                  <div className="field" style={{ marginBottom: 0 }}><label htmlFor={id + 'p'}>Persona mayor</label>
                    <Selector id={id + 'p'} etiqueta="Persona mayor" value={fE.personaId} onChange={(x) => setFE((p) => ({ ...p, personaId: x }))} opciones={personas} /></div>
                  <div className="field" style={{ marginBottom: 0 }}><label htmlFor={id + 'e'}>Elemento</label>
                    <Selector id={id + 'e'} etiqueta="Elemento" value={fE.elemento} onChange={(x) => setFE((p) => ({ ...p, elemento: x }))} opciones={deDotacion.map((el) => ({ value: el.key, label: el.nombre, detalle: el.regla }))} /></div>
                  <div className="field" style={{ marginBottom: 0 }}><label htmlFor={id + 'c'}>Cantidad</label>
                    <input id={id + 'c'} type="number" min="1" max="100" value={fE.cantidad} onChange={(e) => setFE((p) => ({ ...p, cantidad: e.target.value }))} /></div>
                  {errRegla && <div className="nota-aviso rojo" style={{ marginTop: 0 }}><IconoAviso t="error" /><span>{errRegla}</span></div>}
                  <button className="btn btn-primary" disabled={ocupado || !fE.personaId || !!errRegla} onClick={registrarEntrega}>Registrar entrega</button>
                </div>
              </div>
            </div>
          )}
          <div className="panel">
            <div className="panel-head"><h3>Entregas de {nombreMes(mes).toLowerCase()}</h3></div>
            <div className="panel-body tabla-scroll">
              {cargandoMes ? <div className="vacio">Cargando…</div> : entregasMes.length === 0 ? <div className="vacio">Sin entregas en este mes.</div> :
                <table className="op">
                  <thead><tr><th>Fecha</th><th>Persona</th><th>Elemento</th><th>Cant.</th><th>Entregó</th></tr></thead>
                  <tbody>{[...entregasMes].sort((a, b) => b.fecha.localeCompare(a.fecha)).map((e) => <tr key={e.id}><td>{dm(e.fecha)}</td><td>{nombreDe(e.personaId)}</td><td>{elLbl[e.elemento] || e.elemento}</td><td>{e.cantidad}</td><td>{e.quien}</td></tr>)}</tbody>
                </table>}
            </div>
          </div>
        </div>
      )}

      {tab === 'pert' && (
        <div className="dos-col no-print">
          {puedeEditar && (
            <div className="panel">
              <div className="panel-head"><h3>Registrar pertenencias al ingreso</h3></div>
              <div className="panel-body">
                <div className="form-grid" style={{ gridTemplateColumns: 'minmax(0,1fr)', gap: '10px' }}>
                  <div className="field" style={{ marginBottom: 0 }}><label htmlFor={id + 'pp'}>Persona mayor</label>
                    <Selector id={id + 'pp'} etiqueta="Persona mayor" value={fP.personaId} onChange={(x) => setFP((p) => ({ ...p, personaId: x }))} opciones={personas} /></div>
                  {[['ayudas', 'Ayudas técnicas', 'Bastón, caminador…'], ['prendas', 'Prendas de vestir', 'Prendas de vestir'], ['lenceria', 'Lencería', 'Sábanas, cobijas, toallas…'], ['otros', 'Otros elementos', 'Objetos de valor o uso personal'], ['obs', 'Observaciones', 'Estado, marcas, cantidades…']].map(([k, lbl, ph]) => (
                    <div key={k} className="field" style={{ marginBottom: 0 }}><label htmlFor={id + k}>{lbl}</label>
                      <input id={id + k} maxLength={300} value={fP[k]} onChange={(e) => setFP((p) => ({ ...p, [k]: e.target.value }))} placeholder={ph} /></div>
                  ))}
                  <button className="btn btn-primary" disabled={ocupado || !fP.personaId || !(fP.ayudas || fP.prendas || fP.lenceria || fP.otros)} onClick={registrarPert}>Registrar en custodia</button>
                </div>
              </div>
            </div>
          )}
          <div className="panel">
            <div className="panel-head"><h3>Custodia y devoluciones</h3></div>
            <div className="panel-body">
              {pertsSede.length === 0 ? <div className="vacio">Sin pertenencias registradas.</div> :
                pertsSede.map((p) => (
                  <div key={p.id} style={{ padding: '10px 0', borderBottom: '1px dashed var(--linea)' }}>
                    <b>{nombreDe(p.personaId)}</b> <span className={'estado-pill ' + (p.estado === 'devuelta' ? 'inactivo' : 'ok')}>{p.estado === 'devuelta' ? 'Devuelta' : 'En custodia'}</span>
                    <div style={{ fontSize: '12px', color: 'var(--texto-2)', marginTop: '4px' }}>
                      Recibido {fmtFecha(p.fechaRecibo)}{p.fechaDev ? ' · Devuelto ' + fmtFecha(p.fechaDev) : ''}<br />
                      Prendas: {p.prendas || '-'} · Ayudas: {p.ayudas || '-'} · Lencería: {p.lenceria || '-'} · Otros: {p.otros || '-'}{p.obs ? ' · Obs: ' + p.obs : ''}
                    </div>
                    {puedeEditar && p.estado !== 'devuelta' && (
                      <button className="mini-btn" style={{ marginTop: '6px' }} disabled={ocupado}
                        onClick={() => ejecutar(async () => { if (await confirmar({ titulo: 'Registrar la devolución', sub: 'Esta acción no se puede deshacer.', si: 'Registrar devolución' })) await onDevolucion(p.id); })}>Registrar devolución</button>
                    )}
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      <div id="zona-print" className="print-only apaisada">
        {tab === 'aseo' ? <ImpresoSeccion1 sede={sede} mes={mes} entregas={entregasMes} residentes={residentes} elementos={elementos} />
          : <ImpresoSeccion4 sede={sede} hoy={hoy} pertenencias={pertsSede} residentes={residentes} />}
      </div>
    </div>
  );
};
