import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectAgent, detectWorking, parseSessionPanes, collectProbeState, watchProbeState, DEFAULT_WATCH_INTERVAL_MS,
  stopWhenDisconnected, parseProbeArguments, main,
} from '../probe/state.mjs';
import { createProbeAdapters } from '../infrastructure/probe-adapters.mjs';

function fakeProbe({ command = 'claude', title = 'Task title', capture = '', cwd = '/workspace/repo' } = {}) {
  const calls = [];
  const execFile = async (binary, args) => {
    calls.push({ binary, args });
    if (binary.endsWith('/tmux') && args[0] === 'list-panes') {
      return { stdout: `%18\x1finfra\x1f1.1\x1feditor\x1f${command}\x1f${title}\x1f${cwd}\x1f123\x1f1793024400\x1f1\x1f1` };
    }
    if (binary.endsWith('/tmux') && args[0] === 'capture-pane') return { stdout: capture };
    if (binary.endsWith('/ps')) return { stdout: command === 'node' ? 'node /opt/freebuff/bin/cli.js' : '' };
    throw new Error(`unexpected ${binary} ${args.join(' ')}`);
  };
  const readFile = async (file) => {
    if (file === '/proc/stat') return 'cpu  1 2 3\nbtime 1795911833\nprocesses 9\n';
    throw new Error(`unexpected file ${file}`);
  };
  return { execFile, readFile, calls };
}

function failingTmux(stderr) {
  return async (binary) => {
    if (binary.endsWith('/tmux')) throw Object.assign(new Error('tmux failed'), { stderr });
    return { stdout: '' };
  };
}

test('parsea los campos de los paneles', () => {
  assert.deepEqual(parseSessionPanes('%18\x1finfra\x1f1.1\x1feditor\x1fclaude\x1fTask\x1f/tmp/repo\x1f123\x1f1792793200\x1f1\x1f1'), [{
    paneId: '%18', session: 'infra', pane: '1.1', window: 'editor', command: 'claude', title: 'Task',
    paneCwd: '/tmp/repo', panePid: 123,
    windowActivity: 1792793200, windowActive: true, paneActive: true,
  }]);
  assert.deepEqual(parseSessionPanes('broken'), []);
});

test('detecta los cuatro agentes y shells mediante el comando del pane y sus hijos', () => {
  assert.equal(detectAgent('claude'), 'claude');
  assert.equal(detectAgent('/usr/bin/opencode'), 'opencode');
  assert.equal(detectAgent('codex'), 'codex');
  assert.equal(detectAgent('node', 'node /opt/freebuff/bin/cli.js'), 'freebuff');
  assert.equal(detectAgent('zsh'), 'shell');
  assert.equal(detectAgent('python'), 'other');
});

test('detecta señales TUI actuales y descarta historial anterior a Worked for/Cooked for', () => {
  const cases = [
    ['✳ Thinking…', true],
    ['✽ Working...', true],
    ['Thinking through the problem', true],
    ['starting your model session', true],
    ['Connecting to the model', true],
    ['Loading...', true],
    ['Waiting for response', true],
    ['Esc', false],
    ['esc to interrupt', true],
    ['Esc interrupt', true],
    ['thinking... 8s ■ Esc', true],
    ['↓ Back to bottom · esc\n\n› Ask Codex to do anything\nenter/esc latest · ? shortcuts', false],
    ['⠋ Reading files', true],
    ['⠙ Processing', true],
    ['⠹ Running', true],
    ['Codex\nWorked for 2m 13s\n$', false],
    ['running tests\nWorked for 2m 13s\n$', false],
    ['⠋ old spin\nWorked for 2m 13s\n$', false],
    ['Freebuff\nCooked for 17s\n$', false],
    ['Prompt and previous text without activity', false],
  ];
  for (const [capture, expected] of cases) assert.equal(detectWorking(capture), expected, capture);
  assert.equal(detectWorking('Worked for 4s\n$', 'Thinking'), true);
  assert.equal(detectWorking('plain', 'Thinking through the problem'), true);
  assert.equal(detectWorking('plain', 'prompt esc'), false);
  assert.equal(detectWorking('⠋ working', 'Cooked for 4s'), true);
  assert.equal(detectWorking('plain', 'Worked for 3m'), false);
  assert.equal(detectWorking('\u001b[32m⠋ Working...\u001b[0m'), true);
});

test('detecta el indicador animado de Claude Code y descarta estados terminados', () => {
  const cases = [
    ['✻ Scampering… (12s · ↓ 1.2k tokens · thought for 3s)', true],
    ['· Bloviating… (1m 12s · ↓ 3.1k tokens)', true],
    ['* Scampering… (45s · ↓ 2.4k tokens)', true],
    ['✻ Cogitated for 9m 51s · done 19:28', false],
    ['✻ Crunched for 43s · done 9:55', false],
    ['The label "Scampering… (12s" appears in this sentence.', false],
    ['⏵⏵ auto mode on (shift+tab to cycle)', false],
    ['✻ Scampering… (12s · ↓ 1.2k tokens)\nWorked for 20s', false],
  ];
  for (const [capture, expected] of cases) assert.equal(detectWorking(capture), expected, capture);
});

