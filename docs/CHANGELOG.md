# AuraCare - Complete Changelog

## [Sin publicar]

### Base de pruebas y bandeja de eventos (2026-12-27)
Nada de esto se aplicó en el proyecto de Supabase. La app solo cambia por la migración 12 (lectura de notas del SuperAdmin y su frase en Auditoría); lo demás son pruebas y migraciones.
- **Base de pruebas en memoria** (`tests/db/`, PGlite): se arma con las migraciones del repositorio y datos ficticios (dos sedes, una persona por rol). Corre con `npm test`, también antes de publicar.
- **Migraciones recuperadas** del historial de Supabase: `00_esquema_inicial.sql` y `04a_habilitar_rls_tablas_nuevas.sql`. Con ellas la base se reconstruye solo con el repositorio.
- **Pruebas nuevas**: aislamiento entre sedes por rol (tablas y funciones, con lista fija de reglas), tabla `alertas` (valores límite, rangos propios, quién atiende), registros sellados y eventos.
- **Migración 10, sin aplicar** (`10_eventos_soporte.sql`): bandeja de eventos para Aura Soporte. Falta decidir cómo se conecta Aura Soporte y quién escribe cada evento.
- **Migración 11, sin aplicar** (`11_registros_clinicos_sin_borrado.sql`): entregas, actas y recibos de turno ya no se pueden vaciar; las alertas no se borran ni se vacían; y existe la nota aclaratoria (`notas.aclara_a`), que apunta a la nota que corrige sin tocarla. El sello de las notas existentes no cambia. Aún no hay pantalla para escribir la aclaratoria.
- **Migración 12, sin aplicar** (`12_lecturas_superadmin.sql`, 2026-12-30): el SuperAdmin ya no lee la tabla de notas directo; las pide a `notas_super`, que entrega las notas y deja en la auditoría quién, cuándo, qué sede, qué filtro y cuántas (nunca el texto). La app ya usa esa función cuando existe y lee como antes cuando no, así que funciona antes y después de aplicarla. La Auditoría muestra estas lecturas («consultó 12 notas clínicas del…»). Límites: solo cubre notas; no cubre el SQL Editor ni la clave de servicio; al SuperAdmin ya no le llegan en vivo las notas de otras personas.
- **Hueco conocido**, escrito como prueba `todo`: un intento rechazado de editar una nota no queda registrado. Falta decidir la vía, que tiene que ser externa a la transacción rechazada.

### Ajustes tras la demostración (2026-12-26)
Publicado en `master` y migración 08 aplicada el 2026-12-26. Pendiente: probar con cuentas reales.
- **Listas desplegables propias** (`Selector.jsx`): sede con cupos ocupados, buscador en listas largas, teclado completo y, en celular, una hoja que sube desde abajo.
- **Asistencia**: "Asistió / No asistió" con motivo. Nadie firma en pantalla; el PDF deja la columna Firma en blanco porque el formato oficial se firma a mano. Los registros anteriores de "firma" y "no firma" cuentan como presentes.
- **Profesional a cargo**: se elige del equipo de la sede. "Otra persona" queda para talleristas sin cuenta.
- **Registro SDIS**: rangos clínicos de cada persona y registro mensual con el mismo formato del diario, para todas las personas o para una.
- **Dotación**: exportación a PDF de las secciones 1 (por mes) y 4.
- **Inventario** (SuperAdmin y Administrador de Sede): existencias, mínimos, entradas, salidas, bajas y conteo físico. Las entregas descuentan solas y no se puede entregar lo que no hay. Un elemento sin control de existencias se comporta como antes. La alerta empieza en las últimas 5 unidades (se puede cambiar por elemento) y permanece mientras falten. Los dos roles pueden agregar elementos nuevos.
- **Auditoría en lenguaje corriente**: quién, qué y de qué valor a cuál. No muestra datos de salud.
- **Crear cuenta**: el botón dice qué falta en vez de quedar gris, y el error explica el motivo.
- **Verificación en dos pasos** opcional en Mi perfil, exigida por la base (aal2) a quien la activa cuando se aplique la migración 08.
- **Impresos**: las tablas largas ya no se cortan, el pie numera las páginas y el encabezado usa el memorando vigente del formato (20/03/2026).
- **«Descargar la app»** en la página de inicio: lleva al ingreso con el botón de instalar del navegador (no hay `.exe` ni tienda). Sin publicar todavía.
- **Función `crear-usuario`** redesplegada el 2026-12-26 (versión 3).
- **Migración 08** (`supabase/migrations/08_…sql`), **aplicada el 2026-12-26** después de publicar: además de lo anterior, bloquea los datos mientras la clave sea temporal, valida rangos clínicos, cierra la lista de lecturas que puede anotar la app, retira permisos sobrantes e indexa las claves foráneas.

