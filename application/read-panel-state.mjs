import path from 'node:path';
import { detectWorking, isAgentPane, parseSessionPanes } from '../domain/panel-state.mjs';

const MAX_CAPTURED_PANES = 32;

function compareCaptureOrder(a, b) {
  return (Number(b.windowActive) - Number(a.windowActive)) || (b.windowActivity - a.windowActivity);
}

async function paneArguments(processInspector, pane) {
  const executable = path.posix.basename(pane.command).toLowerCase();
  if (executable !== 'node' && executable !== 'nodejs') return '';
  return processInspector.childArguments(pane.panePid).catch(() => '');
}

async function agentPanes(panes, processInspector) {
  const classified = await Promise.all(panes.map(async (pane) => (
    isAgentPane(pane.command, await paneArguments(processInspector, pane)) ? pane : null
  )));
  return classified.filter(Boolean);
}

async function isWorking(tmux, pane) {
  const capture = await tmux.capturePane(pane.paneId).catch(() => null);
  return capture !== null && detectWorking(capture, pane.title);
}

export async function readFronts({ tmux, processInspector }) {
  const panes = parseSessionPanes(await tmux.allPanes());
  const agents = await agentPanes(panes, processInspector);
  const sessionsTotal = new Set(agents.map((pane) => pane.session)).size;
  const captured = agents.sort(compareCaptureOrder).slice(0, MAX_CAPTURED_PANES);
  const working = await Promise.all(captured.map((pane) => isWorking(tmux, pane)));
  return { sessionsTotal, agentsWorking: working.filter(Boolean).length };
}

export async function readPanelState({ tmux, processInspector, system }) {
  const { sessionsTotal, agentsWorking } = await readFronts({ tmux, processInspector });
  return { ok: true, idle: false, sessionsTotal, agentsWorking, bootSeconds: await system.bootSeconds() };
}
