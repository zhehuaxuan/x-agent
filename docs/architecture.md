# 架构与核心流程

## 1. 分层设计

`x-agent` 将交互外壳、Agent 运行时、上下文管理、配置解析、工具集和 Harness 拆分为相互解耦的模块：

```text
  [ src/index.ts (CLI REPL) ]       [ src/harness/ (评测/批量任务) ]
               \                                 /
                +---------------+---------------+
                                |
                                v
                  [ src/agent/ (Agent 核心) ]
                   ├─ session.ts  会话组装
                   └─ chat.ts     单轮对话与事件流
                  /             |             \
                 v              v              v
     [ src/config/ ]   [ src/harness/context/ ]   [ src/tools/ ]
     配置与模型解析      资源/持久化/压缩     内置与自定义工具
```

### 各模块职责

- **`src/index.ts`**：纯命令行交互壳，负责 REPL 输入循环、Slash 命令（`/help`、`/tools`、`/skills`、`/context`、`/history`、`/new`、`/exit`）以及终端流式打印。
- **`src/agent/session.ts`**：通过 `createChatAgent()` 将模型、系统提示词、上下文管理器和工具集组装为 `AgentSession`。
- **`src/agent/chat.ts`**：通过 `chat()` 订阅 `AgentSession` 事件并调用 `session.prompt(input)`，向外抛出流式增量（`onText`）、工具调用状态（`onToolStart` / `onToolEnd`）与压缩状态（`onCompaction`）。
- **`src/config/`**：`loadConfig()` 优先读取 `<cwd>/config.yaml`，不存在时回退到 `src/resource/config.yaml`，并解析 `model`、`stream` 与 `harness` 熔断配置；`resolveModel()` 解析内置模型并注入运行时 `apiKey` / `baseUrl`。
- **`src/tools/`**：管理 SDK 内置工具白名单与自定义工具实现。
- **`src/harness/`**：以内存隔离方式运行单次任务、收集完整执行轨迹并执行 4 项内置熔断保护，内部集成：
  - **`src/harness/context/`**：管理项目上下文加载、会话持久化与自动压缩策略。
  - **`src/harness/security/`**：提供安全策略契约（`SecurityPolicy` / `SecurityDecision`）及工作区路径防逃逸、敏感文件校验等基础函数（当前已独立预留，尚未接入工具执行链路）。

## 2. 流式输出与事件订阅机制

在 `src/agent/chat.ts` 中，每次调用 `chat(session, input, callbacks)` 会按以下顺序执行：

1. **先订阅后发送**：在 `session.prompt(input)` 之前调用 `session.subscribe(...)`，避免丢失首段增量。
2. **增量文本回调**：监听 `event.type === "message_update"` 且 `event.assistantMessageEvent.type === "text_delta"`，触发 `callbacks.onText(delta)`（CLI 模式下对应 `stdout.write(delta)`）。
3. **工具与压缩状态**：监听 `tool_execution_start`、`tool_execution_end`、`compaction_start`、`compaction_end` 并回调展示层。
4. **失败状态捕获**：由于 Pi SDK 在模型返回错误或被中止时不会让 `prompt()` 直接抛错，代码在 `message_end` 事件中检查 `stopReason`（`"error"` / `"aborted"`），待 `prompt()` 结束后显式抛出异常。
5. **返回与清理**：通过 `session.getLastAssistantText()` 返回完整文本，并在 `finally` 中调用 `unsubscribe()` 释放监听器。

## 3. OpenAI HTTP 请求中的上下文映射

使用 OpenAI Chat Completions 协议时，Pi SDK 会将组装好的上下文转换为以下请求结构发往 `<baseUrl>/chat/completions`：

- **`messages[0]`（`role: "system"`）**：由 `src/resource/system-prompt.md` + `当前日期：YYYY-MM-DD` + 工具使用说明 + `.pi/AGENTS.md` 项目上下文 + 当前 `cwd` 拼接而成。
- **`messages[1..n-1]`**：多轮历史对话、助手 `tool_calls` 及对应的 `role: "tool"` 执行结果（若触发过自动压缩则包含压缩摘要）。
- **`messages[n]`（`role: "user"`）**：当前轮最新用户输入。
- **顶层 `tools` 数组**：与 `messages` 平级，存放所有已启用工具的 OpenAI Function Calling JSON Schema。
