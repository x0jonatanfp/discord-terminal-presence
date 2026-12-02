import { execFile as nodeExecFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile as nodeReadFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createProbeAdapters } from '../infrastructure/probe-adapters.mjs';
import { detectAgent, detectWorking, isAgentPane, parseSessionPanes } from '../domain/panel-state.mjs';
import { readPanelState } from '../application/read-panel-state.mjs';

const execFile = promisify(nodeExecFile);

export { detectAgent, detectWorking, isAgentPane, parseSessionPanes };

export async function collectProbeState({
  execFile: injectedExecFile = execFile,
  readFile: injectedReadFile = nodeReadFile,
} = {}) {
  return readPanelState(createProbeAdapters({ execFile: injectedExecFile, readFile: injectedReadFile }));
}

export function parseProbeArguments(argv) {
  const unsupported = argv.find((argument) => argument.startsWith('--') && argument !== '--watch');
  if (unsupported) throw new Error(`Argumento no soportado: ${unsupported}.`);
  return { watch: argv.includes('--watch') };
}

export const DEFAULT_WATCH_INTERVAL_MS = 2000;

export async function watchProbeState({
  onState,
  collectState = collectProbeState,
  intervalMs = DEFAULT_WATCH_INTERVAL_MS,
  ...options
} = {}) {
  if (typeof onState !== 'function') throw new TypeError('onState es obligatorio.');
  let last = null;
  let closed = false;
  let running = false;
  let pending = false;

  const collect = async () => {
    if (closed) return;
    if (running) { pending = true; return; }
    running = true;
    let state;
    try {
      state = await collectState(options);
    } catch (error) {
      state = { ok: false, error: error.message };
    } finally {
      running = false;
    }
    if (closed) return;
    const serialized = JSON.stringify(state);
    if (serialized !== last) {
      last = serialized;
      onState(state);
    }
    if (pending) { pending = false; void collect(); }
  };

  const timer = setInterval(() => { void collect(); }, intervalMs);
  await collect();

  return {
    stop() {
      closed = true;
      clearInterval(timer);
    },
  };
}

export function stopWhenDisconnected(stop, { stdin = process.stdin, stdout = process.stdout } = {}) {
  let done = false;
  const once = () => { if (!done) { done = true; stop(); } };
  stdin.on('end', once);
  stdin.on('close', once);
  stdout.on('error', once);
  stdin.resume();
}

export async function main({ argv = process.argv.slice(2), stdout = process.stdout, stderr = process.stderr } = {}) {
  try {
    const { watch } = parseProbeArguments(argv);
    if (watch) {
      const watcher = await watchProbeState({
        onState: (state) => stdout.write(`${JSON.stringify(state)}\n`),
      });
      const stop = () => { watcher.stop(); process.exit(0); };
      stopWhenDisconnected(stop);
      process.once('SIGTERM', stop);
      process.once('SIGINT', stop);
      return;
    }
    const result = await collectProbeState();
    stdout.write(`${JSON.stringify(result)}\n`);
  } catch (error) {
    stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}
