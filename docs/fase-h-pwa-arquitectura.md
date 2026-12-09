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

1. **Rama y local:** `npm run build && npm test`. Probar con `npx http-server -p 8000` en `http://localhost:8000/src/`:
   - instalar;
   - sin red (DevTools → *Offline*);
   - versión nueva y "Actualizar";
   - `?sin-sw`;
   - `npm run sw:apagar`.
2. **Revisión de Gael** del informe y de las capturas. **Nada se publica sin su visto bueno.**
3. **Publicación** en `master`. Probar en un Android real y en un iPhone real:
   - instalar;
   - iniciar sesión;
   - inactividad;
   - sin red;
   - actualizar con una nota a medio escribir.
4. **Una semana de observación** antes de dar la fase por cerrada. El interruptor está listo desde el día 1.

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
