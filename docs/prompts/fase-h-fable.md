# Prompt para Claude Fable: Fase H (PWA) de AuraCare

> Cómo usarlo: abrir Claude Code en `auracaree/`, elegir el modelo Fable (`claude-fable-5-2`) y pegar todo lo que va debajo de la línea. Antes, Gael debe haber aprobado `docs/fase-h-pwa-arquitectura.md`.

---

Vas a implementar la **Fase H (PWA)** de AuraCare en el repositorio actual, rama `feature/prelanzamiento`. Responde siempre en español de Colombia, con tildes y eñes correctas.

## Contexto que debes leer primero, en este orden

1. `docs/fase-h-pwa-arquitectura.md`: **la arquitectura aprobada. Es tu especificación.** Si algo de este prompt la contradice, manda el documento. Si el documento no cubre un caso, detente y pregunta.
2. `README.md`, `ARCHITECTURE.md`, `DESIGN.md`.
3. `build.mjs`, `tools/armar-sitio.mjs`, `src/index.html`, `src/main.jsx`, `src/App.jsx` (pantallas de error y de carga, avisos globales y menú Más), `src/components/ui.jsx`, `src/lib/sesion.js`.
4. `tests/` completo, en especial `sitio.test.mjs`, `legal.test.mjs`, `indexacion.test.mjs` y `smoke.test.mjs`, para seguir su estilo.
5. `privacidad.html`, sección `#navegador`.

Datos del entorno:
- La app es React 18 empaquetada con esbuild en `src/dist/`, que **se versiona** porque GitHub Pages publica sin compilar.
- Se publica en `https://gaelserranoaven.github.io/auracaree/src/`, con Supabase como backend.
- Hay un piloto clínico con datos de salud de personas mayores (Ley 1581 de 2012).
- Windows con PowerShell 5.1 y Git Bash. Node 24.

## Reglas que no se negocian

1. **Nada clínico en el equipo.** El service worker no cachea nada fuera de la lista de precarga y nunca toca peticiones de otro origen (`*.supabase.co`) ni que no sean GET. No hay caché en tiempo de ejecución.
2. **No hagas push, no publiques en `master`, no toques Supabase** (ni SQL, ni migraciones, ni Edge Functions, ni configuración). Haz commits locales en la rama.
3. **No cambies el CSP** de `src/index.html`. Si crees que hace falta, detente y explícalo.
4. **Sin dependencias nuevas** en `dependencies`. Workbox no: el SW se escribe a mano y es corto. Si necesitas una devDependency para pruebas, justifícala en el informe.
5. **Sin `skipWaiting()` automático.** La versión nueva solo se activa cuando la persona pulsa "Actualizar".
6. **Rutas relativas** en el manifest, el registro y la lista de precarga. Nada de `/auracaree/` escrito a mano.
7. No cambies el comportamiento de la sesión: cierre por inactividad a los 20 minutos, revisión al abrir y borrador en `sessionStorage`.
8. Textos de interfaz en español, breves, sin emoji, con el tono de los que ya existen. Sigue `DESIGN.md` y reutiliza clases existentes (`aviso-global`, `btn`, `nota-aviso`) antes de crear estilos.

## Trabajo, en este orden (un commit por paso, con mensaje en español)

1. **Manifest.** Crea `src/manifest.webmanifest` según la sección 3 de la arquitectura. En `src/index.html`:
   - agrega `<link rel="manifest" href="./manifest.webmanifest">`;
   - agrega `<meta name="theme-color" content="#1F4BE8">`;
   - agrega las meta de iOS `apple-mobile-web-app-capable` y `apple-mobile-web-app-title`;
   - **conserva** `noindex, nofollow` y el CSP.
2. **Plantilla del SW.** Crea `tools/sw-plantilla.js`, con los marcadores `__VERSION__` y `__PRECACHE__`, siguiendo la sección 4.
   - En `install`, precarga con `new Request(url, { cache: 'reload' })`. Pages sirve con `max-age=600`, y sin esto se colaría el `index.html` anterior.
   - El manejador `fetch` hace primero las salidas tempranas: no GET y otro origen.
   - La navegación va por red primero y, sin red, al `index.html` precargado.
   - Los archivos de la lista van por caché primero.
   - El SW escucha el mensaje `SKIP_WAITING`.
