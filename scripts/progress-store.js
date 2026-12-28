'use strict';

const fs = require('node:fs');
const path = require('node:path');

const PLUGIN_ROOT = path.resolve(__dirname, '..');
const MAX_SESSIONS = 12;
const MAX_ACTIVITIES = 40;
const MAX_HISTORY = 30;

function resolveDataDir(explicitDir) {
  if (explicitDir && !explicitDir.includes('${PLUGIN_DATA}')) {
    return path.resolve(explicitDir);
  }
  if (process.env.PLUGIN_DATA && !process.env.PLUGIN_DATA.includes('${PLUGIN_DATA}')) {
    return path.resolve(process.env.PLUGIN_DATA);
  }
  return path.join(PLUGIN_ROOT, 'data');
}

function getStateFile(dataDir) {
  return path.join(resolveDataDir(dataDir), 'state.json');
}

function defaultState() {
  return {
    version: 1,
    trackingEnabled: true,
    activeSessionId: null,
    updatedAt: Date.now(),
    sessions: {},
    history: [],
  };
}

function readState(dataDir) {
  const file = getStateFile(dataDir);
  try {
    if (!fs.existsSync(file)) {
      return defaultState();
    }
    const raw = fs.readFileSync(file, 'utf8');
    if (!raw.trim()) return defaultState();
    const parsed = JSON.parse(raw);
    return {
      ...defaultState(),
      ...parsed,
      sessions: parsed.sessions && typeof parsed.sessions === 'object' ? parsed.sessions : {},
      history: Array.isArray(parsed.history) ? parsed.history : [],
    };
  } catch {
    return defaultState();
  }
}

function writeState(state, dataDir) {
  const dir = resolveDataDir(dataDir);
  fs.mkdirSync(dir, { recursive: true });
  const file = getStateFile(dir);
  state.updatedAt = Date.now();
  const content = JSON.stringify(state, null, 2);
  const tmpFile = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmpFile, content, 'utf8');
    fs.renameSync(tmpFile, file);
  } catch {
    try {
      fs.writeFileSync(file, content, 'utf8');
    } catch {
      // Ignore write errors to avoid disrupting agent execution
    }
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      // Ignore cleanup errors
    }
  }
  return state;
}

function truncateText(text, maxLen = 120) {
  if (!text) return '';
  const cleaned = String(text).replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLen) return cleaned;
  return cleaned.slice(0, maxLen - 1) + '…';
}

function summarizeToolArgs(toolName, args) {
  if (!args || typeof args !== 'object') return '';
  if (args.toolSummary) return truncateText(args.toolSummary, 90);
  if (args.focus) return truncateText(args.focus, 90);
  if (args.CommandLine) return truncateText(args.CommandLine, 90);
  if (args.Path) return path.basename(String(args.Path));
  if (args.query) return truncateText(args.query, 90);
  if (args.title) return truncateText(args.title, 90);
  if (Array.isArray(args.steps)) {
    const done = args.steps.filter((s) => s && s.status === 'done').length;
    return `${done}/${args.steps.length} 步骤`;
  }
  const keys = Object.keys(args).slice(0, 2);
  if (keys.length === 0) return '';
  return truncateText(
    keys
      .map((k) => {
        const v = args[k];
        if (typeof v === 'string') return `${k}: ${v}`;
        if (typeof v === 'number' || typeof v === 'boolean') return `${k}: ${v}`;
        return k;
      })
      .join(', '),
    90,
  );
}

function normalizeSteps(steps) {
  if (!Array.isArray(steps)) return [];
  const validStatuses = new Set(['pending', 'in_progress', 'done', 'skipped', 'failed']);
  return steps
    .filter((s) => s && typeof s.title === 'string' && s.title.trim())
    .map((s) => ({
      title: truncateText(s.title, 100),
      status: validStatuses.has(s.status) ? s.status : 'pending',
    }));
}

