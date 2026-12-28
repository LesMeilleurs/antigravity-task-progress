import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PLUGIN_ROOT = path.resolve(__dirname, '..');

const result = await esbuild.build({
  entryPoints: [path.join(__dirname, 'src', 'main.js')],
  bundle: true,
  format: 'iife',
  minify: true,
  write: false,
  target: ['es2020'],
});

const bundledJs = result.outputFiles[0].text.replace(/<\/script>/gi, '<\\/script>');

const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>任务进度条 · Task Progress</title>
  <style>
    :root { color-scheme: light dark; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      background: var(--color-background-primary, #ffffff);
      color: var(--color-text-primary, #1f2328);
      font-family: var(--font-sans, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif);
      font-size: 13px;
      line-height: 1.5;
    }
    .container {
      max-width: 960px;
      margin: 0 auto;
      padding: 16px 18px 28px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    h1 { margin: 0; font-size: 17px; font-weight: 650; }
    h2 { margin: 0; font-size: 14.5px; font-weight: 600; }
    h3 { margin: 0; font-size: 13px; font-weight: 600; }
    .subtitle {
      font-size: 11.5px;
      color: var(--color-text-secondary, #656d76);
    }
    .controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
    }
    .hook-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      border: 1px solid var(--color-border-primary, #d0d7de);
      background: var(--color-background-secondary, #f6f8fa);
      color: var(--color-text-primary, #1f2328);
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 11.5px;
      font-weight: 500;
      cursor: pointer;
    }
    .hook-pill .status-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
    }
    .hook-pill.on .status-dot { background: #10b981; }
    .hook-pill.off .status-dot { background: #9ca3af; }
    .btn-secondary {
      border: 1px solid var(--color-border-primary, #d0d7de);
      background: var(--color-background-secondary, #f6f8fa);
      color: var(--color-text-primary, #1f2328);
      padding: 4px 10px;
      border-radius: 7px;
      font-size: 12px;
      cursor: pointer;
    }
    .btn-ghost {
      border: none;
      background: transparent;
      color: var(--color-text-secondary, #656d76);
      padding: 4px 8px;
      border-radius: 6px;
      font-size: 12px;
      cursor: pointer;
    }
    .btn-ghost:hover {
      background: var(--color-background-tertiary, rgba(128,128,128,0.14));
      color: var(--color-text-primary, #1f2328);
    }
    .btn-danger-ghost {
      border: none;
      background: transparent;
      color: var(--color-text-danger, #cf222e);
      padding: 3px 8px;
      border-radius: 6px;
      font-size: 11.5px;
      cursor: pointer;
    }
    .btn-danger-ghost:hover {
      background: var(--color-background-danger, rgba(239,68,68,0.12));
    }
    button:disabled { opacity: 0.55; cursor: not-allowed; }
    .banner-error {
      padding: 8px 12px;
      border-radius: 8px;
      background: var(--color-background-danger, #ffebe9);
      color: var(--color-text-danger, #cf222e);
      border: 1px solid var(--color-border-danger, #ff8182);
      font-size: 12px;
    }

    /* Hero Progress Card */
    .hero-card {
      background: var(--color-background-secondary, #f6f8fa);
      border: 1px solid var(--color-border-primary, #d0d7de);
      border-radius: 12px;
      padding: 15px 16px;
      display: flex;
      flex-direction: column;
      gap: 11px;
    }
    .hero-top {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
    }
    .title-wrap {
      display: flex;
      flex-direction: column;
      gap: 6px;
      min-width: 0;
      flex: 1;
    }
    .task-title {
      font-size: 15px;
      font-weight: 650;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .pct-block {
      text-align: right;
      flex-shrink: 0;
    }
    .pct-display {
      font-size: 26px;
      font-weight: 750;
      line-height: 1.05;
      letter-spacing: -0.02em;
      color: #3b82f6;
    }
    .pct-display.pct-done { color: #10b981; }
    .pct-display.pct-err { color: #ef4444; }
    .pct-display.muted-pct { color: var(--color-text-tertiary, #8c959f); }
    .pct-sub {
      font-size: 11px;
      color: var(--color-text-secondary, #656d76);
      margin-top: 2px;
    }

    /* Status Badge */
    .status-badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      align-self: flex-start;
      font-size: 11px;
      font-weight: 600;
      padding: 2px 8px;
      border-radius: 999px;
      border: 1px solid transparent;
    }
    .status-badge .dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
    }
    .status-running {
      background: rgba(59, 130, 246, 0.14);
      color: #2563eb;
      border-color: rgba(59, 130, 246, 0.28);
    }
    .status-running .dot {
      background: #3b82f6;
      animation: pulse-dot 1.2s ease-in-out infinite;
    }
    .status-completed {
      background: rgba(16, 185, 129, 0.14);
      color: #059669;
      border-color: rgba(16, 185, 129, 0.28);
    }
    .status-completed .dot { background: #10b981; }
    .status-error {
      background: rgba(239, 68, 68, 0.14);
      color: #dc2626;
      border-color: rgba(239, 68, 68, 0.28);
    }
    .status-error .dot { background: #ef4444; }
    .status-canceled, .status-idle {
      background: rgba(107, 114, 128, 0.12);
      color: var(--color-text-secondary, #656d76);
      border-color: rgba(107, 114, 128, 0.22);
    }
    .status-canceled .dot, .status-idle .dot { background: #9ca3af; }

    /* Progress Bar */
    .progress-track {
      width: 100%;
      height: 14px;
      border-radius: 999px;
      background: var(--color-background-tertiary, rgba(128, 128, 128, 0.18));
      overflow: hidden;
      position: relative;
    }
    .progress-fill {
      height: 100%;
      border-radius: 999px;
      background: linear-gradient(90deg, #3b82f6 0%, #06b6d4 55%, #10b981 100%);
      transition: width 0.45s cubic-bezier(0.22, 1, 0.36, 1);
      position: relative;
      overflow: hidden;
    }
    .progress-fill.is-running::after {
      content: "";
      position: absolute;
      inset: 0;
      background: linear-gradient(
        90deg,
        rgba(255, 255, 255, 0) 0%,
        rgba(255, 255, 255, 0.35) 50%,
        rgba(255, 255, 255, 0) 100%
      );
      animation: shimmer 1.6s linear infinite;
    }
    .progress-fill.is-indeterminate {
      background-image: repeating-linear-gradient(
        -45deg,
        #3b82f6 0px,
        #3b82f6 12px,
        #2563eb 12px,
        #2563eb 24px
      );
      background-size: 34px 34px;
      animation: stripe-move 0.9s linear infinite;
    }
    .progress-fill.is-completed {
      background: linear-gradient(90deg, #10b981 0%, #34d399 100%);
    }
    .progress-fill.is-error {
      background: linear-gradient(90deg, #ef4444 0%, #f87171 100%);
    }
    .progress-fill.is-canceled {
      background: #9ca3af;
    }

    .hero-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      font-size: 12px;
      color: var(--color-text-secondary, #656d76);
    }
    .phase-text {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex: 1;
    }
    .elapsed-text {
      flex-shrink: 0;
      font-weight: 500;
    }

    .live-tool-pill {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 6px 10px;
      border-radius: 8px;
      background: var(--color-background-primary, #ffffff);
      border: 1px solid var(--color-border-primary, #d0d7de);
      font-size: 12px;
      max-width: 100%;
      overflow: hidden;
    }
    .live-tool-summary {
      color: var(--color-text-secondary, #656d76);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .spinner {
      width: 12px;
      height: 12px;
      border: 2px solid rgba(59, 130, 246, 0.25);
      border-top-color: #3b82f6;
      border-radius: 50%;
      animation: spin 0.8s linear infinite;
      flex-shrink: 0;
    }

    /* Toolbar & Tabs */
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .tabs {
      display: inline-flex;
      background: var(--color-background-secondary, #f3f4f6);
      border: 1px solid var(--color-border-primary, #d0d7de);
      border-radius: 8px;
      padding: 2px;
      gap: 2px;
    }
    .tab-btn {
      border: none;
      background: transparent;
      color: var(--color-text-secondary, #57606a);
      padding: 4px 12px;
      border-radius: 6px;
      font-size: 12px;
      cursor: pointer;
    }
    .tab-btn.active {
      background: var(--color-background-primary, #ffffff);
      color: var(--color-text-primary, #1f2328);
      font-weight: 600;
      box-shadow: 0 1px 2px rgba(0,0,0,0.08);
    }
    .select-sm {
      background: var(--color-background-primary, #ffffff);
      color: var(--color-text-primary, #1f2328);
      border: 1px solid var(--color-border-primary, #d0d7de);
      border-radius: 7px;
      padding: 4px 8px;
      font-size: 12px;
      max-width: 240px;
    }

    /* Cards & Lists */
    .card {
      background: var(--color-background-secondary, #f6f8fa);
      border: 1px solid var(--color-border-primary, #d0d7de);
      border-radius: 10px;
      padding: 13px 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .card-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .badge-count {
      font-size: 11.5px;
      font-weight: 600;
      padding: 1px 8px;
      border-radius: 999px;
      background: var(--color-background-primary, #ffffff);
      border: 1px solid var(--color-border-primary, #d0d7de);
    }
    .step-list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .step-item {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 7px 10px;
      border-radius: 8px;
      background: var(--color-background-primary, #ffffff);
      border: 1px solid var(--color-border-secondary, rgba(128,128,128,0.18));
      font-size: 12.5px;
    }
    .step-icon {
      width: 18px;
      text-align: center;
      font-weight: 700;
      flex-shrink: 0;
    }
    .step-index {
      color: var(--color-text-tertiary, #8c959f);
      font-size: 11.5px;
      flex-shrink: 0;
    }
    .step-done .step-icon { color: #10b981; }
    .step-done .step-title { color: var(--color-text-secondary, #656d76); }
    .step-in_progress {
      border-color: rgba(59, 130, 246, 0.45);
      background: rgba(59, 130, 246, 0.06);
    }
    .step-in_progress .step-icon {
      color: #3b82f6;
      display: inline-block;
      animation: spin 1.4s linear infinite;
    }
    .step-in_progress .step-title { font-weight: 600; }
    .step-failed .step-icon { color: #ef4444; }
    .step-pending .step-icon, .step-skipped .step-icon { color: #9ca3af; }

    .activity-list {
      display: flex;
      flex-direction: column;
      gap: 5px;
      max-height: 240px;
      overflow-y: auto;
    }
    .activity-row {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 5px 8px;
      border-radius: 6px;
      background: var(--color-background-primary, #ffffff);
      font-size: 12px;
    }
    .act-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      flex-shrink: 0;
    }
    .act-running .act-dot { background: #3b82f6; animation: pulse-dot 1s infinite; }
    .act-done .act-dot { background: #10b981; }
    .act-error .act-dot { background: #ef4444; }
    .act-name { font-weight: 600; flex-shrink: 0; }
    .act-summary {
      color: var(--color-text-secondary, #656d76);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex: 1;
    }
    .act-dur {
      color: var(--color-text-tertiary, #8c959f);
      font-size: 11px;
      flex-shrink: 0;
    }

    .history-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .history-item {
      background: var(--color-background-primary, #ffffff);
      border: 1px solid var(--color-border-secondary, rgba(128,128,128,0.18));
      border-radius: 8px;
      padding: 9px 11px;
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .history-top {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .history-title {
      flex: 1;
      font-weight: 600;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .history-pct { font-weight: 650; font-size: 12px; }
    .history-meta {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      font-size: 11.5px;
      color: var(--color-text-secondary, #656d76);
    }

    .empty-compact {
      padding: 12px 6px;
      text-align: center;
      color: var(--color-text-secondary, #656d76);
      font-size: 12px;
    }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    .muted { color: var(--color-text-secondary, #656d76); font-size: 11.5px; font-weight: 400; }

    @keyframes shimmer {
      0% { transform: translateX(-100%); }
      100% { transform: translateX(100%); }
    }
    @keyframes stripe-move {
      0% { background-position: 0 0; }
      100% { background-position: 34px 0; }
    }
    @keyframes spin {
      to { transform: rotate(360deg); }
    }
    @keyframes pulse-dot {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.45; transform: scale(0.8); }
    }
  </style>
</head>
<body>
  <div id="app"></div>
  <script>${bundledJs}</script>
</body>
</html>
`;

const distDir = path.join(PLUGIN_ROOT, 'dist');
await fs.mkdir(distDir, { recursive: true });
await fs.writeFile(path.join(distDir, 'app.html'), html, 'utf8');
console.log(`Built dist/app.html (${Buffer.byteLength(html, 'utf8')} bytes)`);