test('detecta shell en segundo plano en el pie de Claude Code y Codex', () => {
  const cases = [
    ['✻ Worked for 20s\n  ⏵⏵ bypass permissions on · 1 shell · ↓ to manage', true],
    ['✻ Worked for 20s\n  ⏵⏵ bypass permissions on · 2 shells · ↓ to manage', true],
    ['Worked for 20s\n  1 shell · ↓ to manage', true],
    ['  ⏵⏵ auto mode on · 1 shell · ↓ to manage                                                                        /rc', true],
    ['⏵⏵ auto mode on · 2 background tasks · ↓ to manage    /rc', true],
    ['⏵⏵ auto mode on · 2 background tasks · shift+↓ to manage', true],
    ['Worked for 20s\n2 background tasks · ↓ to manage', true],
    ['⏵⏵ bypass permissions on · 1 shell · enter to view tasks', true],
    ['⏵⏵ auto mode on · 3 monitors · ↓ to manage', true],
    ['⏵⏵ auto mode on · 2 background tasks · enter to hide tasks', true],
    ['⏵⏵ auto mode on · 1 background task · enter to view tasks', true],
    ['⏵⏵ auto mode on · 4 background tasks · enter to view tasks', true],
    ['4 background tasks · enter to view tasks', true],
    ['⏵⏵ auto mode on · 4 background tasks · enter to view tasks    /rc', true],
    ['⏵⏵ bypass permissions on · 2 background tasks · enter to view tasks', true],
    ['⏸ plan mode on · 1 background task · enter to view tasks', true],
    ['✻ Worked for 20s\n⏵⏵ auto mode on · 4 background tasks · enter to view tasks', true],
    ['Worked for 20s\n  ⏵⏵ auto mode on · 1 shell · ↓ to manage                                                                        /rc', true],
    ['Worked for 20s\n  ⏵⏵ bypass permissions on · 2 shells · ↓ to manage  ~76k uncached · /clear to start fresh', true],
    ['Worked for 20s\n  1 background terminal running · /ps to view · /stop to close', true],
    ['Worked for 20s\n  2 background terminals running · /ps to view · /stop to close', true],
    ['Worked for 20s\n  1 background terminal running · /ps to view · /stop to close  /ps', true],
    ['Worked for 20s\nI started 1 shell for the build', false],
    ['Worked for 20s\nshells still running', false],
    ['Worked for 20s\nNo background terminals running.', false],
    ['Worked for 20s\n1 shell · other menu', false],
    ['Worked for 20s\n1 shell · ↓ to manage extra', false],
    ['Worked for 20s\nI started 4 background tasks', false],
    ['Worked for 20s\n4 background tasks · enter to view tasks extra', false],
    ['Worked for 20s\n2 background tasks · ↓ to manage extra', false],
    ['There are 2 background tasks to manage', false],
    ['⏵⏵ auto mode on · ↓ to manage', false],
    ['3 files · enter to open', false],
  ];
  for (const [capture, expected] of cases) assert.equal(detectWorking(capture), expected, capture);
});

test('probe cuenta el panel-agente del host y si trabaja', async () => {
  const cases = [
    ['claude', '✳ Thinking…', true],
    ['node', 'Esc to interrupt', true],
    ['codex', 'Worked for 1m\nordinary output', false],
    ['opencode', '⠋ Working', true],
  ];
  for (const [command, capture, working] of cases) {
    const fake = fakeProbe({ command, capture });
    const state = await collectProbeState(fake);
    assert.deepEqual(state, { ok: true, idle: false, sessionsTotal: 1, agentsWorking: working ? 1 : 0, bootSeconds: 1795911833 });
    assert.ok(fake.calls.some(({ args }) => args[0] === 'capture-pane' && args.includes('%18')));
  }
});

test('sin servidor de tmux la sonda informa cero frentes con la hora de arranque', async () => {
  for (const stderr of [
    'no server running on /tmp/tmux-1000/default',
    'error connecting to /tmp/tmux-1000/default (No such file or directory)',
  ]) {
    const state = await collectProbeState({ execFile: failingTmux(stderr), readFile: fakeProbe().readFile });
    assert.deepEqual(state, { ok: true, idle: false, sessionsTotal: 0, agentsWorking: 0, bootSeconds: 1795911833 });
  }
});

test('un error de tmux distinto de servidor ausente se propaga', async () => {
  await assert.rejects(
    collectProbeState({ execFile: failingTmux('cannot find terminal'), readFile: fakeProbe().readFile }),
    /tmux failed/,
  );
  await assert.rejects(collectProbeState({ execFile: async (binary) => {
    if (binary.endsWith('/tmux')) throw new Error('tmux unavailable');
    return { stdout: '' };
  } }), /tmux unavailable/);
});

