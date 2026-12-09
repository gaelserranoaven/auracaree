import { useEffect, useRef, useState } from 'react';
import { CAPTCHA, PROVEEDORES, captchaActivo } from '../lib/captcha.js';

// Carga el script del proveedor una sola vez (solo si el CAPTCHA está activo).
let cargando = null;
const cargarScript = (p) => {
  if (window[p.global]) return Promise.resolve(window[p.global]);
  if (!cargando) {
    cargando = new Promise((resolver, rechazar) => {
      const s = document.createElement('script');
      s.src = p.script; s.async = true;
      s.onload = () => (window[p.global] ? resolver(window[p.global]) : rechazar(new Error('sin api')));
      s.onerror = () => { cargando = null; rechazar(new Error('sin red')); };
      document.head.appendChild(s);
    });
  }
  return cargando;
};

// Casilla de verificación del CAPTCHA. Con el CAPTCHA apagado no pinta nada ni pide nada a terceros.
// El token sirve una sola vez: tras un intento fallido, el padre cambia la `key` para pedir otro.
export const Captcha = ({ onToken }) => {
  const caja = useRef(null);
  const alToken = useRef(onToken);
  alToken.current = onToken;
  const [error, setError] = useState('');

  useEffect(() => {
    if (!captchaActivo()) return undefined;
    const p = PROVEEDORES[CAPTCHA.proveedor];
    let vivo = true; let id;
    cargarScript(p).then((api) => {
      if (!vivo || !caja.current) return;
      id = api.render(caja.current, {
        sitekey: CAPTCHA.sitekey,
        [p.idioma]: 'es',
        callback: (t) => { setError(''); alToken.current(t); },
        'expired-callback': () => alToken.current(''),
        'error-callback': () => { alToken.current(''); setError('La verificación falló. Recarga la página e inténtalo de nuevo.'); },
      });
    }).catch(() => { if (vivo) setError('No se pudo cargar la verificación. Revisa tu conexión y recarga la página.'); });
    return () => { vivo = false; try { if (id !== undefined) window[p.global]?.remove(id); } catch { /* ya retirado */ } };
  }, []);

  if (!captchaActivo()) return null;
  return (
    <div className="field captcha">
      <div ref={caja} />
      {error && <div role="alert" className="captcha-error">{error}</div>}
    </div>
  );
};
