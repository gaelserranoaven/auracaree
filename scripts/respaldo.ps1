# Respaldo semanal de la base de AuraCare (complementa los respaldos diarios del plan Pro de Supabase).
# Guía completa: docs/OPERACION.md, "Respaldos".
#
# Sin credenciales en este archivo. Necesita dos variables de entorno:
#   AURACARE_DB_URL       cadena de conexión de Supabase (Dashboard -> Connect -> Session pooler), con la contraseña.
#   AURACARE_RESPALDO_DIR carpeta de destino: almacenamiento CIFRADO bajo control de la Fundación
#                         (p. ej. una unidad con BitLocker). Nunca este repositorio, nunca un Drive personal.
# Requiere pg_dump y pg_restore (PostgreSQL client) de la MISMA versión mayor que la base o más nueva.
#
# Uso:  powershell -ExecutionPolicy Bypass -File scripts\respaldo.ps1

$ErrorActionPreference = 'Stop'

$url = $env:AURACARE_DB_URL
$destino = $env:AURACARE_RESPALDO_DIR
if (-not $url) { throw 'Falta la variable de entorno AURACARE_DB_URL.' }
if (-not $destino) { throw 'Falta la variable de entorno AURACARE_RESPALDO_DIR.' }
if (-not (Test-Path $destino -PathType Container)) { throw "La carpeta de destino no existe: $destino" }

# El respaldo tiene datos de salud: no puede caer dentro del repositorio (que es público) ni de una carpeta sincronizada sin control.
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$destinoAbs = (Resolve-Path $destino).Path
if ($destinoAbs.StartsWith($repo, [System.StringComparison]::OrdinalIgnoreCase)) { throw 'El destino está dentro del repositorio. Elige una carpeta cifrada fuera de él.' }
if ($destinoAbs -match '\\(OneDrive|Google Drive|Dropbox)') { Write-Warning "El destino parece una carpeta sincronizada ($destinoAbs). Úsala solo si es de la Fundación y está cifrada." }

foreach ($cmd in 'pg_dump', 'pg_restore') {
  if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) { throw "No se encontró $cmd. Instala el cliente de PostgreSQL." }
}

$fecha = Get-Date -Format 'yyyy-MM-dd_HHmm'
$archivo = Join-Path $destinoAbs "auracare_$fecha.dump"

# Esquemas propios (public y private) y auth (cuentas del personal). Formato custom: comprimido y restaurable por partes.
Write-Host "Respaldando en $archivo ..."
& pg_dump --dbname=$url --format=custom --no-owner --no-privileges `
  --schema=public --schema=private --schema=auth --file=$archivo
if ($LASTEXITCODE -ne 0) { if (Test-Path $archivo) { Remove-Item $archivo }; throw "pg_dump terminó con error ($LASTEXITCODE)." }

# Comprobación mínima: el archivo se puede leer y trae las tablas clave.
$lista = & pg_restore --list $archivo
if ($LASTEXITCODE -ne 0) { throw 'pg_restore no pudo leer el respaldo: NO es válido.' }
foreach ($tabla in 'notas', 'residentes', 'perfiles', 'auditoria') {
  if (-not ($lista -match "TABLE DATA public $tabla ")) { throw "El respaldo no trae los datos de public.$tabla." }
}

$hash = (Get-FileHash $archivo -Algorithm SHA256).Hash
Set-Content -Path "$archivo.sha256" -Value "$hash  $(Split-Path $archivo -Leaf)" -Encoding ascii
$mb = [math]::Round((Get-Item $archivo).Length / 1MB, 2)
Write-Host "Listo: $mb MB, SHA-256 $hash"
Write-Host 'Recuerda: una vez al mes, prueba la restauración (docs/OPERACION.md).'
