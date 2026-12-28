import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';

const app = new App({ name: 'Task Progress', version: '1.0.0' }, {});

const uiState = {
  data: null,
  selectedSessionId: 'auto',
  activeTab: 'current', // 'current' | 'history'
  showActivities: true,
  loading: false,
  error: '',
  pollTimer: null,
  clockTimer: null,
};

const STATUS_META = {
  idle: { label: '空闲', cls: 'status-idle' },
  running: { label: '运行中', cls: 'status-running' },
  completed: { label: '已完成', cls: 'status-completed' },
  error: { label: '执行出错', cls: 'status-error' },
  canceled: { label: '已取消', cls: 'status-canceled' },
};

const STEP_ICON = {
  done: '✓',
  in_progress: '⟳',
  pending: '○',
  failed: '✕',
  skipped: '−',
};

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatDuration(ms) {
  const totalSec = Math.max(0, Math.floor((ms || 0) / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n) => String(n).padStart(2, '0');
  if (hrs > 0) return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  return `${pad(mins)}:${pad(secs)}`;
}

function formatClockTime(ts) {
  if (!ts) return '-';
  try {
    return new Date(ts).toLocaleTimeString('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '-';
  }
}

function getSelectedSession() {
  const data = uiState.data;
  if (!data || !Array.isArray(data.sessions) || data.sessions.length === 0) {
    return null;
  }
  if (uiState.selectedSessionId === 'auto') {
    return data.activeSession || data.sessions[0];
  }
  return (
    data.sessions.find((s) => s.id === uiState.selectedSessionId) ||
    data.activeSession ||
    data.sessions[0]
  );
}

function computeElapsedMs(session) {
  if (!session || !session.startedAt) return 0;
  if (session.status === 'running') {
    return Math.max(0, Date.now() - session.startedAt);
  }
  if (session.finishedAt) {
    return Math.max(0, session.finishedAt - session.startedAt);
  }
  return Math.max(0, (session.updatedAt || session.startedAt) - session.startedAt);
}

function renderProgressCard(session) {
  if (!session) {
    return `
      <section class="hero-card">
        <div class="hero-top">
          <div class="title-wrap">
            <span class="status-badge status-idle"><span class="dot"></span>等待任务</span>
            <h2 class="task-title">暂无运行中的任务</h2>
          </div>
          <div class="pct-display muted-pct">0%</div>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width: 0%"></div>
        </div>
        <div class="hero-footer">
          <span class="phase-text">当你发送任务后，进度条会自动开始追踪并实时更新。</span>
          <span class="elapsed-text mono">00:00</span>
        </div>
      </section>
    `;
  }

  const meta = STATUS_META[session.status] || STATUS_META.idle;
  const prog = session.progress || { percent: 0, indeterminate: false, mode: 'auto' };
  const pct = Math.max(0, Math.min(100, Number(prog.percent) || 0));
  const isRunning = session.status === 'running';
  const fillClasses = [
    'progress-fill',
    isRunning ? 'is-running' : '',
    isRunning && prog.indeterminate ? 'is-indeterminate' : '',
    session.status === 'completed' ? 'is-completed' : '',
    session.status === 'error' ? 'is-error' : '',
    session.status === 'canceled' ? 'is-canceled' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const steps = Array.isArray(session.steps) ? session.steps : [];
  const doneSteps = steps.filter((s) => s.status === 'done').length;
  const elapsed = formatDuration(computeElapsedMs(session));

  const modeHint =
    prog.mode === 'steps'
      ? `步骤 ${doneSteps}/${steps.length}`
      : prog.mode === 'manual'
        ? '精确进度'
        : isRunning
          ? `自动估算 · 已完成 ${session.completedToolCount || 0} 次操作`
          : `共 ${session.completedToolCount || 0} 次操作`;

  const currentToolHtml = session.currentTool
    ? `<div class="live-tool-pill">
         <span class="spinner"></span>
         <span class="mono">${escapeHtml(session.currentTool.name)}</span>
         ${session.currentTool.summary ? `<span class="live-tool-summary">· ${escapeHtml(session.currentTool.summary)}</span>` : ''}
       </div>`
    : '';

  return `
    <section class="hero-card">
      <div class="hero-top">
        <div class="title-wrap">
          <span class="status-badge ${meta.cls}"><span class="dot"></span>${meta.label}</span>
          <h2 class="task-title" title="${escapeHtml(session.title)}">${escapeHtml(session.title || '未命名任务')}</h2>
        </div>
        <div class="pct-block">
          <div class="pct-display ${session.status === 'completed' ? 'pct-done' : session.status === 'error' ? 'pct-err' : ''}">${pct}%</div>
          <div class="pct-sub">${escapeHtml(modeHint)}</div>
        </div>
      </div>

      <div class="progress-track" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
        <div class="${fillClasses}" style="width: ${pct}%"></div>
      </div>

      <div class="hero-footer">
        <span class="phase-text" title="${escapeHtml(session.phase)}">${escapeHtml(session.phase || '就绪')}</span>
        <span class="elapsed-text mono" id="live-elapsed">耗时 ${elapsed}</span>
      </div>

      ${currentToolHtml}
    </section>
  `;
}

function renderStepsSection(session) {
  const steps = session && Array.isArray(session.steps) ? session.steps : [];
  if (steps.length === 0) {
    return `
      <section class="card">
        <div class="card-header">
          <h3>步骤清单</h3>
          <span class="muted">自动同步中</span>
        </div>
        <div class="empty-compact">当前任务未拆分子步骤，进度条根据实时工具执行情况自动推进。</div>
      </section>
    `;
  }

  const doneCount = steps.filter((s) => s.status === 'done').length;
  const itemsHtml = steps
    .map(
      (step, idx) => `
      <li class="step-item step-${escapeHtml(step.status)}">
        <span class="step-icon">${STEP_ICON[step.status] || '○'}</span>
        <span class="step-index">${idx + 1}.</span>
        <span class="step-title">${escapeHtml(step.title)}</span>
      </li>
    `,
    )
    .join('');

  return `
    <section class="card">
      <div class="card-header">
        <h3>步骤清单</h3>
        <span class="badge-count">${doneCount} / ${steps.length}</span>
      </div>
      <ul class="step-list">${itemsHtml}</ul>
    </section>
  `;
}

function renderActivitiesSection(session) {
  const activities = session && Array.isArray(session.activities) ? session.activities : [];
  const toggleText = uiState.showActivities ? '收起' : '展开';

  const bodyHtml = !uiState.showActivities
    ? ''
    : activities.length === 0
      ? '<div class="empty-compact">暂无工具执行记录</div>'
      : `<div class="activity-list">
          ${activities
            .slice(0, 20)
            .map((a) => {
              const dur =
                a.status === 'running'
                  ? '执行中…'
                  : typeof a.durationMs === 'number'
                    ? `${(a.durationMs / 1000).toFixed(1)}s`
                    : '';
              return `
                <div class="activity-row act-${escapeHtml(a.status)}">
                  <span class="act-dot"></span>
                  <span class="act-name mono">${escapeHtml(a.name)}</span>
                  <span class="act-summary" title="${escapeHtml(a.summary || a.error)}">${escapeHtml(a.error || a.summary || '')}</span>
                  <span class="act-dur mono">${escapeHtml(dur)}</span>
                </div>
              `;
            })
            .join('')}
        </div>`;

  return `
    <section class="card">
      <div class="card-header">
        <h3>实时操作流 <span class="muted">(${activities.length})</span></h3>
        <button class="btn-ghost" data-action="toggle-activities">${toggleText}</button>
      </div>
      ${bodyHtml}
    </section>
  `;
}

function renderHistorySection(history) {
  if (!Array.isArray(history) || history.length === 0) {
    return `
      <section class="card">
        <div class="card-header">
          <h3>最近任务历史</h3>
        </div>
        <div class="empty-compact">尚无已完成的任务记录。</div>
      </section>
    `;
  }

  const rowsHtml = history
    .map((h) => {
      const meta = STATUS_META[h.status] || STATUS_META.completed;
      return `
        <div class="history-item">
          <div class="history-top">
            <span class="status-badge ${meta.cls}"><span class="dot"></span>${meta.label}</span>
            <span class="history-title" title="${escapeHtml(h.title)}">${escapeHtml(h.title)}</span>
            <span class="history-pct mono">${h.percent ?? 100}%</span>
          </div>
          <div class="history-meta">
            <span>完成于 ${formatClockTime(h.finishedAt)}</span>
            <span>耗时 ${formatDuration(h.durationMs)}</span>
            ${h.stepTotal > 0 ? `<span>步骤 ${h.stepDone}/${h.stepTotal}</span>` : ''}
            <span>操作 ${h.toolCount || 0} 次</span>
          </div>
        </div>
      `;
    })
    .join('');

  return `
    <section class="card">
      <div class="card-header">
        <h3>最近任务历史 <span class="muted">(${history.length})</span></h3>
        <button class="btn-danger-ghost" data-action="clear-history">清空历史</button>
      </div>
      <div class="history-list">${rowsHtml}</div>
    </section>
  `;
}

function render() {
  const root = document.getElementById('app');
  if (!root) return;

  const data = uiState.data;
  const trackingOn = data ? Boolean(data.trackingEnabled) : true;
  const sessions = data && Array.isArray(data.sessions) ? data.sessions : [];
  const session = getSelectedSession();

  const sessionOptions = [
    `<option value="auto" ${uiState.selectedSessionId === 'auto' ? 'selected' : ''}>自动跟随活跃任务</option>`,
    ...sessions.map(
      (s) =>
        `<option value="${escapeHtml(s.id)}" ${uiState.selectedSessionId === s.id ? 'selected' : ''}>${escapeHtml(s.title || s.id.slice(0, 8))} (${s.progress?.percent ?? 0}%)</option>`,
    ),
  ].join('');

  root.innerHTML = `
    <div class="container">
      <header class="header">
        <div>
          <h1>任务进度条</h1>
          <div class="subtitle">实时追踪当前任务百分比、步骤与工具执行流</div>
        </div>
        <div class="controls">
          <button class="hook-pill ${trackingOn ? 'on' : 'off'}" data-action="toggle-tracking" title="切换自动生命周期追踪">
            <span class="status-dot"></span>
            <span>${trackingOn ? '自动追踪: 开' : '自动追踪: 关'}</span>
          </button>
          <button class="btn-secondary" data-action="refresh" ${uiState.loading ? 'disabled' : ''}>刷新</button>
          <button class="btn-ghost" data-action="reset" title="重置当前进度为空闲">重置</button>
        </div>
      </header>

      ${uiState.error ? `<div class="banner-error">${escapeHtml(uiState.error)}</div>` : ''}

      ${renderProgressCard(session)}

      <div class="toolbar">
        <div class="tabs">
          <button class="tab-btn ${uiState.activeTab === 'current' ? 'active' : ''}" data-action="tab" data-tab="current">当前进度</button>
          <button class="tab-btn ${uiState.activeTab === 'history' ? 'active' : ''}" data-action="tab" data-tab="history">历史记录 (${data?.history?.length || 0})</button>
        </div>
        ${
          sessions.length > 1
            ? `<select class="select-sm" data-action="select-session">${sessionOptions}</select>`
            : ''
        }
      </div>

      ${
        uiState.activeTab === 'current'
          ? `${renderStepsSection(session)}${renderActivitiesSection(session)}`
          : renderHistorySection(data?.history || [])
      }
    </div>
  `;
}

function updateLiveElapsedOnly() {
  const session = getSelectedSession();
  if (!session || session.status !== 'running') return;
  const el = document.getElementById('live-elapsed');
  if (el) {
    el.textContent = `耗时 ${formatDuration(computeElapsedMs(session))}`;
  }
}

async function fetchState(silent = true) {
  if (!silent) {
    uiState.loading = true;
    render();
  }
  try {
    const res = await app.callServerTool({ name: 'tp_get_state', arguments: {} });
    if (res && res.structuredContent) {
      uiState.data = res.structuredContent;
      uiState.error = '';
    }
  } catch (err) {
    if (!silent) {
      uiState.error = err instanceof Error ? err.message : String(err);
    }
  } finally {
    uiState.loading = false;
    render();
    schedulePoll();
  }
}

function schedulePoll() {
  if (uiState.pollTimer) {
    clearTimeout(uiState.pollTimer);
    uiState.pollTimer = null;
  }
  const session = getSelectedSession();
  const isRunning = session && session.status === 'running';
  const delay = isRunning ? 1000 : 2800;
  uiState.pollTimer = setTimeout(() => {
    fetchState(true);
  }, delay);
}

document.addEventListener('click', async (event) => {
  const btn = event.target.closest('[data-action]');
  if (!btn) return;
  const action = btn.getAttribute('data-action');

  if (action === 'tab') {
    uiState.activeTab = btn.getAttribute('data-tab') || 'current';
    render();
    return;
  }
  if (action === 'toggle-activities') {
    uiState.showActivities = !uiState.showActivities;
    render();
    return;
  }
  if (action === 'refresh') {
    await fetchState(false);
    return;
  }
  if (action === 'toggle-tracking') {
    const next = !(uiState.data && uiState.data.trackingEnabled);
    try {
      const res = await app.callServerTool({
        name: 'tp_toggle_tracking',
        arguments: { enabled: next },
      });
      if (res?.structuredContent) uiState.data = res.structuredContent;
      uiState.error = '';
    } catch (err) {
      uiState.error = err instanceof Error ? err.message : String(err);
    }
    render();
    return;
  }
  if (action === 'clear-history') {
    try {
      const res = await app.callServerTool({ name: 'tp_clear_history', arguments: {} });
      if (res?.structuredContent) uiState.data = res.structuredContent;
      uiState.error = '';
    } catch (err) {
      uiState.error = err instanceof Error ? err.message : String(err);
    }
    render();
    return;
  }
  if (action === 'reset') {
    const session = getSelectedSession();
    try {
      const res = await app.callServerTool({
        name: 'tp_reset_session',
        arguments: session ? { sessionId: session.id } : {},
      });
      if (res?.structuredContent) uiState.data = res.structuredContent;
      uiState.error = '';
    } catch (err) {
      uiState.error = err instanceof Error ? err.message : String(err);
    }
    render();
  }
});

document.addEventListener('change', (event) => {
  const target = event.target;
  if (target && target.getAttribute('data-action') === 'select-session') {
    uiState.selectedSessionId = target.value;
    render();
  }
});

app.ontoolresult = (result) => {
  if (result && result.structuredContent) {
    uiState.data = result.structuredContent;
    uiState.error = '';
    render();
    schedulePoll();
  }
};

app.onhostcontextchanged = (ctx) => {
  if (ctx?.theme) applyDocumentTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
};

async function init() {
  render();
  await app.connect();
  const ctx = app.getHostContext();
  if (ctx?.theme) applyDocumentTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);

  uiState.clockTimer = setInterval(updateLiveElapsedOnly, 1000);
  await fetchState(true);
}

init().catch((err) => {
  uiState.error = err instanceof Error ? err.message : String(err);
  render();
});
