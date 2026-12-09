# ADR-010: Multiempresa con un correo por empresa e ingreso solo por invitación

**Estado:** **aplazada** (decisión de Gael, 2026-12-08). Primero se valida el producto con un solo cliente, la Fundación Construyendo Futuro, en el piloto; la multiempresa se retoma cuando el piloto confirme que las bases son sólidas. Mientras tanto, la landing solo presenta el piloto y no se buscan más clientes. El diseño de abajo queda como punto de partida, y sus dos preguntas abiertas se resuelven al retomarlo. · **Fecha:** 2026-12-08

## Contexto

- Hoy AuraCare tiene un solo cliente. El rol `superadmin` ve y cambia **todo**: todas las sedes, todos los perfiles, los rangos clínicos y los elementos de dotación. Con dos empresas, el superadmin de una vería los datos de salud de la otra.
- El ingreso de personal nuevo es una solicitud pública ("Solicitar acceso"). Cualquiera puede crear una cuenta pendiente, y no hay forma de saber a qué empresa quiere entrar.
- Estudio de mercado (2026-12-08, con fuentes en la conversación de esa fecha):
  - **Canvas:** el buscador de institución existe para redirigir al inicio de sesión propio (SSO) de cada universidad, y AuraCare no tiene ese caso.
  - **Cuidado y salud:** los productos de este sector (Birdie, PointClickCare) dan el acceso desde el centro, por invitación o código.
  - **Buscador público de empresas:** se descarta, porque expone la lista de clientes y facilita el engaño dirigido.

## Decisión (acordada con Gael el 2026-12-08)

1. **Empresa como unidad de aislamiento.** Nueva tabla `empresas`. Cada sede y cada perfil pertenece a exactamente una empresa (`empresa_id`).
2. **Un correo por empresa.** Un correo usado en AuraCare no se puede usar en otra empresa. Quien trabaja en dos centros usa dos correos. Lo garantiza Supabase Auth (correo único por proyecto), y no hay tabla de membresías.
3. **Ingreso solo por invitación.** Se quita "Solicitar acceso". Un administrador crea un enlace de invitación con estas características:
   - **Fijo:** empresa, sede, rol, jornada y el **correo** de la persona.
   - **Vigencia:** 24 horas desde su creación.
   - **Un solo uso exitoso:** cuando se crea la cuenta, el enlace deja de servir.
   - **Dos intentos:** si el primero falla por conexión o por un error, hay una segunda oportunidad. Una contraseña rechazada por débil no gasta intento.
   - **Revocable** antes de usarse.
   - **Entrada directa:** al usar el enlace, la persona entra **activa** con el rol de la invitación, sin aprobación posterior (el administrador ya decidió al crear el enlace).
4. **Quién invita a quién** (impuesto en la base, no en la pantalla):
   - `superadmin` (administrador de la empresa): cualquier rol, en cualquier sede **de su empresa**.
   - `admin_sede`: solo `auxiliar`, `medico`, `profesional` y `admin_turno`, en **su** sede.
   - Nadie más invita. Nadie invita a un rol con más permisos que el suyo.
5. **AuraCare no tiene un rol que vea datos clínicos de todas las empresas.** AuraCare es Encargado. Las empresas y su primer administrador los crea AuraCare con un script (`supabase/scripts/nueva_empresa.sql`), que deja una invitación de `superadmin` y devuelve el enlace. Cualquier pantalla de plataforma queda para después.
6. **Configuración por empresa.** Los rangos clínicos y los elementos de dotación pasan a ser **por empresa**. Los valores actuales quedan como plantilla que se copia al crear cada empresa.

## Diseño técnico

**Base de datos** (migración `08_multiempresa_invitaciones.sql`):
- `empresas (id, nombre, activa, created_at)`.
- `sedes.empresa_id` y `perfiles.empresa_id`, ambos `not null` (lo que exista hoy se asigna a la Fundación).
- `rangos_clinicos` y `elementos_dotacion`: agregar `empresa_id` y cambiar la llave a `(empresa_id, parametro)` y `(empresa_id, key)`.
- `private.empresa()` devuelve la empresa del usuario activo. Se ajustan las funciones que hoy tratan a `superadmin` como global:
  - `private.puede_sede(s)`: el superadmin ve las sedes **de su empresa**, no todas.
  - `perfiles_select` y `perfiles_update`: solo perfiles de la misma empresa.
  - `sedes_insert`: con la empresa del usuario.
  - `auditoria_select`: solo filas de su empresa (`auditoria` gana `empresa_id`, que llena el trigger).
  - `guardar_perfil`: no se puede cambiar `empresa_id`, y la regla de "al menos un SuperAdmin activo" pasa a ser **por empresa**.
  - `rangos_*` y `elementos_*`: por empresa.
