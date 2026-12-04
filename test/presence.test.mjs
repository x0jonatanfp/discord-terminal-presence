import test from 'node:test';
import assert from 'node:assert/strict';
import { buildActivity } from '../src/presence.mjs';

const fronts = { ok: true, idle: false, sessionsTotal: 12, agentsWorking: 3, bootSeconds: 1795911833 };
const assets = { largeImage: 'terminal', largeText: 'tmux on remote', agents: { claude: 'claude', freebuff: 'freebuff' } };

test('pinta el total de frentes y cuántos trabajan ahora', () => {
  assert.deepEqual(buildActivity(fronts, assets), {
    details: '🧭 Orchestrating 12 fronts',
    state: '💻 Working x3',
    timestamps: { start: 1795911833000 },
    instance: false,
    assets: { large_image: 'terminal', large_text: 'tmux on remote' },
  });
});

test('la segunda línea distingue Working.. con uno, Idle con ninguno y Working xN con varios', () => {
  assert.equal(buildActivity({ ...fronts, agentsWorking: 1 }, assets).state, '💻 Working..');
  assert.equal(buildActivity({ ...fronts, agentsWorking: 2 }, assets).state, '💻 Working x2');
  assert.equal(buildActivity({ ...fronts, agentsWorking: 0 }, assets).state, '💤 Idle');
  assert.equal(buildActivity({ ...fronts, agentsWorking: 0 }, assets).details, '🧭 Orchestrating 12 fronts');
});

test('un único frente conserva la forma y se escribe en singular', () => {
  assert.deepEqual(buildActivity({ ok: true, idle: false, sessionsTotal: 1, agentsWorking: 1, bootSeconds: 1795911833 }, {}), {
    details: '🧭 Orchestrating 1 front', state: '💻 Working..', timestamps: { start: 1795911833000 }, instance: false,
  });
  assert.equal(buildActivity({ ok: true, idle: false, sessionsTotal: 1, agentsWorking: 0, bootSeconds: 1795911833 }, {}).details, '🧭 Orchestrating 1 front');
});

test('sin sesiones de tmux publica Idle con el cronómetro del uptime', () => {
  assert.deepEqual(buildActivity({ ok: true, idle: false, sessionsTotal: 0, agentsWorking: 0, bootSeconds: 1795911833 }, {}), {
    details: '💤 Idle', instance: false, timestamps: { start: 1795911833000 },
  });
  assert.deepEqual(buildActivity({ ok: true, idle: false, sessionsTotal: 0, agentsWorking: 0, bootSeconds: 1795911833 }, assets), {
    details: '💤 Idle', instance: false, timestamps: { start: 1795911833000 },
    assets: { large_image: 'terminal', large_text: 'Terminal' },
  });
});

test('un estado idle sin sonda no lleva cronómetro', () => {
  assert.deepEqual(buildActivity({ idle: true }), { details: '💤 Idle', instance: false });
  assert.deepEqual(buildActivity({ idle: true }, { largeImage: 'terminal' }), {
    details: '💤 Idle', instance: false,
    assets: { large_image: 'terminal', large_text: 'Terminal' },
  });
  assert.equal(Object.hasOwn(buildActivity({ ok: true, idle: true, bootSeconds: 1795911833 }), 'timestamps'), false);
});

test('solo publica los contadores y la hora de arranque, sin agente, sesión ni texto', () => {
  const activity = buildActivity({
    ...fronts, session: 'infra', agent: 'claude', workspace: 'privado', title: 'secreto',
  }, assets);
  assert.doesNotMatch(JSON.stringify(activity), /infra|claude|privado|secreto/);
  assert.deepEqual(activity.timestamps, { start: 1795911833000 });
});

test('no añade miniatura de agente aunque los assets la traigan', () => {
  const activity = buildActivity(fronts, assets);
  assert.equal(Object.hasOwn(activity.assets, 'small_image'), false);
});

test('trunca el tooltip a 128 bytes sin partir UTF-8', () => {
  const activity = buildActivity(fronts, { largeImage: 'terminal', largeText: '界'.repeat(100) });
  assert.ok(Buffer.byteLength(activity.assets.large_text, 'utf8') <= 128);
  assert.doesNotMatch(activity.assets.large_text, /�/);
});

test('admite más agentes trabajando que frentes', () => {
  assert.equal(buildActivity({ ...fronts, sessionsTotal: 2, agentsWorking: 5 }, assets).state, '💻 Working x5');
});

test('rechaza contadores imposibles', () => {
  assert.throws(() => buildActivity({ idle: false, sessionsTotal: 3, agentsWorking: -1 }), /agentsWorking/);
  assert.throws(() => buildActivity({ idle: false, sessionsTotal: 3, agentsWorking: 1.5 }), /agentsWorking/);
  assert.throws(() => buildActivity({ idle: false, sessionsTotal: -1, agentsWorking: 0, bootSeconds: 1 }), /sessionsTotal/);
  assert.throws(() => buildActivity({ idle: false, sessionsTotal: 2.5, agentsWorking: 0, bootSeconds: 1 }), /sessionsTotal/);
  assert.throws(() => buildActivity({ idle: false }), /sessionsTotal/);
  assert.throws(() => buildActivity({ idle: false, sessionsTotal: 0, agentsWorking: 0 }), /bootSeconds/);
  assert.throws(() => buildActivity({ idle: false, sessionsTotal: 3, agentsWorking: 1 }), /bootSeconds/);
  assert.throws(() => buildActivity({ idle: false, sessionsTotal: 3, agentsWorking: 1, bootSeconds: -1 }), TypeError);
  assert.throws(() => buildActivity({ idle: false, sessionsTotal: 3, agentsWorking: 1, bootSeconds: 1.5 }), /bootSeconds/);
});
