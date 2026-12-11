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
  /** 可选：流式文本回调 */
  onText?: (delta: string) => void;
}

/** Harness 单次任务执行结果与可观测指标。 */
export interface HarnessResult {
  taskId: string;
  ok: boolean;
  output: string;
  toolTraces: ToolTrace[];
  durationMs: number;
  contextUsage?: ContextUsage;
  error?: string;
}
