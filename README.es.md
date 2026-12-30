# discord-terminal-presence

**Español** | [English](README.md)

Presencia enriquecida de Discord para las sesiones de tmux de un host Linux remoto. Un pequeño vigilante corre en Windows, donde vive el named pipe local de Discord, y mantiene tu tarjeta de Discord sincronizada con el host: cuántos frentes (sesiones de tmux con agente) hay abiertos y cuántos agentes trabajan ahora. La tarjeta sale en cuanto la pestaña del perfil dedicado de Windows Terminal está conectada por SSH, antes de entrar en tmux, y nunca publica texto de la conversación, nombres de agente, nombres de proyecto ni rutas.

## Qué problema resuelve

Cuando trabajas por SSH desde Windows dentro de tmux, Discord solo sabe que hay alguna aplicación abierta. Con una pestaña por proyecto y varios agentes (Claude, Codex, OpenCode, Freebuff) trabajando a la vez, no hay forma de ver de un vistazo cuánto trabajo hay en marcha. Este proyecto lee metadatos de tmux y las últimas líneas de cada panel-agente del host, y publica solo dos cuentas: frentes abiertos (sesiones de tmux con al menos un panel-agente) y agentes trabajando. Una sesión sin agente, como una con solo `htop` o una shell, no es un frente.

La arquitectura tiene dos partes:

- **Vigilante (Windows).** Proceso Node.js sin dependencias. Mantiene una conexión SSH persistente por cada conjunto de pestañas abiertas, habla con Discord por el named pipe local y mantiene la actividad de Rich Presence.
- **Probe (host remoto).** `probe/state.mjs` lee tmux, `/proc` y `ps`, y escribe una línea JSON cada vez que cambia el estado. No instala nada ni escribe ficheros en el host.

## Requisitos

- Windows 10 u 11 con **Node.js 22 o posterior** y **Discord Desktop** instalado y abierto.
- Un host Linux accesible por SSH con **autenticación por clave no interactiva** (el vigilante usa `BatchMode=yes`; no hay peticiones de contraseña).
- En el host: `tmux` (sin servidor y sin sesión también vale: la tarjeta muestra entonces cero frentes), `node` (el probe se ejecuta con él) y `ps`. Las rutas por defecto de los binarios son `/usr/bin/tmux` y `/usr/bin/ps`; se pueden cambiar en `infrastructure/probe-adapters.mjs` si tu distribución usa otras.
- Una copia de este repositorio en el host. El probe importa `application/read-panel-state.mjs`, `domain/panel-state.mjs` e `infrastructure/probe-adapters.mjs`, así que debe estar el árbol completo, no solo `probe/`.
- Sin dependencias npm y sin paso de compilación.

Todos los hosts, usuarios y rutas de este repositorio son placeholders (`your-server.example`, `example_user`, `/opt/discord-terminal-presence`). Sustitúyelos por tus valores.

## Instalación

1. Copia el repositorio a la máquina Windows, por ejemplo `C:\Users\<tú>\tools\discord-terminal-presence`.
2. Copia el mismo árbol a una ruta estable del host Linux, por ejemplo `/opt/discord-terminal-presence`.
3. Crea la configuración local:

   ```powershell
   Copy-Item config.example.json config.json
   ```

4. Edita `config.json` y define al menos `applicationId`, `ssh.host`, `ssh.port`, `ssh.user` y `probe.scriptPath`.
5. Comprueba que el comando SSH funciona desde una terminal de Windows sin pedir nada:

   ```powershell
   ssh -p 22 example_user@your-server.example "tmux list-sessions"
   ```

6. Prueba el probe una vez, sin Discord:

   ```powershell
   node src/index.mjs --once
   ```

`--once` imprime el JSON del probe, por ejemplo `{"ok":true,"idle":false,"sessionsTotal":3,"agentsWorking":1,"bootSeconds":1795911833}`. Sale con código 2 si falta la configuración o no es válida, y con código 1 si falla la consulta SSH o el probe no acepta un argumento.

## Crear la aplicación de Discord