### Pre-lanzamiento, Fase H: app instalable (PWA), probada solo en este computador
- **AuraCare se puede instalar** como aplicación en Chrome y Edge (computador y Android). En iPhone y iPad, Mi perfil muestra los pasos de Safari. El botón "Instalar AuraCare" está en Mi perfil y en el menú Más.
- **Lo que queda guardado en cada equipo es solo la carcasa**: código, estilos, fuentes e íconos (17 archivos, unos 880 KB). El service worker (`src/sw.js`) lo genera `build.mjs` desde `tools/sw-plantilla.js` con la lista exacta de `src/dist`.
  - Nunca toca peticiones a otro origen (Supabase) ni escrituras, y no guarda nada mientras la app se usa.
  - Sin internet la app abre y dice "Sin conexión a internet"; no deja trabajar.
  - El CSP de `src/index.html` no cambió.
- **Versión nueva sin recargas sorpresa.** Aparece la franja "Hay una versión nueva de AuraCare" con el botón Actualizar. La app nunca se recarga sola, y el borrador de una nota a medio escribir se conserva al actualizar.
- **Dos salidas de emergencia**, documentadas en `docs/OPERACION.md`:
  - `npm run sw:apagar` publica un service worker que se desinstala solo en todos los equipos;
  - abrir la app con `?sin-sw` lo desinstala en un solo equipo (`?con-sw` lo revierte).
- **Ajustes tras la primera corrida de puertas:**
  - al instalarse, el service worker comprueba que la página descargada es de su misma versión; si no, descarta todo y reintenta después;
  - la lista de archivos se compara por dirección exacta, sin depender del encabezado `Vary` del servidor;
  - `npm run dev` compila sin service worker, para que uno viejo no tape los cambios al desarrollar;
  - en la pantalla de ingreso, la franja de versión nueva ya no tapa el formulario en celular.
- **Política de privacidad**: nombra los archivos guardados (`auracare-carcasa-…`) y la marca de soporte `auracare_sin_sw`.
- **`tools/puertas-pwa.mjs`**: corre las puertas de calidad en Chrome o Edge reales, con una base de datos inventada. No toca el piloto ni necesita contraseñas.
- **Pruebas** (72 → 92): `tests/pwa.test.mjs` ejecuta el código real del service worker en un navegador simulado y exige que la app y `src/sw.js` estén en el mismo estado (normal o apagado).
- **Verificado el 2026-12-09** (detalle criterio por criterio en `docs/fase-h-informe-puertas.md`): las puertas automáticas pasan en Chrome y Edge, incluido el peor caso de un service worker dañado que dejaba la app en blanco. Dos revisiones de seguridad sin hallazgos altos ni medios.
- **Sin verificar o sin cumplir:**
  - instalar y desinstalar con el diálogo real en Edge (en Chrome sí se probó, con un perfil desechable);
  - un Android y un iPhone reales, un lector de pantalla real y un navegador sin service worker (Firefox no está instalado);
  - `app.js` creció 6,1 KB (2,2 KB comprimido) y el tope fijado era 5 KB;
  - las capturas de pantalla de "borrar los datos del sitio" para la guía de soporte.
- **Publicado el 2026-12-26** con el visto bueno de Gael. Quedan pendientes la prueba en celulares reales y la semana de observación.

### Pre-lanzamiento, Fase F: operación (guías y scripts; nada ejecutado contra el piloto)
- **Hallazgo (2026-12-08):** el proyecto Supabase `auracare` está **en pausa** (estado `INACTIVE`) y su dominio no resuelve. Mientras siga así, nadie puede ingresar a la app.
- **Monitor de disponibilidad** (`.github/workflows/monitor.yml`):
  - cada 30 minutos revisa la landing, la app y `auth/v1/health` de Supabase con la clave pública;
  - si algo falla, el workflow falla y GitHub avisa por correo;
  - probado en local: detecta la pausa actual (código `000`).
- **`scripts/respaldo.ps1`**: respaldo semanal con `pg_dump` de los esquemas `public`, `private` y `auth`.
  - Las credenciales salen de variables de entorno.
  - Se niega a guardar dentro del repositorio.
  - Comprueba con `pg_restore --list` que el archivo trae las tablas clave y deja un `.sha256` al lado.
  - La guía de restauración mensual está en un proyecto de pruebas.
- **`supabase/scripts/limpiar_demo.sql`** reemplaza el bloque del paso 6 de `OPERACION.md`, que tenía un riesgo sin documentar: borrar notas demo con notas reales después rompe para siempre la verificación de la cadena de esa sede.
  - El script primero diagnostica, sede por sede, si el borrado es seguro.
  - El borrado va comentado, en una transacción, y verifica la cadena antes del `commit`.
- **Los dos SQL deciden solos.** Cada borrado es un único bloque `do` que se detiene con error y no deja nada a medias si el resultado no cuadra (cadena rota o número de cuentas distinto), sin depender de un `commit` manual.
- **`pendientes_antiguos.sql` corregido.** Como cada solicitud nace con una fila `insert` en `auditoria`, la primera versión habría devuelto siempre cero filas. Ahora solo excluye a quien actuó o a quien un administrador ya modificó.
- **Quitado el bloque inseguro del paso 6** del checklist.
- **Sin probar contra una base real:**
  - el `pg_dump` de `respaldo.ps1` (solo se probaron sus guardias);
  - la guía de restauración, marcada `[PENDIENTE: probar]` (seguramente necesita restaurar antes `auth.users`);
  - los SQL;
  - el monitor con Supabase en línea (solo se vio fallar).
