# Guía de operación y puesta en producción

## Estado del backend (proyecto Supabase `auracare`)

| Migración | Estado | Contenido |
|---|---|---|
| 01 · auth, perfiles, helpers | ✅ aplicada | Tabla `perfiles`, esquema `private`, alta automática pendiente |
| 02 · esquema, rangos, dotación | ✅ aplicada | Columnas nuevas, `rangos_clinicos`, `elementos_dotacion`, hash de notas existentes |
| 03 · triggers de servidor | ✅ aplicada | Sellado de notas, alertas, límites, auditoría, inmutabilidad |
| 04a · RLS en tablas nuevas | ✅ aplicada | `alter table … enable row level security` |
| 04 · RLS por rol y sede | ✅ aplicada (28-sep-2026) | Elimina el acceso abierto `acceso_demo_*` y crea las políticas |
| 05 · retirar login legado | ✅ aplicada (28-sep-2026) | Borra `login_usuario`, `crear_usuario`, `actualizar_usuario`, `listar_usuarios` y la tabla `usuarios` |

> Estado de seguridad (28-sep-2026): sin políticas abiertas, `anon` sin acceso a tablas y sin el login legado. Único aviso pendiente del panel de Supabase: *Leaked password protection* (requiere plan Pro).

## Checklist para el lunes

1. **Aplicar migración 04** (arriba) y verificar en *Advisors → Security* que no queden alertas de RLS.
2. **Plan de Supabase**: pasar a **Pro** (sin pausa automática + respaldos diarios). El plan gratuito ya pausó este proyecto una vez y no respalda datos.
3. **Auth → Settings** (Supabase):
   - *Confirm email*: dejar **ON** solo si hay SMTP propio (el SMTP integrado envía ~2 correos/hora). Sin SMTP propio, desactivarlo: la aprobación del administrador sigue siendo el control de acceso.
   - *Minimum password length*: 10 · activar *Leaked password protection* (plan Pro).
   - *Site URL*: la URL final de GitHub Pages.
4. **Crear el primer SuperAdmin**: la persona entra a la app → *Solicitar Acceso* → crea su cuenta. Luego en SQL Editor:
   ```sql
   update public.perfiles set rol_id = 'superadmin', estado = 'activo', sede_id = '<sede>'
   where email = '<correo de la directora>';
   ```
   Desde ahí, el SuperAdmin aprueba al resto en **Gestión de Usuarios** (asigna rol, sede y jornada).
5. **Reasignar los usuarios del piloto**: cada persona se registra con su correo institucional y el SuperAdmin le asigna rol, sede y jornada según la lista que entrega el mantenedor (no se versiona aquí para no publicar datos de personal en un repositorio público).
6. **Limpiar datos de demostración** (4 residentes, 2 notas, 1 alerta, etc.) con `supabase/scripts/limpiar_demo.sql`, nunca con un borrado a mano: borrar notas demo con notas reales después rompe la cadena de integridad de la sede. Ver "Limpieza de datos de demostración" más abajo. Hacerlo UNA vez, con confirmación de la Fundación, respaldo previo y el equipo informado.
7. **Validación médica de rangos** (Configuración → Rangos clínicos generales) y **revisión jurídica** del texto de términos y tratamiento de datos.
8. **Prueba de humo con dos usuarios**: nota con signos críticos → aparece alerta en el otro equipo (tiempo real) → *Verificar integridad* → imprimir Sección 6.

## Operación diaria

- **Nuevo empleado**: se registra → SuperAdmin lo aprueba con rol/sede/jornada.
- **Baja de empleado**: *Gestión de Usuarios → Suspender* (no se borra: se conserva la autoría de sus notas).
- **Olvidó su contraseña**: usar *Auth → Users → Send password recovery* en el panel de Supabase (requiere SMTP) o restablecerla desde el dashboard.
- **Corrección de una nota**: se escribe una nota nueva que la aclare; las notas no se editan.
- **Auditoría**: menú *Auditoría* (SuperAdmin/Auditor).
- **Integridad**: *Registro SDIS → Verificar integridad* recalcula la cadena de la sede; si marca una nota, reportarlo de inmediato.

## Solicitudes de acceso: antispam y CAPTCHA

