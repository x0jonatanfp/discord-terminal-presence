import test from 'node:test';
import assert from 'node:assert/strict';
import { detectAgent, detectWorking, parseClients, parseSessionPanes, collectProbeState, watchProbeState, stopWhenDisconnected } from '../probe/state.mjs';
import { createProbeAdapters } from '../infrastructure/probe-adapters.mjs';

function fakeProbe({ command = 'claude', title = 'Task title', capture = '', cwd = '/workspace/repo', presenceId = 'wanted' } = {}) {
  const calls = [];
  const execFile = async (binary, args) => {
    calls.push({ binary, args });
    if (binary.endsWith('/tmux') && args[0] === 'list-clients') return { stdout: '10\x1fold\x1f101\n20\x1finfra\x1f202\n' };
    if (binary.endsWith('/tmux') && args[0] === 'list-panes') {
      return { stdout: `%18\x1finfra\x1f1.1\x1feditor\x1f${command}\x1f${title}\x1f${cwd}\x1f123\x1f1793024400\x1f1\x1f1` };
    }
    if (binary.endsWith('/tmux') && args[0] === 'capture-pane') return { stdout: capture };
    if (binary.endsWith('/ps')) return { stdout: command === 'node' ? 'node /opt/freebuff/bin/cli.js' : '' };
    throw new Error(`unexpected ${binary} ${args.join(' ')}`);
  };
  const readFile = async (file) => {
    if (file === '/proc/101/environ') return 'PRESENCE_ID=other\0';
    if (file === '/proc/202/environ') return `PRESENCE_ID=${presenceId}\0`;
    if (file === '/proc/stat') return 'cpu  1 2 3\nbtime 1795911833\nprocesses 9\n';
    throw new Error(`unexpected file ${file}`);
  };
  return { execFile, readFile, calls };
}

test('parsea clientes y campos de los paneles', () => {
  assert.deepEqual(parseClients('bad\n10\x1fold\x1f101\n20\x1finfra\x1f202\x1fattached,focused,UTF-8\n30\x1fx\x1f303\x1fattached,UTF-8'), [
    { activity: 10, session: 'old', pid: 101, focused: false },
    { activity: 20, session: 'infra', pid: 202, focused: true },
    { activity: 30, session: 'x', pid: 303, focused: false },
  ]);
  assert.deepEqual(parseClients(''), []);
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

test('probe cuenta como frente el panel-agente del host y si trabaja', async () => {
  const cases = [
    ['claude', '✳ Thinking…', true],
    ['node', 'Esc to interrupt', true],
    ['codex', 'Worked for 1m\nordinary output', false],
    ['opencode', '⠋ Working', true],
  ];
  for (const [command, capture, working] of cases) {
    const fake = fakeProbe({ command, capture });
    const state = await collectProbeState({ ...fake, presenceId: 'wanted' });
    assert.deepEqual(state, { ok: true, idle: false, sessionsTotal: 1, sessionsWorking: working ? 1 : 0, bootSeconds: 1795911833 });
    assert.ok(fake.calls.some(({ args }) => args[0] === 'capture-pane' && args.includes('%18')));
  }
});

test('probe devuelve idle sin clientes y no consulta captura', async () => {
  const calls = [];
  const state = await collectProbeState({ execFile: async (binary, args) => {
    calls.push(args[0]);
    return { stdout: '' };
  } });
  assert.deepEqual(state, { ok: true, idle: true });
  assert.deepEqual(calls, ['list-clients']);
  await assert.rejects(collectProbeState({ execFile: async (binary) => {
    if (binary.endsWith('/tmux')) throw new Error('tmux unavailable');
    return { stdout: '' };
  } }), /tmux unavailable/);
});

test('el probe filtra clientes por PRESENCE_ID', async () => {
  const fake = fakeProbe({ capture: 'plain', presenceId: 'wanted' });
  const state = await collectProbeState({ ...fake, presenceId: 'missing' });
  assert.deepEqual(state, { ok: true, idle: true });
});

test('watchProbeState emite solo cambios TUI y deja de emitir al detenerse', async () => {
  const seen = [];
  let calls = 0;
  const collectState = async () => {
    calls += 1;
    return { ok: true, idle: false, sessionsTotal: 2, sessionsWorking: calls < 4 ? 1 : 0 };
  };
  const watcher = await watchProbeState({
    intervalMs: 10, collectState,
    onState: (state) => seen.push(state),
  });
  await new Promise((resolve) => setTimeout(resolve, 60));
  watcher.stop();
  assert.deepEqual(seen, [
    { ok: true, idle: false, sessionsTotal: 2, sessionsWorking: 1 },
    { ok: true, idle: false, sessionsTotal: 2, sessionsWorking: 0 },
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
