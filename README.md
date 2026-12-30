# discord-terminal-presence

[Español](README.es.md) | **English**

Discord Rich Presence for the tmux sessions of a remote Linux host. A small watcher runs on Windows, where Discord's local IPC pipe lives, and keeps your Discord card in sync with the host: how many fronts (tmux sessions with an agent) are open and how many agents are working right now. The card appears as soon as a tab of the dedicated Windows Terminal profile is connected over SSH, before you enter tmux, and it never publishes conversation text, agent names, project names or paths.

## The problem it solves

When you work over SSH from Windows inside tmux, Discord only knows that some application is running. With one terminal tab per project and several agents (Claude, Codex, OpenCode, Freebuff) running at the same time, there is no way to tell at a glance how much work is in flight. This project reads tmux metadata and the last lines of every agent pane on the host, and publishes only two counts: open fronts (tmux sessions with at least one agent pane) and working agents. A session with no agent, such as one with only `htop` or a shell, is not a front.

The architecture has two parts:

- **Watcher (Windows).** Node.js process with no dependencies. Keeps one persistent SSH connection per set of open tabs, talks to Discord over the local named pipe, and maintains the Rich Presence activity.
- **Probe (remote host).** `probe/state.mjs` reads tmux, `/proc` and `ps`, and prints one JSON line whenever the state changes. It installs nothing and writes no files on the host.

## Requirements

- Windows 10 or 11 with **Node.js 22 or newer** and **Discord Desktop** installed and running.
- A Linux host reachable over SSH with **key-based, non-interactive authentication** (the watcher uses `BatchMode=yes`; there are no password prompts).
- On the host: `tmux` (a stopped server with no session is fine: the card then shows zero fronts), `node` (the probe runs under it) and `ps`. The default binary paths are `/usr/bin/tmux` and `/usr/bin/ps`; they can be changed in `infrastructure/probe-adapters.mjs` if your distribution uses other paths.
- A copy of this repository on the host. The probe imports `application/read-panel-state.mjs`, `domain/panel-state.mjs` and `infrastructure/probe-adapters.mjs`, so the whole tree must be present, not just `probe/`.
- No npm dependencies and no build step.

All hosts, users and paths in this repository are placeholders (`your-server.example`, `example_user`, `/opt/discord-terminal-presence`). Replace them with your own values.

## Installation

1. Copy the repository to the Windows machine, for example `C:\Users\<you>\tools\discord-terminal-presence`.
2. Copy the same tree to a stable path on the Linux host, for example `/opt/discord-terminal-presence`.
3. Create the local configuration:

   ```powershell
   Copy-Item config.example.json config.json
   ```

4. Edit `config.json` and set at least `applicationId`, `ssh.host`, `ssh.port`, `ssh.user` and `probe.scriptPath`.
5. Check that the SSH command works from a Windows terminal without prompting:

   ```powershell
   ssh -p 22 example_user@your-server.example "tmux list-sessions"
   ```

6. Try the probe once, without Discord:

   ```powershell
   node src/index.mjs --once
   ```

`--once` prints the probe JSON, for example `{"ok":true,"idle":false,"sessionsTotal":3,"agentsWorking":1,"bootSeconds":1795911833}`. It exits with code 2 when the configuration is missing or invalid, and with code 1 when the SSH query fails or the probe does not accept an argument.

## Creating the Discord application

