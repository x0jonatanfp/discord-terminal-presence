function truncateUtf8(value, maxBytes = 128) {
  let result = '';
  let used = 0;
  for (const character of value) {
    const bytes = Buffer.byteLength(character, 'utf8');
    if (used + bytes > maxBytes) break;
    result += character;
    used += bytes;
  }
  return result;
}

function idleActivity(assets, timestamps) {
  const idle = { details: '💤 Idle', instance: false };
  if (timestamps) idle.timestamps = timestamps;
  if (assets.largeImage) {
    idle.assets = { large_image: assets.largeImage, large_text: 'Terminal' };
  }
  return idle;
}

function workingState(agentsWorking) {
  if (agentsWorking === 0) return '💤 Idle';
  return agentsWorking === 1 ? '💻 Working..' : `💻 Working x${agentsWorking}`;
}

export function buildActivity(state, assets = {}) {
  if (state?.idle === true) return idleActivity(assets);

  const { sessionsTotal, agentsWorking, bootSeconds } = state ?? {};
  if (!Number.isInteger(sessionsTotal) || sessionsTotal < 0) {
    throw new TypeError('sessionsTotal debe ser un entero mayor o igual que 0.');
  }
  if (!Number.isInteger(agentsWorking) || agentsWorking < 0) {
    throw new TypeError('agentsWorking debe ser un entero mayor o igual que 0.');
  }
  if (!Number.isInteger(bootSeconds) || bootSeconds < 0) {
    throw new TypeError('bootSeconds debe ser un entero mayor o igual que 0.');
  }

  const timestamps = { start: bootSeconds * 1000 };
  if (sessionsTotal === 0) return idleActivity(assets, timestamps);

  const activity = {
    details: truncateUtf8(`🧭 Orchestrating ${sessionsTotal} ${sessionsTotal === 1 ? 'front' : 'fronts'}`),
    state: workingState(agentsWorking),
    timestamps,
    instance: false,
  };
  if (assets.largeImage) {
    activity.assets = {
      large_image: assets.largeImage,
      large_text: truncateUtf8(assets.largeText || 'Terminal'),
    };
  }
  return activity;
}
