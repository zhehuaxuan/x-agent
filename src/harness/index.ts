/**
 * harness/index.ts —— Agent Harness 入口
 *
 * 在独立、可复现的会话中运行 Agent 任务，收集完整工具轨迹、耗时与上下文占用，
 * 并内置行业标准的 4 项熔断保护（连续失败、重复死循环、最大总步数、超时中止）。
 */

import { chat, createChatAgent } from "../agent/index.js";
import { loadConfig } from "../config/index.js";
import { getContextSnapshot } from "../context/index.js";
import type { HarnessAbortReason, HarnessResult, HarnessTask, ToolTrace } from "./types.js";

export type { HarnessAbortReason, HarnessResult, HarnessTask, ToolTrace } from "./types.js";

/** 默认连续工具失败熔断阈值。 */
export const DEFAULT_MAX_CONSECUTIVE_TOOL_ERRORS = 3;
/** 默认连续相同工具与参数重复调用熔断阈值。 */
export const DEFAULT_MAX_REPEATED_TOOL_CALLS = 3;
/** 默认单次任务最大工具调用总步数（设置较大上限以兼容长程复杂任务）。 */
export const DEFAULT_MAX_TOOL_CALLS = 100;
/** 默认单次任务超时时间（5 分钟）。 */
export const DEFAULT_TIMEOUT_MS = 300_000;

function makeCallSignature(toolName: string, args: unknown): string {
  try {
    return `${toolName}:${JSON.stringify(args ?? null)}`;
  } catch {
    return `${toolName}:${String(args)}`;
  }
}

function formatAbortMessage(
  reason: HarnessAbortReason,
  limits: { maxErrors: number; maxRepeated: number; maxCalls: number; timeoutMs: number },
): string {
  switch (reason) {
    case "consecutive_tool_errors":
      return `触发连续工具错误熔断（连续失败 ${limits.maxErrors} 次）`;
    case "repeated_tool_call":
      return `触发重复调用死循环熔断（相同调用连续 ${limits.maxRepeated} 次）`;
    case "max_tool_calls":
      return `触发最大步数熔断（工具调用超过 ${limits.maxCalls} 步）`;
    case "timeout":
      return `任务执行超时（>${limits.timeoutMs}ms）`;
  }
}

/** 以隔离会话运行单个 Harness 任务，采集执行轨迹并执行默认熔断保护。 */
export async function runHarnessTask(task: HarnessTask): Promise<HarnessResult> {
  const startedAt = Date.now();
  const toolTraces: ToolTrace[] = [];
  const pendingArgs = new Map<string, unknown[]>();

  const cwd = task.cwd ?? process.cwd();
  const harnessCfg = loadConfig(cwd).harness;

  // 优先级：显式传入 HarnessTask > config.yaml 的 harness 配置 > 代码默认值。
  const maxErrors =
    task.maxConsecutiveToolErrors ?? harnessCfg?.maxConsecutiveToolErrors ?? DEFAULT_MAX_CONSECUTIVE_TOOL_ERRORS;
  const maxRepeated =
    task.maxRepeatedToolCalls ?? harnessCfg?.maxRepeatedToolCalls ?? DEFAULT_MAX_REPEATED_TOOL_CALLS;
  const maxCalls = task.maxToolCalls ?? harnessCfg?.maxToolCalls ?? DEFAULT_MAX_TOOL_CALLS;
  const timeoutMs = task.timeoutMs ?? harnessCfg?.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  let consecutiveErrors = 0;
  let totalToolCalls = 0;
  let lastSignature: string | undefined;
  let repeatedCalls = 0;
  let abortedReason: HarnessAbortReason | undefined;

  const triggerAbort = (reason: HarnessAbortReason, sessionAbort: () => Promise<void>) => {
    if (abortedReason) return;
    abortedReason = reason;
    void sessionAbort();
  };

  const session = await createChatAgent({
    cwd: task.cwd,
    model: task.model,
    systemPrompt: task.systemPrompt,
    tools: task.tools,
    inMemory: task.inMemory ?? true,
  });

  const timeoutHandle =
    timeoutMs > 0
      ? setTimeout(() => {
          triggerAbort("timeout", () => session.abort());
        }, timeoutMs)
      : undefined;

  try {
    const output = await chat(session, task.input, {
      onText: task.onText,
      onToolStart: (toolName, args) => {
        const queue = pendingArgs.get(toolName) ?? [];
        queue.push(args);
        pendingArgs.set(toolName, queue);

        totalToolCalls += 1;
        if (maxCalls > 0 && totalToolCalls > maxCalls) {
          triggerAbort("max_tool_calls", () => session.abort());
          return;
        }

        const signature = makeCallSignature(toolName, args);
        if (signature === lastSignature) {
          repeatedCalls += 1;
        } else {
          lastSignature = signature;
          repeatedCalls = 1;
        }
        if (maxRepeated > 0 && repeatedCalls >= maxRepeated) {
          triggerAbort("repeated_tool_call", () => session.abort());
        }
      },
      onToolEnd: (toolName, isError, durationMs) => {
        const queue = pendingArgs.get(toolName);
        const args = queue?.shift();
        toolTraces.push({ toolName, args, isError, durationMs });

        if (isError) {
          consecutiveErrors += 1;
          if (maxErrors > 0 && consecutiveErrors >= maxErrors) {
            triggerAbort("consecutive_tool_errors", () => session.abort());
          }
        } else {
          consecutiveErrors = 0;
        }
      },
    });

    const snapshot = getContextSnapshot(session);
    return {
      taskId: task.id,
      ok: true,
      output,
      toolTraces,
      durationMs: Date.now() - startedAt,
      contextUsage: snapshot.usage,
    };
  } catch (error) {
    const snapshot = getContextSnapshot(session);
    const baseMessage = error instanceof Error ? error.message : String(error);
    const errorMessage = abortedReason
      ? formatAbortMessage(abortedReason, { maxErrors, maxRepeated, maxCalls, timeoutMs })
      : baseMessage;

    return {
      taskId: task.id,
      ok: false,
      output: "",
      toolTraces,
      durationMs: Date.now() - startedAt,
      contextUsage: snapshot.usage,
      ...(abortedReason ? { abortedReason } : {}),
      error: errorMessage,
    };
  } finally {
    if (timeoutHandle !== undefined) {
      clearTimeout(timeoutHandle);
    }
    session.dispose();
  }
}
