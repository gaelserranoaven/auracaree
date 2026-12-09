# Fase H (app instalable): informe de las puertas de calidad

**Fecha:** 2026-12-09 · **Rama:** `feature/prelanzamiento` · **Estado:** probado solo en este computador. **Nada está publicado.**

Este informe responde a la sección 12 de `docs/fase-h-pwa-arquitectura.md`: una fila por criterio, con su evidencia. Según esa sección, lo que no se pudo verificar cuenta como "no pasa".

## Resumen

- De 43 criterios: **32 pasan completos**, **8 pasan con una salvedad** (una parte de la condición no se pudo ejecutar aquí) y **3 no se cumplen o quedan a medias**. Corrido en Chrome 158 y Edge 158.
- **La puerta principal (desinstalación y recuperación) pasa**, salvo las capturas de pantalla pendientes de 1.7. Incluye el peor caso: con un service worker dañado que dejaba la app en blanco, el equipo se recuperó solo al volver a abrir la app.
- **1 criterio no se cumple:** `app.js` creció 6,1 KB y el tope era 5 KB (5.4).
- **2 criterios quedan sin verificar:**
  - las capturas de pantalla de "borrar los datos del sitio" para la guía de soporte (1.7);
  - un navegador sin service worker, porque Firefox no está instalado (9.4).
- **Instalar y desinstalar con el diálogo real de Chrome sí se probó** (1.1, 1.2 y 2.4), en un perfil desechable. En Edge no.
- **Las 8 salvedades.** Según la regla de la sección 12, lo no verificado cuenta como "no pasa"; aquí va aparte para que se vea qué falta exactamente:
  - 2.2 usó una sesión inventada, sin ingresar con una contraseña real;
  - 2.4 abrió el diálogo real de Chrome, pero no desde el botón de la app;
  - 7.1 a 7.3 se probaron en una pestaña, no en la ventana de la app instalada;
  - 8.1 no se probó con un lector de pantalla real;
  - 9.1 y 9.2 arrastran las anteriores, y en Edge no se probó la instalación real.

## Cómo se probó

- `node tools/puertas-pwa.mjs` y `node tools/puertas-pwa.mjs --navegador edge`. El banco arma el sitio igual que GitHub Pages, lo sirve en local con el mismo `Cache-Control` y maneja un navegador real sin ventana.
- **No se tocó la base del piloto.** El navegador no puede resolver `*.supabase.co` y las respuestas de la base son inventadas. No se usaron contraseñas. El banco anota cualquier intento de escritura: hubo cero.
- Corrida final: 36 pasan, 0 no pasan y 1 manual, en cada navegador. Las capturas y los resultados están en `_evidencia/fase-h/chrome/` y `_evidencia/fase-h/edge/` (carpeta local, fuera de git; se regenera con `--salida`).
- `npm run build && npm test`: 92 de 92, sin pruebas omitidas, en los dos estados (normal y `npm run sw:apagar`).
- **Instalación real en Chrome 158**, con ventana visible y un perfil desechable: el diálogo propio de Chrome se manejó con la API de accesibilidad de Windows. Se instaló dos veces y se desinstaló de las dos formas, con el botón "Desinstalar" de la ventana de la app (la ruta por el menú ⋮ no se ejercitó). Al terminar no quedó ningún acceso directo ni entrada de programa en el equipo. Lo observado, paso a paso, está en `_evidencia/fase-h/instalacion-real-chrome.txt`.
- Después de la primera corrida se ajustó el service worker (ver `docs/CHANGELOG.md`) y **se repitieron todas las puertas**, no solo las afectadas.

## Puerta 1 (principal): desinstalación y recuperación

| # | Resultado | Evidencia |
|---|---|---|
| 1.1 | Pasa | Desinstalación real en Chrome marcando "Quitar los datos de esta app de Chrome": quedan 0 service workers, 0 cachés y 0 claves guardadas. La dirección web vuelve a abrir en el navegador |
| 1.2 | Pasa | Desinstalación real en Chrome sin marcar la casilla (viene desmarcada): se quita el acceso directo, pero quedan el service worker, la caché y lo guardado por el sitio. Al instalar de nuevo, la app encontró esos datos. `OPERACION.md` pide cerrar sesión antes de desinstalar en equipos compartidos |
| 1.3 | Pasa | Tras `?sin-sw`: 0 service workers y 0 cachés; tras 2 recargas, igual. `?con-sw` lo vuelve a instalar y borra la marca |
| 1.4 | Pasa | Con una pestaña abierta: 0 service workers, 0 cachés y 1 recarga automática. En la segunda visita sigue sin service worker. Al abrir la app de nuevo: 1 recarga y sin bucle |
| 1.5 | Pasa | El service worker dañado dejó la app en blanco. Tras publicar el interruptor y abrir la app: app visible, sin recarga manual, 0 service workers y 0 cachés |
| 1.6 | Pasa | Con `npm run build` el service worker normal se instala otra vez. `npm test` pasa en los dos estados (92 de 92) |
| 1.7 | **Pasa a medias** | Tras borrar los datos del sitio no queda nada y la app abre normal. Los pasos están en `OPERACION.md`, pero **faltan las capturas** |

