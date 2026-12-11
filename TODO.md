# x-agent 待实现功能清单（Todo List）

记录 `x-agent` 向完整 DeepAgent 演进的待办事项与优先级规划。

## P0 · 任务规划与安全护栏

- [ ] **显式任务规划（Planning / Todo 工具）**
  - 在 `src/tools/` 新增 `todo.ts`（如 `write_todos` / `read_todos`），支持模型在复杂多步骤任务前先拆解子任务并逐步更新状态。
  - 在 `src/index.ts` 中同步展示当前任务的待办进度。
- [ ] **危险操作拦截与人工确认（Human-in-the-Loop）**
  - 在 `src/extensions/` 新增安全护栏插件，利用 `tool_call` 钩子识别敏感路径（如 `.env`、`config.yaml`、系统目录）或高危命令（`bash` / `powershell`）。
  - 对高危操作在命令行发起二次确认，或直接阻断并返回拦截原因。

## P1 · DeepAgent 深度扩展

- [ ] **子 Agent 委派（Subagents）**
  - 在 `src/tools/` 新增 `spawn_subagent` 工具，使用 `createChatAgent({ inMemory: true })` 创建隔离上下文的子会话执行专项任务（如代码检索、调研分析）。
  - 主会话仅接收子 Agent 的最终摘要结果，避免主上下文被大量中间过程撑爆。
- [ ] **跨会话长期记忆检索（Memory / RAG）**
  - 在 `.pi/memory/` 建立跨会话的长期记忆存储（用户偏好、项目经验、关键事实）。
  - 增加 `memory_save` / `memory_search` 工具，或通过 `before_agent_start` / `context` 钩子自动检索相关记忆片段注入上下文。

## P2 · Harness 评测与工程化

- [ ] **Harness 批量评测与评分体系**
  - 在 `src/harness/` 新增 `runner.ts`：支持从 JSON/YAML 用例集批量并发执行 `runHarnessTask()`，并支持超时控制与多次采样（pass@k）。
  - 在 `src/harness/` 新增 `evaluator.ts`：校验工具调用轨迹（`toolTraces`）、输出断言与 LLM-as-a-Judge 评分。
  - 在 `src/harness/` 新增 `reporter.ts`：输出每次回归测试的通过率、平均耗时与 Token 消耗报告。
- [ ] **动态思考深度与多模型路由**
  - 支持在配置或运行时按任务复杂度切换 `thinkingLevel`（`off` / `low` / `medium` / `high`）。
  - 支持主任务与子 Agent / 轻量任务使用不同模型。
