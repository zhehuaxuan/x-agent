# Harness 扩展指南

`src/harness/` 为 `x-agent` 提供与交互式 CLI 解耦的程序化运行底座，用于构建自动化评测（Evals）、回归测试、批量任务执行与护栏（Guardrails）。

## 1. 核心契约（`src/harness/types.ts`）

- **`HarnessTask`**：描述单个待测任务
  - `id`：任务唯一标识
  - `input`：用户指令
  - `cwd` / `model` / `systemPrompt` / `tools`：可选的沙箱或权限覆盖项
  - `inMemory`：默认 `true`，确保每次运行不污染真实磁盘会话历史
  - `onText`：可选的流式输出回调
- **`ToolTrace`**：记录每次工具调用的 `toolName`、`args`、`isError` 与 `durationMs`
- **`HarnessResult`**：汇总任务执行结果，包含 `ok`、`output`、`toolTraces`、`durationMs`、`contextUsage` 与 `error`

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
1. 调用 `createChatAgent()` 创建默认纯内存会话；
2. 通过 `chat()` 的 `onToolStart` / `onToolEnd` 按调用顺序记录每一步 `ToolTrace`；
3. 在 `finally` 中保证调用 `session.dispose()` 释放资源。

## 3. 推荐扩展方向

基于当前底座，可以按需在 `src/harness/` 下继续新增：
- **`runner.ts`**：读取 JSON/YAML 测试集，支持并发控制、超时中断与多次采样（pass@k）。
- **`evaluator.ts`**：针对 `HarnessResult` 编写确定性断言（如校验是否调用了预期工具、输出格式、文件变更结果）或 LLM-as-a-Judge 评分。
- **`guardrails.ts`**：在执行前/执行后对危险工具参数（如 `write`、`bash`、`powershell`）做策略拦截。
- **`reporter.ts`**：输出每次回归测试的通过率、平均耗时、token 消耗与失败轨迹对比报告。