"Solicitar acceso" es público: cualquiera puede crear una cuenta **pendiente** (sin acceso a datos). Defensas de hoy, en el navegador:

- **Campo trampa**: un campo oculto que una persona no ve. Si llega lleno, la app muestra "Solicitud recibida" sin crear nada.
- **Tiempo mínimo**: si se envía menos de 3 segundos después de abrir el formulario, se pide reintentar (no se finge éxito, porque podría ser una persona con autocompletado).

Un programa que ejecute JavaScript salta las dos. La defensa real está en Supabase: **límites de intentos** y **CAPTCHA**.

### Límites de intentos (hacer ya)

*Supabase → Authentication → Rate Limits*: revisar los límites de registro e inicio de sesión por IP. Bajarlos a lo que un centro necesita de verdad (pocas solicitudes por hora).

### Activar el CAPTCHA (cuando se elija proveedor)

La app ya está preparada para **Cloudflare Turnstile** o **hCaptcha**. Está apagado en `src/lib/captcha.js`.

> **El orden importa.** Con el CAPTCHA encendido en Supabase, Supabase exige el token **también para iniciar sesión**. Si se enciende allí antes de publicar la app con el CAPTCHA, **nadie del piloto puede ingresar**. Primero la app, después Supabase.

1. Crear el sitio en el panel del proveedor, con el dominio `gaelserranoaven.github.io` (y el propio, cuando exista). Anotar la **clave del sitio** (pública) y la **clave secreta**.
2. En `src/lib/captcha.js`: `export const CAPTCHA = { proveedor: 'turnstile', sitekey: '<clave del sitio>' };` (o `'hcaptcha'`).
3. En el CSP de `src/index.html`, agregar **solo** los orígenes del proveedor elegido (están en `PROVEEDORES[...].csp` del mismo archivo):
   - Turnstile: `script-src` y `frame-src` con `https://challenges.cloudflare.com`.
   - hCaptcha: `script-src`, `frame-src`, `style-src` y `connect-src` con `https://hcaptcha.com https://*.hcaptcha.com`.
   Hoy no hay `frame-src`: al agregarlo, escribir `frame-src https://…` (lo demás sigue cayendo en `default-src 'self'`).
4. En `privacidad.html`, sección de proveedores: agregar al proveedor por su nombre (Cloudflare Turnstile o hCaptcha), qué recibe (IP y señales del navegador al ingresar o solicitar acceso) y su política. **La prueba `tests/solicitud.test.mjs` falla si el CAPTCHA está activo y la política no lo nombra, o si el CSP no lo permite.**
5. `npm run build && npm test`, probar en local que aparece la casilla en *Iniciar sesión* y en *Solicitar acceso*, y publicar.
6. Comprobar en el sitio publicado que se puede ingresar (el token se envía aunque Supabase todavía no lo pida).
7. Solo entonces: *Supabase → Authentication → Attack Protection → Enable CAPTCHA protection*, elegir el proveedor y pegar la **clave secreta**.
8. Volver a ingresar en el sitio publicado y hacer una solicitud de prueba.

**Para desactivarlo**: primero en Supabase (paso 7 al revés), después en la app (pasos 2 y 3).

### Depurar solicitudes pendientes antiguas

`supabase/scripts/pendientes_antiguos.sql` (**propuesta, no ejecutada**). Lista las cuentas `pendiente` con más de N días que no dejaron ningún rastro (notas, alertas, turnos, auditoría…). El borrado viene comentado. Antes de usarlo:

1. Decidir el criterio (N días).
2. Tener un respaldo reciente.
3. Revisar la lista a mano: una solicitud antigua puede ser de alguien real que nadie aprobó.

Borra sobre `auth.users`, no sobre `perfiles`: así no quedan cuentas de Auth que todavía puedan iniciar sesión.
## Monitoreo

`.github/workflows/monitor.yml` revisa cada 30 minutos la landing, la app y Supabase Auth (`/auth/v1/health`, con la clave pública). Si algo no responde, el workflow falla.

