# AGENTS.md · discord-terminal-presence

Guide for coding agents. What it is, how it is installed and how it is configured is in `README.md` (and `README.es.md`).

## What it is

Discord presence (Rich Presence) for the tmux sessions of a remote Linux host. A watcher on Windows, where Discord's local named pipe lives, keeps the card in sync with the host as soon as a tab of the dedicated Windows Terminal profile is connected over SSH, before entering tmux: `🧭 Orchestrating F fronts` (a front is a tmux session with at least one agent pane) and `💤 Idle`, `💻 Working..` or `💻 Working xN` (N = working agent panes), with Discord's elapsed timer counting from the host boot, also with zero fronts. **It never publishes conversation text**, nor agent or project names, paths, commands, PIDs or the host.

ESM project in plain JavaScript: no npm dependencies and no build.

## Architecture

Two halves that run on different machines:

- **Watcher (Windows).** `src/index.mjs` is the entry point. It keeps a persistent SSH connection per set of tabs, talks to Discord over IPC (`src/discord-ipc.mjs`, named pipe) and builds the activity (`src/presence.mjs`). `src/probe-client.mjs` launches the probe over SSH (`buildProbeCommand`, `runProbe`, `startProbeStream`). `src/sessions.mjs` manages the per-tab session registry (`<pid>.json`) and the watcher lock. `src/config.mjs` loads `config.json`. `src/logger.mjs` writes the log.
- **Probe (remote host).** `probe/state.mjs` is the remote entry point (one-shot mode or `--watch`). It reads tmux, `/proc` and `ps`, and emits a JSON line when the state changes. It installs nothing and writes nothing to the host.
- **Shared layers**, used by the probe:
  - `domain/panel-state.mjs`: parsing of `tmux list-panes -a`, `isAgentPane`, agent detection and the Working/Idle state (pure functions).
  - `application/read-panel-state.mjs`: `readFronts` and `readPanelState`, which count open fronts and working agents.
  - `infrastructure/probe-adapters.mjs`: adapters that run tmux and `ps`, and read `/proc` (`bootSeconds` from the `btime` line of `/proc/stat`).

Dependencies: `domain/` and `application/` do not import from `infrastructure/` (checked with grep). The adapters are injected from `probe/state.mjs` (`createProbeAdapters`).

**Important:** the probe imports `application/`, `domain/` and `infrastructure/`, so the full repo tree must exist on the host, not only `probe/`.

## Commands

| Command | What it does |
| --- | --- |
| `npm test` (or `node --test`) | Runs the suite with `node:test`. |
| `node src/index.mjs --once` | Runs one probe query, prints the JSON and exits. It does not connect to Discord. Exits with 2 if the configuration is missing or invalid, and with 1 if SSH fails. |
| `node probe/state.mjs` | Runs the probe directly on the host: one JSON line with the front counts and the host boot time. |
| `node src/index.mjs --verbose` | Normal watcher, with the log also on stdout. Use only for debugging. |

Flags of `src/index.mjs`: `--once`, `--verbose`, `--sessions-dir <dir>` and `--claim-lock-pid <pid>` (internal, used by the Windows Terminal wrapper). Any other `--` flag is rejected.

## How to test a change

- Tests in `test/*.test.mjs`, with `node:test`. They cover configuration, sessions, Discord IPC, probe, probe client, fronts, presence and the Windows Terminal wrapper.
- The tests use injected fakes for tmux, `ps`, Discord and SSH. They do not need Discord, tmux or a remote host, and run on Linux or Windows.
- A single file: `node --test test/presence.test.mjs`.
- Before accepting a change: the full `npm test`. All tests must pass.
- Every new behaviour or fixed bug comes with its test in the same change. The classifiers (`detectWorking`, `detectAgent`, `isAgentPane`) and the front counting are where regressions happen most often: add positive and negative cases.

## Conventions

- JavaScript ESM (`"type": "module"`), no TypeScript or build. Imports with the `.mjs` extension.
- Code names in English. Documentation: `README.md` in English and `README.es.md` in Spanish (the code does not have a fixed comment language).
- **Version:** every commit is a version and carries its own number in `package.json`. Something new, or a piece removed, raises the second number; anything else raises the third. The commit message does not mention the version. The first number only changes on request. `.versioning.json` declares the package and the maintainer's tool writes the number before each commit: never edit it by hand.
- Commits in Conventional Commits, in the style of the history.
- `config.json` (not versioned) based on `config.example.json`. Discord's `applicationId` is public, but tokens or passwords are never put in the configuration.

