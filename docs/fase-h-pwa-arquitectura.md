# Fase H: AuraCare instalable (PWA). Arquitectura

**Estado:** propuesta para revisión de Gael (2026-12-08). La ejecuta Claude Fable con el prompt de `docs/prompts/fase-h-fable.md`, solo después de aprobar este documento.

## 1. Qué se busca y qué no

**Sí:**
- Instalar AuraCare como una app más del celular o del computador: ícono propio, pantalla completa, sin barra del navegador.
- Que abra rápido, porque los archivos de la app ya están en el equipo.
- Que, sin internet, la app **abra** y diga con claridad que no hay conexión, en vez de mostrar la página de error del navegador.
- Avisar cuando hay una versión nueva, sin recargar sola.

**No (queda fuera a propósito):**
- **Guardar datos clínicos en el equipo.** Ni notas, ni residentes, ni alertas, ni respuestas de Supabase. Sin internet se puede abrir la app, no trabajar. Registrar sin conexión exige una cola cifrada con su propio diseño (roadmap v4.1).
- Notificaciones *push*: necesitan política, consentimiento y otro backend.
- Publicar en tiendas (Play Store) ni Android nativo: es la Fase I.

## 2. Piezas

```
src/index.html ──registra──▶ src/sw.js  (service worker, alcance /auracaree/src/)
      │                         │
      │ <link rel="manifest">   ├─ precarga: la "carcasa" (lista exacta que escribe build.mjs)
      ▼                         ├─ navegación: red primero → si no hay red, index.html guardado
src/manifest.webmanifest        ├─ archivos versionados: caché primero
                                └─ Supabase y todo lo de otro origen: NUNCA pasa por el SW

build.mjs ──genera──▶ src/sw.js (desde tools/sw-plantilla.js, con VERSION y LISTA)
tools/sw-apagado.js  ──"npm run sw:apagar"──▶ src/sw.js que se desinstala solo (interruptor de emergencia)
```

| Archivo | Nuevo o cambia | Para qué |
|---|---|---|
| `src/manifest.webmanifest` | nuevo | Nombre, íconos, colores, `start_url` y `scope` relativos |
| `tools/sw-plantilla.js` | nuevo | Código del service worker con dos marcadores: `__VERSION__` y `__PRECACHE__` |
| `src/sw.js` | **generado** por `build.mjs` y versionado en git, como `src/dist` | El service worker que se publica |
| `tools/sw-apagado.js` | nuevo | Service worker que borra sus cachés, se desregistra y recarga las pestañas |
| `build.mjs` | cambia | Al terminar, lista `src/dist/**` y genera `src/sw.js`. Define `__SW_ACTIVO__`; con `--sw-apagado` escribe el SW de emergencia |
| `src/lib/pwa.js` | nuevo | Registro del SW, aviso de versión nueva, botón Instalar y escapes `?sin-sw` / `?con-sw` |
| `src/index.html` | cambia | `<link rel="manifest">`, `theme-color` y meta de iOS |
| `src/App.jsx` / menú Más | cambia | Botón "Instalar AuraCare", instrucciones para iPhone y aviso "Nueva versión" |
| `privacidad.html` | cambia | La tabla "Lo que se guarda en tu navegador" suma la caché de la app |
| `tests/pwa.test.mjs` | nuevo | Guardias (sección 7) |

## 3. Manifest

- `name`: "AuraCare". `short_name`: "AuraCare". `lang`: `es-CO`. `display`: `standalone`.
- `start_url`: `./index.html`. `scope`: `./`. **Todas las rutas son relativas**, porque el sitio vive en `/auracaree/src/` y con dominio propio vivirá en otra ruta.
- `id`: `./index.html`. Así la instalación no cambia si mañana se agrega `?algo` a la URL.
- Íconos: `../icons/icon-192.png`, `../icons/icon-512.png` e `../icons/icon-maskable-512.png` (`purpose: maskable`). Ya existen desde la Fase B.
- `theme_color`: `#1F4BE8` (acento de `DESIGN.md`). `background_color`: `#FFFFFF` (`dia-suelo`).
- Sin `orientation`: el personal usa el celular en vertical y algunos computadores en horizontal.

## 4. Service worker: reglas

**Invariante central: la caché contiene exactamente la lista de precarga y nada más.** No hay caché "en tiempo de ejecución". Esto hace la auditoría trivial: lo que no está en la lista no se guarda nunca.