1. Funciona desde que llega a `master` (los workflows programados solo corren en la rama principal). Para probarlo a mano: *Actions → Monitor de disponibilidad → Run workflow*.
2. Para recibir el aviso: *GitHub → Settings → Notifications → Actions* → marcar el correo para *failed workflows*. Llega a la cuenta dueña del repositorio. Si debe llegar a alguien más, ese alguien necesita acceso al repositorio o un monitor externo (UptimeRobot o similar, con las mismas tres URL).
3. Límites: GitHub puede retrasar el cron varios minutos y **desactiva los workflows programados tras 60 días sin actividad** en el repositorio; se reactivan en la pestaña *Actions*.
4. Si falla "Supabase Auth" con código `000`, el dominio del proyecto no existe: casi siempre es un **proyecto en pausa** (plan gratuito). *Dashboard → proyecto → Restore project*. La solución de fondo es el plan Pro.

## Publicar los ajustes del 26 de diciembre

1. Publicar la app (unir la rama a `master`) y comprobar que abre.
2. Aplicar `supabase/migrations/08_inventario_auditoria_y_endurecimiento.sql`. Va en una sola transacción: si algo falla, no cambia nada.
3. Crear una cuenta de prueba en Usuarios, entrar con la clave temporal y cambiarla.
4. Registrar un conteo en Inventario y una entrega en Dotación; las existencias deben bajar.
5. Volver a desplegar la función `crear-usuario` (acepta `localhost:3000` y deja el motivo de los fallos en el registro).

### Primera activación de la verificación en dos pasos

Pruébala primero con una cuenta de prueba, no con el único SuperAdmin: con la migración 08, quien la activa no ve ningún dato sin el código. Activa, cierra sesión, entra con el código y solo entonces actívala en las cuentas reales. Falta probarla contra el Supabase real.

### Alguien perdió el celular de la verificación en dos pasos

Confirma la identidad por un canal conocido. En el panel de Supabase, abre **Authentication → Users**, elige a la persona y retira su factor de MFA. Al entrar de nuevo podrá activarlo en otro celular. Conviene que haya dos SuperAdmin, para que uno pueda ayudar al otro.

## Respaldos

1. **Plan Pro** de Supabase: respaldos diarios automáticos (*Database → Backups*).
2. **Copia semanal propia** con `scripts/respaldo.ps1` (sin credenciales dentro):
   - Instalar el cliente de PostgreSQL de la misma versión mayor que la base (hoy 17) o más nueva.
   - Definir `AURACARE_DB_URL` (Dashboard → *Connect* → *Session pooler*, con la contraseña de la base) y `AURACARE_RESPALDO_DIR` (carpeta cifrada de la Fundación, p. ej. una unidad con BitLocker), como variables de entorno del usuario de Windows que lo ejecuta, **nunca en un archivo del repositorio**.
   - `powershell -ExecutionPolicy Bypass -File scripts\respaldo.ps1`. El script se niega a guardar dentro del repositorio, comprueba que el archivo se puede leer y que trae notas, residentes, perfiles y auditoría, y deja un `.sha256` al lado.
   - Programarlo con el Programador de tareas de Windows (semanal).
3. **Quién guarda las llaves**: anotar aquí (sin la contraseña) quién tiene la contraseña de la base y la llave de la unidad cifrada: `[PENDIENTE: Gael]`.
4. **Prueba de restauración (mensual)**, nunca sobre el proyecto del piloto. **[PENDIENTE: probar]** Estos pasos no se han ejecutado todavía, y es probable que fallen tal cual: `perfiles`, `notas` y otras tablas tienen llaves a `auth.users`, que en un proyecto nuevo está vacío. La primera prueba debe ajustar el orden (restaurar primero los datos de `auth.users`, o usar un PostgreSQL local con el esquema `auth` incluido) y corregir esta guía.
   - Crear un proyecto Supabase de pruebas (o un PostgreSQL local).
   - `pg_restore --dbname="<url del proyecto de pruebas>" --no-owner --no-privileges --schema=public --schema=private <archivo>.dump`
   - Comprobar conteos (`select count(*) from public.notas;` etc.) y que `select * from public.verificar_cadena_notas('<sede>');` da `total = validas`.
   - Anotar la fecha y el resultado. Borrar el proyecto de pruebas.

## Search Console y Bing

