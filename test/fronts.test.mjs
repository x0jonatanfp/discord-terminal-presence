import assert from 'node:assert/strict';
import test from 'node:test';
import { readFronts, readPanelState } from '../application/read-panel-state.mjs';

const SEP = '\x1f';
const BOOT_SECONDS = 1795911833;

function paneLine({ paneId, session, command = 'claude', title = '', panePid = 10, windowActivity = 10, windowActive = true }) {
  return [
    paneId, session, '1.1', 'w', command, title, `/work/${session}`, String(panePid),
    String(windowActivity), windowActive ? '1' : '0', '1',
  ].join(SEP);
}

function fakeSystem({ clients = [], panes = [], allPanesError = null } = {}) {
  const captures = [];
  const inspectedChildren = [];
  const inspectedEnvironments = [];
  const calls = { allPanes: 0, bootSeconds: 0 };
  const knownPanes = panes.map((pane, index) => ({ panePid: 100 + index, ...pane }));
  const environments = new Map(clients.map((client) => [client.pid, [`PRESENCE_ID=${client.presenceId}`]]));
  const children = new Map(knownPanes.map((pane) => [pane.panePid, pane.childArguments ?? '']));
  const captureById = new Map(knownPanes.map((pane) => [pane.paneId, pane.capture]));
  const tmux = {
    async listClients() {
      return clients.map((client) => `${client.activity ?? 10}${SEP}${client.session}${SEP}${client.pid}${SEP}attached`).join('\n');
    },
    async allPanes() {
      calls.allPanes += 1;
      if (allPanesError) throw allPanesError;
      return knownPanes.map(paneLine).join('\n');
    },
    async capturePane(paneId) {
      captures.push(paneId);
      const capture = captureById.get(paneId);
      if (capture instanceof Error) throw capture;
      return capture ?? '';
    },
  };
  const processInspector = {
    async readEnvironment(pid) {
      inspectedEnvironments.push(pid);
      return environments.get(pid) ?? [];
    },
    async childArguments(pid) {
      inspectedChildren.push(pid);
      return children.get(pid) ?? '';
    },
  };
  const system = {
    async bootSeconds() {
      calls.bootSeconds += 1;
      return BOOT_SECONDS;
    },
  };
  return { tmux, processInspector, system, calls, captures, inspectedChildren, inspectedEnvironments };
}

const attachedClient = { pid: 1, session: 'alpha', presenceId: 'id-alpha' };

test('cuenta frentes y frentes trabajando en todas las sesiones, no solo en la conectada', async () => {
  const system = fakeSystem({
    clients: [attachedClient],
    panes: [
      { paneId: '%a1', session: 'alpha' },
      { paneId: '%b1', session: 'beta', capture: '✳ Thinking…' },
      { paneId: '%c1', session: 'gamma' },
    ],
  });
  assert.deepEqual(await readPanelState({ ...system, presenceId: 'id-alpha' }), {
    ok: true, idle: false, sessionsTotal: 3, sessionsWorking: 1, bootSeconds: BOOT_SECONDS,
  });
});

test('una sesión con solo zsh y sudo no es un frente', async () => {
  const system = fakeSystem({
    clients: [attachedClient],
    panes: [
      { paneId: '%a1', session: 'alpha', command: 'zsh' },
      { paneId: '%b1', session: 'beta', command: 'sudo' },
    ],
  });
  assert.deepEqual(await readPanelState({ ...system, presenceId: 'id-alpha' }), { ok: true, idle: true });
  assert.deepEqual(system.captures, []);
});

test('un panel node sin hijo de agente no se cuenta ni se captura', async () => {
  const system = fakeSystem({
    clients: [attachedClient],
    panes: [
      { paneId: '%a1', session: 'alpha', capture: '⠋ Working' },
      { paneId: '%a2', session: 'alpha', command: 'node', panePid: 20, childArguments: 'node server.js' },
    ],
  });
  assert.deepEqual(await readPanelState({ ...system, presenceId: 'id-alpha' }), {
    ok: true, idle: false, sessionsTotal: 1, sessionsWorking: 1, bootSeconds: BOOT_SECONDS,
  });
  assert.deepEqual(system.captures, ['%a1']);
  assert.deepEqual(system.inspectedChildren, [20]);
});

test('un panel node con hijo freebuff cuenta como agente', async () => {
  const system = fakeSystem({
    clients: [attachedClient],
    panes: [{ paneId: '%a1', session: 'alpha', command: 'node', childArguments: 'node /x/freebuff/index.js', capture: '⠋ Working' }],
  });
  assert.deepEqual(await readPanelState({ ...system, presenceId: 'id-alpha' }), {
    ok: true, idle: false, sessionsTotal: 1, sessionsWorking: 1, bootSeconds: BOOT_SECONDS,
  });
  assert.deepEqual(system.captures, ['%a1']);
});

