import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { run } from '../src/index.mjs';

async function configFile(t, { sessionsDir, pollIntervalMs = 5000 } = {}) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'discord-presence-run-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'config.json');
  await writeFile(file, JSON.stringify({
    applicationId: 'test-app', pollIntervalMs,
    ssh: { host: 'remote', port: 22, user: 'tester' },
    ...(sessionsDir ? { sessionsDir } : {}),
  }));
  return { file, dir };
}

const state = { ok: true, idle: false, sessionsTotal: 2, agentsWorking: 1, bootSeconds: 1795911833 };

function harness(
  states = [],
  { sessions = [123, 456], lock = { acquired: true }, clockStep = 1000, finishWhen, onSend } = {},
) {
  const sent = [];
  const logs = [];
  let clock = 0;
  let streamOpens = 0;
  const queue = [...states];
  const discord = {
    connected: false,
    connects: 0,
    async connect() { this.connects += 1; this.connected = true; },
    setActivity(activity) {
      sent.push(activity);
      if (finishWhen?.(activity, sent)) process.emit('SIGINT');
      onSend?.(activity, sent, discord);
    },
    close() { this.connected = false; },
  };
  const logger = { info: async (line) => logs.push(line), warn: async (line) => logs.push(line), error: async (line) => logs.push(line) };
  const streamFactory = ({ onState, onError }) => {
    streamOpens += 1;
    let stopped = false;
    let timer = null;
    const step = () => {
      if (stopped) return;
      const item = queue.shift();
      if (item === undefined) return;
      if (item instanceof Error) onError(item);
      else {
        clock += clockStep;
        onState(item);
      }
      timer = setTimeout(step, 0);
    };
    timer = setTimeout(step, 0);
    return { stop() { stopped = true; clearTimeout(timer); } };
  };
  return {
    sent, logs, discord, get streamOpens() { return streamOpens; },
    options: {
      argv: [], configPath: undefined,
      query: async () => state,
      streamFactory,
      discordFactory: () => discord,
      loggerFactory: async () => logger,
      sleepFn: async () => { process.emit('SIGINT'); },
      now: () => clock,
      sessionReader: async () => sessions,
      lockClaimer: async () => lock,
      lockReleaser: async () => true,
      signals: process,
    },
  };
}

test('publica Working y pasa a Idle tras tres fallos del stream', async (t) => {
  const h = harness([state, new Error('ssh down'), new Error('ssh down'), new Error('ssh down')], {
    finishWhen: (activity) => activity?.details === '💤 Idle',
  });
  h.options.configPath = (await configFile(t)).file;
  await run(h.options);
  assert.equal(h.sent.length, 2);
  assert.equal(h.sent[0].details, '🧭 Orchestrating 2 fronts');
  assert.equal(h.sent[0].state, '💻 Working..');
  assert.deepEqual(h.sent[1], { details: '💤 Idle', instance: false });
  assert.equal(h.logs.filter((line) => line.startsWith('Stream del probe')).length, 3);
});

test('reenvía el mismo payload al cumplirse el heartbeat de 60 segundos', async (t) => {
  const h = harness([state, state, state], { clockStep: 30000, finishWhen: (activity, sent) => sent.length === 2 });
  h.options.configPath = (await configFile(t)).file;
  await run(h.options);
  assert.equal(h.sent.length, 2);
});

test('--once imprime JSON del probe y sale con código 0 sin conectar Discord', async (t) => {
  const output = [];
  let queryArgs;
  const h = harness();
  h.options.configPath = (await configFile(t)).file;
  h.options.argv = ['--once'];
  h.options.stdout = { write: (text) => output.push(text) };
  h.options.discordFactory = () => { throw new Error('Discord no debe inicializarse'); };
  h.options.query = async (...args) => { queryArgs = args[0]; return state; };
  assert.equal(await run(h.options), 0);
  assert.deepEqual(JSON.parse(output.join('')), state);
  assert.equal(queryArgs.ssh.host, 'remote');
  assert.equal(queryArgs.probe.node, 'node');
});

test('--once informa errores de consulta y devuelve código 1', async (t) => {
  const errors = [];
  const h = harness();
  h.options.configPath = (await configFile(t)).file;
  h.options.argv = ['--once'];
  h.options.stderr = { write: (text) => errors.push(text) };
  h.options.query = async () => { throw new Error('probe failure'); };
  assert.equal(await run(h.options), 1);
  assert.match(errors.join(''), /Error consultando tmux por SSH: probe failure/);
});