- **`docs/OPERACION.md`**: guías nuevas de Monitoreo, Respaldos (incluida la prueba de restauración), Search Console y Bing, HTTPS y Limpieza.
- **Pruebas** (69 → 72): `tests/operacion.test.mjs` comprueba:
  - que el script de respaldo no trae credenciales;
  - que el SQL de limpieza no tiene ninguna sentencia que modifique datos sin comentar;
  - que el monitor solo usa la clave pública.

### Pre-lanzamiento, Fase E: "Solicitar acceso" con antispam y confirmación
- **Pantalla "Solicitud recibida"**. Antes, al enviar la solicitud, aparecía un aviso que se iba solo y el formulario volvía a "Iniciar sesión", sin explicar qué seguía. Ahora una pantalla dice:
  - que todavía no hay acceso a nada;
  - que hay que confirmar el correo, si Supabase lo pide;
  - que un administrador del centro revisa la solicitud y asigna sede, jornada y rol;
  - que después se ingresa con la contraseña recién creada;
  - qué hacer si el correo ya tenía cuenta (Supabase no lo revela, para no exponer quién tiene cuenta).
  No promete plazos. El título recibe el foco y la región se anuncia (`role="status"`).
- **Antispam en el navegador**, con la decisión en `revisarEnvio` (`src/lib/util.js`). Es una defensa débil, que complementa a la de Supabase:
  - **Campo trampa** fuera de la vista, del teclado (`tabindex=-1`), del lector de pantalla y del autocompletado. Si llega lleno, se muestra "Solicitud recibida" sin llamar a Supabase.
  - **Tiempo mínimo** de 3 segundos desde que se abre el formulario. Si se envía antes, se pide reintentar y no se finge éxito, porque puede ser una persona con autocompletado.
- **CAPTCHA preparado y apagado** (`src/lib/captcha.js`, componente `Captcha.jsx`), para Cloudflare Turnstile o hCaptcha.
  - Con el proveedor en `null` no se pinta nada, no se carga ningún script de terceros y el CSP no cambia.
  - Al activarlo, la casilla aparece en *Iniciar sesión* y en *Solicitar acceso*, porque Supabase exige el token en los dos.
  - El token se pide de nuevo tras cada intento fallido.
  - Los errores de CAPTCHA de Supabase se explican en español.
  - Los pasos de activación, en orden seguro (primero la app, después Supabase), están en `docs/OPERACION.md`.
- **`supabase/scripts/pendientes_antiguos.sql`** (propuesta, no ejecutada). Lista las cuentas `pendiente` antiguas sin ningún rastro en la plataforma; la antigüedad es un parámetro. El borrado va comentado y opera sobre `auth.users`.
- **Pruebas** (58 → 69): `tests/solicitud.test.mjs` y nuevas pantallas en el humo. Cubren:
  - las dos señales antispam y que solo la trampa finge éxito;
  - el campo trampa fuera del teclado y del autocompletado;
  - la pantalla de confirmación, en sus dos variantes y sin plazos;
  - que el CSP no abre orígenes de CAPTCHA mientras está apagado, y que al activarlo los permite y la política de privacidad nombra al proveedor;
  - que el token llega a `signInWithPassword` y `signUp`;
  - que el SQL no tiene ningún `DELETE` sin comentar.

### Pre-lanzamiento, Fase D: privacidad y términos públicos
- **`privacidad.html` y `terminos.html`**: páginas estáticas públicas (sin JavaScript, mismo diseño y CSP de la landing, indexables y en `sitemap.xml`), con el aviso visible "Borrador, pendiente de revisión jurídica". Antes, el único texto legal era un modal dentro de la app y el pie de la landing decía que los términos estaban "dentro de la aplicación".
  - La **política** identifica al responsable (Gael, persona natural, mientras se constituye la empresa; correo y teléfono tocables), explica los dos papeles (el centro es Responsable de lo que se registra en la plataforma y AuraCare es Encargado; AuraCare es Responsable del sitio y de los contactos comerciales) y describe qué datos se tratan y para qué, la autorización y los datos de salud, los derechos del titular, el procedimiento y los plazos de consultas (10 días hábiles + 5) y reclamos (15 + 8) de los artículos 14 y 15 de la Ley 1581, los proveedores (Supabase, GitHub Pages, WhatsApp), el almacenamiento en EE. UU., la seguridad, la conservación (incluido por qué las notas no se borran) y lo que la app guarda en el navegador, clave por clave.
  - Los **términos** cubren quién puede usar la plataforma, la cuenta personal, el uso correcto y la reserva, los registros sellados, que las alertas apoyan y no reemplazan el criterio clínico (y lo que AuraCare no hace hoy: medicamentos, alergias, contactos), la disponibilidad, la suspensión y la responsabilidad.
  - **Nada inventado:** 16 datos y decisiones faltantes van como `[PENDIENTE: …]` visibles. La lista, con su responsable (Gael, asesoría jurídica o contrato con cada centro), está en `docs/MOBILE-Y-PRIVACIDAD.md`, sección 9.
