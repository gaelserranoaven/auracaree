import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CaretDown, Check, MagnifyingGlass } from '@phosphor-icons/react';

const normal = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const useAntesDePintar = typeof window === 'undefined' ? useEffect : useLayoutEffect; // en las pruebas se pinta sin navegador
const BUSCAR_DESDE = 8; // con menos opciones, un buscador estorba

/* Lista desplegable propia (reemplaza la nativa, que pinta cada navegador a su manera).
   opciones: [{ value, label, detalle?, medida?: 0..1 }]. Se pinta en <body> porque la barra lateral recorta lo que se sale.
   Teclado: flechas, Inicio/Fin, Enter, Esc, Tab, y escribir las primeras letras cuando no hay buscador. */
export const Selector = ({ value, onChange, opciones, id, etiqueta, placeholder = 'Seleccionar…', disabled, variante = '', titulo }) => {
  const uid = useId();
  const [abierto, setAbierto] = useState(false);
  const [q, setQ] = useState('');
  const [marcada, setMarcada] = useState(0);
  const [caja, setCaja] = useState(null);
  const boton = useRef(null); const panel = useRef(null); const lista = useRef(null); const foco = useRef(null);
  const tecleo = useRef({ t: 0, s: '' });
  const conBuscador = opciones.length >= BUSCAR_DESDE;
  const actual = opciones.find((o) => o.value === value);
  const visibles = q ? opciones.filter((o) => normal(o.label + ' ' + (o.detalle || '')).includes(normal(q))) : opciones;

  const abrir = () => {
    if (disabled) return;
    setQ(''); setMarcada(Math.max(0, opciones.findIndex((o) => o.value === value))); setAbierto(true);
  };
  const cerrar = (devolver = true) => { setAbierto(false); if (devolver) boton.current?.focus(); };
  const elegir = (o) => { if (!o) return; cerrar(); if (o.value !== value) onChange(o.value); };

  useAntesDePintar(() => {
    if (!abierto) return undefined;
    const ubicar = () => {
      const r = boton.current.getBoundingClientRect();
      const abajo = window.innerHeight - r.bottom - 12; const arriba = r.top - 12;
      const haciaArriba = abajo < 240 && arriba > abajo;
      const ancho = Math.min(Math.max(r.width, 240), window.innerWidth - 24);
      setCaja({
        left: Math.max(12, Math.min(r.left, window.innerWidth - ancho - 12)), width: ancho, maxHeight: Math.min(380, haciaArriba ? arriba : abajo),
        ...(haciaArriba ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }),
      });
    };
    ubicar();
    const fuera = (e) => { if (!panel.current?.contains(e.target) && !boton.current?.contains(e.target)) setAbierto(false); };
    window.addEventListener('resize', ubicar); window.addEventListener('scroll', ubicar, true); document.addEventListener('pointerdown', fuera);
    return () => { window.removeEventListener('resize', ubicar); window.removeEventListener('scroll', ubicar, true); document.removeEventListener('pointerdown', fuera); };
  }, [abierto]);
  useEffect(() => { if (abierto && caja) foco.current?.focus({ preventScroll: true }); }, [abierto, !!caja]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (abierto) lista.current?.children[marcada]?.scrollIntoView({ block: 'nearest' }); }, [abierto, marcada, !!caja]); // eslint-disable-line react-hooks/exhaustive-deps

  const teclas = (e) => {
    const fin = visibles.length - 1;
    const mover = (n) => { e.preventDefault(); setMarcada(Math.max(0, Math.min(fin, n))); };
    if (e.key === 'ArrowDown') mover(marcada + 1);
    else if (e.key === 'ArrowUp') mover(marcada - 1);
    else if (e.key === 'Home' && !conBuscador) mover(0);
    else if (e.key === 'End' && !conBuscador) mover(fin);
    else if (e.key === 'Enter' || (e.key === ' ' && !conBuscador)) { e.preventDefault(); elegir(visibles[marcada]); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cerrar(); }
    else if (e.key === 'Tab') cerrar();
    else if (!conBuscador && e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
      const t = Date.now(); tecleo.current = { t, s: (t - tecleo.current.t < 700 ? tecleo.current.s : '') + normal(e.key) };
      const i = visibles.findIndex((o) => normal(o.label).startsWith(tecleo.current.s));
      if (i >= 0) setMarcada(i);
    }
  };
  const idOpcion = (i) => `${uid}o${i}`;
  const activa = visibles[marcada] ? idOpcion(marcada) : undefined;

  return (
    <>
      <button type="button" ref={boton} id={id} className={'selector ' + variante} disabled={disabled} aria-haspopup="listbox" aria-expanded={abierto}
        aria-label={etiqueta ? `${etiqueta}: ${actual ? actual.label : placeholder}` : undefined}
        onClick={() => (abierto ? cerrar() : abrir())} onKeyDown={(e) => { if (!abierto && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); abrir(); } }}>
        <span className={'selector-txt' + (actual ? '' : ' vacia')}>{actual ? actual.label : placeholder}</span>
        <CaretDown className="selector-caret" weight="bold" aria-hidden="true" />
      </button>
      {abierto && caja && createPortal(
        <>
          <div className="selector-fondo" aria-hidden="true"></div>
          <div ref={panel} className="selector-panel" style={caja}>
            {titulo && <div className="selector-titulo">{titulo}</div>}
            {conBuscador && (
              <div className="selector-buscar"><MagnifyingGlass aria-hidden="true" />
                <input ref={foco} type="text" role="combobox" aria-expanded="true" aria-controls={uid + 'l'} aria-activedescendant={activa} aria-label={'Buscar' + (etiqueta ? ' en ' + etiqueta.toLowerCase() : '')}
                  placeholder="Buscar" autoComplete="off" value={q} onChange={(e) => { setQ(e.target.value); setMarcada(0); }} onKeyDown={teclas} /></div>
            )}
            <ul id={uid + 'l'} role="listbox" aria-label={etiqueta || titulo || 'Opciones'} className="selector-lista" tabIndex={conBuscador ? undefined : -1}
              ref={(n) => { lista.current = n; if (!conBuscador) foco.current = n; }} aria-activedescendant={conBuscador ? undefined : activa} onKeyDown={conBuscador ? undefined : teclas}>
              {visibles.map((o, i) => (
                <li key={o.value} id={idOpcion(i)} role="option" aria-selected={o.value === value} className={i === marcada ? 'marcada' : ''}
                  onPointerMove={() => { if (i !== marcada) setMarcada(i); }} onClick={() => elegir(o)}>
                  <span className="selector-op"><b>{o.label}</b>{o.detalle && <small>{o.detalle}</small>}
                    {o.medida !== undefined && <span className="selector-medida" aria-hidden="true"><span style={{ width: Math.round(Math.min(1, o.medida) * 100) + '%' }}></span></span>}</span>
                  {o.value === value && <Check className="selector-check" weight="bold" aria-hidden="true" />}
                </li>
              ))}
            </ul>
            {visibles.length === 0 && <div className="vacio" role="status">Nada coincide con «{q}».</div>}
          </div>
        </>, document.body)}
    </>
  );
};
