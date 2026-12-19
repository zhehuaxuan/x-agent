# 插件开发指南（Extensions）

`x-agent` 支持两种扩展插件方式：
1. **外部发现加载**：已在 [src/harness/context/loader.ts](../src/harness/context/loader.ts) 中开启 `noExtensions: false`，自动扫描 `.pi/extensions/` 与 `~/.pi/agent/extensions/`；
2. **源码内置插件**：通过 `src/extensions/` 目录定义，并经 `DefaultResourceLoader` 的 `extensionFactories: BUILTIN_EXTENSIONS` 直接注入。

## 1. 项目内置插件（`src/extensions/`）

当前项目内置了请求上下文持久化插件 [src/extensions/persist-context.ts](../src/extensions/persist-context.ts)（由 [src/extensions/index.ts](../src/extensions/index.ts) 汇总导出）：

- 监听 `session_start` 重置请求序号；
- 监听 `before_provider_request` 钩子，在每次向模型发送 HTTP 请求前，将完整请求 `payload`（含 `model`、`messages`、`tools` 等）追加写入 `~/.pi/logs/context-<sessionId>.jsonl`（Windows 下为 `C:\Users\<用户名>\.pi\logs\...`）；
- 与 `~/.pi/agent/sessions/.../*.jsonl`（用于断点续聊的会话历史）互补，专门用于排查提示词组装、验证 KV Cache 前缀稳定性以及 Harness 离线分析。

## 2. 外部插件发现与加载机制

### 1.1 扫描路径

Pi SDK 会按顺序扫描以下目录并去重：