- **Pie de la landing**: enlaces a Política de privacidad, Términos de uso, `mailto:` y `tel:` (44 px de alto) e Ingresar. Las páginas legales llevan el mismo pie.
- **App**: el modal legal pasa a ser un resumen fiel con enlaces a las páginas públicas (se abren en otra pestaña para no perder una nota a medio escribir) y deja de nombrar a un cliente en un texto que es de la plataforma. El enlace del ingreso dice "Privacidad y términos de uso".
- **Aviso de almacenamiento**: ahora dice qué se guarda (sesión, última actividad, jornada elegida y el borrador de la nota en esa pestaña) y enlaza el inventario completo. Se quita el botón "Solo necesarias": todo lo que guarda la app es necesario, así que las dos opciones hacían lo mismo. Queda un solo botón, "Entendido". Quien ya respondió el aviso anterior no lo vuelve a ver.
- **Accesibilidad**: la pantalla de ingreso tiene su `<main>` y el aviso es una región con nombre (antes era un `dialog` que no era modal).
- **ADR-009** (`docs/adr/`): textos legales públicos como fuente única y aviso informativo en lugar de consentimiento.
- **Verificado**: Lighthouse móvil con 100 en Rendimiento, Accesibilidad, Buenas prácticas y SEO en las dos páginas nuevas; la app vuelve a 100 en Accesibilidad. Capturas revisadas a 500 px (índice, tablas, bloque de contacto y pie).
- **Pruebas** (50 → 58): `tests/legal.test.mjs` comprueba que las páginas son públicas, sin JavaScript, con canonical y en el sitemap; que llevan el aviso de borrador; que todo `[PENDIENTE: …]` es visible y no hay números de identificación escritos a mano; que los pies enlazan privacidad, términos, correo y teléfono; que los enlaces entre páginas llegan a secciones existentes; que **la política nombra cada clave `auracare_*` que usa el código** (falla si se agrega una sin documentar); y que la app enlaza las páginas públicas. `tests/smoke.test.mjs` cubre el aviso y el modal nuevos.

### Pre-lanzamiento, Fase C: rendimiento y fuentes propias
- **Fuentes servidas desde el sitio.** La landing, la 404 y la app clínica pedían las fuentes a Google Fonts, que recibía la IP de cada visita (también la del personal al ingresar). Ahora salen de paquetes de Fontsource (OFL 1.1, devDependencies): Geist y Geist Mono en `fonts/` (copiadas con `npm run fuentes`, `tools/fuentes.mjs`, porque la landing no tiene build) y Sora, IBM Plex Sans e IBM Plex Mono desde `src/fuentes.css`, que esbuild copia a `src/dist/fonts/` con hash en el nombre. Familias variables (un archivo cubre todos los pesos) salvo Plex Mono (500 y 600, como antes); subconjuntos latino y latino extendido, con `font-display: swap`. Las licencias de las cinco familias se publican en `fonts/LICENCIAS.txt`. Se ven igual que antes (capturas comparadas).
- **CSP más estricto, no más laxo**: en `index.html`, `404.html` y `src/index.html` sale `https://fonts.googleapis.com` de `style-src` y `font-src` pasa de `https://fonts.gstatic.com` a `'self'`. Se quitan los `preconnect`; la landing precarga su fuente principal.
- **Medición antes y después** en `docs/rendimiento-linea-base.md` (Lighthouse móvil, mediana de 3): el primer pintado baja de ~1,54 s a ~0,76 s en la landing y en la app; la app pasa de 94 a 97 en Rendimiento; ninguna página pide nada a terceros (salvo la app a Supabase). La app descarga 14 KB más de fuentes porque IBM Plex Sans va como archivo variable completo.
- **Contraste en Centro Noche**: el enlace "Términos, condiciones y política de privacidad" del aviso de almacenamiento quedaba en 1,29:1 de noche (usaba `--vital-suave`, casi transparente en ese tema, sobre el fondo azul fijo del aviso). Ahora va en blanco en las dos jornadas. Accesibilidad de la app: 96 → 100.
- **Análisis del bundle**: `npm run build -- --analizar` muestra el peso de cada salida por paquete. `read-excel-file` ya cargaba bajo demanda; los íconos de Phosphor (79,6 KB, cada uno con sus 6 pesos) y el `storage-js` de Supabase (22 KB, sin uso) se dejaron como están: el ahorro (~10 y ~6 KB comprimidos) no compensa el riesgo ni el mantenimiento hoy. Detalle en el informe.
- La plantilla de la imagen para compartir (`tools/og/og-imagen.html`, no se publica) usa las mismas fuentes locales.
- **Pruebas** (45 → 50): `tests/fuentes.test.mjs` comprueba que ningún archivo del sitio publicado nombra a Google Fonts, que los tres CSP tienen `font-src 'self'`, que cada `.woff2` pedido por `landing.css` y `dist/app.css` se publica, que el `preload` apunta a un archivo existente y que se publican las licencias.

