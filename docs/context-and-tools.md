# 上下文与工具系统

## 1. 上下文管理（`src/harness/context/`）

上下文模块拆分为两个文件，由 `src/harness/context/index.ts` 统一导出：

### 1.1 资源与环境加载（`src/harness/context/loader.ts`）

- **`ensureProjectAgentContext(cwd)`**：启动时检查 `<cwd>/.pi/AGENTS.md` 是否存在；若不存在，则从 `src/resource/AGENTS.md` 复制默认模板（使用 `flag: "wx"` 避免并发覆盖，也不会覆盖用户已有的修改）。
- **`ensureProjectSkills(cwd)`**：启动时遍历 `src/resource/skills/` 下的预制技能目录（当前包含 `skill-creator/SKILL.md`），若 `<cwd>/.pi/skills/<name>` 不存在则自动复制过去；已存在则跳过。
- **`createContextResourceLoader({ cwd, agentDir, systemPrompt })`**：
  - 开启 `noExtensions: false`、`noSkills: false`、`noThemes: false`、`noContextFiles: false`；保持 `noPromptTemplates: true`。
  - **上下文文件发现**：默认扫描 `~/.pi/agent/`、`<cwd>` 及其上级目录中的 `AGENTS.md` / `CLAUDE.md`，并通过 `agentsFilesOverride` 将 `<cwd>/.pi/AGENTS.md` 合并进 `agentsFiles`。
  - **Skills 技能发现**：开启 `noSkills: false` 后，Pi SDK 会同时加载：
    1. 项目级目录：`<cwd>/.pi/skills/`（以及 `<cwd>/.agents/skills/`）
    2. 全局用户级目录：`~/.pi/agent/skills/` 以及跨 Agent 通用目录 `~/.agents/skills/`（如 `C:\Users\<用户名>\.agents\skills\`）
  - **内置扩展挂载**：通过 `extensionFactories` 加载 `src/extensions/` 下的内置插件：
    1. `persist-context`：将每次模型请求的完整 `payload` 非阻塞落盘到 `~/.pi/logs/context-<sessionId>.jsonl`。
    2. `tool-offload`：拦截超 `12,000` 字符的工具输出并落盘至 `<cwd>/.pi/offload/<sessionId>/`，上下文中保留头尾预览与分页读取提示。
    3. `turn-compaction`：按最近 N 轮完整对话切分压缩历史，内置无效压缩熔断（`MIN_COMPACTABLE_TOKENS`）与硬上限快速失败（`checkContextHardLimit`）。
  - **日期与缓存**：通过 `systemPromptOverride` 注入基础系统提示词，并附带 `getLocalDateString()` 生成的按天粒度日期（`当前日期：YYYY-MM-DD`）。同一天内前缀完全不变，从而保住推理服务端的 KV Cache 命中率。

### 1.2 Skills 查询与选中（`src/index.ts`）

- 启动时通过 `getLoadedSkills(session)` 读取并打印已加载的全部 Skills。
- 命令行提供 `/skills`（列出/关键词筛选）、`/skills select [编号或名称]`（选中并在后续对话自动拼接 `/skill:<name>` 展开技能正文）与 `/skills clear`（取消选中）。

### 1.3 会话持久化与压缩（`src/harness/context/session-manager.ts`）

- **`createSessionManager(cwd, options)`**：
  - `inMemory: true`：纯内存模式（`SessionManager.inMemory`），不落盘，适合测试或 Harness 隔离执行。
  - `continueSession: false`（默认）：每次启动按新的 `sessionId` 隔离创建持久化会话（`SessionManager.create(cwd)`，JSONL 文件位于 `~/.pi/agent/sessions/<encoded-cwd>/`）。
  - `continueSession: true`：通过 `SessionManager.continueRecent(cwd)` 恢复当前目录最近一次持久化会话。
- **`createContextSettings(model, compactionThreshold)`**：按 `compactionThreshold`（默认 `0.8`，即占用超过 80% 触发）计算 `reserveTokens`，开启 `compaction: { enabled: true }` 与 `retry: { enabled: true, maxRetries: 2 }`；配合 `turn-compaction` 扩展按 `keepRecentTurns`（默认 `2` 轮）保留最近完整对话。
- **`getContextSnapshot(session)` / `formatContextSnapshot(snapshot)`**：读取当前 `sessionId`、消息数、token 占用与历史会话文件路径，供 `/history` 命令与 Harness 采集使用。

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