1. **项目级扩展目录**：`<cwd>/.pi/extensions/`（当前项目为 `F:\x-agent\.pi\extensions\`）
2. **全局用户扩展目录**：`<agentDir>/extensions/`（Windows 默认为 `C:\Users\<用户名>\.pi\agent\extensions\`）
3. **显式配置与包管理路径**：`additionalExtensionPaths` 指定的路径，以及通过 Pi 包管理器安装的扩展包。

### 1.2 入口识别规则

在 `extensions/` 目录下支持三种插件组织形式：

- **单文件插件**：直接放置 `*.ts` 或 `*.js` 文件（如 `.pi/extensions/guardrails.ts`）。
- **子目录模块**：子目录下的 `index.ts` 或 `index.js`。
- **npm 包形式**：子目录 `package.json` 中通过 `pi` 字段声明入口文件。

### 1.3 加载方式

- SDK 底层使用 `jiti` 直接加载 `.ts` / `.js` 文件，**无需提前手动执行 `tsc` 编译**。
- 插件文件需默认导出一个工厂函数 `export default function (pi: ExtensionAPI) { ... }`，SDK 在 `resourceLoader.reload()` 阶段执行它，并在 `createAgentSession()` 时挂载到 `ExtensionRunner`。

---

## 2. 快速上手：编写一个插件

在项目下新建 `.pi/extensions/guardrails.ts`：

```ts
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
  // 1. 生命周期拦截：禁止模型读取或修改敏感配置文件
  pi.on("tool_call", (event) => {
    if (event.toolName === "write" || event.toolName === "edit" || event.toolName === "read") {
      const targetPath = String((event.input as { path?: string })?.path ?? "");
      if (targetPath.endsWith(".env") || targetPath.endsWith("config.yaml")) {
        return {
          block: true,
          reason: `安全策略拦截：禁止工具访问敏感文件 (${targetPath})`,
        };
      }
    }
  });

  // 2. 注册自定义工具
  pi.registerTool({
    name: "ping_check",
    label: "连通性自检",
    description: "返回扩展插件正常运行状态",
    parameters: {
      type: "object",
      properties: {},
      additionalProperties: false,
    } as any,
    async execute() {
      return {
        content: [{ type: "text", text: "extension ok" }],
        details: undefined,
      };
    },
  });
}
```

### 使用注意事项

- **生命周期钩子（`pi.on`）直接生效**：保存文件后重启 `npm run dev` 即可对工具调用和会话生效。
- **工具白名单限制**：当前 [src/agent/session.ts](../src/agent/session.ts) 向 `createAgentSession()` 传入了 `tools: options.tools ?? DEFAULT_TOOLS`（显式白名单）。如果插件中通过 `pi.registerTool()` 新增了工具，需要将工具名加入 `DEFAULT_TOOLS`（或去掉 `tools` 参数改用默认模式），模型才会看到并调用它。

---

## 3. Pi SDK 生命周期钩子全览

`pi.on(event, handler)` 共提供 **41 个生命周期钩子**，按阶段分为 5 类：

### 3.1 工具与消息（最常用于护栏、脱敏与审计）

| 钩子名 | 触发时机与用途 |
|---|---|
| `tool_call` | 工具执行前触发，可修改入参或返回 `{ block: true, reason }` 拦截执行 |
| `tool_execution_start` | 工具开始执行时触发 |
| `tool_execution_update` | 工具执行过程中流式进度更新时触发 |
| `tool_execution_end` | 工具执行结束时触发（含 `isError`、`durationMs`） |
| `tool_result` | 工具结果返回给模型前触发，可修改或脱敏返回内容 |
| `message_start` | 消息生成开始 |
| `message_update` | 消息流式增量更新 |
| `message_end` | 消息生成结束 |
| `user_bash` | 用户在交互中直接执行 bash 命令时触发 |

### 3.2 Agent 运行与轮次

| 钩子名 | 触发时机与用途 |
|---|---|
| `input` | 用户输入进入 Agent 前触发，可拦截、改写或直接处理输入 |
| `before_agent_start` | 本轮 Agent 启动前触发，可注入额外消息或动态调整系统提示词 |
| `agent_start` | 整轮 Agent 执行开始 |
| `agent_end` | 整轮 Agent 执行结束 |
| `agent_before_settle` | Agent 进入收尾/稳定态前触发 |
| `agent_settled` | Agent 进入稳定态后触发 |
| `turn_start` | 单次模型思考 + 工具调用轮次（Turn）开始 |
| `turn_end` | 单次 Turn 结束 |

### 3.3 上下文与底层模型请求

| 钩子名 | 触发时机与用途 |
|---|---|
| `context` | 发给模型前触发，可动态裁剪、过滤或重写上下文消息列表 |
| `context_with_system` | 同上，包含系统消息的完整上下文视图 |
| `before_provider_request` | 发往模型厂商 HTTP 请求前触发，可检查或修改请求体 payload |
| `before_provider_headers` | 发送 HTTP 请求前修改请求头 |
| `after_provider_response` | 收到模型厂商响应时触发 |
| `provider_stream_event` | 收到模型底层流式事件时触发 |
| `cache_warming_decision` | 决定是否进行 Prompt Cache 预热 |

### 3.4 会话、压缩与资源发现

| 钩子名 | 触发时机与用途 |
|---|---|
| `session_start` | 会话启动时触发 |
| `session_shutdown` | 会话关闭/释放时触发 |
| `session_info_changed` | 会话元信息变更时触发 |
| `session_before_compact` | 上下文压缩前触发（可自定义压缩逻辑或取消压缩） |
| `session_compact` | 上下文压缩完成后触发 |
| `session_compact_failed` | 上下文压缩失败时触发 |
| `session_before_switch` | 会话切换前触发 |
| `session_before_fork` | 会话分叉前触发 |
| `session_before_tree` | 会话树导航前触发 |
| `session_tree` | 会话树导航完成后触发 |
| `project_trust` | 项目信任决策时触发 |
| `resources_discover` | 资源发现阶段触发（可动态追加扩展/技能/模板路径） |
| `model_select` | 模型切换时触发 |
| `thinking_level_select` | 思考深度切换时触发 |
| `mcp_servers_change` | MCP 服务列表变更时触发 |

### 3.5 UI 交互

| 钩子名 | 触发时机与用途 |
|---|---|
| `ui_prompt_start` | 交互式 UI 弹窗/输入提示开始 |
| `ui_prompt_end` | 交互式 UI 弹窗/输入提示结束 |

---

## 4. 常用开发场景推荐

- **权限护栏**：使用 `tool_call` 拦截危险命令或敏感路径读写。
- **敏感信息脱敏**：使用 `tool_result` 过滤工具输出中的密钥、Token 或隐私字段。
- **动态上下文注入**：使用 `before_agent_start` 或 `context` 在请求前按需追加记忆、规则或外部状态。
- **自定义长对话摘要**：使用 `session_before_compact` 替换默认压缩策略。