### Correcciones tras la auditoría del 25-nov-2026 (sin tocar la base de datos)
- **"Agregar usuario" rechazaba correos válidos** desde el 2-oct-2026. El patrón de validación había perdido las barras invertidas (`\s` quedó como la letra `s` y `\.` como "cualquier carácter"), así que fallaba todo correo con una "s" antes de la arroba (`luisa.perez@…`, `jesus@gmail.com`) y varios dominios (`…@hotmail.es`). El validador pasa a `correoValido` en `src/lib/util.js`, con el mismo patrón de la Edge Function.
- **La sesión ya no sobrevive al cierre del navegador.** Los 20 minutos de inactividad solo se contaban con la página abierta: si alguien cerraba la pestaña sin "Cerrar sesión", la siguiente persona entraba con su nombre. Ahora la hora de la última actividad se guarda (`src/lib/sesion.js`, clave `auracare_ultima_actividad` en `localStorage`: solo una marca de tiempo) y se revisa al abrir, antes de cargar datos. Si pasó el límite, se cierra la sesión de ese navegador y se pide ingresar. Efecto al publicar: quien tenga una sesión abierta de la versión anterior tendrá que ingresar una vez más; el borrador de la nota se conserva.
- **Editor de rangos clínicos legible en celular** (Configuración y ficha). La rejilla de cinco columnas pasaba a dos sin reagrupar y los campos quedaban sin su encabezado: no se sabía cuál era "vigilancia mínima" y cuál "crítico". Ahora el nombre del parámetro ocupa la fila y debajo van sus cuatro campos, cada uno con su etiqueta y 44 px de alto. El editor es un solo componente (`RejillaRangos` en `ui.jsx`) y el lector de pantalla anuncia "TA sistólica mmHg, Vig. mín" en vez de "TA sistólica vMin".
- **Consultas que cortaban lo más nuevo.** La ficha pedía las primeras 500 notas de una persona y el panel las primeras 1.000 de la semana, en orden ascendente: al crecer la base se habrían dejado de ver las notas recientes sin ningún error. Ahora se piden de la más nueva a la más vieja y se ordenan al pintar (`enOrden` en `api.js`). Las pertenencias traen primero lo que sigue en custodia.
- **Textos que afirmaban más de lo que el sistema hace** (landing y README): "que nadie puede alterar" e "inalterables" pasan a "no se editan ni se borran desde la aplicación"; las secciones imprimibles del FOR-PSS-729 son la 5 y la 6 (la 1 y la 4 se registran, sin formato de impresión todavía); "Auditoría de cada consulta" pasa a "Registro de auditoría", sin el evento `verificar_cadena`, que no se audita; "rangos de la sede" pasa a "rangos configurados"; el ejemplo de dotación usa elementos y topes que sí existen; y el pie ya no dice "conforme a la Ley 1581" mientras la política pública esté en preparación. El README corrige además "6 roles" por 7.
- **Pruebas** (35 → 45): validador de correo con los casos que fallaban, límite de inactividad (incluido el almacenamiento bloqueado), guardia contra `orden ascendente + limit` en `api.js` y etiquetas del editor de rangos.
- **Pendiente de esta misma lista** (requiere una decisión o la base): columna de firma de la Sección 5, encabezado vigente del formato, pedir la contraseña actual para cambiarla y la migración 08a de endurecimiento.