function computeProgress(session) {
  const status = session.status || 'idle';
  const steps = Array.isArray(session.steps) ? session.steps : [];

  if (typeof session.manualPercent === 'number' && !Number.isNaN(session.manualPercent)) {
    const clamped = Math.max(0, Math.min(100, Math.round(session.manualPercent)));
    return {
      percent: clamped,
      indeterminate: false,
      mode: 'manual',
    };
  }

  if (steps.length > 0) {
    let score = 0;
    let doneCount = 0;
    for (const step of steps) {
      if (step.status === 'done' || step.status === 'skipped') {
        score += 1;
        doneCount += 1;
      } else if (step.status === 'in_progress') {
        score += 0.35;
      }
    }
    const percent =
      doneCount === steps.length
        ? 100
        : status === 'completed'
          ? 100
          : Math.min(99, Math.round((score / steps.length) * 100));
    return {
      percent,
      indeterminate: false,
      mode: 'steps',
    };
  }

  if (status === 'completed') {
    return { percent: 100, indeterminate: false, mode: 'auto' };
  }
  if (status === 'idle') {
    return { percent: 0, indeterminate: false, mode: 'auto' };
  }

  // Active task without explicit steps: smooth asymptotic progress + indeterminate animation
  const completedTools = session.completedToolCount || 0;
  const invocationNum = session.invocationNum || 0;
  const activityScore = completedTools + invocationNum * 0.5;
  const estimated = Math.min(90, Math.max(12, Math.round(12 + 78 * (1 - Math.exp(-activityScore / 6)))));
  return {
    percent: estimated,
    indeterminate: true,
    mode: 'auto',
  };
}

function ensureSession(state, conversationId, meta = {}) {
  const id = conversationId || 'default';
  const now = Date.now();
  if (!state.sessions[id]) {
    state.sessions[id] = {
      id,
      title: '等待任务开始',
      workspace: '',
      status: 'idle',
      phase: '就绪',
      focus: '',
      steps: [],
      manualPercent: null,
      startedAt: now,
      updatedAt: now,
      finishedAt: null,
      invocationNum: 0,
      toolCount: 0,
      completedToolCount: 0,
      failedToolCount: 0,
      currentTool: null,
      activities: [],
      terminationReason: '',
    };
  }
  const session = state.sessions[id];
  if (Array.isArray(meta.workspacePaths) && meta.workspacePaths.length > 0) {
    session.workspace = meta.workspacePaths[0];
  } else if (meta.cwd && !session.workspace) {
    session.workspace = meta.cwd;
  }
  session.updatedAt = now;
  state.activeSessionId = id;
  pruneSessions(state);
  return session;
}

function pruneSessions(state) {
  const entries = Object.values(state.sessions);
  if (entries.length <= MAX_SESSIONS) return;
  entries.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const keep = new Set(entries.slice(0, MAX_SESSIONS).map((s) => s.id));
  for (const key of Object.keys(state.sessions)) {
    if (!keep.has(key)) {
      delete state.sessions[key];
    }
  }
}

function recordHistory(state, session) {
  if (!session || !session.startedAt) return;
  const durationMs = Math.max(0, (session.finishedAt || Date.now()) - session.startedAt);
  const progress = computeProgress(session);
  const entry = {
    id: `${session.id}-${session.finishedAt || Date.now()}`,
    sessionId: session.id,
    title: session.title || '未命名任务',
    workspace: session.workspace || '',
    status: session.status,
    percent: progress.percent,
    stepTotal: (session.steps || []).length,
    stepDone: (session.steps || []).filter((s) => s.status === 'done').length,
    toolCount: session.completedToolCount || 0,
    failedToolCount: session.failedToolCount || 0,
    startedAt: session.startedAt,
    finishedAt: session.finishedAt || Date.now(),
    durationMs,
  };
  state.history.unshift(entry);
  if (state.history.length > MAX_HISTORY) {
    state.history = state.history.slice(0, MAX_HISTORY);
  }
}