- Recorrido completo de las políticas y funciones `security definer` de las migraciones 01 a 07, con una lista en la migración de qué se cambió y por qué.
- `invitaciones (id, token_hash, empresa_id, sede_id, rol_id, jornada, email, creada_por, created_at, expira_en, intentos, usada_en, usada_por, revocada_en, revocada_por)`:
  - Se guarda **solo el hash** del token. El token va en el **fragmento** de la URL (`src/index.html#invitacion=…`), que el navegador no envía al servidor ni en el *referer*.
  - Crear: función `private.crear_invitacion(...)` llamada por RPC, que valida permisos, sede y rol contra la empresa de quien llama, rechaza correos ya registrados con un mensaje que **no dice en qué empresa están**, y devuelve el token una sola vez.
  - Revocar: RPC con los mismos permisos.

**Canje** (Edge Function `aceptar-invitacion`, sin sesión):
1. Recibe token, nombre y contraseña. Valida la contraseña **antes** de consumir un intento.
2. Hace en **una sola sentencia atómica** el `update … set intentos = intentos + 1 where token_hash = … and intentos < 2 and usada_en is null and revocada_en is null and expira_en > now() returning *`. Dos peticiones simultáneas no pueden pasar las dos.
3. Crea el usuario con `admin.createUser` (correo de la invitación, confirmado) y activa el perfil con empresa, sede, rol y jornada. Marca `usada_en` y `usada_por`. En la auditoría, el autor es **quien creó la invitación**.
4. Si el primer intento creó la cuenta pero la respuesta se perdió (corte de conexión), el segundo intento ve que el usuario ya existe con ese correo y responde "Tu cuenta ya está creada: ingresa con tu correo y contraseña", no "enlace usado".
5. Ante un enlace inválido, vencido, revocado o agotado, la respuesta es la **misma**: "Este enlace ya no sirve. Pide uno nuevo a tu administrador".

**Cerrar el registro público en el servidor:** quitar la pestaña no basta, porque con la clave pública cualquiera puede llamar a `signUp`. Se desactiva en *Supabase → Authentication → Sign In / Providers → Allow new users to sign up* y se comprueba que `admin.createUser` (Edge Functions) sigue funcionando.

**App:**
- Ingreso: solo correo y contraseña; la empresa sale del perfil.
- Pantalla "Crear tu cuenta" al abrir un enlace de invitación: muestra empresa, sede, rol y correo fijos, y pide nombre y contraseña.
- En *Gestión de usuarios*, "Invitar": muestra el enlace con botones de copiar y de WhatsApp, y la lista de invitaciones vigentes con "Revocar". El QR queda para después.
- `crear-usuario` (clave temporal) se mantiene, limitado a la empresa de quien llama.

**Se retira de la Fase E:**
- la pestaña "Solicitar acceso", `index.html#solicitar` y el antispam del formulario;
- los textos de `AdminUsuarios`, los pasos 4 y 5 de `OPERACION.md` y las menciones en las páginas legales.

Se conserva:
- el CAPTCHA apagado, para el ingreso;
- la pantalla de confirmación, adaptada al canje.

## Pruebas

- **Estáticas:** permisos de invitación, token en el fragmento, mensajes iguales y ninguna mención a "Solicitar acceso".
- **De aislamiento, contra la base de pruebas:** dos empresas con datos. Una sesión de la empresa A ve **cero** filas de B en cada tabla, y no puede insertar en una sede de B, invitar a una sede de B ni leer los rangos de B.
- **Canje:**
  - un enlace vencido falla;
  - el tercer intento falla;
  - dos canjes simultáneos crean una sola cuenta;
  - con la cuenta ya creada, el segundo intento responde "ya está creada";
  - una contraseña débil no gasta intento.

## Consecuencias

- Una persona en dos centros maneja dos correos. Es una carga para el cliente, aceptada a cambio de un modelo simple.
- Sin registro público desaparece el spam de solicitudes y la depuración de pendientes, porque ya no habrá cuentas pendientes nuevas.
- AuraCare no ve datos clínicos de las empresas, y dar de alta una empresa nueva requiere el script, sin pantalla.

## Por confirmar

1. **Dónde se prueba.** Las migraciones del repositorio no crean las tablas base (`sedes`, `residentes`, `notas`…), así que un proyecto de pruebas necesita primero una copia del esquema del piloto. La regla vigente (`MOBILE-Y-PRIVACIDAD.md`, sección 8) prohíbe migrar el proyecto del piloto.
2. **Que el administrador escribe el correo al crear el enlace** y que la persona entra activa sin aprobación.