test('dos paneles trabajando en la misma sesión cuentan como un frente trabajando', async () => {
  const system = fakeSystem({
    clients: [attachedClient],
    panes: [
      { paneId: '%a1', session: 'alpha', capture: '⠋ Working' },
      { paneId: '%a2', session: 'alpha', capture: '✳ Thinking…' },
    ],
  });
  assert.deepEqual(await readPanelState({ ...system, presenceId: 'id-alpha' }), {
    ok: true, idle: false, sessionsTotal: 1, sessionsWorking: 1, bootSeconds: BOOT_SECONDS,
  });
});

test('con más de 32 paneles-agente captura 32 y sessionsTotal cuenta todas las sesiones', async () => {
  const panes = Array.from({ length: 40 }, (_, index) => ({ paneId: `%p${index}`, session: `s${index}` }));
  const system = fakeSystem({ clients: [attachedClient], panes });
  const state = await readPanelState({ ...system, presenceId: 'id-alpha' });
  assert.deepEqual(state, { ok: true, idle: false, sessionsTotal: 40, sessionsWorking: 0, bootSeconds: BOOT_SECONDS });
  assert.equal(system.captures.length, 32);
  assert.equal(new Set(system.captures).size, 32);
});

test('un capturePane que falla cuenta como no trabajando y no rompe el ciclo', async () => {
  const system = fakeSystem({
    clients: [attachedClient],
    panes: [
      { paneId: '%a1', session: 'alpha', capture: new Error('panel desaparecido') },
      { paneId: '%b1', session: 'beta', capture: '⠋ Working' },
    ],
  });
  assert.deepEqual(await readPanelState({ ...system, presenceId: 'id-alpha' }), {
    ok: true, idle: false, sessionsTotal: 2, sessionsWorking: 1, bootSeconds: BOOT_SECONDS,
  });
});

test('sin clientes que coincidan con el PRESENCE_ID devuelve idle sin consultar paneles', async () => {
  const system = fakeSystem({
    clients: [{ pid: 1, session: 'alpha', presenceId: 'otro' }],
    panes: [{ paneId: '%a1', session: 'alpha', capture: '⠋ Working' }],
  });
  assert.deepEqual(await readPanelState({ ...system, presenceId: 'id-alpha' }), { ok: true, idle: true });
  assert.equal(system.calls.allPanes, 0);
  assert.deepEqual(system.captures, []);
});

test('sin ningún panel-agente en el host devuelve idle', async () => {
  const system = fakeSystem({
    clients: [attachedClient],
    panes: [{ paneId: '%a1', session: 'alpha', command: 'vim' }],
  });
  assert.deepEqual(await readPanelState({ ...system, presenceId: 'id-alpha' }), { ok: true, idle: true });
});

test('un error de tmux list-panes -a se propaga', async () => {
  const system = fakeSystem({ clients: [attachedClient], allPanesError: new Error('tmux list-panes falló') });
  await assert.rejects(readPanelState({ ...system, presenceId: 'id-alpha' }), /tmux list-panes falló/);
});

test('sin presenceId cuenta todos los clientes sin leer su entorno', async () => {
  const system = fakeSystem({
    clients: [{ pid: 1, session: 'alpha', presenceId: 'cualquiera' }],
    panes: [{ paneId: '%a1', session: 'alpha', capture: '⠋ Working' }],
  });
  assert.deepEqual(await readPanelState({ ...system }), {
    ok: true, idle: false, sessionsTotal: 1, sessionsWorking: 1, bootSeconds: BOOT_SECONDS,
  });
  assert.deepEqual(system.inspectedEnvironments, []);
});

test('una tarjeta Idle no lee /proc/stat', async () => {
  const noPanes = fakeSystem({ clients: [attachedClient], panes: [{ paneId: '%a1', session: 'alpha', command: 'vim' }] });
  assert.deepEqual(await readPanelState({ ...noPanes, presenceId: 'id-alpha' }), { ok: true, idle: true });
  assert.equal(noPanes.calls.bootSeconds, 0);
  const noClient = fakeSystem();
  assert.deepEqual(await readPanelState({ ...noClient, presenceId: 'id-alpha' }), { ok: true, idle: true });
  assert.equal(noClient.calls.bootSeconds, 0);
});

test('readFronts prioriza la ventana activa y después la actividad más reciente al recortar', async () => {
  const panes = [
    { paneId: '%idle-recent', session: 'recent', windowActive: false, windowActivity: 9999 },
    { paneId: '%active', session: 'active', windowActive: true, windowActivity: 1 },
    { paneId: '%idle-old', session: 'old', windowActive: false, windowActivity: 1 },
    ...Array.from({ length: 31 }, (_, index) => ({
      paneId: `%filler${index}`, session: `filler${index}`, windowActive: false, windowActivity: 100 + index,
    })),
  ];
  const system = fakeSystem({ panes });
  await readFronts(system);
  assert.equal(system.captures.length, 32);
  assert.equal(system.captures[0], '%active');
  assert.equal(system.captures[1], '%idle-recent');
  assert.equal(system.captures.includes('%idle-old'), false);
});