| Petición | Qué hace el SW | Por qué |
|---|---|---|
| No es GET (POST, PATCH…) | No la toca | Las escrituras van siempre a la red |
| Otro origen (`*.supabase.co`, REST, Auth, Realtime) | No la toca | Datos de salud: nunca pasan por la caché |
| Navegación (`mode: navigate`) dentro del alcance | Red primero. Sin red, el `index.html` precargado | Siempre la versión más nueva si hay red |
| Archivo de la lista (`dist/…`, fuentes, íconos) | Caché primero, red si falta | Los nombres llevan hash o `?v=`: no se quedan viejos |
| Cualquier otra cosa del mismo origen | No la toca | Nada fuera de la lista |

- **Nombre de la caché:** `auracare-carcasa-<VERSION>`, con `VERSION` igual a la que `build.mjs` pone en `?v=`.
- **La lista de precarga la genera `build.mjs`:**
  - `./index.html`;
  - `./dist/app.js?v=<VERSION>` y `./dist/app.css?v=<VERSION>` (con la misma consulta exacta que usa el HTML);
  - todo `./dist/chunks/*` y `./dist/fonts/*`;
  - `../icons/icon-192.png`, `../icons/favicon.svg` y `../icons/favicon-32.png`;
  - `./manifest.webmanifest`.
  Nunca se escribe a mano.
- **`install`:** precarga la lista **pidiendo cada archivo con `cache: 'reload'`**. Pages sirve con `max-age=600`, y sin eso el navegador podría entregar desde su caché HTTP el `index.html` anterior, que apunta a un `app.js?v=` que no está en la caché nueva: sin red, la app quedaría en blanco. Si un archivo falla, la instalación falla entera y el SW anterior sigue: no queda a medias.
- **`activate`:** borra las cachés `auracare-carcasa-*` de versiones anteriores y toma el control (`clients.claim()`).
- **Sin `skipWaiting()` automático.** La versión nueva espera hasta que la persona pulse "Actualizar" (sección 5). Activar en caliente mezclaría el `app.js` viejo con *chunks* nuevos.
- **Registro:**
  - `navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' })`. Con `updateViaCache: 'none'` el navegador ignora el `max-age=600` de Pages al buscar actualizaciones.
  - Solo en `https:` o `localhost`, y nunca en las pruebas.
  - Busca actualización al abrir y cada 60 minutos con la app visible.

## 5. Actualizaciones sin perder una nota

1. Se publica una versión. El SW nuevo se instala en segundo plano y queda **esperando**.
2. La app muestra un aviso discreto: "Hay una versión nueva de AuraCare. [Actualizar]". Usa la franja de avisos globales que ya existe, y no es un modal.
3. Al pulsar, la app marca "la persona pidió actualizar" y envía `SKIP_WAITING` al SW nuevo. Con `controllerchange`, recarga una sola vez, **solo si existe esa marca**. `clients.claim()` también dispara `controllerchange` la primera vez que se instala el SW; sin la marca, recargaría a alguien a mitad de una nota.
4. El borrador de la nota (`auracare_borrador_*` en `sessionStorage`) sobrevive a la recarga, como hoy con el cierre por inactividad. **Comprobarlo en la prueba manual.**
5. Si nadie pulsa, la versión nueva se activa cuando se cierran todas las pestañas o ventanas de la app.

## 6. Interruptores de emergencia

Un service worker defectuoso **queda instalado en los equipos del personal** y no se arregla solo borrando el archivo del servidor. Por eso hay dos salidas, que se prueban antes de publicar:

- **Para todos:** `npm run sw:apagar` compila la app en "modo apagado". Hace dos cosas, y las dos son necesarias:
  1. **`src/sw.js` pasa a ser `tools/sw-apagado.js`.** Ese SW:
     - hace `skipWaiting()` al instalarse, para no quedar en espera detrás del SW defectuoso;
     - al activarse, borra las cachés `auracare-*` y hace `registration.unregister()`;
     - recarga las pestañas abiertas **solo si borró alguna caché**, para que no haya bucles.
  2. **La app se compila con `__SW_ACTIVO__ = false`.** Así `pwa.js` no registra ningún SW, y si encuentra uno lo desregistra. Sin esto, cada carga volvería a registrar `./sw.js`.

  El workflow de Pages corre `npm test` antes de publicar, así que **las pruebas aceptan los dos estados válidos**:
  - SW normal, con su versión y su lista exacta, y la app con `__SW_ACTIVO__` en verdadero;
  - SW apagado, con la app con `__SW_ACTIVO__` en falso.

  Una mezcla de los dos hace fallar las pruebas. Se vuelve al estado normal con `npm run build`. Los equipos reciben el apagado la próxima vez que abran la app, porque el navegador revisa `sw.js` sin caché.