1. Open the [Discord Developer Portal](https://discord.com/developers/applications) and create an application. Its name is what Discord shows as “Playing …”; this project was designed around the name **`Terminal`**.
2. Copy the **Application ID** into `applicationId`. It is public and is not a secret; never put tokens or passwords in the configuration.
3. Optionally, under **Rich Presence → Art Assets**, upload a large image with key `terminal`. Asset keys are case-sensitive. The code only references keys; it never downloads or generates images.

`assets` is optional. Leave it out for the first run and add it once the image is uploaded:

```json
"assets": {
  "largeImage": "terminal",
  "largeText": "Terminal"
}
```

## Configuration

`config.json` is ignored by git. Every value except `applicationId` and `ssh.*` is optional.

| Key | Required | Default | Description |
| --- | --- | --- | --- |
| `applicationId` | yes | — | Discord Application ID (public). |
| `pollIntervalMs` | no | `2000` | Minimum wait between session checks, in milliseconds. Values below 2000 are raised to 2000 with a warning. Presence updates arrive through the SSH stream; this only bounds how often the session registry is checked. |
| `ssh.binary` | no | `ssh.exe` | SSH client executable on Windows. |
| `ssh.host` | yes | — | Hostname or IP of the Linux host. |
| `ssh.port` | yes | — | SSH port, 1–65535. |
| `ssh.user` | yes | — | Remote user. |
| `probe.node` | no | `node` | Node.js executable on the host. |
| `probe.scriptPath` | no | `~/Development/tools/discord-terminal-presence/probe/state.mjs` | Absolute path to the probe on the host. |
| `assets.largeImage` | no | — | Key of the large Rich Presence image. |
| `assets.largeText` | no | `Terminal` | Tooltip of the large image. |
| `logDir` | no | `%LOCALAPPDATA%\discord-terminal-presence` | Directory for `watcher.log`. |
| `sessionsDir` | no | `%LOCALAPPDATA%\discord-terminal-presence\sessions` | Directory for the per-tab session records. `%LOCALAPPDATA%` is expanded. |

Example:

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

## Usage

Start the watcher directly only for debugging; without a registered terminal session it exits on the first cycle. The normal entry point is the Windows Terminal wrapper described below.

```powershell
node src/index.mjs --once      # one probe query, no Discord
node src/index.mjs --verbose   # normal watcher, log lines also on stdout
```

Supported flags:

| Flag | Purpose |
| --- | --- |
| `--once` | Query the probe once, print JSON and exit. Does not connect to Discord. |
| `--verbose` | Write log lines to stdout as well as to the log file. |
| `--sessions-dir <dir>` | Override the session directory for this run. |
| `--claim-lock-pid <pid>` | Internal: used by the wrapper when it hands the lock to the watcher. |

The card has two lines:

| Situation | First line | Second line |
| --- | --- | --- |
| No tmux session with an agent on the host | `💤 Idle` | (empty) |
| `F` open fronts, none working | `🧭 Orchestrating F fronts` | `💤 Idle` |
| `F` open fronts, one working | `🧭 Orchestrating F fronts` | `💻 Working..` |
| `F` open fronts, `N` agents working | `🧭 Orchestrating F fronts` | `💻 Working xN` |

`F` is the number of tmux sessions on the host with at least one agent pane. `N` is how many agent panes are working, in any session or window: two agents working in the same session count as two. With a single front the card keeps the same shape (`🧭 Orchestrating 1 front`) and never names an agent or a project. A heartbeat re-sends the same activity every 60 seconds.

The card also carries Discord's elapsed timer, set to the host's boot time: it counts the server uptime and accumulates hours while the host stays up. The timer runs even with zero fronts. Only the `💤 Idle` card published while the watcher has no probe state (after three stream failures) has no timer.

## Starting with Windows Terminal

The watcher only lives while at least one tab of a dedicated Windows Terminal profile is open. No Startup folder entry or logon autostart is used.

1. Set `sessionsDir` in `config.json` or keep the default `%LOCALAPPDATA%\discord-terminal-presence\sessions`.
2. In Windows Terminal, duplicate the SSH profile you already use, keep its icon, and give the copy a new GUID and the name **`presence`** (or any name you like; this is just an example).
3. Set the duplicate's `commandline` to:

   ```text
   "C:\Program Files\nodejs\node.exe" "C:\Users\<you>\tools\discord-terminal-presence\windows\terminal-session.mjs"
   ```

4. Put the new GUID in `defaultProfile` if you want this profile to open by default. Leave the original SSH profile untouched.

How it behaves:

- The first tab registers its PID, claims a startup lock and spawns a single hidden watcher. The watcher takes over the lock and opens the presence.
- Every tab opens its own interactive SSH session over a tty; additional tabs reuse the existing watcher. The card is live from the moment the tab connects, whether or not you enter tmux.
- When the last tab closes, the watcher sees an empty session registry on its next cycle (at most about 2 seconds), clears the activity and exits.
- If a tab dies abruptly, its record is discarded once the PID no longer exists.

`windows/start-hidden.vbs` is an optional helper that starts `src/index.mjs` without a console window when `node.exe` is not in `%ProgramFiles%\nodejs`; set `NODE_EXE` to override the executable. It is not needed by the Windows Terminal profile.

## What it sees and what it does not

The probe reads:

- `tmux list-panes -a` for every pane of every tmux session on the host: pane id, session, window, command, title, current directory, pane PID, window activity and whether the window and the pane are active.
- `/proc/stat` only for the `btime` line: the host boot time, used as the start of the card timer.
- `tmux capture-pane -p -S -12` of up to 32 agent panes per cycle, with ANSI escape sequences removed.
- `ps --ppid` only for panes whose command is `node` or `nodejs`, to tell an agent from a server.

An empty server is not an error: when `tmux list-panes -a` reports `no server running` or `error connecting to`, the probe treats it as zero panes.

The watcher publishes to Discord:

- `🧭 Orchestrating F fronts`: number of tmux sessions on the host with at least one agent pane.
- `💤 Idle`, `💻 Working..` or `💻 Working xN`: number of agent panes working.
- Optional image asset keys configured in `assets`.
- The start of Discord's elapsed timer, with the host boot time. Only the `💤 Idle` card without probe state has no timer.

It never publishes pane text, titles, prompts, commands, tool names, file paths, branch names, agent names, project names, PIDs, the SSH host or user. Logs and session files stay on the Windows machine.

## Known limitations and false positives

- **Heuristic activity detection.** The classifier looks for words such as `thinking`, `working`, `starting`, `connecting`, `initializing`, `loading`, `preparing`, `queued`, `waiting`, `generating` or `processing`, for `esc to interrupt`, and for braille spinner characters in the last 12 lines or in the pane title. In Claude Code it also reads the live progress line (`Scampering… (12s · ↓ 1.2k tokens)`). An agent with background shells or tasks also counts as working, even after its turn has ended: it is read from the footer of Claude Code (a count followed by a key hint, such as `2 background tasks · ↓ to manage` or `1 shell · enter to view tasks`) and Codex (`1 background terminal running`), so a development server left running in the background keeps that agent counted while it lives. The same words in unrelated TUI text can produce a false working front; conversely, a finished task can remain idle until the pane changes.
- **`Worked for` / `Cooked for` cut-off.** Activity before the last such line is ignored, so a completed task is not reported as working.
- **Agent panes of every session, with a cap.** Every 2 seconds the probe runs one `tmux list-panes -a`, keeps the panes whose command is `claude`, `opencode`, `codex`, `freebuff` or `node`, and captures at most 32 of them: active windows first, then the most recently active windows. A `node` pane counts as an agent only when `ps` shows `claude`, `codex`, `opencode` or `freebuff` among its children, so a server is skipped. A pane that disappears between listing and capture counts as not working and does not break the cycle. A pane left out of the cap does not add working agents. Panes whose command is anything else (an editor, a bare shell) are not inspected, so an agent started from there is not detected.
- **One watcher per session directory.** A lock whose PID is alive and was written after the last boot prevents a second watcher from starting; this is intentional. A lock or session file older than the last boot is discarded even if another process now uses that PID.
- **Windows and Discord Desktop only.** The watcher uses Discord's Windows named pipe. The tests run on Linux or Windows and do not need Discord, SSH or tmux.
- **Discord rate limits** may coalesce rapid updates; the 60-second heartbeat keeps the card fresh.
- **No remote daemon.** If the SSH connection drops, the probe exits and the watcher retries; after three consecutive failures it stops the stream and shows `💤 Idle`.

## Logs and troubleshooting

By default the log is `%LOCALAPPDATA%\discord-terminal-presence\watcher.log` and rotates to `watcher.log.1` at 1 MB. `watcher.lock` lives in the parent directory of `sessions`, and each tab writes `<pid>.json`.

- **Discord closed / pipe not found:** open Discord Desktop. The watcher logs each connection state change and retries on the next cycle.
- **SSH down or key not authorised:** run `node src/index.mjs --once` and check network, port, user and key. SSH errors appear in the log.
- **No tmux sessions with an agent on the host:** the card shows `💤 Idle` with the uptime timer. When the last tab closes, the activity is cleared and the watcher exits.
- **`Discord IPC ERROR`:** read the code and message in the log. Asset errors usually mean the key does not exist under Art Assets.
- **Activity does not change:** the watcher keeps the stream open and updates when the state changes. At least one live `<pid>.json` session file must exist.
- **Restart:** close all `presence` tabs, wait a few seconds and reopen the profile. Do not delete a lock file whose PID is alive and belongs to this boot.

## Development and tests

The project is plain ESM with no dependencies and no build step.

```bash
npm test        # or: node --test
```

The suite uses `node:test` with injected fakes for tmux, `ps`, Discord and SSH, so it runs on Linux or Windows without Discord, tmux or a remote host. All tests must pass; the current suite has 98 tests.

Layout:

```text
application/    front counting and orchestration of the probe state
domain/         tmux parsing, agent panes and the Working/Idle classifier
infrastructure/ adapters for tmux, ps and /proc
probe/          remote entry point (one-shot and --watch)
src/            watcher, Discord IPC, config, logger, session registry
windows/        Windows Terminal wrapper and optional hidden launcher
test/           node:test suite
```

## License

MIT. See [LICENSE](LICENSE).
