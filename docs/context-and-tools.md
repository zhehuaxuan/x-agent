# 上下文与工具系统

## 1. 上下文管理（`src/context/`）

上下文模块拆分为两个文件，由 `src/context/index.ts` 统一导出：

### 1.1 资源与环境加载（`src/context/loader.ts`）

- **`ensureProjectAgentContext(cwd)`**：启动时检查 `<cwd>/.pi/AGENTS.md` 是否存在；若不存在，则从 `src/resource/AGENTS.md` 复制默认模板（使用 `flag: "wx"` 避免并发覆盖，也不会覆盖用户已有的修改）。
- **`createContextResourceLoader({ cwd, agentDir, systemPrompt })`**：
  - 开启 `noExtensions: false`、`noSkills: false`、`noThemes: false`、`noContextFiles: false`，允许加载扩展、Skills 技能包、主题以及工作区/全局的 `AGENTS.md` / `CLAUDE.md`；保持 `noPromptTemplates: true`。
  - 通过 `agentsFilesOverride` 将 `<cwd>/.pi/AGENTS.md` 合并进 SDK 的 `agentsFiles` 列表。
  - 通过 `systemPromptOverride` 注入基础系统提示词，并附带 `getLocalDateString()` 生成的按天粒度日期（`当前日期：YYYY-MM-DD`）。同一天内前缀完全不变，从而保住推理服务端的 KV Cache 命中率。

### 1.2 会话持久化与压缩（`src/context/session-manager.ts`）

- **`createSessionManager(cwd, options)`**：
  - `inMemory: true`：纯内存模式（`SessionManager.inMemory`），不落盘，适合测试或 Harness 隔离执行。
  - `continueSession: true`（默认）：通过 `SessionManager.continueRecent(cwd)` 恢复当前目录最近一次持久化会话（JSONL 文件位于 `~/.pi/agent/sessions/<encoded-cwd>/`）。
  - `continueSession: false`：通过 `SessionManager.create(cwd)` 开启全新持久化会话。
- **`createContextSettings()`**：开启 `compaction: { enabled: true }`（长对话或工具输出接近上下文窗口上限时自动摘要压缩）与 `retry: { enabled: true, maxRetries: 2 }`。
- **`getContextSnapshot(session)` / `formatContextSnapshot(snapshot)`**：读取当前消息数、token 占用与会话文件路径，供 `/context` 命令与 Harness 采集使用。

---

## 2. 工具系统（`src/tools/`）

### 2.1 当前已注册工具（`src/tools/index.ts`）

`DEFAULT_TOOLS` 包含 Pi SDK 全部 **8 个内置工具** 与 **2 个自定义工具**：

| 工具名 | 来源 | 说明 |
|---|---|---|
| `read` | SDK 内置 | 读取文件内容（支持起始行与行数范围） |
| `write` | SDK 内置 | 创建新文件或覆盖写入文件 |
| `edit` | SDK 内置 | 按精确文本匹配对文件进行局部修改 |
| `ls` | SDK 内置 | 列出指定目录下的文件与子目录 |
| `find` | SDK 内置 | 按 glob 模式查找文件路径 |
| `grep` | SDK 内置 | 在文件内容中进行正则/文本搜索 |
| `bash` | SDK 内置 | 通过 Bash 执行命令行脚本 |
| `powershell` | SDK 内置 | 通过 PowerShell 执行命令行脚本 |
| `get_current_time` | [src/tools/get-current-time.ts](../src/tools/get-current-time.ts) | 按需查询精确到秒的本地时间、时区与 ISO 8601 时间戳 |
| `get_weather` | [src/tools/get-weather.ts](../src/tools/get-weather.ts) | 通过 Open-Meteo 查询指定城市（默认上海）的实时天气与未来 3 天预报 |

### 2.2 新增自定义工具的步骤

1. 在 `src/tools/` 下新建一个独立文件（例如 `src/tools/my-tool.ts`），使用 `defineTool(...)` 定义 `name`、`label`、`description`、`promptSnippet`、`parameters` 和 `execute()`。
2. 在 [src/tools/index.ts](../src/tools/index.ts) 中导入该工具，并加入 `CUSTOM_TOOLS` 数组。
3. `DEFAULT_TOOLS` 会通过 `...CUSTOM_TOOLS.map((tool) => tool.name)` 自动同步新增工具名称，无需手动维护两份清单。