- **Para un equipo:** abrir `src/index.html?sin-sw`. La app guarda `auracare_sin_sw` en `localStorage`, desregistra el SW, borra las cachés `auracare-*` y recarga sin el parámetro. Mientras exista esa clave, la app no vuelve a registrar el SW; se revierte con `?con-sw`. Sin la clave, la siguiente carga reinstalaría el mismo SW. La clave entra al inventario de `privacidad.html`. Sirve para soporte por teléfono.

## 7. Privacidad y seguridad (invariantes que vigilan las pruebas)

1. `sw.js` no contiene `supabase`, `cache.put` fuera de `install`, ni `importScripts` de otro origen.
2. El manejador `fetch` sale de inmediato si la petición no es GET o es de otro origen. La prueba lo comprueba con un *mock* de `self` y de `caches` que ejecuta el código real de la plantilla.
3. La lista de precarga coincide **exactamente** con los archivos de `src/dist` más los fijos de la sección 4. Si falta uno, la app no abre sin red; si sobra uno, se guardaría algo que no debe.
4. El CSP no cambia. `worker-src` y `manifest-src` caen en `default-src 'self'` y `script-src 'self'`.
5. `privacidad.html` describe la caché ("archivos de la aplicación: código, estilos, fuentes e íconos; ningún dato de personas"). La prueba de inventario de la Fase D se extiende a `auracare-carcasa`.
6. Cerrar sesión no necesita borrar la caché, porque no contiene nada clínico. Se verifica a mano en DevTools → *Application → Cache Storage*.
7. El modo sin conexión no relaja nada: el cierre por inactividad (20 min, `auracare_ultima_actividad`) sigue igual. Sin red, la app muestra la pantalla actual de "Error de conexión" con el texto ajustado a "Sin conexión a internet".

## 8. Instalar

- **Android (Chrome) y computador (Chrome/Edge):**
  - La app guarda el evento `beforeinstallprompt`.
  - En el menú **Más** aparece "Instalar AuraCare" solo si el navegador lo ofrece y la app no está ya instalada (`display-mode: standalone`).
- **iPhone (Safari):** no hay evento de instalación. En el menú Más aparecen las instrucciones: *Compartir → Agregar a inicio*. Solo se muestran en iOS y fuera de modo `standalone`.
- **Cuidado en iPhone:** la app instalada tiene su propio almacenamiento, separado de Safari. La primera vez hay que iniciar sesión de nuevo dentro de la app instalada. Se dice en las instrucciones.

## 9. Cómo se publica (por etapas)

1. **Solo en este computador** (decisión de Gael, 2026-12-08). Todo se construye y se prueba en local con `npx http-server -p 8000 -c-1` en `http://localhost:8000/src/`. No hay push.
2. **Las 9 puertas de calidad de la sección 12, todas en verde.** La de **desinstalación y recuperación** es la principal. Si una puerta falla, se corrige y se vuelven a correr **todas**, no solo la que falló.
3. **Revisión de Gael** del informe de puertas y de las capturas. **Nada se publica sin su visto bueno.**
4. **Publicación** en `master`. Probar en un Android real y en un iPhone real:
   - instalar;
   - iniciar sesión;
   - inactividad;
   - sin red;
   - actualizar con una nota a medio escribir.
5. **Una semana de observación** antes de dar la fase por cerrada. El interruptor está listo desde el día 1.

## 10. Terminado cuando

- Chrome DevTools (*Application → Manifest*) no muestra errores de instalabilidad, y la app se instala en Android y en el computador. Lighthouse ya no tiene la categoría PWA, así que la referencia es DevTools.
- Sin red, la app abre y muestra "Sin conexión a internet".
- *Cache Storage* solo tiene `auracare-carcasa-<versión>` con la lista exacta, sin nada de Supabase.
- El flujo de versión nueva conserva el borrador de la nota.
- Los dos interruptores se probaron en local.
- `npm test` está en verde con las guardias nuevas, Lighthouse móvil de la app no baja de lo medido en la Fase C, y la política de privacidad está actualizada.

## 11. Riesgos y cómo se cubren

