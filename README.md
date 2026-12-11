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
│  ├─ config.ts   # 读取 config.yaml（项目级配置）
│  └─ index.ts    # 入口：交互式 REPL
├─ config.example.yaml  # 配置模板（提交到仓库）
├─ config.yaml          # 本地实际配置（含密钥，已被 .gitignore 忽略）
├─ run.ps1        # 注入 OpenCode 凭证后启动
├─ package.json
└─ tsconfig.json
```

## 启动与关闭

### 依赖

Node.js >= 22.19（当前机器 v24）。

### 启动

方式一（推荐）：从 OpenCode 凭证文件自动读取 key 后启动。

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\run.ps1
```

> `run.ps1` 会从 `%USERPROFILE%\.local\share\opencode\auth.json` 读取 `opencode-go.key`，仅注入当前进程的 `OPENCODE_API_KEY`，不打印、不落盘。

方式二：已经配置好 `config.yaml` 的 `apiKey`，或自己设置了环境变量时：

```powershell
npm run dev
# 或者
$env:OPENCODE_API_KEY = "<你的 key>"
npm run dev
```

启动成功后会看到横幅和当前模型：

```text
x-agent · 最小对话 Agent（/exit 退出）
model: opencode-go/deepseek-v4.1-flash

你 >
```

### 关闭

- 在 `你 >` 提示符后输入 `/exit` 或 `/quit` 并回车；
- 或直接按 `Ctrl+C`；
- 关闭终端窗口也会结束进程。

正常退出时会调用 `session.dispose()`，中止请求并释放资源。会话只存在内存里，关闭后历史即清空。

### 常见问题

- `[请求失败] 401 ... api_key_expired`：API key 已过期。到 https://opencode.ai/console/account#api-keys 新建 key，替换 `config.yaml` 的 `apiKey`（或 `auth.json` 的 `opencode-go.key`）。重新登录不会续期旧 key。
- `找不到模型 "provider/id"`：`config.yaml` 里的 `provider` / `id` 不在 Pi 内置模型目录中。
- `config.yaml ...` 启动报错：配置格式问题（缺 `provider`/`id`、字段类型不对），按提示修正即可。

## 模型配置

默认模型：`opencode-go/deepseek-v4.1-flash`（`src/agent.ts` 中的 `DEFAULT_MODEL`）。

模型选择按以下优先级解析：

```
createChatAgent({ model })  >  PI_MODEL 环境变量  >  config.yaml  >  DEFAULT_MODEL
```

仓库只提交模板 `config.example.yaml`，实际使用的 `config.yaml` 已被 `.gitignore` 忽略。首次使用先复制：

```powershell
Copy-Item config.example.yaml config.yaml
```

然后在 `config.yaml` 中填写，可同时指定连接信息和凭证：

```yaml
model:
  provider: opencode-go
  id: deepseek-v4.1-flash
  apiKey: ""        # 留空则回退到 OPENCODE_API_KEY / ~/.pi/agent/auth.json
  baseUrl: ""       # 留空则使用内置模型的接口地址

# 是否流式输出：true 逐字打印，false 等完整回复后一次性打印
stream: true
```

字段说明：

| 字段 | 必填 | 说明 |
|---|---|---|
| `provider` | 是 | 模型提供方，如 `opencode-go` |
| `id` | 是 | 模型 id，如 `deepseek-v4.1-flash` |
| `apiKey` | 否 | 明文密钥；配置后通过 `ModelRuntime.setRuntimeApiKey()` 注入，不写盘 |
| `baseUrl` | 否 | 覆盖模型接口地址 |
| `stream` | 否 | 是否流式输出，默认 `true`（逐字打印）；`false` 为等完整回复后一次性打印 |

用法要点：

- `stream` 只影响终端展示方式；不配置时默认流式输出。
- `config.yaml` 不存在时行为与之前完全一致，自动回退到环境变量 / 默认值。
- 文件存在但格式非法（顶层非对象、`provider`/`id` 缺失、字段类型错误）会在启动时直接报错，避免配置静默失效。
- 也兼容旧写法 `model: opencode-go/deepseek-v4.1-flash`（此时无法携带 `apiKey`/`baseUrl`）。
- 临时切换模型无需改文件，设置环境变量即可覆盖：

```powershell
$env:PI_MODEL = "anthropic/claude-sonnet-4-6"
```

> 注意：`PI_MODEL` / `createChatAgent({ model })` 只覆盖 provider/id，不会继承 `config.yaml` 里的 `apiKey` 和 `baseUrl`。

模型必须存在于 Pi 的内置模型目录中；凭证优先取 `config.yaml` 的 `apiKey`，否则由对应 provider 的环境变量提供（opencode-go 为 `OPENCODE_API_KEY`）。明文 `apiKey` 请勿提交到公开仓库。

## 核心实现

`createChatAgent()` 做了三件事：

1. **限定资源**：`DefaultResourceLoader` 关闭扩展 / 技能 / 提示词模板 / 主题 / 上下文文件，并替换系统提示词。
2. **限定工具**：`noTools: "all"`，模型不会看到任何工具定义，也不可能发起工具调用。
3. **限定状态**：`SessionManager.inMemory()` + `SettingsManager.inMemory()`，对话不落盘、不自动压缩。

`chat(session, input, onText?)` 订阅 `message_update` 事件打印流式增量，`prompt()` 完成后用 `getLastAssistantText()` 取完整回复。

## 接入外部网关（如集中式 LiteLLM）

如果上游统一由集中部署的 LiteLLM 等网关代理，只需在 `config.yaml` 中填入网关的 `baseUrl` 和 `apiKey`：

```yaml
model:
  provider: opencode-go
  id: deepseek-v4.1-flash
  apiKey: "sk-..."
  baseUrl: "http://127.0.0.1:4000/v1"
```

## 类型检查

```powershell
npm run typecheck
```

## 下一步可以往上加什么

- **工具**：把 `noTools` 去掉，或传 `tools: ["read", "bash"]`，再在 `src/agent.ts` 里注册自定义工具
- **持久化**：把 `SessionManager.inMemory()` 换成 `SessionManager.create(cwd)`，支持会话恢复
- **长对话**：打开 `settings.compaction`，或自己实现摘要记忆
- **多角色/人格**：修改 `DEFAULT_SYSTEM_PROMPT` 或通过 `createChatAgent({ systemPrompt })` 传入
