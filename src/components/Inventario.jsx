import { useEffect, useId, useState } from 'react';
import { DownloadSimple } from '@phosphor-icons/react';
import { fmtFecha, fmtFechaHora } from '../lib/util.js';
import { useApp, useAccion, IconoAviso } from './ui.jsx';
import { Selector } from './Selector.jsx';

const TIPOS = [
  { value: 'entrada', label: 'Entrada', detalle: 'Compra, donación o traslado que llega' },
  { value: 'salida', label: 'Salida', detalle: 'Consumo o traslado que no es una entrega a una persona' },
  { value: 'baja', label: 'Baja', detalle: 'Daño, vencimiento o pérdida' },
  { value: 'conteo', label: 'Conteo físico', detalle: 'Lo que hay de verdad en el estante, contado hoy' },
];
const TIPO_LBL = { ...Object.fromEntries(TIPOS.map((t) => [t.value, t.label])), entrega: 'Entrega de dotación' };
const nivel = (x) => (!x ? ['Sin control', 'inactivo'] : x.existencias === 0 ? ['Agotado', 'c'] : x.existencias <= x.minimo ? ['Por agotarse', 'v'] : ['Suficiente', 'ok']);

const Minimo = ({ x, nombre, onGuardar }) => {
  const [v, setV] = useState(x.minimo);
  const [ocupado, ejecutar] = useAccion();
  useEffect(() => setV(x.minimo), [x.minimo]);
  const valido = /^\d{1,5}$/.test(String(v));
  return (
    <span className="inv-minimo">
      <input type="number" min="0" max="100000" inputMode="numeric" aria-label={`Existencia mínima de ${nombre}`} value={v} onChange={(e) => setV(e.target.value)} />
      {String(v) !== String(x.minimo) && <button className="mini-btn" disabled={ocupado || !valido} onClick={() => ejecutar(() => onGuardar(x.id, v))}>Guardar</button>}
    </span>
  );
};