### Pre-lanzamiento, Fase B: SEO técnico y vista previa al compartir
- **Encabezado de la landing**: `canonical`, `og:url`, `og:site_name`, `og:locale` (es_CO), `og:image` con tipo, tamaño y texto alternativo, y `twitter:card` (summary_large_image) con título, descripción e imagen. Los textos son los mismos de antes. Todas las URL absolutas usan `https://gaelserranoaven.github.io/auracaree/` y hay un comentario para cambiarlas al tener dominio propio.
- **Datos estructurados** (JSON-LD): `Organization` (nombre, URL, logo, Bogotá y el WhatsApp de ventas que ya está en la página) y `SoftwareApplication` (categoría salud, web, es-CO). Sin `aggregateRating`, `offers`, reseñas ni datos legales. El CSP sigue en `script-src 'none'`: un bloque JSON-LD es de datos y no se ejecuta; Lighthouse no registra errores de consola ni violaciones de CSP, así que **no se relajó el CSP**.
- **`robots.txt`** (permite todo, sin `Disallow: /src/` para que el buscador lea el `noindex` de la app, con la línea `Sitemap:`) y **`sitemap.xml`** (solo la landing; privacidad y términos se agregan en la Fase D). En un sitio de proyecto, `robots.txt` queda en `/auracaree/robots.txt` y los buscadores no lo leen hasta tener dominio propio: el sitemap se envía desde Search Console (Fase F).
- **`404.html`** con la marca (capítulo de noche, "Ir al inicio" e "Ingresar"), `noindex` y `<base href="/auracaree/">` para que sus rutas funcionen en cualquier ruta rota (cambiar a `/` con dominio propio).
- **Íconos** generados con `npm run iconos` (`tools/iconos.mjs`, `sharp` como devDependency): `favicon.svg`, 32 px, `apple-touch-icon` 180, 192, 512 y maskable 512 con la línea dentro de la zona segura. Enlazados en la landing, la 404 y **la app, que no tenía ícono**. Sirven también para la PWA (Fase H).
- **Imagen para compartir** `og/og-image.png` (1200×630, 26 KB): capítulo de noche con el titular y una nota sellada rotulada "Datos de ejemplo", renderizada con Chrome desde `tools/og/og-imagen.html` (no se publica).
- **Contraste**: el título de la ventana de ejemplo de la portada tenía 3,99:1 (texto de 12 px); pasa a ~5,4:1 mezclando las dos tintas del sistema.
- **Pruebas** (29 → 35): `tests/enlaces.test.mjs` comprueba anclas, rutas locales (incluida la `base` de la 404), `rel="noopener"` en `target="_blank"`, que las URL absolutas del sitio en canonical, og, JSON-LD, sitemap y robots apunten a archivos existentes, que el JSON-LD sea válido y sin reseñas ni precios, que la 404 tenga `noindex` y que la app tenga ícono.
- **Verificado** sirviendo `_site/` bajo `/auracaree/`: Lighthouse móvil de la landing con Rendimiento 93, Accesibilidad 100, Buenas prácticas 100 y SEO 92. El único fallo es `robots.txt` en la raíz del host local, la limitación del sitio de proyecto descrita arriba; en GitHub Pages esa raíz responde 404, que Lighthouse no cuenta como error. Sin desborde horizontal a 360, 390 y 414 px en la landing ni en la 404; una ruta inexistente muestra la 404 de marca.

### Pre-lanzamiento, Fase A: base y superficie pública (rama `feature/prelanzamiento`)
- **Estado inicial (2026-11-08)**: rama creada desde `master` en `3b2af1e`; versión 4.0.0; `npm test` con 23 pruebas en verde. El repositorio es **público** en GitHub y Pages servía el repo completo: `docs/OPERACION.md`, `ARCHITECTURE.md`, las migraciones SQL, las pruebas, el código fuente de `src/` y las capturas de `.impeccable/` respondían 200.
- **Publicación por lista permitida**: nuevo `.github/workflows/pages.yml`, que corre `npm ci` y `npm test` (si fallan, no publica) y sube solo lo que arma `tools/armar-sitio.mjs`: `index.html`, `landing.css`, `src/index.html` y `src/dist/`, más las páginas y recursos de fases siguientes cuando existan (`404.html`, `robots.txt`, `sitemap.xml`, `privacidad.html`, `terminos.html`, `fonts/`, `icons/`, `og/`, manifiesto y service worker). No compila: publica el `src/dist` versionado, igual que hoy. Requiere cambiar *Settings → Pages → Source* a *GitHub Actions*.
- Verificado en local sirviendo `_site/` bajo `/auracaree/`: la landing, la app, `dist/app.js`, `app.css` y los dos chunks responden 200; `docs/`, `supabase/`, `tests/`, `tools/`, `.impeccable/`, `*.md`, `package.json`, `build.mjs` y `src/*.jsx` responden 404.
- **Pruebas nuevas** (23 → 29): `tests/indexacion.test.mjs` (la landing no tiene `noindex`; `src/index.html` conserva `noindex, nofollow`; ningún HTML ni el bundle cargan analítica o píxeles) y `tests/sitio.test.mjs` (el sitio armado incluye landing y app, y no publica documentación, esquema, pruebas ni código fuente).
- **Corrección del workflow**: el primer run en GitHub falló en "Pruebas" porque usaba Node 20, que no expande el patrón `tests/**/*.test.mjs` de `npm test` (reproducido en local con Node 20: "Could not find tests/**/*.test.mjs"). Pasa a Node 24 (el mismo del equipo de desarrollo) y `package.json` declara `engines.node >= 22`. Al fallar las pruebas no se publicó nada: el piloto siguió con la versión anterior.
- **Deriva de documentación**: el README pasa de "17 pruebas" a 29, lista las migraciones 01–07 como aplicadas, documenta `tools/`, `.github/` y la publicación; `docs/versions/v3-4-features.md` queda marcado como histórico; `package.json` suma `npm run sitio`; `_site/` se ignora en git.