| Riesgo | Cobertura |
|---|---|
| SW defectuoso instalado en los equipos | Interruptor global y por equipo, probados antes de publicar |
| Mezcla de versiones (`app.js` viejo con *chunks* nuevos) | Sin `skipWaiting` automático; la caché es por versión |
| Datos de salud en la caché | Sin caché en tiempo de ejecución; otro origen nunca pasa; pruebas |
| Lista de precarga desfasada | La genera `build.mjs`; la prueba compara contra `src/dist` |
| `max-age=600` de Pages retrasa la actualización | `updateViaCache: 'none'` |
| iPhone: sesión aparte y sin aviso de instalación | Instrucciones explícitas y prueba en un equipo real |
| Mudanza a dominio propio | Todas las rutas son relativas; `id` relativo. Al mudarse, la app instalada se reinstala desde el dominio nuevo (se documenta) |

## 12. Puertas de calidad (se pasan todas en este computador antes de publicar)

Cada puerta tiene criterios de "pasa / no pasa". El informe lleva una fila por criterio con su evidencia (salida de un comando, captura o lo que se vio en DevTools). **"No lo pude verificar" cuenta como no pasa.**

Reglas para probar:
- Durante las pruebas **no se guarda nada en la base del piloto**: no se firman notas (son inmutables), no se crean residentes ni usuarios. El borrador de una nota se escribe y no se guarda.
- Las contraseñas las escribe Gael en el navegador. Nunca van en el chat, en archivos ni en comandos.
- Navegadores: Chrome y Edge, que son los instalados aquí.

### Puerta 1 (principal): desinstalación y recuperación

| # | Criterio | Pasa si |
|---|---|---|
| 1.1 | Desinstalar la app desde Chrome **marcando** "borrar también los datos" | No queda service worker, ni caché `auracare-*`, ni sesión guardada. La dirección web sigue funcionando en el navegador |
| 1.2 | Desinstalar **sin** marcar esa casilla | Se documenta exactamente qué queda (service worker, caché y **la sesión abierta**) y la guía de `OPERACION.md` indica cerrar sesión antes de desinstalar en equipos compartidos |
| 1.3 | `?sin-sw` en un equipo con la app funcionando | 0 service workers y 0 cachés `auracare-*`. Al recargar varias veces sigue sin service worker. `?con-sw` lo vuelve a instalar |
| 1.4 | `npm run sw:apagar`, servido, con una pestaña abierta en la versión normal | El service worker se desinstala y las cachés se borran. La pestaña recarga **como máximo una vez** y la app queda funcionando por red. En la segunda visita no hay service worker |
| 1.5 | **Peor caso:** se sirve a propósito un service worker dañado (responde en blanco a la navegación) y después el apagado | El equipo se recupera solo al volver a abrir la app, sin tocar DevTools. Si hace falta una recarga manual, queda documentado |
| 1.6 | Volver al estado normal con `npm run build` tras 1.4 | El service worker normal se instala otra vez y `npm test` pasa en los dos estados |
| 1.7 | Último recurso manual: borrar los datos del sitio desde la configuración del navegador | No queda nada. Los pasos, con capturas, están en `OPERACION.md` para dar soporte por teléfono |

### Puerta 2: funcionamiento principal

| # | Criterio | Pasa si |
|---|---|---|
| 2.1 | `npm run build && npm test` | Verde, sin pruebas omitidas |
| 2.2 | La app abre, inicia sesión y navega por panel, personas, ficha, nueva nota, asistencia y Más | Igual que antes, con y sin service worker. Sin errores en la consola |
| 2.3 | DevTools → *Application → Manifest* | Sin errores ni advertencias de instalabilidad |
| 2.4 | Instalar desde el menú Más | Abre en ventana propia, con su ícono y su nombre. El botón desaparece una vez instalada |
| 2.5 | La landing, `privacidad.html`, `terminos.html` y la 404 | No las controla el service worker (su alcance es solo `/src/`) |

### Puerta 3: conexión

| # | Criterio | Pasa si |
|---|---|---|
| 3.1 | Abrir la app sin red | Abre y dice "Sin conexión a internet", con el botón de reintentar. Nunca la página de error del navegador ni una pantalla en blanco |
| 3.2 | Perder la red con la sesión abierta | Aparece el aviso que ya existe ("los cambios NO se guardarán"). Al volver la red, desaparece y la app sigue |
| 3.3 | Red lenta (DevTools → *Slow 4G*) | La app carga completa. Ninguna petición se queda colgada por el service worker |
| 3.4 | Internet sí, Supabase no (bloquear `*.supabase.co` en DevTools) | Mensaje de error claro, no pantalla en blanco |
| 3.5 | Pestaña *Network* durante una sesión normal | Ninguna petición a Supabase aparece servida por "(ServiceWorker)" |