export const Inventario = ({ sede, elementos, puedeCrearElemento, onCargar, onMover, onMinimo, onCrearElemento, onSuscribir, onImprimir, inicial }) => {
  const { hoy, avisar } = useApp();
  const id = useId();
  const [d, setD] = useState(inicial); // undefined = cargando · null = falta la migración 08
  const [error, setError] = useState('');
  const [f, setF] = useState({ elemento: '', tipo: 'entrada', cantidad: '', motivo: '' });
  const [nuevo, setNuevo] = useState(null);
  const [ocupado, ejecutar] = useAccion();
  const cargar = () => onCargar(sede.id).then((x) => { setD(x); setError(''); }, (e) => setError(e.message));

  useEffect(() => {
    setD(undefined); setF((p) => ({ ...p, elemento: '', cantidad: '', motivo: '' }));
    let vivo = true; let t;
    onCargar(sede.id).then((x) => { if (vivo) setD(x); }, (e) => { if (vivo) setError(e.message); });
    // Una entrega registrada en otro equipo también descuenta: la tabla se pone al día sola
    const cortar = onSuscribir(['inventario'], () => { clearTimeout(t); t = setTimeout(() => { if (vivo) cargar(); }, 400); });
    return () => { vivo = false; clearTimeout(t); cortar(); };
  }, [sede.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <div className="panel"><div className="vacio" role="alert">{error}</div></div>;
  if (d === undefined) return <div className="panel"><div className="vacio" role="status">Cargando inventario…</div></div>;
  if (d === null) return <div className="panel"><div className="vacio">El inventario estará disponible cuando se aplique la actualización de la base de datos (migración 08).</div></div>;

  const de = (key) => d.existencias.find((x) => x.elemento === key);
  const nombre = (key) => (elementos.find((e) => e.key === key) || {}).nombre || 'Elemento';
  const filas = [...elementos].map((e) => ({ e, x: de(e.key) })).sort((a, b) => !a.x - !b.x || a.e.nombre.localeCompare(b.e.nombre, 'es'));
  const agotados = d.existencias.filter((x) => x.existencias === 0).length;
  const porAgotarse = d.existencias.filter((x) => x.existencias > 0 && x.existencias <= x.minimo).length;

  const actual = f.elemento ? de(f.elemento) : null;
  const n = Number(f.cantidad); const cantidadOk = f.cantidad !== '' && Number.isInteger(n) && n <= 100000 && (f.tipo === 'conteo' ? n >= 0 : n > 0);
  const saldo = !cantidadOk || !f.elemento ? null : f.tipo === 'conteo' ? n : (actual?.existencias || 0) + (f.tipo === 'entrada' ? n : -n);
  const pideMotivo = f.tipo === 'salida' || f.tipo === 'baja' || (f.tipo === 'conteo' && actual && cantidadOk && n !== actual.existencias);
  const guardar = () => ejecutar(async () => { await onMover(sede.id, f); setF((p) => ({ ...p, cantidad: '', motivo: '' })); await cargar(); avisar('Movimiento registrado'); });
  const crear = () => ejecutar(async () => { const e = await onCrearElemento(nuevo); setNuevo(null); setF((p) => ({ ...p, elemento: e.key, tipo: 'entrada' })); avisar(`"${e.nombre}" agregado. Registra cuántos hay para empezar a controlarlo.`); });

  return (
    <div>
      <div className="topbar no-print" style={{ marginBottom: '16px' }}>
        <div className="titulo"><p>Lo que hay en la sede. Cada entrega de dotación descuenta sola.</p></div>
        <div className="spacer"></div>
        <button className="btn btn-tinta" onClick={() => { onImprimir?.(sede.id, hoy); window.print(); }}><DownloadSimple className="ico-txt" aria-hidden="true" />Exportar inventario (PDF)</button>
      </div>
      <div className="grid-kpi no-print">
        <div className="kpi"><div className="lbl">Elementos controlados</div><div className="val">{d.existencias.length}<span style={{ fontSize: '16px', color: 'var(--texto-2)' }}>/{elementos.length}</span></div></div>
        <div className="kpi"><div className="lbl">Por agotarse</div><div className="val">{porAgotarse}</div></div>
        <div className="kpi"><div className="lbl">Agotados</div><div className={'val' + (agotados ? ' alerta-c' : '')}>{agotados}</div></div>
      </div>

      <div className="dos-col no-print">
        <div className="panel">
          <div className="panel-head"><h3>Registrar movimiento</h3></div>
          <div className="panel-body">
            <div className="form-grid" style={{ gridTemplateColumns: 'minmax(0,1fr)', gap: '10px' }}>
              <div className="field" style={{ marginBottom: 0 }}><label htmlFor={id + 'e'}>Elemento</label>
                <Selector id={id + 'e'} etiqueta="Elemento" value={f.elemento} onChange={(x) => setF((p) => ({ ...p, elemento: x }))}
                  opciones={filas.map(({ e, x }) => ({ value: e.key, label: e.nombre, detalle: x ? `Hay ${x.existencias}` : 'Sin control todavía' }))} /></div>
              <div className="field" style={{ marginBottom: 0 }}><label htmlFor={id + 't'}>Movimiento</label>
                <Selector id={id + 't'} etiqueta="Movimiento" value={f.tipo} onChange={(x) => setF((p) => ({ ...p, tipo: x }))} opciones={TIPOS} /></div>
              <div className="field" style={{ marginBottom: 0 }}><label htmlFor={id + 'c'}>{f.tipo === 'conteo' ? 'Cuántos hay en el estante' : 'Cantidad'}</label>
                <input id={id + 'c'} type="number" min="0" max="100000" inputMode="numeric" value={f.cantidad} onChange={(e) => setF((p) => ({ ...p, cantidad: e.target.value }))} /></div>
              <div className="field" style={{ marginBottom: 0 }}><label htmlFor={id + 'm'}>Motivo o soporte{pideMotivo ? '' : ' (opcional)'}</label>
                <input id={id + 'm'} maxLength={300} value={f.motivo} onChange={(e) => setF((p) => ({ ...p, motivo: e.target.value }))} placeholder={f.tipo === 'entrada' ? 'Factura, donación, proveedor…' : 'Qué pasó'} /></div>
              {saldo !== null && <div className={'nota-aviso' + (saldo < 0 ? ' rojo' : '')} role="status" style={{ marginTop: 0 }}><IconoAviso t={saldo < 0 ? 'error' : 'info'} /><span>{saldo < 0 ? `No alcanza: hay ${actual?.existencias || 0}.` : `Hay ${actual?.existencias ?? 0}. Quedarán ${saldo}.`}</span></div>}
              <button className="btn btn-primary" disabled={ocupado || saldo === null || saldo < 0 || (pideMotivo && f.motivo.trim().length < 3)} onClick={guardar}>Registrar movimiento</button>
            </div>
            {puedeCrearElemento && (nuevo ? (
              <div className="tarjeta-turno" style={{ marginTop: '14px' }}>
                <div className="field"><label htmlFor={id + 'nn'}>Nombre del elemento</label><input id={id + 'nn'} autoFocus maxLength={120} value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} placeholder="Guantes de nitrilo talla M" /></div>
                <label className="inv-check"><input type="checkbox" checked={nuevo.enDotacion} onChange={(e) => setNuevo({ ...nuevo, enDotacion: e.target.checked })} />Se entrega a las personas mayores (aparece en Dotación)</label>
                <div className="u-acciones"><button className="btn btn-ghost" onClick={() => setNuevo(null)}>Cancelar</button><button className="btn btn-primary" disabled={ocupado || nuevo.nombre.trim().length < 3} onClick={crear}>Agregar</button></div>
              </div>
            ) : <button className="btn-enlace" style={{ marginTop: '14px' }} onClick={() => setNuevo({ nombre: '', enDotacion: false })}>Agregar un elemento que no está en la lista</button>)}
          </div>
        </div>

        <div className="panel">
          <div className="panel-head"><h3>Existencias</h3></div>
          <div className="panel-body tabla-scroll">
            <table className="op">
              <thead><tr><th>Elemento</th><th>Hay</th><th>Mínimo</th><th>Estado</th></tr></thead>
              <tbody>{filas.map(({ e, x }) => { const [t, c] = nivel(x); return <tr key={e.key}><td><b>{e.nombre}</b></td><td className="mono">{x ? x.existencias : '—'}</td><td>{x ? <Minimo x={x} nombre={e.nombre} onGuardar={async (i, v) => { await onMinimo(i, v); await cargar(); avisar('Mínimo guardado'); }} /> : '—'}</td><td><span className={'estado-pill ' + c}>{t}</span></td></tr>; })}</tbody>
            </table>
            {filas.some((r) => !r.x) && <p className="form-ayuda" style={{ marginTop: '10px' }}>«Sin control»: se puede entregar sin límite de existencias. Registra una entrada o un conteo para empezar a controlarlo.</p>}
          </div>
        </div>
      </div>

      <div className="panel no-print" style={{ marginTop: '18px' }}>
        <div className="panel-head"><h3>Últimos movimientos</h3><span className="panel-sub">No se editan ni se borran. Un error se corrige con un conteo físico.</span></div>
        <div className="panel-body tabla-scroll">
          {d.movimientos.length === 0 ? <div className="vacio">Todavía no hay movimientos.</div> : (
            <table className="op">
              <thead><tr><th>Cuándo</th><th>Movimiento</th><th>Elemento</th><th>Cant.</th><th>Quedaron</th><th>Quién</th><th>Motivo</th></tr></thead>
              <tbody>{d.movimientos.map((m) => <tr key={m.id}><td style={{ whiteSpace: 'nowrap' }}>{fmtFechaHora(m.createdAt)}</td><td>{TIPO_LBL[m.tipo]}</td><td>{nombre(m.elemento)}</td><td className="mono">{m.tipo === 'entrada' ? '+' : m.tipo === 'conteo' ? '' : '−'}{m.cantidad}</td><td className="mono">{m.saldo}</td><td>{m.quien}</td><td>{m.motivo}</td></tr>)}</tbody>
            </table>
          )}
        </div>
      </div>

      <div id="zona-print" className="print-only">
        <div className="sdis">
          <div className="sdis-titulo">INVENTARIO DE ELEMENTOS · {sede.nombre} · {fmtFecha(hoy)}</div>
          <table className="sdis-tabla">
            <thead><tr><th>Elemento</th><th>Existencias</th><th>Mínimo</th><th>Estado</th></tr></thead>
            <tbody>{filas.filter((r) => r.x).map(({ e, x }) => <tr key={e.key}><td>{e.nombre}</td><td>{x.existencias}</td><td>{x.minimo}</td><td>{nivel(x)[0]}</td></tr>)}{!d.existencias.length && <tr><td colSpan="4">Ningún elemento tiene control de existencias.</td></tr>}</tbody>
          </table>
          <div className="sdis-titulo">ÚLTIMOS MOVIMIENTOS (hasta 100)</div>
          <table className="sdis-tabla">
            <thead><tr><th>Cuándo</th><th>Movimiento</th><th>Elemento</th><th>Cantidad</th><th>Quedaron</th><th>Quién</th><th>Motivo</th></tr></thead>
            <tbody>{d.movimientos.map((m) => <tr key={m.id}><td>{fmtFechaHora(m.createdAt)}</td><td>{TIPO_LBL[m.tipo]}</td><td>{nombre(m.elemento)}</td><td>{m.cantidad}</td><td>{m.saldo}</td><td>{m.quien}</td><td>{m.motivo}</td></tr>)}</tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
