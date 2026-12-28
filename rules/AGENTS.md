# Task Progress — 任务进度追踪约定

- 当执行 3 步以上的复杂任务时，优先使用内置 `update_steps`（配合 `update_focus`）同步步骤清单与当前阶段；`task-progress` 插件的生命周期 Hook 会自动捕获这些更新并驱动实时进度条。
- 若任务需要汇报精确的自定义百分比（如批处理进度、下载/转换百分比），可调用 `task-progress_tracker` MCP 服务器的 `update_task_progress` 工具更新进度条。
- 当用户要求查看或打开任务进度条时，调用 `open_task_progress` 工具在侧边栏打开实时进度条面板。
