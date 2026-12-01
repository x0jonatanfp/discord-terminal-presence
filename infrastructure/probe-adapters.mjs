import { execFile as nodeExecFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile as nodeReadFile } from 'node:fs/promises';

const execFile = promisify(nodeExecFile);
const BINARIES = { tmux: '/usr/bin/tmux', ps: '/usr/bin/ps' };
const PANE_FORMAT = '#{pane_id}\x1f#{session_name}\x1f#{window_index}.#{pane_index}\x1f#{window_name}\x1f#{pane_current_command}\x1f#{pane_title}\x1f#{pane_current_path}\x1f#{pane_pid}\x1f#{window_activity}\x1f#{window_active}\x1f#{pane_active}';

function execute(binary, args, dependencies) {
  return dependencies.execFile(binary, args, {
    encoding: 'utf8',
    timeout: 10000,
    maxBuffer: 64 * 1024 * 1024,
  }).then(({ stdout }) => stdout);
}

export function createProbeAdapters({
  execFile: injectedExecFile = execFile,
  readFile: injectedReadFile = nodeReadFile,
} = {}) {
  const dependencies = { execFile: injectedExecFile, readFile: injectedReadFile };
  const tmux = {
    listClients() {
      return execute(BINARIES.tmux, ['list-clients', '-F', '#{client_activity}\x1f#{client_session}\x1f#{client_pid}\x1f#{client_flags}'], dependencies);
    },
    allPanes() {
      return execute(BINARIES.tmux, ['list-panes', '-a', '-F', PANE_FORMAT], dependencies);
    },
    capturePane(paneId) {
      return execute(BINARIES.tmux, ['capture-pane', '-p', '-t', paneId, '-S', '-12'], dependencies);
    },
  };
  const processInspector = {
    async readEnvironment(pid) {
      try { return String(await dependencies.readFile(`/proc/${pid}/environ`, 'utf8')).split('\0'); }
      catch { return []; }
    },
    childArguments(pid) {
      return execute(BINARIES.ps, ['-o', 'args=', '--ppid', String(pid)], dependencies);
    },
  };
  const system = {
    async bootSeconds() {
      const stat = String(await dependencies.readFile('/proc/stat', 'utf8'));
      const match = /^btime\s+(\d+)\r?$/m.exec(stat);
      const seconds = match ? Number(match[1]) : NaN;
      if (!Number.isSafeInteger(seconds) || seconds < 1) throw new Error('No se pudo leer btime de /proc/stat.');
      return seconds;
    },
  };
  return { tmux, processInspector, system };
}
