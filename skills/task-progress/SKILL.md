---
name: task-progress
description: >-
  显示与更新实时任务进度条面板。用于打开侧边栏/全局任务进度视图，或在运行多步骤任务、批处理任务时主动汇报精确百分比与阶段进度。
---

# Task Progress (任务进度条)

本插件通过两套机制联动展示实时任务进度：

1. **自动追踪（Lifecycle Hooks）**：自动监听 `SessionStart`、`PreInvocation`、`PreToolUse`、`PostToolUse`、`Stop` 事件，实时捕获内置 `update_steps`、`update_focus` 以及所有工具执行状态与耗时。
2. **MCP 工具主动控制**：
   - `open_task_progress`：在右侧辅助面板（`aux_pane`）或左侧全局栏（`global`）打开可视化进度条面板。
   - `update_task_progress`：主动设置任务标题（`title`）、当前阶段（`phase`）、精确百分比（`percent`，0–100）、状态（`status`）或步骤列表（`steps`）。

## 使用建议

- 日常多步骤任务只需正常使用 `update_steps` 与 `update_focus`，进度条会自动计算百分比并实时刷新。
- 对于需要精确数值进度（例如“正在处理第 18/50 个文件，36%”）的任务，直接调用 `update_task_progress` 更新 `percent` 和 `phase`。
- 当用户询问进度或希望常驻查看进度条时，调用 `open_task_progress`。
