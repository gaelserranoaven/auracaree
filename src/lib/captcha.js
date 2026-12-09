// CAPTCHA de Supabase Auth (Attack Protection). APAGADO: proveedor null.
// Para activarlo sigue docs/OPERACION.md, "Activar el CAPTCHA". El orden importa: primero se publica la app
// con el proveedor y la clave aquí, y solo después se enciende en Supabase. Al revés, nadie podría ingresar,
// porque Supabase exige el token también al iniciar sesión, no solo al solicitar acceso.
// La sitekey es pública por diseño (la secreta va solo en Supabase).
export const CAPTCHA = { proveedor: null, sitekey: '' };

// Lo que cada proveedor necesita en el navegador. Los orígenes son los que el CSP de src/index.html
// debe permitir al activarlo (la prueba tests/captcha.test.mjs lo comprueba).
export const PROVEEDORES = {
  turnstile: {
    nombre: 'Cloudflare Turnstile',
    script: 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit',
    global: 'turnstile',
    idioma: 'language',
    csp: { 'script-src': ['https://challenges.cloudflare.com'], 'frame-src': ['https://challenges.cloudflare.com'] },
  },
  hcaptcha: {
    nombre: 'hCaptcha',
    script: 'https://js.hcaptcha.com/1/api.js?render=explicit&recaptchacompat=off',
    global: 'hcaptcha',
    idioma: 'hl',
    csp: {
      'script-src': ['https://hcaptcha.com', 'https://*.hcaptcha.com'],
      'frame-src': ['https://hcaptcha.com', 'https://*.hcaptcha.com'],
      'style-src': ['https://hcaptcha.com', 'https://*.hcaptcha.com'],
      'connect-src': ['https://hcaptcha.com', 'https://*.hcaptcha.com'],
    },
  },
};

export const captchaActivo = (c = CAPTCHA) => Boolean(c.proveedor && PROVEEDORES[c.proveedor] && c.sitekey);
