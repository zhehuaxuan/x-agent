# Harness 扩展指南

`src/harness/` 为 `x-agent` 提供与交互式 CLI 解耦的程序化运行底座，用于构建自动化评测（Evals）、回归测试、批量任务执行与护栏（Guardrails）。

## 1. 核心契约（`src/harness/types.ts`）

- **`HarnessTask`**：描述单个待测任务
  - `id`：任务唯一标识
  - `input`：用户指令
  - `cwd` / `model` / `systemPrompt` / `tools`：可选的沙箱或权限覆盖项
  - `inMemory`：默认 `true`，确保每次运行不污染真实磁盘会话历史
  - `maxConsecutiveToolErrors`：连续工具失败熔断阈值，默认 `3`（传 `0` 不限制）
  - `maxRepeatedToolCalls`：连续相同工具与参数重复调用熔断阈值，默认 `3`（传 `0` 不限制）
  - `maxToolCalls`：单次任务最大工具调用总步数，默认 `100`（传 `0` 不限制）
  - `timeoutMs`：单次任务超时时间，默认 `300000`（5 分钟，传 `0` 不限制）
  - 以上 4 项均可在 `config.yaml` 的 `harness:` 下配置默认值，优先级为：`HarnessTask 传参 > config.yaml > 代码默认值`。
  - `onText`：可选的流式输出回调
- **`ToolTrace`**：记录每次工具调用的 `toolName`、`args`、`isError` 与 `durationMs`
- **`HarnessResult`**：汇总任务执行结果，包含 `ok`、`output`、`toolTraces`、`durationMs`、`contextUsage`、`abortedReason` 与 `error`

## 2. 运行单个任务（`src/harness/index.ts`）

```ts
import { runHarnessTask } from "./src/harness/index.js";

const result = await runHarnessTask({
  id: "weather-shanghai",
  input: "帮我查一下上海今天的天气",
  tools: ["get_weather"],
});

console.log(result.ok, result.toolTraces, result.output);
```

`runHarnessTask()` 内部会自动：
1. 读取 `config.yaml` 中的 `harness` 配置并与任务入参合并，确定 4 项熔断阈值；
2. 调用 `createChatAgent()` 创建默认纯内存会话，并按 `timeoutMs` 启动超时定时器；
3. 通过 `chat()` 的 `onToolStart` / `onToolEnd` 按调用顺序记录每一步 `ToolTrace`，实时检测连续失败、重复死循环与最大步数，触发阈值或超时时调用 `session.abort()` 中止任务并记录 `abortedReason`；
4. 在 `finally` 中清理定时器并保证调用 `session.dispose()` 释放资源。

## 3. 安全沙箱与拦截护栏（`src/harness/security/`）

安全策略模块已正式接入 Pi SDK 的 `tool_call` 运行时拦截链路：

- **核心契约（`src/harness/security/types.ts`）**：定义 `SecurityAction`（`"allow" | "block" | "confirm"`）、`SecurityDecision`、`ToolSecurityContext`、`SecurityPolicy` 与 `UserInteractionHandler`（`confirm` + `askUser`，供 TUI / Web 外壳注入）。
- **策略引擎（`src/harness/security/policy.ts`）**：
  - `DEFAULT_SECURITY_POLICY`：默认开启 `restrictToWorkspace: true`，内置敏感路径规则（`.env`、`.env.*`、`config.yaml`、`auth.json`、`id_rsa`、`id_ed25519` 以及 `.pem`/`.key`/`.p12`/`.pfx`）。
  - `isPathWithinWorkspace(targetPath, cwd)`：沿父目录向上调用 `realpathSync()` 解析真实路径，防止路径穿越与符号链接穿透逃逸。
  - `matchDangerousCommand(command, policy)`：正则 + 关键词识别高危命令（`rm -rf`、PowerShell `Remove-Item -Recurse -Force`、`del/rmdir /s`、`Format-Volume`/`mkfs`/`dd`、Git `push --force`/`reset --hard`/`clean -fd`、`curl/wget | sh` / `iex`）。
  - `evaluateToolSecurity(ctx, policy)`：文件类工具越界或敏感路径直接 `block`，高危命令返回 `confirm`。
- **运行时护栏（`src/harness/security/guard.ts`）**：通过 `createSecurityGuardExtension()` 挂载至 `tool_call` 钩子；`block` 硬拦截，`confirm` 调用交互审批回调，无交互通道时默认 **fail-closed 拦截**。

## 4. 推荐扩展方向

基于当前底座，可以按需在 `src/harness/` 下继续新增：
- **`runner.ts`**：读取 JSON/YAML 测试集，支持并发控制、超时中断与多次采样（pass@k）。
- **`evaluator.ts`**：针对 `HarnessResult` 编写确定性断言（如校验是否调用了预期工具、输出格式、文件变更结果）或 LLM-as-a-Judge 评分。
- **`guardrails.ts`**：在执行前/执行后对危险工具参数（如 `write`、`bash`、`powershell`）做策略拦截。
- **`reporter.ts`**：输出每次回归测试的通过率、平均耗时、token 消耗与失败轨迹对比报告。