test('un estado idle publica la tarjeta Idle', async (t) => {
  const h = harness([{ ok: true, idle: true }], { finishWhen: (activity) => activity.details === '💤 Idle' });
  h.options.configPath = (await configFile(t)).file;
  await run(h.options);
  assert.deepEqual(h.sent, [{ details: '💤 Idle', instance: false }]);
});

test('con una pestaña viva abre el stream una vez aunque cambien las pestañas', async (t) => {
  const idleFronts = { ...state, agentsWorking: 0 };
  let reads = 0;
  const h = harness([state, idleFronts], { finishWhen: (activity, sent) => sent.length === 2 });
  h.options.configPath = (await configFile(t)).file;
  h.options.sessionReader = async () => {
    reads += 1;
    return reads === 1 ? [123] : [123, 456];
  };
  await run(h.options);
  assert.equal(reads >= 2, true);
  assert.equal(h.streamOpens, 1);
  assert.equal(h.sent[0].state, '💻 Working..');
  assert.equal(h.sent[1].state, '💤 Idle');
});

test('con cero sesiones limpia actividad y termina sin abrir el stream', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'discord-sessions-empty-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { file } = await configFile(t, { sessionsDir: dir });
  const h = harness([], { sessions: [] });
  h.options.configPath = file;
  h.options.argv = ['--claim-lock-pid', '12345'];
  await run(h.options);
  assert.equal(h.streamOpens, 0);
  assert.deepEqual(h.sent, [null]);
});

test('lock activo impide una segunda instancia watcher', async (t) => {
  const { file } = await configFile(t);
  let factoryCalled = false;
  const h = harness([], { lock: { acquired: false, reason: 'already-running', pid: 88 } });
  h.options.configPath = file;
  h.options.discordFactory = () => { factoryCalled = true; throw new Error('no debe conectarse'); };
  assert.equal(await run(h.options), 0);
  assert.equal(factoryCalled, false);
});

test('con varias sesiones activas el watcher sigue publicando y termina con SIGINT', async (t) => {
  const h = harness([state], { finishWhen: (activity, sent) => sent.length === 1 });
  h.options.configPath = (await configFile(t)).file;
  await run(h.options);
  assert.equal(h.sent.length, 1);
});

function deferredSignals() {
  const handlers = new Map();
  return {
    once: (type, handler) => handlers.set(type, handler),
    removeListener: (type) => handlers.delete(type),
    stop: () => handlers.get('SIGINT')?.(),
  };
}

test('reconecta con Discord y reenvía la actividad aunque el stream no emita estados', async (t) => {
  const h = harness([state], {
    finishWhen: (activity, sent) => sent.length === 2,
    onSend: (activity, sent, discord) => { if (sent.length === 1) discord.connected = false; },
  });
  h.options.configPath = (await configFile(t, { pollIntervalMs: 2000 })).file;
  await run(h.options);
  assert.equal(h.sent.length, 2);
  assert.deepEqual(h.sent[1], h.sent[0]);
  assert.equal(h.discord.connects, 2);
  assert.equal(h.streamOpens, 1);
});

test('reenvía el heartbeat sin estados nuevos del stream', async (t) => {
  let clock = 0;
  const h = harness([state], { finishWhen: (activity, sent) => sent.length === 2 });
  h.options.configPath = (await configFile(t, { pollIntervalMs: 2000 })).file;
  h.options.now = () => (clock += 60000);
  await run(h.options);
  assert.equal(h.sent.length, 2);
  assert.deepEqual(h.sent[1], h.sent[0]);
  assert.equal(h.streamOpens, 1);
});

test('sin ningún estado del stream no publica actividad', async (t) => {
  const signals = deferredSignals();
  let reads = 0;
  const h = harness([]);
  h.options.configPath = (await configFile(t, { pollIntervalMs: 2000 })).file;
  h.options.signals = signals;
  h.options.sessionReader = async () => {
    reads += 1;
    if (reads === 3) setTimeout(() => signals.stop(), 0);
    return [123];
  };
  await run(h.options);
  assert.deepEqual(h.sent, []);
  assert.equal(h.discord.connects, 0);
  assert.equal(reads >= 3, true);
});

test('un estado inválido del probe no mata el bucle', async (t) => {
  const h = harness([{ ...state, agentsWorking: -1 }, state], { finishWhen: (activity) => activity.state === '💻 Working..' });
  h.options.configPath = (await configFile(t)).file;
  h.options.sleepFn = async () => {};
  await run(h.options);
  assert.equal(h.sent.length, 1);
  assert.ok(h.logs.some((line) => line.includes('Estado del probe inválido')));
});