## Puerta 2: funcionamiento principal

| # | Resultado | Evidencia |
|---|---|---|
| 2.1 | Pasa | 92 de 92, 0 omitidas |
| 2.2 | Pasa con salvedad | Con y sin service worker: abre con sesión y recorre los 11 módulos sin errores en la consola. La sesión es inventada: **no se probó el ingreso con una contraseña real** |
| 2.3 | Pasa | 0 errores de instalabilidad y 0 errores del manifest, según DevTools |
| 2.4 | Pasa con salvedad | Instalación real en Chrome: el diálogo "Instalar la app" muestra AuraCare, se instala, crea el acceso directo en el menú Inicio y la app abre en ventana propia (`display-mode: standalone`). El diálogo se abrió con el aviso real de Chrome, pedido directamente; el botón de Mi perfil se probó aparte, con el aviso simulado. No se revisó el ícono a la vista |
| 2.5 | Pasa | La landing, `privacidad.html`, `terminos.html` y la 404 quedan libres del service worker |

## Puerta 3: conexión

| # | Resultado | Evidencia |
|---|---|---|
| 3.1 | Pasa | Sin red abre "Sin conexión a internet", con botón de reintentar (`sin-conexion.png`) |
| 3.2 | Pasa | Aparece "Sin conexión a internet: los cambios NO se guardarán…" y se quita al volver la red |
| 3.3 | Pasa | Con 560 ms de demora por petición y 1,6 Mbps, la app quedó lista en menos de 1 segundo y ninguna petición quedó colgada |
| 3.4 | Pasa | Con internet y sin base de datos: pantalla "No se pudo cargar AuraCare" |
| 3.5 | Pasa | 110 peticiones a la base observadas; 0 servidas por el service worker |

## Puerta 4: ciberseguridad y privacidad

| # | Resultado | Evidencia |
|---|---|---|
| 4.1 | Pasa | Una sola caché, `auracare-carcasa-<versión>`, con 17 de 17 archivos esperados, también después de usar la app con sesión |
| 4.2 | Pasa | `git diff` frente a antes de la fase: el CSP es idéntico. 0 violaciones de CSP en toda la corrida |
| 4.3 | Pasa | `tests/pwa.test.mjs`: sin la URL del backend, sin `importScripts` y solo escribe en la caché al instalar |
| 4.4 | Pasa | Tras cerrar sesión no queda el token y la caché solo tiene la carcasa |
| 4.5 | Pasa | Ningún otro dominio contactado: solo el sitio y la base de datos |
| 4.6 | Pasa | `npm audit --omit=dev`: 0 vulnerabilidades |
| 4.7 | Pasa | Tres revisiones independientes (Fases B a F, Fase H y los ajustes posteriores): ningún hallazgo alto ni medio. Las tres notas bajas están más abajo |
| 4.8 | Pasa | `privacidad.html` nombra la caché y la clave `auracare_sin_sw`; las pruebas de inventario pasan |

## Puerta 5: optimización

| # | Resultado | Evidencia |
|---|---|---|
| 5.1 | Pasa | Lighthouse 13.6.0 móvil, 3 corridas por medición. Antes de la fase: 100, 97 y 97 (mediana 97). Con la fase, anoche: 100, 96 y 96 (mediana 96). Con la versión final, hoy: 100, 100 y 100. Accesibilidad 100 en todas. El pintado principal salta entre unos 0,76 s y unos 2,6 s de una corrida a otra, y de ahí sale la diferencia de puntaje; **la causa de ese salto no está establecida** |
| 5.2 | Pasa | Chrome: primer pintado 252 ms en la primera visita y 48 ms en la segunda. Edge: 220 ms y 60 ms. En la segunda visita, 0 KB por red |
| 5.3 | Pasa | 17 archivos, 881,5 KB (tabla abajo). Todo archivo fijo lo nombra la página o el manifest. **El criterio automático cambió:** antes exigía ver cada archivo pasar por el service worker, pero el favicon y los íconos los pide el navegador por su cuenta |
| 5.4 | **No pasa** | `app.js` pasó de 586.663 a 592.880 bytes: **+6,1 KB** (+2,2 KB comprimido). El tope era 5 KB |

Precarga, archivo por archivo:

