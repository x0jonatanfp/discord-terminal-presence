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

function workingState(sessionsWorking) {
  if (sessionsWorking === 0) return '💤 Idle';
  return sessionsWorking === 1 ? '💻 Working..' : `💻 Working x${sessionsWorking}`;
}

export function buildActivity(state, assets = {}) {
  if (state?.idle === true) return idleActivity(assets);

  const { sessionsTotal, sessionsWorking, bootSeconds } = state ?? {};
  if (!Number.isInteger(sessionsTotal) || sessionsTotal < 0) {
    throw new TypeError('sessionsTotal debe ser un entero mayor o igual que 0.');
  }
  if (!Number.isInteger(sessionsWorking) || sessionsWorking < 0 || sessionsWorking > sessionsTotal) {
    throw new TypeError('sessionsWorking debe ser un entero entre 0 y sessionsTotal.');
  }
  if (!Number.isInteger(bootSeconds) || bootSeconds < 0) {
    throw new TypeError('bootSeconds debe ser un entero mayor o igual que 0.');
  }

  const timestamps = { start: bootSeconds * 1000 };
  if (sessionsTotal === 0) return idleActivity(assets, timestamps);

  const activity = {
    details: truncateUtf8(`🧭 Orchestrating ${sessionsTotal} ${sessionsTotal === 1 ? 'front' : 'fronts'}`),
    state: workingState(sessionsWorking),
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
