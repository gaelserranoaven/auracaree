import { useEffect, useState } from 'react';
import { leerEstado, suscribir } from '../lib/pwa.js';

// Estado de la app instalable (src/lib/pwa.js): { hayVersion, puedeInstalar, ios, instalada }
export const usePwa = () => {
  const [estado, setEstado] = useState(leerEstado);
  useEffect(() => { setEstado(leerEstado()); return suscribir(setEstado); }, []);
  return estado;
};

// Mismo trazo que el resto de íconos (Phosphor, peso regular), en línea para no sumar otro ícono al paquete
export const IconoInstalar = () => (
  <svg className="ico" xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" fill="currentColor" viewBox="0 0 256 256" aria-hidden="true" focusable="false">
    <path d="M224,144v64a8,8,0,0,1-8,8H40a8,8,0,0,1-8-8V144a8,8,0,0,1,16,0v56H208V144a8,8,0,0,1,16,0Zm-101.66,5.66a8,8,0,0,0,11.32,0l40-40a8,8,0,0,0-11.32-11.32L136,124.69V32a8,8,0,0,0-16,0v92.69L93.66,98.34a8,8,0,0,0-11.32,11.32Z" />
  </svg>
);

// Franja "hay versión nueva". Nunca recarga sola: la persona decide cuándo (puede tener una nota a medias).
// `fijo`: para pantallas sin la franja de avisos (el ingreso).
export const AvisoVersion = ({ onActualizar, fijo }) => (
  <div className={'aviso-global version no-print' + (fijo ? ' fijo' : '')} role="status">
    <span>Hay una versión nueva de AuraCare.</span>
    <button type="button" className="btn btn-primary" onClick={onActualizar}>Actualizar</button>
  </div>
);

// Panel de Mi perfil. Android y computador: botón que abre la instalación del navegador.
// iPhone y iPad no la ofrecen: se explican los pasos de Safari. Ya instalada o sin soporte: no se muestra nada.
export const InstalarApp = ({ puedeInstalar, ios, onInstalar }) => {
  if (!puedeInstalar && !ios) return null;
  return (
    <div className="panel">
      <div className="panel-head"><h3>Instalar AuraCare</h3></div>
      <div className="panel-body">
        {puedeInstalar ? (
          <>
            <p className="instalar-txt">Abre AuraCare como una aplicación, con su ícono y sin la barra del navegador. Sigue necesitando internet para mostrar y guardar información.</p>
            <div className="form-foot"><button type="button" className="btn btn-primary" onClick={onInstalar}><IconoInstalar />Instalar AuraCare</button></div>
          </>
        ) : (
          <>
            <p className="instalar-txt">En iPhone y iPad se instala desde Safari:</p>
            <ol className="pasos">
              <li>Toca <b>Compartir</b> en la barra de Safari.</li>
              <li>Elige <b>Agregar a inicio</b>.</li>
              <li>Abre AuraCare desde el ícono nuevo e <b>inicia sesión otra vez</b>: la aplicación instalada guarda su sesión aparte de Safari.</li>
            </ol>
          </>
        )}
      </div>
    </div>
  );
};