1. *Google Search Console → Agregar propiedad → Prefijo de URL* → `https://gaelserranoaven.github.io/auracaree/`.
2. Método *Etiqueta HTML*: copiar solo el valor de `content` y pasárselo a Claude Code, que agrega `<meta name="google-site-verification" content="…">` en `index.html` (no requiere cambiar el CSP). Publicar y pulsar *Verificar*.
3. *Sitemaps* → enviar `https://gaelserranoaven.github.io/auracaree/sitemap.xml`. (En un sitio de proyecto, `robots.txt` no se lee hasta tener dominio propio: por eso se envía a mano.)
4. *Inspección de URLs* → la landing → *Solicitar indexación*.
5. Bing Webmaster Tools → *Importar desde Google Search Console*.
6. Al tener dominio propio: repetir con la propiedad de dominio y cambiar las URL absolutas de la landing (ver comentario en `index.html`).

## HTTPS

- Comprobado el 2026-12-08: la landing y la app responden 200 por HTTPS.
- Confirmar en *Settings → Pages* que **Enforce HTTPS** está marcado.
- Al activar un dominio propio: esperar el certificado, marcar *Enforce HTTPS* y comprobar `curl -I http://<dominio>/` → `301` a `https://`.

## Limpieza de datos de demostración

`supabase/scripts/limpiar_demo.sql` (**propuesta, no ejecutada, ALTO RIESGO**). Reemplaza el bloque del paso 6 del checklist.

- **Por qué no basta con borrar.** Cada nota guarda el hash de la anterior de su sede. Si se borra una nota demo y después hay notas reales en la misma sede, la verificación de integridad marcará esa sede como **rota para siempre**.
- **Orden.** El script primero muestra los residentes demo y cuánto cuelga de ellos (PASO 1). Luego, por sede, dice si borrar sus notas es seguro (PASO 2). El borrado (PASO 3) va comentado, en una sola transacción, y termina verificando la cadena antes del `commit`.
- **Si una sede dice "NO BORRAR NOTAS".** La alternativa propuesta es dar de egreso a los residentes demo con el motivo "Datos de demostración". Lo decide la Fundación.
- **Antes de correrlo:** confirmación de la Fundación y respaldo descargado.
## App instalable (PWA)

AuraCare se puede instalar como aplicación. Lo que queda guardado en cada equipo es solo la **carcasa**: el código, los estilos, las fuentes y los íconos. Ningún dato de personas ni ninguna respuesta de la base de datos se guarda. Sin internet la app abre, avisa que no hay conexión y no deja trabajar. El diseño completo está en `docs/fase-h-pwa-arquitectura.md`.

### Publicar una versión

1. `npm run build && npm test`. El build genera `src/sw.js` con la lista exacta de archivos; no se edita a mano.
2. Si el cambio toca `tools/sw-plantilla.js`, `tools/sw-apagado.js`, `src/lib/pwa.js` o `build.mjs`: correr antes las puertas en un navegador real, en Chrome y en Edge:
   `node tools/puertas-pwa.mjs` y `node tools/puertas-pwa.mjs --navegador edge`.
   No tocan el backend: usan datos inventados. Tardan unos 3 minutos cada una y dejan la app compilada en estado normal.
3. Publicar en `master`.

Qué ve el personal: la próxima vez que abra la app aparece la franja **"Hay una versión nueva de AuraCare. [Actualizar]"**. Al pulsar, la app recarga una vez; el borrador de una nota a medio escribir se conserva. Si nadie pulsa, la versión nueva queda activa sola cuando se cierran todas las ventanas de AuraCare. La app nunca se recarga por su cuenta.

### Emergencia en todos los equipos (interruptor global)

Úsalo si una versión publicada deja la app en blanco, pegada en una versión vieja o con archivos mezclados, y recargar no lo arregla.

1. `npm run sw:apagar`. Compila la app sin service worker y pone en `src/sw.js` uno de emergencia.
2. `npm test`. Debe pasar: las pruebas aceptan este estado.
3. Publicar en `master`.

Qué pasa en cada equipo, sin que nadie haga nada: la próxima vez que abra AuraCare (o, si la tiene abierta, en la siguiente búsqueda de versión, máximo en una hora), el service worker se desinstala, se borran los archivos guardados y la app recarga **una sola vez**. Desde ahí funciona como una página web normal, sin nada instalado por dentro. El ícono de la app instalada sigue sirviendo.

