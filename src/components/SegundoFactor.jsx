import { useEffect, useId, useState } from 'react';
import { Logo, useApp, useAccion, IconoAviso } from './ui.jsx';

const CampoCodigo = ({ id, valor, set, ...p }) => (
  <input id={id} className="codigo-mfa mono" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={valor} onChange={(e) => set(e.target.value.replace(/\D/g, '').slice(0, 6))} {...p} />
);

/* Ingreso, segundo paso: la contraseña ya fue correcta; falta el código de la aplicación. */
export const PedirCodigo = ({ onVerificar, onSalir }) => {
  const id = useId();
  const [codigo, setCodigo] = useState('');
  const [err, setErr] = useState('');
  const [ocupado, ejecutar] = useAccion();
  const enviar = (e) => { e.preventDefault(); ejecutar(async () => { setErr(''); try { await onVerificar(codigo); } catch (x) { setErr(x.message); setCodigo(''); } }); };
  return (
    <div className="login-wrap">
      <form className="login-card" onSubmit={enviar} noValidate>
        <Logo />
        <h1>Escribe tu código</h1>
        <p className="sub">Abre la aplicación de códigos de tu celular y escribe los 6 números que muestra para AuraCare.</p>
        <div className="field"><label htmlFor={id}>Código de 6 números</label><CampoCodigo id={id} valor={codigo} set={setCodigo} autoFocus /></div>
        {err && <div className="nota-aviso rojo" role="alert"><IconoAviso t="error" /><span>{err}</span></div>}
        <button className="btn btn-primary" style={{ width: '100%', marginTop: '8px' }} disabled={ocupado || codigo.length !== 6}>{ocupado ? 'Comprobando…' : 'Entrar'}</button>
        <p className="login-foot">¿Perdiste el celular? Pide a quien administra AuraCare que retire el segundo paso de tu cuenta.</p>
        <button type="button" className="btn-enlace" style={{ display: 'block', margin: '14px auto 0' }} onClick={onSalir}>Volver a iniciar sesión</button>
      </form>
    </div>
  );
};

/* Mi perfil: activar o quitar el segundo paso. */
export const SegundoFactor = ({ recomendado, onEstado, onIniciar, onConfirmar, onQuitar }) => {
  const { avisar, confirmar } = useApp();
  const id = useId();
  const [factor, setFactor] = useState(undefined); // undefined = consultando · null = sin activar
  const [alta, setAlta] = useState(null); // { id, qr, secreto }
  const [codigo, setCodigo] = useState('');
  const [error, setError] = useState('');
  const [ocupado, ejecutar] = useAccion();
  useEffect(() => { let v = true; onEstado().then((f) => { if (v) setFactor(f); }, (e) => { if (v) setError(e.message); }); return () => { v = false; }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const activar = () => ejecutar(async () => { await onConfirmar(codigo, alta.id); setAlta(null); setCodigo(''); setFactor(await onEstado()); avisar('Verificación en dos pasos activada'); });
  const quitar = () => ejecutar(async () => {
    if (!(await confirmar({ titulo: 'Quitar la verificación en dos pasos', sub: 'Para entrar bastará con la contraseña.', si: 'Quitar', peligro: true }))) return;
    await onQuitar(factor.id); setFactor(null); avisar('Verificación en dos pasos retirada', 'info');
  });
  return (
    <div className="panel">
      <div className="panel-head"><h3>Verificación en dos pasos</h3>{factor && <span className="estado-pill ok">Activada</span>}</div>
      <div className="panel-body">
        {error ? <div className="vacio">{error}</div> : factor === undefined ? <div className="vacio">Consultando…</div> : factor ? (
          <><p className="instalar-txt">Al entrar, además de tu contraseña, AuraCare te pide un código de tu celular. Aunque alguien sepa tu contraseña, no puede entrar.</p>
            <button className="btn btn-ghost" disabled={ocupado} onClick={quitar}>Quitar</button></>
        ) : alta ? (
          <>
            <ol className="pasos">
              <li>Abre una aplicación de códigos en tu celular: Google Authenticator, Microsoft Authenticator o la de contraseñas del iPhone.</li>
              <li>Escanea este cuadro. <img className="mfa-qr" src={alta.qr} width="176" height="176" alt="Código QR para agregar AuraCare" /><span className="mfa-secreto">¿No puedes escanear? Escribe esta clave: <code className="mono">{alta.secreto}</code></span></li>
              <li><label htmlFor={id}>Escribe los 6 números que aparecen.</label> <CampoCodigo id={id} valor={codigo} set={setCodigo} /></li>
            </ol>
            <div className="form-foot"><button className="btn btn-primary" disabled={ocupado || codigo.length !== 6} onClick={activar}>Activar</button><button className="btn btn-ghost" onClick={() => { setAlta(null); setCodigo(''); }}>Cancelar</button></div>
          </>
        ) : (
          <><p className="instalar-txt">Protege tu cuenta con un código de tu celular, además de la contraseña.{recomendado && <b> Recomendada para tu cargo: tu cuenta puede ver o cambiar información de toda una sede.</b>}</p>
            <button className="btn btn-primary" disabled={ocupado} onClick={() => ejecutar(async () => setAlta(await onIniciar()))}>Activar</button></>
        )}
      </div>
    </div>
  );
};