function handleHookEvent(payload, dataDir) {
  const state = readState(dataDir);
  if (!state.trackingEnabled) {
    return state;
  }

  const eventName = payload.hookEventName || '';
  const conversationId = payload.conversationId || 'default';
  const now = Date.now();
  const session = ensureSession(state, conversationId, payload);

  if (eventName === 'SessionStart') {
    session.status = 'idle';
    session.phase = '会话已就绪';
    session.startedAt = now;
    session.finishedAt = null;
  } else if (eventName === 'PreInvocation') {
    const invNum = typeof payload.invocationNum === 'number' ? payload.invocationNum : 0;
    session.invocationNum = invNum;

    if (invNum === 0) {
      // New user turn started
      const title = truncateText(payload.lastUserInput || '正在执行任务', 100);
      session.title = title;
      session.status = 'running';
      session.phase = '正在分析需求与规划…';
      session.focus = '';
      session.steps = [];
      session.manualPercent = null;
      session.startedAt = now;
      session.finishedAt = null;
      session.toolCount = 0;
      session.completedToolCount = 0;
      session.failedToolCount = 0;
      session.currentTool = null;
      session.activities = [];
      session.terminationReason = '';
    } else {
      session.status = 'running';
      session.phase = session.focus || `模型推理中 (第 ${invNum + 1} 轮)…`;
      session.currentTool = null;
    }
  } else if (eventName === 'PreToolUse') {
    const tc = payload.toolCall || {};
    const toolName = tc.name || 'unknown_tool';
    const args = tc.args || {};

    session.status = 'running';
    if (!session.startedAt) session.startedAt = now;

    if (toolName === 'update_steps' && Array.isArray(args.steps)) {
      session.steps = normalizeSteps(args.steps);
      const activeStep = session.steps.find((s) => s.status === 'in_progress');
      if (activeStep) {
        session.phase = activeStep.title;
      }
    } else if (toolName === 'update_focus' && typeof args.focus === 'string') {
      session.focus = truncateText(args.focus, 100);
      session.phase = session.focus;
    } else {
      const summary = summarizeToolArgs(toolName, args);
      session.toolCount = (session.toolCount || 0) + 1;
      session.currentTool = {
        id: tc.id || `${toolName}-${now}`,
        name: toolName,
        summary,
        startedAt: now,
      };
      if (!session.focus) {
        session.phase = summary ? `执行 ${toolName} · ${summary}` : `执行 ${toolName}`;
      }
      session.activities.unshift({
        id: session.currentTool.id,
        name: toolName,
        summary,
        status: 'running',
        startedAt: now,
        finishedAt: null,
        durationMs: null,
        error: '',
      });
      if (session.activities.length > MAX_ACTIVITIES) {
        session.activities = session.activities.slice(0, MAX_ACTIVITIES);
      }
    }
  } else if (eventName === 'PostToolUse') {
    const tc = payload.toolCall || {};
    const toolName = tc.name || 'unknown_tool';
    const hasError = Boolean(payload.error);

    if (toolName !== 'update_steps' && toolName !== 'update_focus') {
      session.completedToolCount = (session.completedToolCount || 0) + 1;
      if (hasError) {
        session.failedToolCount = (session.failedToolCount || 0) + 1;
      }
      const targetId = tc.id;
      const act = session.activities.find(
        (a) => (targetId && a.id === targetId) || (a.name === toolName && a.status === 'running'),
      );
      if (act) {
        act.status = hasError ? 'error' : 'done';
        act.finishedAt = now;
        act.durationMs = Math.max(0, now - (act.startedAt || now));
        act.error = hasError ? truncateText(payload.error, 120) : '';
      }
      if (session.currentTool && (!targetId || session.currentTool.id === targetId || session.currentTool.name === toolName)) {
        session.currentTool = null;
      }
    }
  } else if (eventName === 'Stop') {
    const reason = payload.terminationReason || 'NO_TOOL_CALL';
    session.terminationReason = reason;
    session.currentTool = null;
    session.finishedAt = now;

    if (reason === 'ERROR' || payload.error) {
      session.status = 'error';
      session.phase = payload.error ? `执行出错: ${truncateText(payload.error, 80)}` : '任务执行出错';
    } else if (reason === 'USER_CANCELED') {
      session.status = 'canceled';
      session.phase = '任务已取消';
    } else {
      session.status = 'completed';
      session.phase = '任务已完成';
      // Mark any lingering in_progress step as done on normal completion
      if (Array.isArray(session.steps) && session.steps.length > 0) {
        const allFinishedOrInProgress = session.steps.every((s) => s.status !== 'failed');
        if (allFinishedOrInProgress) {
          session.steps = session.steps.map((s) =>
            s.status === 'in_progress' ? { ...s, status: 'done' } : s,
          );
        }
      }
    }

    // Close any still-running activity rows
    for (const act of session.activities) {
      if (act.status === 'running') {
        act.status = session.status === 'error' ? 'error' : 'done';
        act.finishedAt = now;
        act.durationMs = Math.max(0, now - (act.startedAt || now));
      }
    }

    recordHistory(state, session);
  }

  return writeState(state, dataDir);
}

