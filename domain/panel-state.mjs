import path from 'node:path';

const SEP = '\x1f';
const COMPLETED_ACTIVITY = /\b(?:worked|cooked)\s+for\b/i;
const AGENT_EXECUTABLES = new Set(['claude', 'opencode', 'codex', 'freebuff']);
const NODE_EXECUTABLES = new Set(['node', 'nodejs']);
const ACTIVITY_SIGNALS = [
  /\b(?:thinking|working|starting|connecting|initializing|loading|preparing|queued|waiting|generating|processing)\b/i,
  /\besc(?:ape)?\s*(?:to\s*)?interrupt\b/i,
  /■\s*esc\b/i,
  /[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]/u,
];
const BACKGROUND_SIGNALS = [
  /^(?:.*·\s*)?\d+\s+shells?\s*·\s*↓\s*to\s*manage(?:\s{2,}.*)?$/,
  /^\d+\s+background\s+terminals?\s+running\s*·\s*\/ps\s+to\s+view\s*·\s*\/stop\s+to\s+close(?:\s{2,}.*)?$/,
  /^(?:.*·\s*)?\d+\s+background\s+tasks?\s*·\s*enter\s+to\s+view\s+tasks(?:\s{2,}.*)?$/,
];
const LIVE_SPINNER = /^[·✢✳✶✻✽*]\s+[^()]+…\s+\(\d+(?:h\s+\d+m(?:\s+\d+s)?|m\s+\d+s|[smh])(?:\s+[^)]*)?\)$/u;

function executableName(command) {
  return path.posix.basename(String(command).trim()).toLowerCase();
}

function parsePaneFields(fields) {
  if (fields.some((field, index) => index !== 5 && field === '')) return null;
  const [paneId, session, pane, window, command, title, paneCwd, panePid] = fields;
  const pid = Number(panePid);
  if (!Number.isSafeInteger(pid) || pid < 1) return null;
  return { paneId, session, pane, window, command, title, paneCwd, panePid: pid };
}

export function parseSessionPanes(output) {
  const panes = [];
  for (const line of String(output).split(/\r?\n/)) {
    const fields = line.split(SEP);
    if (fields.length !== 11) continue;
    const pane = parsePaneFields(fields.slice(0, 8));
    const windowActivity = Number(fields[8]);
    if (!pane || !Number.isSafeInteger(windowActivity) || windowActivity < 0) continue;
    panes.push({ ...pane, windowActivity, windowActive: fields[9] === '1', paneActive: fields[10] === '1' });
  }
  return panes;
}

function cleanTerminalText(value) {
  return String(value ?? '').replace(/\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007]*(?:\u0007|\u001b\\))/g, '');
}

export function detectWorking(capture, paneTitle = '') {
  const recentLines = cleanTerminalText(capture).split(/\r?\n/).slice(-12).map((line) => line.trim());
  let lastCompletedLine = -1;
  for (let index = 0; index < recentLines.length; index += 1) {
    if (COMPLETED_ACTIVITY.test(recentLines[index])) lastCompletedLine = index;
  }
  const currentLines = recentLines.slice(lastCompletedLine + 1);
  if (currentLines.some((line) => ACTIVITY_SIGNALS.some((pattern) => pattern.test(line)))) return true;
  if (currentLines.some((line) => BACKGROUND_SIGNALS.some((pattern) => pattern.test(line)))) return true;
  if (currentLines.some((line) => LIVE_SPINNER.test(line))) return true;
  const title = cleanTerminalText(paneTitle).trim();
  return !COMPLETED_ACTIVITY.test(title) && ACTIVITY_SIGNALS.some((pattern) => pattern.test(title));
}

export function detectAgent(command, childArguments = '') {
  const executable = executableName(command);
  const children = String(childArguments);
  const childAgent = /freebuff/i.test(children) ? 'freebuff'
    : /codex/i.test(children) ? 'codex'
      : /opencode/i.test(children) ? 'opencode'
        : /claude/i.test(children) ? 'claude'
          : null;
  if (executable === 'claude') return 'claude';
  if (executable === 'opencode') return 'opencode';
  if (executable === 'codex') return 'codex';
  if (NODE_EXECUTABLES.has(executable)) return childAgent ?? 'other';
  if (['zsh', 'bash', 'fish'].includes(executable)) return childAgent ?? 'shell';
  return childAgent ?? 'other';
}

export function isAgentPane(command, childArguments = '') {
  const executable = executableName(command);
  if (AGENT_EXECUTABLES.has(executable)) return true;
  return NODE_EXECUTABLES.has(executable) && AGENT_EXECUTABLES.has(detectAgent(command, childArguments));
}
