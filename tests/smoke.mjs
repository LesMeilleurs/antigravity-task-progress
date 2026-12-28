import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PLUGIN_ROOT = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);
const store = require('../scripts/progress-store.js');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'task-progress-test-'));

function runHook(payload) {
  const out = execFileSync(process.execPath, [path.join(PLUGIN_ROOT, 'scripts', 'progress-hook.js')], {
    input: JSON.stringify(payload),
    env: { ...process.env, PLUGIN_DATA: tmpDir },
    encoding: 'utf8',
  });
  return JSON.parse(out);
}

try {
  // 1. Test Hook Lifecycle
  const convId = 'test-conv-001';
  assert.deepEqual(
    runHook({ hookEventName: 'SessionStart', conversationId: convId, workspacePaths: ['Y:/test'] }),
    {},
  );
  assert.deepEqual(
    runHook({
      hookEventName: 'PreInvocation',
      conversationId: convId,
      invocationNum: 0,
      lastUserInput: '构建并测试进度条插件',
    }),
    {},
  );

  // Simulate update_steps
  const preSteps = runHook({
    hookEventName: 'PreToolUse',
    conversationId: convId,
    toolCall: {
      id: 'tc-1',
      name: 'update_steps',
      args: {
        steps: [
          { title: '准备配置', status: 'done' },
          { title: '编译前端', status: 'in_progress' },
          { title: '运行测试', status: 'pending' },
        ],
      },
    },
  });
  assert.equal(preSteps.decision, 'allow');

  // Simulate run_command
  const preCmd = runHook({
    hookEventName: 'PreToolUse',
    conversationId: convId,
    toolCall: { id: 'tc-2', name: 'run_command', args: { CommandLine: 'npm run build:ui' } },
  });
  assert.equal(preCmd.decision, 'allow');

  runHook({
    hookEventName: 'PostToolUse',
    conversationId: convId,
    toolCall: { id: 'tc-2', name: 'run_command', args: { CommandLine: 'npm run build:ui' } },
  });

  let state = store.getStructuredState(tmpDir);
  assert.equal(state.activeSession.status, 'running');
  assert.equal(state.activeSession.steps.length, 3);
  assert.equal(state.activeSession.progress.mode, 'steps');
  assert.ok(state.activeSession.progress.percent > 33 && state.activeSession.progress.percent < 60);
  assert.equal(state.activeSession.completedToolCount, 1);

  // Simulate Stop
  runHook({
    hookEventName: 'Stop',
    conversationId: convId,
    terminationReason: 'NO_TOOL_CALL',
  });

  state = store.getStructuredState(tmpDir);
  assert.equal(state.activeSession.status, 'completed');
  assert.equal(state.activeSession.progress.percent, 100);
  assert.equal(state.history.length, 1);

  // 2. Verify dist/app.html exists and is non-empty
  const htmlPath = path.join(PLUGIN_ROOT, 'dist', 'app.html');
  assert.ok(fs.existsSync(htmlPath), 'dist/app.html must exist');
  const htmlSize = fs.statSync(htmlPath).size;
  assert.ok(htmlSize > 2000, `dist/app.html unexpectedly small: ${htmlSize}`);

  // 3. Verify MCP Server responds to initialize + tools/list + resources/read over stdio
  await new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [path.join(PLUGIN_ROOT, 'server', 'index.mjs'), '--data-dir', tmpDir],
      { stdio: ['pipe', 'pipe', 'pipe'] },
    );
    let buffer = '';
    const responses = new Map();
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('MCP server timed out'));
    }, 8000);

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        if (!line.trim()) continue;
        const msg = JSON.parse(line);
        if (msg.id !== undefined) {
          responses.set(msg.id, msg);
        }
      }
      if (responses.has(1) && responses.has(2) && responses.has(3)) {
        clearTimeout(timer);
        child.kill();
        try {
          const tools = responses.get(2).result.tools.map((t) => t.name);
          assert.ok(tools.includes('open_task_progress'));
          assert.ok(tools.includes('update_task_progress'));
          assert.ok(tools.includes('tp_get_state'));
          const resource = responses.get(3).result.contents[0];
          assert.equal(resource.mimeType, 'text/html;profile=mcp-app');
          assert.ok(resource.text.includes('任务进度条'));
          resolve();
        } catch (err) {
          reject(err);
        }
      }
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });

    const send = (obj) => child.stdin.write(`${JSON.stringify(obj)}\n`);
    send({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'smoke', version: '1.0.0' } },
    });
    send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
    send({ jsonrpc: '2.0', id: 3, method: 'resources/read', params: { uri: 'ui://task-progress/app.html' } });
  });

  console.log('ALL SMOKE TESTS PASSED!');
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