### Cambiado
- **Accesibilidad (revisión HIG)**: la pestaña activa del celular ya no depende solo del color; el anillo de foco y el badge de cifrado cumplen contraste; los textos de 10 a 10.5 px suben a 11 o 12 px.
- **Un color, un significado**: el azul `#1F4BE8` de la presentación es el acento de marca (botones primarios, selección, pestaña y menú activos, foco). El verde queda solo para estado: signos en rango, sello e integridad de la cadena.
- Los avisos de error y alerta quedan en pantalla hasta cerrarlos. Las confirmaciones usan diálogos propios con verbos específicos en lugar del `confirm` del navegador.
- **Celular, revisión con capturas reales**: la cabecera pasa de unos 270 px a unos 150 (logo y sede en una fila; perfil y salir quedan en Más), los indicadores del panel van en 2×2 y las alertas activas suben sobre la entrega de turno y las notas.
- **Estado clínico a la vista**: las tarjetas de Personas mayores muestran "Alerta crítica" o "En vigilancia" (con símbolo, texto y borde). El nombre y el cargo de quien tiene la sesión se ven en la barra superior (escritorio) y en la hoja Más (celular). "Cerrar sesión" se mantiene en rojo a propósito, para que se use con cuidado.
- **Selector de sede**: el nombre largo baja a 2 líneas en vez de cortarse; si tiene más de 20 caracteres, en el celular el selector pasa a su propia fila a todo el ancho. La barra superior del celular ya no repite el nombre de la sede. Con una cantidad impar de indicadores, el último ocupa todo el ancho.
- **Celular, página más ancha que la pantalla (Usuarios y Dotación)**: un correo largo en una tarjeta de usuario, o un selector con nombres largos, ensanchaba toda la página (~500 px en una pantalla de 390) y Safari reducía el zoom, dejando el encabezado más corto que el contenido. Las columnas de grid ahora pueden encogerse (`minmax(0, 1fr)`). Se revisaron las 12 pantallas a 360 y 390 px sin desborde.
- La hora de compilación aparece abajo en el menú Más del celular, y las URL de `dist/` llevan una versión para saltar la caché de GitHub Pages.
- **Nueva nota en el celular**: los signos vitales van en 2 columnas con el estado (en rango, vigilancia, crítico) debajo de cada campo, los rangos de referencia quedan plegados (abiertos en escritorio) y el botón "Guardar y sellar nota" queda fijo sobre la barra inferior. Si falta algo para guardar, el formulario lo dice (por ejemplo "Falta la descripción: 10 caracteres más"). Los botones primarios deshabilitados se ven grises y legibles en toda la app, y "Guardar rangos" ya no dice "0 cambio(s)".
- **Asistencia en el celular**: cada persona va en su bloque, con el nombre y la cédula arriba y "Firma / No firma" a todo el ancho debajo (44 px de alto); el motivo de "No firma" ocupa su propia línea. El encabezado muestra cuántas personas ya están registradas ("6 de 8 registradas"). "Firma" va en verde (positivo) y "No firma" en rojo (negativo). Los botones de exportar PDF usan un ícono en vez del carácter ⬇, que iOS dibuja como emoji.
- Sesión: aviso de 60 s antes del cierre por inactividad, que conserva el borrador de la nota; salir con una nota sin guardar pide confirmación.

### Añadido
- **Centro Día / Centro Noche**: el indicador de jornada de la barra superior ahora es un interruptor real. Por defecto sigue la hora de Bogotá; si se cambia a mano, vale en ese equipo hasta el próximo cambio de jornada (06:00 o 18:00).
- Tema visual **Centro Noche** (paleta oscura en toda la app; el formato SDIS se mantiene en blanco como el papel) y animación de cielo al cambiar: el sol se oculta y sale la luna, o al revés. Se omite con "reducir movimiento".
- **El centro elegido es la jornada registrada**: notas, actas y recibos quedan en Centro Día o Centro Noche según el interruptor (el servidor valida el valor; si no llega, usa la hora de Bogotá).
- **Recibir turno**: quien llega lee el acta pendiente y firma "Recibí turno", con observaciones opcionales; varias personas pueden firmar la misma acta y cada acta muestra quién la recibió. No se puede recibir un turno propio.
- **Entregar turno**: selector de jornada en el acta (para el turno noche que entrega pasadas las 06:00), cargo de quien firma y conteo de novedades de convivencia.
- **Rol Profesional Psicosocial**: entrega turno sobre sucesos con los usuarios, convivencia y novedades del servicio; registra notas (sin signos vitales), asistencia y actividades.
- Nuevo tipo de nota **Convivencia** (discusiones, conflictos entre usuarios).

- **Agregar usuario** (SuperAdmin): crea la cuenta ya activa con rol, sede y jornada, sin esperar la solicitud. Se muestra una clave temporal una sola vez y el primer ingreso obliga a crear una contraseña personal (Edge Function `crear-usuario`).
- **Suspender / reactivar sede** (SuperAdmin), con motivo. Las sedes nunca se eliminan: la base de datos lo bloquea y toda su información queda para auditoría.

### Cambiado
- **Gestión de usuarios** rediseñada: tarjetas con avatar, color por rol, estado, búsqueda y filtro por rol; los cambios de rol/sede/jornada se hacen en "Editar acceso" con etiquetas visibles y se guardan juntos (antes cada lista guardaba al instante). Las solicitudes pueden aprobarse o rechazarse.
- **Sin emojis**: avisos, recuadros y botones usan íconos de Phosphor (una sola familia, que también reemplaza los íconos dibujados a mano del menú). Los avisos tienen tipo (éxito, error, alerta, información, sello) y su ícono.
- Sin guiones largos en el texto visible, incluido el formato SDIS (casillas de jornada como [X] / [ ]).
- Migración `07_sedes_suspender_y_clave_temporal.sql`.
- Migración `06_centro_turnos_profesional.sql` (rol, tipo de nota, jornada elegida, tabla `recepciones_turno`, RLS).