## Decisions and pitfalls

- **Only metadata and state.** The probe never sends screen text, titles, prompts, commands, tool names, paths, branches, PIDs, the host or the SSH user. The card publishes only two counts, `sessionsTotal` and `agentsWorking`, plus the server boot time (`bootSeconds`) that Discord draws as an elapsed timer. Any change that widens what is published to Discord must be treated as a privacy change.
- **Timer = server uptime.** Discord counts elapsed hours from `timestamps.start`, and with several tmux sessions there is no natural start, so the card starts at the host boot. The value comes from the integer `btime` line of `/proc/stat`, not from subtracting `/proc/uptime` from the current time: that would change every cycle and re-send the card on each poll. The `💤 Idle` card with zero fronts keeps the timer; only the `💤 Idle` card published without probe state (after three stream failures) has none.
- **Heuristic detection.** `detectWorking` looks for keywords (`thinking`, `working`, `generating`...), `esc to interrupt` and spinner characters in the last 12 lines or in the title. It also counts Claude Code's live progress line and the background footer of Claude Code and Codex, anchored to the whole line so conversation text does not match. The Claude Code footer is matched by structure (count, noun, key hint) because it mixes nouns and hints freely: never pin a fixed pair. It also changes these texts between versions: if the card shows `Idle` with agents working, compare the live panes with these patterns first. It produces false positives and can leave an `Idle` state after a finished task. This is documented in the README.
- **`Worked for` / `Cooked for`.** Activity before the last of those lines is ignored, so that a finished task is not marked as working.
- **Every pane of the host, with a cap.** Each cycle the probe runs one `tmux list-panes -a`, keeps the panes whose command is `claude`, `opencode`, `codex`, `freebuff` or `node`, and captures up to 32 of them (active windows first, then the most recently active windows) with one `capture-pane` each. A `node` pane counts as an agent only when `ps` shows `claude`, `codex`, `opencode` or `freebuff` among its children: a server is skipped and its pane is not captured. Panes with any other command (an editor, a bare shell) are not captured, so an agent started from there is not detected as working. `sessionsTotal` counts the tmux sessions with at least one agent pane, even when the cap leaves one out; only captured agent panes add to `agentsWorking`. Keep the cap and the filter when touching this: the probe runs in a loop.
- **A front is a tmux session with an agent.** `sessionsTotal` is the number of distinct tmux sessions on the host that have at least one agent pane; `agentsWorking` is the number of captured agent panes working, in any session or window, so two working panes in the same session count twice and the value can exceed `sessionsTotal`. A session with only `zsh`, `sudo`, `htop` or an editor is not a front.
- **The connected tab is the switch.** The watcher opens one probe stream as soon as one live tab record exists and keeps it while any tab lives; it never looks at tmux clients, environment variables or which session the person entered. `PRESENCE_ID` no longer exists, the shell remote command only prints the MOTD and starts the shell, and a change in the set of live tabs does not restart the stream. An empty tmux server is not an error: the probe reports zero panes and the card shows `💤 Idle` with the uptime timer.
- **One watcher per sessions directory.** A stale lock with a live PID blocks a second watcher, on purpose. Do not delete a lock whose PID is still alive.
- **No remote daemon.** If SSH drops, the probe exits and the watcher retries; after three consecutive failures it stops the stream and shows `Idle`.
- **Discord only on Windows.** The IPC uses the Windows named pipe. The tests do not need it.
- **Heartbeat.** It re-sends the same activity every 60 seconds, and the minimum `pollIntervalMs` is 2000 ms (lower values are raised with a warning).
- **Length limit.** `presence.mjs` truncates texts to 128 UTF-8 bytes; respect that limit when adding fields.
- **Assets.** The code only references image keys; it never downloads or generates images. The keys are case-sensitive. Only the large image is used: there are no per-agent small images.

## Maintenance

- This file and the `README.md` are updated in the same change that makes them outdated.
- Only publishable content goes here: no local paths, machine ports, IPs, secret profiles or personal data.