function updateManualProgress(input, dataDir) {
  const state = readState(dataDir);
  const now = Date.now();
  const sessionId = input.sessionId || state.activeSessionId || 'manual';
  const session = ensureSession(state, sessionId, {});

  if (typeof input.title === 'string' && input.title.trim()) {
    session.title = truncateText(input.title, 100);
  }
  if (typeof input.phase === 'string' && input.phase.trim()) {
    session.phase = truncateText(input.phase, 100);
    session.focus = session.phase;
  }
  if (typeof input.percent === 'number' && !Number.isNaN(input.percent)) {
    session.manualPercent = Math.max(0, Math.min(100, Math.round(input.percent)));
  }
  if (Array.isArray(input.steps)) {
    session.steps = normalizeSteps(input.steps);
    if (typeof input.percent !== 'number') {
      session.manualPercent = null;
    }
  }
  if (input.status && ['idle', 'running', 'completed', 'error', 'canceled'].includes(input.status)) {
    session.status = input.status;
    if (input.status === 'running' && !session.startedAt) {
      session.startedAt = now;
      session.finishedAt = null;
    }
    if (input.status === 'completed' || input.status === 'error' || input.status === 'canceled') {
      session.finishedAt = now;
      if (input.status === 'completed' && session.manualPercent === null && session.steps.length === 0) {
        session.manualPercent = 100;
      }
      recordHistory(state, session);
    }
  } else if (session.status === 'idle') {
    session.status = 'running';
    session.startedAt = now;
    session.finishedAt = null;
  }

  return writeState(state, dataDir);
}

function setTrackingEnabled(enabled, dataDir) {
  const state = readState(dataDir);
  state.trackingEnabled = Boolean(enabled);
  return writeState(state, dataDir);
}

function clearHistory(dataDir) {
  const state = readState(dataDir);
  state.history = [];
  return writeState(state, dataDir);
}

function resetCurrentSession(sessionId, dataDir) {
  const state = readState(dataDir);
  const id = sessionId || state.activeSessionId;
  if (id && state.sessions[id]) {
    const now = Date.now();
    state.sessions[id] = {
      ...state.sessions[id],
      title: '等待任务开始',
      status: 'idle',
      phase: '就绪',
      focus: '',
      steps: [],
      manualPercent: null,
      startedAt: now,
      updatedAt: now,
      finishedAt: null,
      invocationNum: 0,
      toolCount: 0,
      completedToolCount: 0,
      failedToolCount: 0,
      currentTool: null,
      activities: [],
      terminationReason: '',
    };
  }
  return writeState(state, dataDir);
}

function getStructuredState(dataDir) {
  const state = readState(dataDir);
  const sessionsList = Object.values(state.sessions)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .map((s) => ({
      ...s,
      progress: computeProgress(s),
    }));

  const activeSession =
    sessionsList.find((s) => s.id === state.activeSessionId) || sessionsList[0] || null;

  return {
    trackingEnabled: state.trackingEnabled,
    activeSessionId: activeSession ? activeSession.id : null,
    activeSession,
    sessions: sessionsList,
    history: state.history || [],
    dataDir: resolveDataDir(dataDir),
    serverTime: Date.now(),
  };
}

module.exports = {
  resolveDataDir,
  readState,
  writeState,
  handleHookEvent,
  updateManualProgress,
  setTrackingEnabled,
  clearHistory,
  resetCurrentSession,
  getStructuredState,
  computeProgress,
};
