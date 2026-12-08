# x-agent

一个基于 Pi Agent SDK（`@earendil-works/pi-coding-agent`）构建的**最小可运行 Agent**：只做对话，没有工具、没有扩展、没有落盘。

## 当前能力

- 单轮/多轮文字对话，回复流式输出
- 自带系统提示词（中文助手）
- 会话保存在内存中，进程退出即清空
- 不加载任何工具、技能、扩展、上下文文件
- 交互式 REPL：读一行、答一轮

## 目录结构

```text
x-agent/
├─ src/
│  ├─ agent.ts    # Agent 核心：建会话、发消息、收流式回复
│  └─ index.ts    # 入口：交互式 REPL
├─ run.ps1        # 注入 OpenCode 凭证后启动
├─ package.json
└─ tsconfig.json
```

## 运行

依赖 Node.js >= 22.19（当前机器 v24）。

```powershell
# 交互式对话
powershell -NoProfile -ExecutionPolicy Bypass -File .\run.ps1
```

`run.ps1` 会从 `%USERPROFILE%\.local\share\opencode\auth.json` 读取 `opencode-go.key`，仅注入当前进程的 `OPENCODE_API_KEY`，不打印、不落盘。

也可以自己设置 key 后直接跑：

```powershell
$env:OPENCODE_API_KEY = "<你的 key>"
npm run dev
```

REPL 内输入 `/exit` 或 `/quit` 退出。

## 模型配置

默认模型：`opencode-go/deepseek-v4.1-flash`（`src/agent.ts` 中的 `DEFAULT_MODEL`）。
用环境变量可覆盖，无需改代码：

```powershell
$env:PI_MODEL = "anthropic/claude-sonnet-4-6"
```

模型必须存在于 Pi 的内置模型目录中；凭证由对应 provider 的环境变量提供（opencode-go 为 `OPENCODE_API_KEY`）。

## 核心实现

`createChatAgent()` 做了三件事：

1. **限定资源**：`DefaultResourceLoader` 关闭扩展 / 技能 / 提示词模板 / 主题 / 上下文文件，并替换系统提示词。
2. **限定工具**：`noTools: "all"`，模型不会看到任何工具定义，也不可能发起工具调用。
3. **限定状态**：`SessionManager.inMemory()` + `SettingsManager.inMemory()`，对话不落盘、不自动压缩。

`chat(session, input, onText?)` 订阅 `message_update` 事件打印流式增量，`prompt()` 完成后用 `getLastAssistantText()` 取完整回复。

## 类型检查

```powershell
npm run typecheck
```

## 下一步可以往上加什么

- **工具**：把 `noTools` 去掉，或传 `tools: ["read", "bash"]`，再在 `src/agent.ts` 里注册自定义工具
- **持久化**：把 `SessionManager.inMemory()` 换成 `SessionManager.create(cwd)`，支持会话恢复
- **长对话**：打开 `settings.compaction`，或自己实现摘要记忆
- **多角色/人格**：修改 `DEFAULT_SYSTEM_PROMPT` 或通过 `createChatAgent({ systemPrompt })` 传入
