import { useEffect, useRef, useState } from 'react';
import { Logo, useAccion, IconoAviso } from './ui.jsx';
import { Captcha } from './Captcha.jsx';
import { captchaActivo } from '../lib/captcha.js';
import { revisarEnvio } from '../lib/util.js';

// Mínimo 10 caracteres con letras y números
export const errorPassword = (p) => {
  if (p.length < 10) return 'La contraseña debe tener al menos 10 caracteres.';
  if (!/[A-Za-z]/.test(p) || !/\d/.test(p)) return 'Debe combinar letras y números.';
  return null;
};

// Después de enviar la solicitud: qué pasó, quién decide y qué sigue. Sin plazos: dependen de cada centro.
// Supabase no dice si el correo ya existía (para no revelar quién tiene cuenta), por eso el texto cubre ese caso.
export const SolicitudRecibida = ({ requiereConfirmarCorreo, volver }) => {
  const titulo = useRef(null);
  useEffect(() => { titulo.current?.focus(); }, []);
  return (
    <div role="status" className="solicitud-recibida">
      <h1 ref={titulo} tabIndex={-1}>Solicitud recibida</h1>
      <p className="sub">Todavía no tienes acceso a la plataforma ni a ningún dato.</p>
      <ol className="pasos-solicitud">
        {requiereConfirmarCorreo && (
          <li><b>Confirma tu correo.</b> Te enviamos un enlace al correo que escribiste. Si no lo ves, revisa la carpeta de correo no deseado.</li>
        )}
        <li><b>Un administrador de tu centro revisa la solicitud.</b> Verifica que trabajas allí y te asigna sede, jornada y rol.</li>
        <li><b>Cuando la apruebe, ingresa</b> con tu correo y la contraseña que acabas de crear.</li>
      </ol>
      <div className="nota-aviso">
        <IconoAviso t="info" />
        <span>Si tienes dudas o necesitas el acceso con urgencia, habla con la coordinación de tu sede. Si este correo ya tenía una cuenta, no se creó otra: ingresa con tu contraseña.</span>
      </div>
      <button type="button" className="btn btn-primary" style={{ width: '100%', marginTop: '18px' }} onClick={volver}>Volver a iniciar sesión</button>
    </div>
  );
};

/* Llegada desde "Descargar la app" de la página de presentación (src/index.html#instalar). AuraCare no se baja de una
   tienda ni es un .exe: el navegador la instala desde esta misma página. */
export const AvisoInstalar = ({ instalar }) => (
  <div className="nota-aviso login-instalar" role="status">
    <IconoAviso t="info" />
    <span>
      <b>{instalar.instalada ? 'AuraCare ya está instalada en este equipo.' : 'Instalar AuraCare en este equipo'}</b>
      {!instalar.instalada && (instalar.puede
        ? <> Queda con su propio ícono, como cualquier aplicación. <button type="button" className="btn btn-primary" onClick={instalar.onInstalar}>Instalar AuraCare</button></>
        : instalar.ios
          ? ' En Safari, toca Compartir y luego «Agregar a inicio».'
          : ' En Chrome o Edge, abre el menú del navegador (⋮) y elige «Instalar AuraCare». Si no aparece, es posible que ya esté instalada.')}
    </span>
  </div>
);

