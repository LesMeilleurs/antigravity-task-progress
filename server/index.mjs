import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PLUGIN_ROOT = path.resolve(__dirname, '..');
const DEFAULT_HTML_PATH = path.join(PLUGIN_ROOT, 'dist', 'app.html');
const APP_URI = 'ui://task-progress/app.html';

function parseDataDirArg(argv) {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--data-dir' && argv[i + 1]) {
      return argv[i + 1];
    }
    if (arg.startsWith('--data-dir=')) {
      return arg.slice('--data-dir='.length);
    }
  }
  return undefined;
}

const DATA_DIR = parseDataDirArg(process.argv.slice(2));
const require = createRequire(import.meta.url);
const store = require('../scripts/progress-store.js');

const server = new McpServer({
  name: 'task-progress',
  version: '1.0.0',
});

server.registerResource(
  'task-progress-app',
  APP_URI,
  {
    title: '任务进度条',
    description: '实时展示当前任务执行进度条、步骤清单、工具活动日志与历史耗时',
    mimeType: 'text/html;profile=mcp-app',
    _meta: {
      ui: {
        prefersBorder: false,
      },
    },
  },
  async () => {
    const htmlPath = process.env.TASK_PROGRESS_HTML || DEFAULT_HTML_PATH;
    const html = await fs.readFile(htmlPath, 'utf8');
    return {
      contents: [
        {
          uri: APP_URI,
          mimeType: 'text/html;profile=mcp-app',
          text: html,
          _meta: {
            ui: {
              prefersBorder: false,
            },
          },
        },
      ],
    };
  },
);

function formatSummary(data) {
  const s = data.activeSession;
  if (!s) {
    return `任务进度条当前为空闲状态（自动追踪：${data.trackingEnabled ? '已开启' : '已暂停'}）。`;
  }
  const pct = s.progress ? s.progress.percent : 0;
  const stepCount = Array.isArray(s.steps) ? s.steps.length : 0;
  const doneCount = stepCount > 0 ? s.steps.filter((x) => x.status === 'done').length : 0;
  const stepText = stepCount > 0 ? `，步骤 ${doneCount}/${stepCount}` : '';
  return `当前任务「${s.title}」状态：${s.status}，进度 ${pct}%${stepText}，当前阶段：${s.phase || '执行中'}。`;
}

server.registerTool(
  'open_task_progress',
  {
    title: '任务进度',
    description: '打开实时任务进度条面板，查看当前任务百分比、步骤清单、工具调用流与历史耗时。',
    inputSchema: {},
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: '任务进度' },
          { type: 'global', title: '任务进度' },
        ],
      },
    },
  },
  async () => {
    const data = store.getStructuredState(DATA_DIR);
    return {
      content: [{ type: 'text', text: formatSummary(data) }],
      structuredContent: data,
    };
  },
);

const stepSchema = z.object({
  title: z.string().describe('步骤名称'),
  status: z.enum(['pending', 'in_progress', 'done', 'skipped', 'failed']).describe('步骤状态'),
});

server.registerTool(
  'update_task_progress',
  {
    title: '更新任务进度',
    description: '手动更新当前任务的标题、阶段描述、进度百分比（0-100）、状态或步骤清单，并在进度条面板实时展示。',
    inputSchema: {
      title: z.string().optional().describe('任务标题'),
      phase: z.string().optional().describe('当前执行阶段或聚焦描述'),
      percent: z.number().min(0).max(100).optional().describe('明确的任务进度百分比（0-100）'),
      status: z
        .enum(['idle', 'running', 'completed', 'error', 'canceled'])
        .optional()
        .describe('任务状态'),
      steps: z.array(stepSchema).optional().describe('有序步骤清单'),
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
    },
  },
  async (args) => {
    store.updateManualProgress(args || {}, DATA_DIR);
    const data = store.getStructuredState(DATA_DIR);
    return {
      content: [{ type: 'text', text: formatSummary(data) }],
      structuredContent: data,
    };
  },
);

const APP_ONLY = { ui: { visibility: ['app'] } };

server.registerTool(
  'tp_get_state',
  {
    title: '获取任务进度状态',
    description: '供进度条面板轮询读取最新任务状态。',
    inputSchema: {},
    _meta: APP_ONLY,
  },
  async () => {
    const data = store.getStructuredState(DATA_DIR);
    return {
      content: [{ type: 'text', text: formatSummary(data) }],
      structuredContent: data,
    };
  },
);

server.registerTool(
  'tp_toggle_tracking',
  {
    title: '切换自动进度追踪',
    description: '开启或暂停基于 Hook 的自动任务进度追踪。',
    inputSchema: {
      enabled: z.boolean().describe('是否开启自动追踪'),
    },
    _meta: APP_ONLY,
  },
  async ({ enabled }) => {
    store.setTrackingEnabled(enabled, DATA_DIR);
    const data = store.getStructuredState(DATA_DIR);
    return {
      content: [{ type: 'text', text: `自动进度追踪已${enabled ? '开启' : '暂停'}。` }],
      structuredContent: data,
    };
  },
);

server.registerTool(
  'tp_clear_history',
  {
    title: '清空历史任务记录',
    description: '清空所有已归档的任务历史。',
    inputSchema: {},
    _meta: APP_ONLY,
  },
  async () => {
    store.clearHistory(DATA_DIR);
    const data = store.getStructuredState(DATA_DIR);
    return {
      content: [{ type: 'text', text: '已清空历史任务记录。' }],
      structuredContent: data,
    };
  },
);

server.registerTool(
  'tp_reset_session',
  {
    title: '重置当前任务进度',
    description: '将当前选中的会话进度重置为空闲状态。',
    inputSchema: {
      sessionId: z.string().optional().describe('要重置的会话 ID'),
    },
    _meta: APP_ONLY,
  },
  async ({ sessionId }) => {
    store.resetCurrentSession(sessionId, DATA_DIR);
    const data = store.getStructuredState(DATA_DIR);
    return {
      content: [{ type: 'text', text: '已重置当前会话进度。' }],
      structuredContent: data,
    };
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);
