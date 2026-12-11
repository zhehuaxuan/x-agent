/**
 * harness/index.ts —— Agent Harness 入口
 *
 * 在独立、可复现的会话中运行 Agent 任务，收集完整工具轨迹、耗时与上下文占用，
 * 为后续接入自动化评测（Evals）、断言校验、护栏与批量运行提供标准底座。
 */

import { chat, createChatAgent } from "../agent/index.js";
import { getContextSnapshot } from "../context/index.js";
import type { HarnessResult, HarnessTask, ToolTrace } from "./types.js";

export type { HarnessResult, HarnessTask, ToolTrace } from "./types.js";

/** 以隔离会话运行单个 Harness 任务并采集执行轨迹。 */
export async function runHarnessTask(task: HarnessTask): Promise<HarnessResult> {
  const startedAt = Date.now();
  const toolTraces: ToolTrace[] = [];
  const pendingArgs = new Map<string, unknown[]>();

  const session = await createChatAgent({
    cwd: task.cwd,
    model: task.model,
    systemPrompt: task.systemPrompt,
    tools: task.tools,
    inMemory: task.inMemory ?? true,
  });

  try {
    const output = await chat(session, task.input, {
      onText: task.onText,
      onToolStart: (toolName, args) => {
        const queue = pendingArgs.get(toolName) ?? [];
        queue.push(args);
        pendingArgs.set(toolName, queue);
      },
      onToolEnd: (toolName, isError, durationMs) => {
        const queue = pendingArgs.get(toolName);
        const args = queue?.shift();
        toolTraces.push({ toolName, args, isError, durationMs });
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
    return {
      taskId: task.id,
      ok: false,
      output: "",
      toolTraces,
      durationMs: Date.now() - startedAt,
      contextUsage: snapshot.usage,
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    session.dispose();
  }
}