Para volver a la app instalable: corregir la falla, `npm run build && npm test`, correr las puertas y publicar.

**No se vuelve atrás revirtiendo el commit de una compilación.** Cada `npm run build` lleva su propia versión, y los equipos esperan que una versión publicada no cambie. Para deshacer un cambio se corrige el código y se compila de nuevo. Tampoco se publica nada salido de `npm run dev`: antes va siempre un `npm run build` completo.

Probado el 2026-12-09 en Chrome y Edge (en este computador, con `tools/puertas-pwa.mjs`), incluido el peor caso: un service worker dañado que respondía con una página en blanco. El equipo se recuperó solo al volver a abrir la app.

### Emergencia en un solo equipo (soporte por teléfono)

Pídele a la persona que abra esta dirección en el mismo navegador desde el que instaló la app (Chrome o Edge):

`https://gaelserranoaven.github.io/auracaree/src/index.html?sin-sw`

La app desinstala su service worker en ese equipo, borra los archivos guardados y recarga. Queda una marca (`auracare_sin_sw`) para que no se vuelva a instalar. Para revertirlo: la misma dirección con `?con-sw` al final.

En computador y en Android, la app instalada y el navegador comparten lo guardado, así que esto también arregla la app instalada. **En iPhone no:** la app instalada guarda lo suyo aparte de Safari. Allí la salida es eliminar la app del inicio e instalarla de nuevo.

### Último recurso: borrar los datos del sitio

Si nada de lo anterior sirve en un equipo:

- **Chrome o Edge:** clic en el ícono a la izquierda de la dirección → *Configuración del sitio* → *Borrar datos* (en Edge: *Cookies y datos del sitio* → *Borrar*).
- Esto borra el service worker, los archivos guardados, la marca de soporte y **la sesión**: habrá que ingresar de nuevo.
- Comprobado el 2026-12-09: no queda nada y la app vuelve a abrir normalmente. Las capturas de pantalla de estos pasos están pendientes.

### Desinstalar la app

- **Chrome o Edge (computador):** abrir AuraCare instalada → menú **⋮** de la ventana → *Desinstalar AuraCare*. En Chrome 158 la ventana también mostró un botón **Desinstalar** junto a ese menú. El diálogo "¿Desinstalar la app?" trae la casilla **"Quitar los datos de esta app de Chrome"**, que viene **desmarcada**.
- **Con la casilla marcada:** no queda nada en el equipo (ni la sesión).
- **Sin la casilla:** se quita el ícono, pero el navegador conserva lo guardado por el sitio: el service worker, los archivos **y la sesión abierta**. Quien abra la dirección de AuraCare en ese navegador entra con esa sesión mientras no pasen los 20 minutos de inactividad.
- Las dos formas se comprobaron el 2026-12-09 con una instalación real en Chrome 158, usando el botón **Desinstalar** de la ventana. La ruta por el menú **⋮** no se probó. En Edge el texto de la casilla puede ser otro: tampoco se probó.
- **Regla para equipos compartidos:** cerrar sesión antes de desinstalar, y marcar la casilla.
- **Android:** mantener pulsado el ícono → *Desinstalar*. **iPhone:** mantener pulsado el ícono → *Eliminar app*.

### Cosas que conviene saber

- **iPhone y iPad:** la app instalada guarda su sesión aparte de Safari. La primera vez hay que ingresar de nuevo dentro de la app instalada.
- **Dominio propio:** cuando AuraCare se mude de `github.io` a un dominio propio, la app instalada desde la dirección anterior no se muda sola. Habrá que instalarla de nuevo desde el dominio nuevo.
- **El origen `github.io` se comparte** con otros sitios de la misma cuenta de GitHub. El service worker de AuraCare solo controla `/auracaree/src/`, y los escapes solo tocan su propio registro y las cachés que empiezan por `auracare-`.

## Recuperación

- Proyecto pausado: Supabase Dashboard → *Restore project* (tarda unos minutos).
- Respaldo: con plan Pro, *Database → Backups*. Recomendado además un `pg_dump` semanal a almacenamiento de la Fundación.
- Migraciones: todo el SQL está en `supabase/migrations/` y es reproducible en un proyecto nuevo (ejecutar en orden 01→04 tras crear las tablas base).