3. **Generación en `build.mjs`.** Al terminar la compilación normal (no en `--watch`), lista `src/dist/**` y arma la lista de precarga: rutas relativas a `src/`, y `app.js` y `app.css` con `?v=<version>` exactamente como en el HTML. Agrega los fijos de la sección 4 y escribe `src/sw.js`. La versión es la misma variable `version` que ya usa el build.
4. **Interruptor global** (sección 6 completa). Crea `tools/sw-apagado.js`:
   - `skipWaiting()` en `install`;
   - en `activate`, borra las cachés `auracare-*` y hace `unregister()`;
   - recarga las ventanas **solo si borró alguna caché**.

   Crea el script `"sw:apagar"` (`node build.mjs --sw-apagado`). Compila la app con `__SW_ACTIVO__ = false` y escribe `src/sw.js` desde `sw-apagado.js`. `npm run build` vuelve al estado normal con `__SW_ACTIVO__ = true`.

   El workflow de Pages corre `npm test` antes de publicar, así que las pruebas deben aceptar los **dos estados coherentes** (normal o apagado) y fallar ante una mezcla. Si no, el interruptor no se podría publicar.

   Documenta en `docs/OPERACION.md`, sección nueva "App instalable (PWA)", cuándo y cómo usarlo y cómo volver.
5. **Registro y aviso de versión.** Crea `src/lib/pwa.js` con funciones pequeñas y probables. Llámalo desde `src/main.jsx` y conéctalo a `App.jsx`. Debe cubrir:
   - con `__SW_ACTIVO__` en falso, no registrar nada y desregistrar lo que exista;
   - registrar solo en `https:` o `localhost`;
   - el escape `?sin-sw`: guarda `auracare_sin_sw` en `localStorage`, desregistra, borra las cachés `auracare-*` y recarga sin el parámetro;
   - mientras exista `auracare_sin_sw`, no registrar; `?con-sw` la borra;
   - envolver todo acceso a `localStorage` en `try/catch`;
   - detectar un SW en espera y mostrar el aviso;
   - al pulsar "Actualizar", marcar que la persona lo pidió y enviar `SKIP_WAITING`;
   - con `controllerchange`, recargar una sola vez y **solo si existe esa marca**, porque `clients.claim()` también lo dispara en la primera instalación;
   - buscar actualización al abrir y cada 60 minutos con la página visible.
   El aviso "Hay una versión nueva de AuraCare" va con un botón "Actualizar", usa la franja de avisos globales y no es un modal.
6. **Instalar.** En el menú Más:
   - "Instalar AuraCare", solo si hubo `beforeinstallprompt` y la app no está en `display-mode: standalone`;
   - en iPhone/iPad fuera de `standalone`, las instrucciones *Compartir → Agregar a inicio* y la advertencia de que la primera vez se inicia sesión de nuevo dentro de la app instalada.
7. **Sin conexión.** En la pantalla de error de carga, si `navigator.onLine` es falso, el texto dice "Sin conexión a internet. AuraCare necesita internet para mostrar y guardar información. Vuelve a intentarlo cuando tengas conexión." con el botón de reintentar.
8. **Privacidad.** En `privacidad.html` `#navegador`, agrega dos filas:
   - la caché `auracare-carcasa-…`: archivos de la aplicación, ningún dato de personas; se borra al desinstalar o con `?sin-sw`;
   - la clave `auracare_sin_sw`: marca técnica de soporte.

   La prueba de inventario existente ya exige documentar toda clave `auracare_*`. Extiéndela para que exija también la caché.