### Puerta 4: ciberseguridad y privacidad

| # | Criterio | Pasa si |
|---|---|---|
| 4.1 | *Application → Cache Storage* tras usar la app con sesión | Una sola caché, `auracare-carcasa-<versión>`, con **exactamente** la lista de precarga. Ninguna respuesta de Supabase |
| 4.2 | CSP de `src/index.html` | Idéntico al de antes (comparado con `git diff`). Cero violaciones de CSP en la consola |
| 4.3 | Contenido de `src/sw.js` | Sin claves, sin la URL de Supabase, sin `importScripts`, sin código de terceros |
| 4.4 | Después de cerrar sesión | `localStorage` no tiene el token de Supabase. La caché solo tiene la carcasa |
| 4.5 | Peticiones a terceros (pestaña *Network*) | Solo Supabase. Nada nuevo |
| 4.6 | `npm audit --omit=dev` | Sin vulnerabilidades altas o críticas nuevas frente a antes de la fase |
| 4.7 | Revisión de seguridad del diff de la fase (skill `/security-review`) | Sin hallazgos sin resolver |
| 4.8 | Política de privacidad | Nombra la caché y la clave `auracare_sin_sw`. Las pruebas de inventario pasan |

### Puerta 5: optimización

| # | Criterio | Pasa si |
|---|---|---|
| 5.1 | Lighthouse móvil de la app, mediana de 3 | Rendimiento no baja más de 2 puntos frente a `docs/rendimiento-linea-base.md`. Accesibilidad 100 |
| 5.2 | Segunda visita (con service worker) frente a la primera | La segunda es igual o más rápida. Se reportan los dos tiempos |
| 5.3 | Tamaño total de la precarga | Se reporta en KB, archivo por archivo. No hay nada precargado que la app no use |
| 5.4 | Crecimiento de `app.js` | Menos de 5 KB frente a antes de la fase |

### Puerta 6: actualizaciones

| # | Criterio | Pasa si |
|---|---|---|
| 6.1 | Primera instalación del service worker | La página **no** se recarga sola |
| 6.2 | Se recompila con la app abierta | Aparece "Hay una versión nueva de AuraCare". Sin pulsar nada, la página no se recarga |
| 6.3 | Pulsar "Actualizar" con un borrador de nota escrito | Recarga una sola vez, queda en la versión nueva (se ve en Más → compilación) y **el borrador sigue ahí** |
| 6.4 | Dos pestañas abiertas al actualizar | Las dos terminan en la versión nueva. Ninguna queda con archivos mezclados ni en blanco |

### Puerta 7: sesión y equipos compartidos

| # | Criterio | Pasa si |
|---|---|---|
| 7.1 | Cierre por inactividad en la app instalada | Funciona igual que en el navegador (se simula poniendo una hora antigua en `auracare_ultima_actividad`) |
| 7.2 | Abrir la app instalada sin red con una sesión vencida | No muestra datos de nadie. Pide ingresar cuando vuelva la red |
| 7.3 | Cerrar sesión en la app instalada | Vuelve al ingreso. Al reabrir la app, sigue pidiendo ingresar |

### Puerta 8: accesibilidad

| # | Criterio | Pasa si |
|---|---|---|
| 8.1 | Aviso de versión nueva y botón Instalar | Se usan con teclado, el lector de pantalla los anuncia y tienen foco visible |
| 8.2 | Contraste en Centro Día y Centro Noche | Mínimo 4,5:1 en textos y botones nuevos |
| 8.3 | Tamaño de los botones nuevos en celular | Mínimo 44 px de alto |

### Puerta 9: compatibilidad

| # | Criterio | Pasa si |
|---|---|---|
| 9.1 | Chrome en este computador | Puertas 1 a 8 |
| 9.2 | Edge en este computador | Instala, abre sin red, actualiza y `?sin-sw` funciona |
| 9.3 | Ancho de celular (DevTools, 390 px) | Menú Más, aviso de versión e instrucciones de instalación sin recortes |
| 9.4 | Un navegador sin service worker (ventana privada de Firefox, si se instala) | La app funciona normal, sin errores. Hoy Firefox no está instalado: queda como **no verificado** |

**Quedan para después de la aprobación de Gael** (necesitan el sitio publicado y equipos reales): Android con Chrome, iPhone con Safari y la semana de observación.