| Archivo | KB | En la corrida |
|---|---|---|
| `src/dist/app.js` | 579,0 | Lo sirvió el service worker |
| `src/dist/chunks/universal-*.js` (importar Excel) | 63,2 | Bajo demanda; no se pidió |
| `src/dist/app.css` | 53,4 | Lo sirvió el service worker |
| 4 fuentes latinas (Plex Sans, Sora, Plex Mono 500 y 600) | 107,3 | Las sirvió el service worker |
| 4 fuentes de latino extendido | 72,5 | Bajo demanda; no se pidieron |
| `icons/icon-192.png`, `favicon.svg`, `favicon-32.png` | 3,7 | Los dos primeros, del service worker; el de 32 px no lo pidió el navegador |
| `src/index.html`, `manifest.webmanifest`, `chunk-*.js` | 2,4 | La página va por red primero; el resto, del service worker |

## Puerta 6: actualizaciones

| # | Resultado | Evidencia |
|---|---|---|
| 6.1 | Pasa | Service worker activo y una sola carga de la página |
| 6.2 | Pasa | Aparece "Hay una versión nueva de AuraCare" y hay 0 recargas sin pulsar, en dos pestañas |
| 6.3 | Pasa | 1 recarga, queda en la versión nueva (comprobado por el `?v=` cargado, no leyendo el menú Más) y el borrador sigue ahí |
| 6.4 | Pasa | La segunda pestaña no se recarga sola, conserva el aviso y al actualizar queda en la versión nueva |

## Puerta 7: sesión y equipos compartidos

Probado en una pestaña del navegador, no en la ventana de la app instalada. En computador y Android comparten lo guardado; en iPhone no.

| # | Resultado | Evidencia |
|---|---|---|
| 7.1 | Pasa con salvedad | Con la última actividad hace 21 minutos: vuelve al ingreso y borra la sesión |
| 7.2 | Pasa con salvedad | Sin red y con la sesión vencida: pantalla de ingreso, sin datos de nadie, con el aviso "AuraCare necesita internet para ingresar" |
| 7.3 | Pasa con salvedad | Cerrar sesión vuelve al ingreso; al reabrir sigue pidiendo ingresar |

## Puerta 8: accesibilidad

| # | Resultado | Evidencia |
|---|---|---|
| 8.1 | Pasa con salvedad | Botón nativo, foco visible con teclado (contorno de 3 px) y `role="status"`. **No se probó con un lector de pantalla real** |
| 8.2 | Pasa | De día: texto 5,56:1 y botón 6,5:1. De noche: texto 6,51:1 y botón 4,88:1 |
| 8.3 | Pasa | Actualizar 44 px; Instalar 48 px en el menú Más y 44 px en Mi perfil |

## Puerta 9: compatibilidad

| # | Resultado | Evidencia |
|---|---|---|
| 9.1 | Pasa con salvedad | Chrome 158: puertas 1 a 8 con las salvedades de arriba |
| 9.2 | Pasa con salvedad | Edge 158: los mismos 36 criterios automáticos. **La instalación con el diálogo real no se probó en Edge**, solo en Chrome |
| 9.3 | Pasa | A 390 px nada desborda en el aviso, el menú Más ni Mi perfil. En el ingreso, la franja termina en 63 px y la tarjeta empieza en 120 px (`celular-*.png`) |
| 9.4 | **Sin verificar** | Firefox no está instalado. En código, sin soporte de service worker la app no registra nada (`decidirArranque`, con prueba) |

## Notas de las revisiones de seguridad

Ningún hallazgo alto ni medio. Tres notas bajas sobre los ajustes:

1. **Mitigada, sin ejercitar.** Si se corta el banco de puertas a la mitad, la app puede quedar compilada con el interruptor apagado, un estado que pasa las pruebas. Ahora, al cortarlo con Ctrl+C o al cerrar la consola, recompila en estado normal; ese camino no se probó, y si el proceso se mata a la fuerza no corre. La guarda de fondo es el `npm run build` que `OPERACION.md` pide antes de publicar.
2. **Queda como límite conocido.** Si se revierte el commit de una compilación ya publicada (en vez de compilar de nuevo), un equipo puede perder los archivos guardados hasta el siguiente intento. Con internet la app sigue funcionando. `OPERACION.md` ahora dice que no se vuelve atrás revirtiendo.
3. **Queda como límite conocido.** Una compilación de `npm run dev` hecha encima del estado de emergencia pasa las pruebas. `OPERACION.md` ahora dice que antes de publicar va siempre un `npm run build` completo.

## Decisiones para Gael

1. **El tope de 5 KB (5.4).** El crecimiento es código propio de la fase: registro, aviso de versión, instalación y las dos salidas de emergencia. Recomiendo aceptar 6,1 KB (1 % de `app.js`, 2,2 KB comprimido). Recortarlo obligaría a sacar parte de las salidas de emergencia.
2. **Publicar.** Tras el visto bueno siguen los pasos de la sección 9 de la arquitectura: publicar en `master`, probar en un Android y un iPhone reales, y una semana de observación con el interruptor listo.