9. **Pruebas** en `tests/pwa.test.mjs`:
   - el manifest es JSON válido, con `start_url`, `scope`, `id` e íconos relativos, y los íconos existen;
   - `src/index.html` enlaza el manifest y conserva `noindex` y el CSP sin cambios;
   - `src/sw.js` existe, su `VERSION` coincide con el `?v=` del HTML y **su lista de precarga es exactamente** `src/dist/**` más los fijos;
   - `sw.js` y la plantilla no contienen `supabase`, `importScripts`, `skipWaiting()` fuera del manejador de `SKIP_WAITING`, ni `cache.put`/`cache.add` fuera de `install`;
   - **comportamiento real:** evalúa la plantilla generada con un `self`, `caches`, `clients` y `fetch` simulados (`node:vm`), dispara eventos `fetch` y comprueba que:
     - un POST no se intercepta;
     - un GET a `https://x.supabase.co/rest/v1/notas` no se intercepta;
     - una navegación sin red devuelve el `index.html` de la caché;
     - un archivo de la lista sale de caché;
     - `activate` borra las cachés de otra versión y no las de otros prefijos;
   - el `install` de la plantilla pide la precarga con `cache: 'reload'`;
   - `tools/sw-apagado.js`, evaluado con el mismo *mock*, hace `skipWaiting`, desregistra, borra solo cachés `auracare-*` y no recarga si no había cachés;
   - **estados coherentes:**
     - o `src/sw.js` es el SW normal (versión y lista exactas) y `src/dist/app.js` se compiló con el SW activo;
     - o `src/sw.js` es el apagado y el bundle se compiló con el SW inactivo.
     Una mezcla falla. Comprueba los dos estados de verdad: corre `npm run sw:apagar` y `npm test`, y luego `npm run build` y `npm test`;
   - `pwa.js` recarga en `controllerchange` solo con la marca de "Actualizar" pulsado;
   - `tools/armar-sitio.mjs` publica `src/manifest.webmanifest` y `src/sw.js` (ya están en `OPCIONALES`), y `sitio.test.mjs` sigue en verde;
   - el humo renderiza el menú Más con y sin la opción de instalar.
10. **Puertas de calidad.** Corre las 9 puertas de la sección 12 de la arquitectura, **todas en este computador**, con `npx http-server -p 8000 -c-1` en `http://localhost:8000/src/`.
    - La **Puerta 1 (desinstalación y recuperación)** es la principal: si no pasa completa, la fase no se entrega.
    - Usa una herramienta de navegador (Chrome DevTools Protocol con el Chrome instalado) para todo lo que se pueda automatizar. Lo que exija una sesión real lo hace Gael con un guion corto que tú le das.
    - **No guardes nada en la base del piloto** durante las pruebas: no firmes notas (son inmutables) ni crees residentes o usuarios.
    - Las contraseñas las escribe Gael en el navegador. Nunca las pidas en el chat ni las pongas en archivos o comandos.
    - Si una puerta falla, corrige y vuelve a correr **todas**.
    - "No lo pude verificar" cuenta como no pasa, y se dice así en el informe.
11. **Documentación.**
    - `docs/CHANGELOG.md`: entrada "Pre-lanzamiento, Fase H", en el estilo de las anteriores. Di qué se verificó y qué **no**.
    - `docs/MOBILE-Y-PRIVACIDAD.md`: estado de la Fase H.
    - `README.md`: conteo de pruebas.

## Cuándo detenerte y preguntar

- Si una prueba existente falla y la causa no es tuya.
- Si el diseño exige cambiar el CSP, la sesión o algo de Supabase.
- Si la lista de precarga no se puede calcular de forma determinista.
- Si algún paso te obliga a cachear algo fuera de la lista.

## Informe final (en el chat, máximo ~400 palabras)

1. Commits creados, con una línea cada uno.
2. **Tabla de las 9 puertas**: una fila por criterio (1.1, 1.2…), con Pasa / No pasa / No verificado y la evidencia.
3. Resultado de Lighthouse antes y después.
4. Cualquier desviación de la arquitectura, con su motivo.
5. Pasos que le quedan a Gael: publicar, probar en Android y en iPhone reales, y la semana de observación.

No declares nada como verificado si no lo ejecutaste. Si algo falló, dilo con la salida.