1. Abre el [Discord Developer Portal](https://discord.com/developers/applications) y crea una aplicación. Su nombre es lo que Discord muestra como «Playing …»; este proyecto se diseñó en torno al nombre **`Terminal`**.
2. Copia su **Application ID** en `applicationId`. Es público y no es un secreto; no pongas nunca tokens ni contraseñas en la configuración.
3. Opcionalmente, en **Rich Presence → Art Assets**, sube una imagen grande con clave `terminal`. Las claves distinguen mayúsculas y minúsculas. El código solo referencia claves; nunca descarga ni genera imágenes.

`assets` es opcional. Déjalo fuera en la primera prueba y añádelo cuando hayas subido la imagen:

```json
"assets": {
  "largeImage": "terminal",
  "largeText": "Terminal"
}
```

## Configuración

`config.json` está ignorado por git. Todos los valores salvo `applicationId` y `ssh.*` son opcionales.

| Clave | Obligatoria | Por defecto | Descripción |
| --- | --- | --- | --- |
| `applicationId` | sí | — | Application ID de Discord (público). |
| `pollIntervalMs` | no | `2000` | Espera mínima entre comprobaciones del registro de sesiones, en milisegundos. Los valores por debajo de 2000 se elevan a 2000 con un aviso. Las actualizaciones de presencia llegan por el stream SSH; esto solo limita cada cuánto se revisa el registro. |
| `ssh.binary` | no | `ssh.exe` | Ejecutable SSH en Windows. |
| `ssh.host` | sí | — | Hostname o IP del host Linux. |
| `ssh.port` | sí | — | Puerto SSH, 1–65535. |
| `ssh.user` | sí | — | Usuario remoto. |
| `probe.node` | no | `node` | Ejecutable de Node.js en el host. |
| `probe.scriptPath` | no | `~/Development/tools/discord-terminal-presence/probe/state.mjs` | Ruta absoluta al probe en el host. |
| `assets.largeImage` | no | — | Clave de la imagen grande de Rich Presence. |
| `assets.largeText` | no | `Terminal` | Tooltip de la imagen grande. |
| `logDir` | no | `%LOCALAPPDATA%\discord-terminal-presence` | Directorio de `watcher.log`. |
| `sessionsDir` | no | `%LOCALAPPDATA%\discord-terminal-presence\sessions` | Directorio de los registros de sesión por pestaña. `%LOCALAPPDATA%` se expande. |

Ejemplo:

```json
{
  "applicationId": "YOUR_DISCORD_APPLICATION_ID",
  "pollIntervalMs": 2000,
  "ssh": {
    "binary": "ssh.exe",
    "host": "your-server.example",
    "port": 22,
    "user": "example_user"
  },
  "probe": {
    "node": "/usr/bin/node",
    "scriptPath": "/opt/discord-terminal-presence/probe/state.mjs"
  }
}
```

## Uso

Arranca el vigilante directamente solo para depurar; sin una sesión de terminal registrada termina en el primer ciclo. El punto de entrada normal es el wrapper de Windows Terminal que se describe más abajo.

```powershell
node src/index.mjs --once      # una consulta al probe, sin Discord
node src/index.mjs --verbose   # vigilante normal, log también por stdout
```

Opciones admitidas:

| Opción | Para qué sirve |
| --- | --- |
| `--once` | Consulta el probe una vez, imprime JSON y sale. No conecta con Discord. |
| `--verbose` | Escribe las líneas de log también en stdout. |
| `--sessions-dir <dir>` | Sobrescribe el directorio de sesiones en esta ejecución. |
| `--claim-lock-pid <pid>` | Interna: la usa el wrapper al ceder el lock al vigilante. |

La tarjeta tiene dos líneas:

| Situación | Primera línea | Segunda línea |
| --- | --- | --- |
| Ninguna sesión de tmux con agente en el host | `💤 Idle` | (vacía) |
| `F` frentes abiertos, ninguno trabajando | `🧭 Orchestrating F fronts` | `💤 Idle` |
| `F` frentes abiertos, uno trabajando | `🧭 Orchestrating F fronts` | `💻 Working..` |
| `F` frentes abiertos, `N` agentes trabajando | `🧭 Orchestrating F fronts` | `💻 Working xN` |

`F` es el número de sesiones de tmux del host con al menos un panel-agente. `N` es cuántos paneles-agente trabajan, en cualquier sesión o ventana: dos agentes trabajando en la misma sesión cuentan dos. Con un solo frente la tarjeta conserva la misma forma (`🧭 Orchestrating 1 front`) y nunca nombra a un agente ni a un proyecto. Un heartbeat reenvía la misma actividad cada 60 segundos.

La tarjeta lleva además el cronómetro de Discord, puesto a la hora de arranque del host: cuenta el uptime del servidor y acumula horas mientras el host siga encendido. El cronómetro corre también con cero frentes. Solo la tarjeta `💤 Idle` que se publica cuando el vigilante no tiene estado del probe (tras tres fallos del stream) va sin cronómetro.

## Arranque con Windows Terminal

El vigilante solo vive mientras haya abierta al menos una pestaña de un perfil dedicado de Windows Terminal. No se usa la carpeta Inicio ni autostart al iniciar sesión.

1. Configura `sessionsDir` en `config.json` o mantén el valor por defecto `%LOCALAPPDATA%\discord-terminal-presence\sessions`.
2. En Windows Terminal, duplica el perfil SSH que ya uses, conserva su icono y asigna al duplicado un GUID nuevo y el nombre **`presence`** (o el que quieras; es solo un ejemplo).
3. Establece el `commandline` del duplicado a:

   ```text
   "C:\Program Files\nodejs\node.exe" "C:\Users\<tú>\tools\discord-terminal-presence\windows\terminal-session.mjs"
   ```

4. Pon el GUID nuevo en `defaultProfile` si quieres que este perfil se abra por defecto. Mantén intacto el perfil SSH original.

Cómo se comporta:

- La primera pestaña registra su PID, reclama un lock de arranque y lanza un único vigilante oculto. El vigilante toma el lock y abre la presencia.
- Cada pestaña abre su propia sesión SSH interactiva con tty; las demás reutilizan el vigilante existente. La tarjeta está viva desde que la pestaña conecta, entres o no en tmux.
- Al cerrar la última pestaña, el vigilante ve el registro de sesiones vacío en el siguiente ciclo (como máximo unos 2 segundos), limpia la actividad y termina.
- Si una pestaña muere abruptamente, su registro se descarta cuando el PID ya no existe.

`windows/start-hidden.vbs` es un helper opcional que arranca `src/index.mjs` sin ventana de consola cuando `node.exe` no está en `%ProgramFiles%\nodejs`; define `NODE_EXE` para cambiar el ejecutable. El perfil de Windows Terminal no lo necesita.

## Qué ve y qué no

El probe lee:

- `tmux list-panes -a` de todos los paneles de todas las sesiones de tmux del host: id de panel, sesión, ventana, comando, título, directorio actual, PID del panel, actividad de la ventana y si la ventana y el panel están activos.
- `/proc/stat` solo para la línea `btime`: la hora de arranque del host, que se usa como inicio del cronómetro de la tarjeta.
- `tmux capture-pane -p -S -12` de hasta 32 paneles-agente por ciclo, sin secuencias de escape ANSI.
- `ps --ppid` solo en los paneles cuyo comando es `node` o `nodejs`, para distinguir un agente de un servidor.

Un servidor vacío no es un error: cuando `tmux list-panes -a` responde `no server running` o `error connecting to`, el probe lo trata como cero paneles.

El vigilante publica en Discord:

- `🧭 Orchestrating F fronts`: número de sesiones de tmux del host con al menos un panel-agente.
- `💤 Idle`, `💻 Working..` o `💻 Working xN`: número de paneles-agente trabajando.
- Las claves de imagen configuradas en `assets`, si las hay.
- El inicio del cronómetro de Discord, con la hora de arranque del host. Solo la tarjeta `💤 Idle` sin estado del probe va sin cronómetro.

Nunca publica texto del panel, títulos, prompts, comandos, nombres de tools, rutas de ficheros, nombres de rama, nombres de agente, nombres de proyecto, PIDs, el host o usuario SSH. Los logs y los ficheros de sesión se quedan en la máquina Windows.

## Limitaciones conocidas y falsos positivos

- **Detección heurística de actividad.** El clasificador busca palabras como `thinking`, `working`, `starting`, `connecting`, `initializing`, `loading`, `preparing`, `queued`, `waiting`, `generating` o `processing`, la frase `esc to interrupt` y caracteres spinner braille en las últimas 12 líneas o en el título del panel. En Claude Code lee además la línea de progreso en vivo (`Scampering… (12s · ↓ 1.2k tokens)`). Un agente con shells o tareas en segundo plano también cuenta como trabajando, aunque haya terminado su turno: se lee del pie de Claude Code (una cuenta seguida de la tecla que la abre, como `2 background tasks · ↓ to manage` o `1 shell · enter to view tasks`) y de Codex (`1 background terminal running`), así que un servidor de desarrollo dejado en segundo plano mantiene ese agente contado mientras siga vivo. Las mismas palabras en texto no relacionado de una TUI pueden marcar un frente como trabajando por error; al contrario, una tarea terminada puede quedarse en Idle hasta que el panel cambie.
- **Corte por `Worked for` / `Cooked for`.** La actividad anterior a la última línea de ese tipo se ignora, para no reportar como activa una tarea ya completada.
- **Paneles-agente de todas las sesiones, con tope.** Cada 2 segundos el probe ejecuta un `tmux list-panes -a`, se queda con los paneles cuyo comando es `claude`, `opencode`, `codex`, `freebuff` o `node`, y captura como máximo 32: primero las ventanas activas y después las de actividad más reciente. Un panel `node` cuenta como agente solo cuando `ps` muestra `claude`, `codex`, `opencode` o `freebuff` entre sus hijos, así que un servidor se descarta. Un panel que desaparece entre el listado y la captura cuenta como no trabajando y no rompe el ciclo. Un panel que queda fuera del tope no suma agentes trabajando. Los paneles con cualquier otro comando (un editor, una shell pelada) no se inspeccionan, así que un agente lanzado desde ahí no se detecta.
- **Un vigilante por directorio de sesiones.** Un lock con un PID vivo escrito después del último arranque impide arrancar un segundo vigilante; es intencionado. Un lock o un fichero de sesión anteriores al último arranque se descartan aunque otro proceso use ahora ese PID.
- **Solo Windows y Discord Desktop.** El vigilante usa el named pipe de Windows de Discord. Los tests corren en Linux o Windows y no necesitan Discord, SSH ni tmux.
- **Los rate limits de Discord** pueden agrupar actualizaciones rápidas; el heartbeat de 60 segundos mantiene la tarjeta al día.
- **Sin daemon remoto.** Si cae la conexión SSH, el probe termina y el vigilante reintenta; tras tres fallos consecutivos detiene el stream e informa `💤 Idle`.

## Logs y diagnóstico

Por defecto el log es `%LOCALAPPDATA%\discord-terminal-presence\watcher.log` y rota a `watcher.log.1` al llegar a 1 MB. `watcher.lock` vive en el directorio padre de `sessions`, y cada pestaña escribe `<pid>.json`.

- **Discord cerrado / pipe no encontrado:** abre Discord Desktop. El vigilante registra cada cambio de conexión y reintenta en el siguiente ciclo.
- **SSH caído o clave no autorizada:** ejecuta `node src/index.mjs --once` y comprueba red, puerto, usuario y clave. Los errores de SSH aparecen en el log.
- **Sin sesiones de tmux con agente en el host:** la tarjeta muestra `💤 Idle` con el cronómetro del uptime. Al cerrar la última pestaña, se limpia la actividad y el vigilante termina.
- **`Discord IPC ERROR`:** lee el código y el mensaje del log. Los errores de assets suelen indicar que la clave no existe en Art Assets.
- **La actividad no cambia:** el vigilante mantiene el stream abierto y actualiza cuando cambia el estado. Debe existir al menos un fichero de sesión `<pid>.json` con el PID vivo.
- **Reiniciar:** cierra todas las pestañas `presence`, espera unos segundos y vuelve a abrir el perfil. No borres a mano un lock cuyo PID siga vivo y sea de este arranque.

## Desarrollo y tests

El proyecto es ESM puro, sin dependencias y sin paso de compilación.

```bash
npm test        # o: node --test
```

La suite usa `node:test` con dobles inyectados para tmux, `ps`, Discord y SSH, así que corre en Linux o Windows sin Discord, tmux ni un host remoto. Todos los tests deben pasar; la suite actual tiene 98 tests.

Estructura:

```text
application/    conteo de frentes y orquestación del estado del probe
domain/         parseo de tmux, paneles-agente y clasificador Working/Idle
infrastructure/ adaptadores de tmux, ps y /proc
probe/          punto de entrada remoto (una consulta y --watch)
src/            vigilante, IPC de Discord, configuración, logger y registro de sesiones
windows/        wrapper de Windows Terminal y lanzador oculto opcional
test/           suite con node:test
```

## Licencia

MIT. Consulta [LICENSE](LICENSE).
