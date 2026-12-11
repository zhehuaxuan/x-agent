/**
 * harness/types.ts —— Harness 扩展层核心类型契约
 *
 * 用于后续构建评测（Evals）、回归测试、批量任务调度、轨迹录制与护栏（Guardrails）。
 */

import type { ContextUsage } from "@earendil-works/pi-coding-agent";

/** 单个工具调用的执行轨迹记录。 */
export interface ToolTrace {
  toolName: string;
  args: unknown;
  isError: boolean;
  durationMs?: number;
}

/** 交给 Harness 执行的单个任务定义。 */
export interface HarnessTask {
  /** 任务唯一标识（如用例名 / benchmark case id） */
  id: string;
  /** 发给 Agent 的用户指令 */
  input: string;
  /** 可选：覆盖工作目录 */
  cwd?: string;
  /** 可选：覆盖模型（provider/modelId） */
  model?: string;
  /** 可选：覆盖系统提示词 */
  systemPrompt?: string;
  /** 可选：限定本次任务允许使用的工具列表 */
  tools?: string[];
  /** 是否使用纯内存会话隔离运行，默认 true（避免污染用户真实会话历史） */
  inMemory?: boolean;
  /** 连续工具执行失败达到该次数时触发熔断中止，默认 3（传 0 表示不限制） */
  maxConsecutiveToolErrors?: number;
  /** 连续调用完全相同工具与参数达到该次数时触发死循环熔断，默认 3（传 0 表示不限制） */
  maxRepeatedToolCalls?: number;
  /** 单次任务允许的最大工具调用总步数，默认 100（传 0 表示不限制） */
  maxToolCalls?: number;
  /** 单次任务最大执行超时（毫秒），默认 300000（5 分钟，传 0 表示不限制） */
  timeoutMs?: number;
  /** 可选：流式文本回调 */
  onText?: (delta: string) => void;
}

/** 触发 Harness 主动熔断的原因。 */
export type HarnessAbortReason =
  | "consecutive_tool_errors"
  | "repeated_tool_call"
  | "max_tool_calls"
  | "timeout";

/** Harness 单次任务执行结果与可观测指标。 */
export interface HarnessResult {
  taskId: string;
  ok: boolean;
  output: string;
  toolTraces: ToolTrace[];
  durationMs: number;
  contextUsage?: ContextUsage;
  abortedReason?: HarnessAbortReason;
  error?: string;
}