test('watchProbeState emite solo cambios TUI y deja de emitir al detenerse', async () => {
  const seen = [];
  let calls = 0;
  const collectState = async () => {
    calls += 1;
    return { ok: true, idle: false, sessionsTotal: 2, agentsWorking: calls < 4 ? 1 : 0 };
  };
  const watcher = await watchProbeState({
    intervalMs: 10, collectState,
    onState: (state) => seen.push(state),
  });
  await new Promise((resolve) => setTimeout(resolve, 60));
  watcher.stop();
  assert.deepEqual(seen, [
    { ok: true, idle: false, sessionsTotal: 2, agentsWorking: 1 },
    { ok: true, idle: false, sessionsTotal: 2, agentsWorking: 0 },
  ]);
  const total = seen.length;
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(seen.length, total);
});

test('adapter lista todos los paneles del host con la actividad de su ventana', async () => {
  let invocation;
  const { tmux } = createProbeAdapters({
    execFile: async (binary, args) => {
      invocation = { binary, args };
      return { stdout: 'pane line\n' };
    },
  });
  assert.equal(await tmux.allPanes(), 'pane line\n');
  assert.equal(invocation.binary, '/usr/bin/tmux');
  assert.deepEqual(invocation.args.slice(0, 3), ['list-panes', '-a', '-F']);
  assert.match(invocation.args[3], /#\{window_activity\}.#\{window_active\}.#\{pane_active\}$/);
});

test('adapter traduce servidor tmux ausente a cero paneles y propaga otros errores', async () => {
  for (const stderr of [
    'no server running on /tmp/tmux-1000/default',
    'error connecting to /tmp/tmux-1000/default (No such file or directory)',
  ]) {
    const { tmux } = createProbeAdapters({ execFile: failingTmux(stderr) });
    assert.equal(await tmux.allPanes(), '');
  }
  const { tmux } = createProbeAdapters({ execFile: failingTmux('protocol error') });
  await assert.rejects(tmux.allPanes(), /tmux failed/);
  const noStderr = createProbeAdapters({ execFile: async () => { throw new Error('spawn tmux ENOENT'); } }).tmux;
  await assert.rejects(noStderr.allPanes(), /spawn tmux ENOENT/);
});

test('adapter lee la hora de arranque de btime en /proc/stat', async () => {
  let readPath;
  const { system } = createProbeAdapters({
    readFile: async (file) => {
      readPath = file;
      return 'cpu 1 2 3\nbtime 1795911833\nprocesses 9\n';
    },
  });
  assert.equal(await system.bootSeconds(), 1795911833);
  assert.equal(readPath, '/proc/stat');
  for (const stat of ['cpu 1 2 3\nprocesses 9\n', 'btime abc\n', 'btime 0\n', 'btime -5\n', '']) {
    const broken = createProbeAdapters({ readFile: async () => stat }).system;
    await assert.rejects(broken.bootSeconds(), /btime de \/proc\/stat/);
  }
});

test('adapter captura solo las últimas líneas con tmux capture-pane -p', async () => {
  let invocation;
  const { tmux } = createProbeAdapters({
    execFile: async (binary, args, options) => {
      invocation = { binary, args, options };
      return { stdout: 'captured panel\n' };
    },
  });
  assert.equal(await tmux.capturePane('%18'), 'captured panel\n');
  assert.deepEqual(invocation.args, ['capture-pane', '-p', '-t', '%18', '-S', '-12']);
  assert.equal(invocation.options.encoding, 'utf8');
});

test('parseProbeArguments solo acepta --watch', () => {
  assert.deepEqual(parseProbeArguments([]), { watch: false });
  assert.deepEqual(parseProbeArguments(['--watch']), { watch: true });
  assert.throws(() => parseProbeArguments(['--presence-id', 'abc']), /--presence-id/);
  assert.throws(() => parseProbeArguments(['--watch', '--otra']), /--otra/);
});

test('main rechaza el antiguo --presence-id sin ejecutar la sonda', async () => {
  const errors = [];
  const previousExitCode = process.exitCode;
  await main({
    argv: ['--presence-id', 'abc'],
    stdout: { write() {} },
    stderr: { write: (text) => errors.push(text) },
  });
  process.exitCode = previousExitCode;
  assert.match(errors.join(''), /--presence-id/);
});

test('stopWhenDisconnected detiene el probe al cerrarse stdin, stdout o ante EPIPE, una sola vez', async () => {
  const { PassThrough } = await import('node:stream');
  for (const trigger of [
    (stdin) => stdin.end(),
    (stdin) => stdin.destroy(),
    (stdin, stdout) => stdout.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' })),
  ]) {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    let stops = 0;
    stopWhenDisconnected(() => { stops += 1; }, { stdin, stdout });
    assert.equal(stops, 0);
    trigger(stdin, stdout);
    await new Promise((resolve) => setImmediate(resolve));
    stdin.destroy();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(stops, 1);
  }
});

test('watchProbeState consulta cada 2 segundos por defecto para no saturar la CPU', async () => {
  assert.equal(DEFAULT_WATCH_INTERVAL_MS, 2000);
  let calls = 0;
  const watcher = await watchProbeState({
    collectState: async () => { calls += 1; return { ok: true }; },
    onState: () => {},
  });
  await new Promise((resolve) => setTimeout(resolve, 600));
  watcher.stop();
  assert.equal(calls, 1);
});