export const Login = ({ onLogin, onSolicitarCuenta, abrirTerminos, tabInicial, instalar }) => {
  const [pideInstalar] = useState(() => typeof window !== 'undefined' && window.location.hash === '#instalar');
  // La página de presentación enlaza a src/index.html#solicitar para abrir directo la solicitud de acceso
  const [tab, setTab] = useState(() => tabInicial || (typeof window !== 'undefined' && window.location.hash === '#solicitar' ? 'solicitud' : 'login'));
  const [email, setEmail] = useState('');
  const [pass, setPass] = useState('');
  const [nombreReg, setNombreReg] = useState('');
  const [emailReg, setEmailReg] = useState('');
  const [passReg, setPassReg] = useState('');
  const [trampa, setTrampa] = useState('');
  const [avisoEnvio, setAvisoEnvio] = useState('');
  const [recibida, setRecibida] = useState(null); // { requiereConfirmarCorreo } tras enviar
  const [token, setToken] = useState('');
  const [intento, setIntento] = useState(0); // cambia la key del CAPTCHA: cada token sirve una sola vez
  const abiertoEn = useRef(null);
  const [ocupado, ejecutar] = useAccion();
  const pideCaptcha = captchaActivo();

  // El tiempo mínimo se cuenta desde que el formulario de solicitud está a la vista
  useEffect(() => { if (tab === 'solicitud') abiertoEn.current = Date.now(); }, [tab]);
  const cambiarTab = (t) => { setTab(t); setToken(''); setAvisoEnvio(''); setIntento((n) => n + 1); };

  const submitLogin = (e) => {
    e.preventDefault();
    ejecutar(async () => {
      try { await onLogin(email, pass, token || undefined); }
      catch (err) { setToken(''); setIntento((n) => n + 1); throw err; }
    });
  };
  const submitSolicitud = (e) => {
    e.preventDefault();
    if (!emailReg.trim() || !nombreReg.trim() || errorPassword(passReg)) return;
    const motivo = revisarEnvio({ trampa, abiertoEn: abiertoEn.current });
    if (motivo === 'rapido') { setAvisoEnvio('No pudimos enviar la solicitud. Revisa los datos y vuelve a pulsar "Enviar solicitud".'); return; }
    setAvisoEnvio('');
    const terminar = (r) => { setNombreReg(''); setEmailReg(''); setPassReg(''); setTrampa(''); setRecibida({ requiereConfirmarCorreo: !!r?.requiereConfirmarCorreo }); };
    // Campo trampa lleno: lo llenó un programa. Se responde igual que a una persona, sin crear nada.
    if (motivo === 'trampa') { terminar({ requiereConfirmarCorreo: true }); return; }
    ejecutar(async () => {
      try {
        const r = await onSolicitarCuenta({ nombre: nombreReg.trim(), email: emailReg.trim(), password: passReg, captchaToken: token || undefined });
        terminar(r);
      } catch (err) { setToken(''); setIntento((n) => n + 1); throw err; }
    });
  };
  const errPass = passReg ? errorPassword(passReg) : null;
  const faltaCaptcha = pideCaptcha && !token;

  if (recibida) {
    return (
      <main className="login-wrap">
        <div className="login-card">
          <Logo />
          <SolicitudRecibida requiereConfirmarCorreo={recibida.requiereConfirmarCorreo} volver={() => { setRecibida(null); cambiarTab('login'); }} />
        </div>
      </main>
    );
  }

  return (
    <main className="login-wrap">
      <div className="login-card">
        <a className="login-volver" href="../"><span aria-hidden="true">←</span> Conoce AuraCare</a>
        <Logo />
        {pideInstalar && instalar && <AvisoInstalar instalar={instalar} />}
        <h1>{tab === 'login' ? 'Ingresa a AuraCare' : 'Solicita tu acceso'}</h1>
        <p className="sub">Solo para personal autorizado de los centros de protección. Cada acción queda registrada con tu nombre.</p>

        <div className="auth-tabs" role="tablist" aria-label="Acceso">
          <button type="button" role="tab" aria-selected={tab === 'login'} className={tab === 'login' ? 'active' : ''} onClick={() => cambiarTab('login')}>Iniciar sesión</button>
          <button type="button" role="tab" aria-selected={tab === 'solicitud'} className={tab === 'solicitud' ? 'active' : ''} onClick={() => cambiarTab('solicitud')}>Solicitar acceso</button>
        </div>

        {tab === 'login' ? (
          <form onSubmit={submitLogin}>
            <div className="field">
              <label htmlFor="login-email">Correo institucional</label>
              <input id="login-email" type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="usuario@construyendofuturo.org.co" />
            </div>
            <div className="field">
              <label htmlFor="login-pass">Contraseña</label>
              <input id="login-pass" type="password" required autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)} />
            </div>
            <Captcha key={`login-${intento}`} onToken={setToken} />
            <button type="submit" disabled={ocupado || faltaCaptcha} className="btn btn-primary" style={{ width: '100%', marginTop: '10px' }}>{ocupado ? 'Verificando…' : 'Ingresar'}</button>
          </form>
        ) : (
          <form onSubmit={submitSolicitud}>
            <div className="field">
              <label htmlFor="reg-nombre">Nombre completo</label>
              <input id="reg-nombre" required maxLength={80} autoComplete="name" value={nombreReg} onChange={(e) => setNombreReg(e.target.value)} placeholder="Ej: Patricia Gómez" />
            </div>
            <div className="field">
              <label htmlFor="reg-email">Correo institucional</label>
              <input id="reg-email" type="email" required autoComplete="email" value={emailReg} onChange={(e) => setEmailReg(e.target.value)} placeholder="patricia.gomez@construyendofuturo.org.co" />
            </div>
            <div className="field">
              <label htmlFor="reg-pass">Contraseña</label>
              <input id="reg-pass" type="password" required autoComplete="new-password" value={passReg} onChange={(e) => setPassReg(e.target.value)} placeholder="Mínimo 10 caracteres, con letras y números" aria-describedby={errPass ? 'reg-pass-error' : undefined} />
              {errPass && <div id="reg-pass-error" style={{ color: 'var(--alerta-t)', fontSize: '12.5px', marginTop: '4px' }}>{errPass}</div>}
            </div>
            {/* Campo trampa: fuera de la vista, del teclado y del lector de pantalla. Solo un programa lo llena. */}
            <div className="campo-trampa" aria-hidden="true">
              <label htmlFor="reg-referencia">Deja este campo vacío</label>
              <input id="reg-referencia" name="referencia" type="text" tabIndex={-1} autoComplete="off" value={trampa} onChange={(e) => setTrampa(e.target.value)} />
            </div>
            <div className="nota-aviso" style={{ marginBottom: '14px' }}>
              <IconoAviso t="info" />
              <span>Tu cuenta queda <b>pendiente de aprobación</b> y sin acceso a datos hasta que un administrador te asigne sede, jornada y rol.</span>
            </div>
            <Captcha key={`solicitud-${intento}`} onToken={setToken} />
            {avisoEnvio && <div role="alert" className="nota-aviso rojo" style={{ marginTop: 0, marginBottom: '14px' }}><IconoAviso t="error" /><span>{avisoEnvio}</span></div>}
            <button type="submit" disabled={ocupado || !!errPass || faltaCaptcha} className="btn btn-primary" style={{ width: '100%' }}>{ocupado ? 'Enviando…' : 'Enviar solicitud'}</button>
          </form>
        )}

        <div style={{ marginTop: '18px', textAlign: 'center', fontSize: '12px' }}>
          <button type="button" className="btn-enlace" onClick={abrirTerminos}>Privacidad y términos de uso</button>
        </div>
        <p className="login-foot">AuraCare Plataforma Médica · Fundación Construyendo Futuro © 2026</p>
      </div>
    </main>
  );
};
