import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Eye, PencilSimple, Plus } from '@phosphor-icons/react';
import { IconoAviso } from './ui.jsx';
import { Selector } from './Selector.jsx';
import { TZ, fmtFecha, hoyBogota } from '../lib/util.js';
import { describirEvento } from '../lib/auditoria.js';

const ICONO = { lectura: Eye, alta: Plus, cambio: PencilSimple };
const TIPOS = [['todo', 'Todo'], ['cambio', 'Cambios'], ['alta', 'Registros nuevos'], ['lectura', 'Consultas y exportaciones']];
const hora = (ts) => new Date(ts).toLocaleTimeString('es-CO', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true });

export const Auditoria = ({ nombresPorId, sedes, residentes = [], elementos = [], onCargar }) => {
  const [filas, setFilas] = useState(null);
  const [error, setError] = useState('');
  const [tipo, setTipo] = useState('todo');
  const [quien, setQuien] = useState('');
  useEffect(() => { onCargar().then(setFilas, (e) => setError(e.message)); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const eventos = useMemo(() => (filas || []).map((a) => ({ a, ...describirEvento(a, { nombres: nombresPorId, sedes, residentes, elementos }) })), [filas, nombresPorId, sedes, residentes, elementos]);
  const personas = [...new Set(eventos.map((e) => e.quien))].sort((x, y) => x.localeCompare(y, 'es'));
  const visibles = eventos.filter((e) => (tipo === 'todo' || e.tono === tipo) && (!quien || e.quien === quien));
  const hoy = hoyBogota(); const ayer = hoyBogota(new Date(Date.now() - 864e5));
  const dias = []; visibles.forEach((e) => { const f = hoyBogota(new Date(e.a.createdAt)); if (dias.at(-1)?.f !== f) dias.push({ f, lista: [] }); dias.at(-1).lista.push(e); });
  const sedeDe = (id) => (sedes.find((s) => s.id === id) || {}).nombre;

  return (
    <div className="panel">
      <div className="panel-head"><h3>Quién hizo qué</h3><span className="panel-sub">Los últimos 200 movimientos</span></div>
      <div className="panel-body">
        <div className="nota-aviso" style={{ marginTop: 0, marginBottom: '14px' }}><IconoAviso t="registro" /><span>Aquí queda quién cambió, registró, consultó o exportó información. Nadie puede editar ni borrar esta lista desde AuraCare. Los datos de salud no se muestran: solo se dice cuál cambió.</span></div>
        {error && <div className="vacio">{error}</div>}
        {!filas && !error && <div className="vacio">Cargando…</div>}
        {filas && (
          <>
            <div className="u-filtros aud-filtros">
              <div className="u-chips" role="group" aria-label="Filtrar por tipo">{TIPOS.map(([k, l]) => <button key={k} type="button" aria-pressed={tipo === k} onClick={() => setTipo(k)}>{l}</button>)}</div>
              <div className="aud-quien"><Selector etiqueta="Persona" titulo="Persona" value={quien} onChange={setQuien} opciones={[{ value: '', label: 'Todas las personas' }, ...personas.map((p) => ({ value: p, label: p }))]} /></div>
            </div>
            {dias.map((d) => (
              <section key={d.f}>
                <h4 className="aud-dia">{d.f === hoy ? 'Hoy' : d.f === ayer ? 'Ayer' : fmtFecha(d.f)}</h4>
                <ul className="aud-lista">
                  {d.lista.map(({ a, quien: q, frase, cambios, sinValor, tono }) => {
                    const I = ICONO[tono];
                    return (
                      <li key={a.id}>
                        <span className={'aud-ico ' + tono}><I aria-hidden="true" /></span>
                        <div className="aud-txt">
                          <p><b>{q}</b> {frase}.</p>
                          {(cambios.length > 0 || sinValor.length > 0) && (
                            <ul className="aud-cambios">
                              {cambios.map((c, i) => <li key={i}><span>{c.campo}:</span> {c.antes !== null && <><s>{c.antes}</s><ArrowRight aria-label="cambió a" className="ico-txt" /></>}<b>{c.despues}</b></li>)}
                              {sinValor.length > 0 && <li><span>{cambios.length ? 'También cambió' : 'Cambió'}:</span> {sinValor.join(', ')}</li>}
                            </ul>
                          )}
                          <small>{hora(a.createdAt)}{sedeDe(a.sedeId) ? ' · ' + sedeDe(a.sedeId) : ''}</small>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
            {visibles.length === 0 && <div className="vacio">{filas.length ? 'Nada coincide con estos filtros.' : 'Todavía no hay movimientos.'}</div>}
          </>
        )}
      </div>
    </div>
  );
};
