# Task Progress (任务进度条)

一个为 [Google Antigravity](https://antigravity.google) 打造的任务进度条插件：在 Agent 运行任务时，实时展示可视化的**进度条、百分比、步骤清单、当前执行工具与耗时统计**。

## 核心特性

- **零配置全自动追踪（Lifecycle Hooks）**
  - 通过 `hooks.json` 自动监听 `SessionStart`、`PreInvocation`、`PreToolUse`、`PostToolUse` 与 `Stop` 生命周期事件。
  - 自动捕获内置 `update_steps` 与 `update_focus`，实时计算任务完成百分比。
  - 无显式步骤清单时，自动根据工具调用进度展示带流动条纹动画的实时进度条。
- **侧边栏 & 全局可视化面板（MCP App）**
  - 支持从右侧辅助面板 `+` 菜单和左侧全局导航栏打开 **任务进度** 面板。
  - 自适应 Antigravity 亮/暗主题，运行中每秒自动刷新进度条与耗时计时器。
  - 支持查看步骤清单、实时工具操作流、多会话切换、历史任务统计与一键开关自动追踪。
- **精确进度控制工具**
  - 提供 `open_task_progress`（打开进度面板）与 `update_task_progress`（供 Agent 主动更新精确百分比、阶段与步骤）。

## 安装使用

### 方式一：克隆到本地插件目录（推荐）

将本仓库克隆到 Antigravity 全局插件目录并安装依赖：

**macOS / Linux:**
```bash
git clone https://github.com/LesMeilleurs/antigravity-task-progress.git ~/.gemini/config/plugins/task-progress
cd ~/.gemini/config/plugins/task-progress
npm install
npm run build:ui
```

**Windows (PowerShell):**
```powershell
git clone https://github.com/LesMeilleurs/antigravity-task-progress.git "$env:USERPROFILE\.gemini\config\plugins\task-progress"
Set-Location "$env:USERPROFILE\.gemini\config\plugins\task-progress"
npm install
npm run build:ui
```

> 仓库已附带预打包的 `dist/app.html`，安装依赖（`npm install`）后即可启动 MCP 服务端；修改 UI 代码后执行 `npm run build:ui` 重新打包。

### 打开面板

安装完成后，刷新或重启 Antigravity 桌面端：
- 在对话右侧辅助面板点击 `+` → 选择 **任务进度**；或
- 在左侧全局导航栏点击 **任务进度**；或
- 在对话中直接说「打开任务进度条」。

## 目录结构

```text
task-progress/
├── plugin.json                  # 插件清单
├── mcp_config.json              # MCP 服务端配置
├── hooks.json                   # 生命周期 Hook 配置
├── assets/logo.svg              # 插件图标
├── scripts/
│   ├── progress-store.js        # 进度状态读写与百分比计算
│   └── progress-hook.js         # Hook 入口脚本
├── server/
│   └── index.mjs                # MCP Server 与 App-only 轮询工具
├── ui/
│   ├── src/main.js              # 进度条面板前端逻辑
│   └── build.mjs                # esbuild 单文件打包脚本
├── dist/app.html                # 打包后的自包含 MCP App 页面
├── rules/AGENTS.md              # Agent 进度汇报规则
├── skills/task-progress/SKILL.md# 插件技能说明
└── tests/smoke.mjs              # Hook 与 MCP Server 冒烟测试
```

## 开发与测试

```bash
npm install
npm run build:ui   # 打包单文件 UI 到 dist/app.html
npm test           # 运行 Hook 生命周期与 MCP 协议冒烟测试
```

## License

[MIT](./LICENSE)