## [v4.0.0] - 2026-09-26

### Seguridad
- Autenticación con **Supabase Auth** (JWT) en lugar del login por RPC propio; las cuentas nuevas quedan `pendiente` hasta que un SuperAdmin asigna rol, sede y jornada.
- **RLS por rol y sede** en todas las tablas (migración 04, ver `docs/OPERACION.md`); `anon` sin acceso; cierre de sesión por inactividad (20 min).
- Notas clínicas **selladas en el servidor** con hash SHA-256 encadenado por sede, inmutables (UPDATE/DELETE/TRUNCATE bloqueados) y verificables desde la app.
- Alertas, límites de dotación y validación de signos vitales se calculan en triggers de servidor.
- **Auditoría** de consultas a fichas, cambios de permisos, altas y configuración.
- Bundle local (React + Supabase) con **CSP estricta**: sin CDN, sin Babel en el navegador, sin `unsafe-eval`.
- Contraseñas: mínimo 10 caracteres con letras y números; cambio de contraseña desde el perfil; ya no existen contraseñas temporales compartidas.

### Corregido
- Se retiraron los claims falsos de "cifrado E2EE" e "inalterable" (no eran reales en 3.x).
- Fecha/hora en zona horaria de Bogotá (antes UTC: el día cambiaba a las 7 pm, en plena jornada noche).
- La jornada se deriva de la hora, no de un botón manual.
- Guardado con confirmación real: la UI ya no muestra "✓" cuando la BD falló.
- La firma de entrega de turno ahora persiste; el autor de dotación ya no está fijo en el código.
- Sparklines y último valor de signos reflejan las notas reales (antes no se actualizaban).
- Campo de escala de dolor (existía el interruptor pero no el campo).

### Añadido
- Egreso/reingreso y edición de personas mayores; rangos de alerta personalizados por persona (indicación médica).
- Devolución de pertenencias; lencería y observaciones al registrar custodia.
- Límites de dotación (por persona/mes y por unidad/mes) validados en cliente y servidor.
- Participación por actividad e impresión de actividades en la Sección 5.
- Registro SDIS por fecha y botón **Verificar integridad**.
- Historial de entregas de turno y resumen de turno.
- Tiempo real entre usuarios, aviso de desconexión, borrador de nota recuperable.
- Importación de Excel/CSV con validación de duplicados (`read-excel-file` en lugar de `xlsx` 0.18.5, con CVEs conocidos).
- 17 pruebas automatizadas y migraciones SQL versionadas.

### Retirado
- Carpeta `versions-historic/` (contenía credenciales en texto plano).
- Tabla `usuarios` y RPCs de login propio (migración 05, pendiente de aplicar).

## [v3.4.1] - 2026-09-16

### Added
- Persistencia real de datos vía Supabase (Postgres): sedes, residentes, notas, alertas, asistencias, actividades, entregas, pertenencias y usuarios ya no se pierden al recargar.
- Autenticación con contraseñas hasheadas (bcrypt) mediante función RPC `login_usuario`, en vez de comparación en texto plano en el cliente.
- Campo de contraseña en el formulario de autoregistro y en la invitación de usuarios desde Administración (antes las cuentas creadas por esos flujos no podían iniciar sesión: bug corregido).

### Fixed
- Se eliminó `USUARIOS_BD` y el resto de datos de ejemplo hardcodeados que exponían contraseñas en texto plano dentro del bundle JS enviado al navegador.
- El campo de contraseña del login ya no precarga un valor por defecto que causaba "contraseña incorrecta" al primer intento.
- Se eliminaron `src/main.js` y `src/styles.css`, archivos huérfanos que la documentación describía como el JS/CSS reales pero que `index.html` nunca referenciaba.

### Known Issues
- Las políticas RLS de las tablas operativas son abiertas (nivel demo) — pendiente Supabase Auth + RLS por rol antes de producción.

## [v3.4] - 2026-08-17

### Added
- Streamlined dashboard interface
- Enhanced CSS styling system
- Improved form validation UI
- Better accessibility features
- Optimized layout for larger displays

### Fixed
- Navigation consistency issues
- CSS media query improvements
- Form field responsiveness

### Known Issues
- Local storage only (no persistence between sessions)
- Single-user interface

---

## [v3.3.1] - 2026-08-10

### Fixed
- Minor UI bugs from v3.3
- CSS refinements

---

## [v3.3] - 2026-08-01

### Added
- New dashboard layout
- Enhanced data visualization
- Improved form styling

---

## [v3.2] - 2026-07-15

### Added
- Core dashboard functionality
- Patient management interface
- Basic scheduling module

---

## [v3.1] - 2026-07-01

### Added
- Initial platform structure
- Navigation framework

---

## [v3.0] - 2026-06-15

### Added
- Foundation release
- Basic HTML structure

---

**Note:** Detailed feature documentation available in `docs/versions/` directory.
