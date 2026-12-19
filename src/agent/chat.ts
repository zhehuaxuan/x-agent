/**
 * agent/chat.ts —— 单轮对话与流式/工具事件订阅
 */

import type { AgentSession } from "@earendil-works/pi-coding-agent";

/** 单步模型响应结束时的上下文与用量明细。 */
export interface StepUsageInfo {
  tokens: number;
  contextWindow: number;
  percent: number | null;
  input: number;
  cacheRead: number;
  output: number;
}

/** chat() 的事件回调集合，用于流式展示文本与工具执行状态。 */
export interface ChatCallbacks {
  /** 流式文本增量回调 */
  onText?: (delta: string) => void;
  /** 模型进入/结束思考阶段回调 */
  onThinking?: (phase: "start" | "end") => void;
  /** 模型思考过程流式增量回调 */
  onThinkingDelta?: (delta: string) => void;
  /** 工具开始执行时回调 */
  onToolStart?: (toolName: string, args: unknown) => void;
  /** 工具执行结束时回调 */
  onToolEnd?: (toolName: string, isError: boolean, durationMs?: number) => void;
  /** 每次发起模型请求前回调（含工具循环内的后续请求），用于刷新调用前上下文占用 */
  onBeforeModelCall?: () => void;
  /** 单步模型回复结束时回调（用于多轮工具交互中实时展示上下文占用） */
  onStepUsage?: (info: StepUsageInfo) => void;
  /** 上下文自动压缩开始/结束时回调 */
  onCompaction?: (
    phase: "start" | "end",
    info?: {
      aborted?: boolean;
      errorMessage?: string;
      tokensBefore?: number;
      estimatedTokensAfter?: number;
    },
  ) => void;
  /** 输出因达到 maxTokens 上限被截断时回调 */
  onTruncated?: () => void;
}

/**
 * 向会话发送一条用户消息，等这一轮跑完后返回完整回复文本。
 *
 * 参数：
 *   - session：createChatAgent() 创建的会话（多轮历史由它维护）
 *   - input：用户输入
 *   - callbacksOrOnText：可选。传入回调函数或 ChatCallbacks 对象，用于流式文本与工具执行展示
 */
export async function chat(
  session: AgentSession,
  input: string,
  callbacksOrOnText?: ((delta: string) => void) | ChatCallbacks,
): Promise<string> {
  const callbacks: ChatCallbacks =
    typeof callbacksOrOnText === "function" ? { onText: callbacksOrOnText } : (callbacksOrOnText ?? {});

  // SDK 请求失败时不会让 prompt() 抛错，而是写进 stopReason === "error" 的消息里；这里主动捕获。
  let failure: string | undefined;
  // 回答结束后的 threshold 压缩会被 turn-compaction 推迟到下一轮发请求前执行，这里静默忽略其起止事件。
  let inPostRun = false;

  const unsubscribe = session.subscribe((event) => {
    if (event.type === "agent_start") {
      inPostRun = false;
    } else if (event.type === "agent_end") {
      inPostRun = true;
    }

    if (event.type === "message_end" && event.message.role === "assistant") {
      if (event.message.stopReason === "error") {
        failure = event.message.errorMessage ?? "请求失败（模型返回错误）";
      } else if (event.message.stopReason === "aborted") {
        failure = "请求已中止";
      } else if (event.message.stopReason === "length") {
        const hasVisibleContent = event.message.content.some(
          (part) =>
            (part.type === "text" && part.text.trim() !== "") || part.type === "toolCall",
        );
        if (!hasVisibleContent) {
          failure = "输出达到上下文或 maxTokens 上限被截断，未能生成有效回复";
        } else {
          failure = undefined;
          callbacks.onTruncated?.();
        }
      } else {
        failure = undefined;
      }

      if (callbacks.onStepUsage && event.message.stopReason !== "error" && event.message.stopReason !== "aborted") {
        const usage = event.message.usage;
        const total =
          usage.totalTokens || usage.input + usage.cacheRead + usage.cacheWrite + usage.output;
        const contextWindow = session.model?.contextWindow ?? 0;
        if (total > 0 && contextWindow > 0) {
          callbacks.onStepUsage({
            tokens: total,
            contextWindow,
            percent: (total / contextWindow) * 100,
            input: usage.input,
            cacheRead: usage.cacheRead,
            output: usage.output,
          });
        }
      }
    }

    if (event.type === "message_update") {
      if (event.assistantMessageEvent.type === "thinking_start") {
        callbacks.onThinking?.("start");
      } else if (callbacks.onThinkingDelta && event.assistantMessageEvent.type === "thinking_delta") {
        callbacks.onThinkingDelta(event.assistantMessageEvent.delta);
      } else if (event.assistantMessageEvent.type === "thinking_end") {
        callbacks.onThinking?.("end");
      } else if (callbacks.onText && event.assistantMessageEvent.type === "text_delta") {
        callbacks.onText(event.assistantMessageEvent.delta);
      }
    }

    if (event.type === "turn_start") {
      callbacks.onBeforeModelCall?.();
    } else if (event.type === "tool_execution_start") {
      callbacks.onToolStart?.(event.toolName, event.args);
    } else if (event.type === "tool_execution_end") {
      callbacks.onToolEnd?.(event.toolName, event.isError, event.durationMs);
    } else if (event.type === "compaction_start") {
      if (event.reason === "threshold" && inPostRun) return;
      callbacks.onCompaction?.("start");
    } else if (event.type === "compaction_end") {
      if (event.reason === "threshold" && inPostRun && event.aborted) return;
      callbacks.onCompaction?.("end", {
        aborted: event.aborted,
        errorMessage: event.errorMessage,
        tokensBefore: event.result?.tokensBefore,
        estimatedTokensAfter: event.result?.estimatedTokensAfter,
      });
    }
  });

  try {
    await session.prompt(input);
    if (failure) throw new Error(failure);
    return session.getLastAssistantText() ?? "";
  } finally {
    unsubscribe();
  }
}
