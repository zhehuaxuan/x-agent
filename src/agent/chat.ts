/**
 * agent/chat.ts —— 单轮对话与流式/工具事件订阅
 */

import type { AgentSession } from "@earendil-works/pi-coding-agent";

/** chat() 的事件回调集合，用于流式展示文本与工具执行状态。 */
export interface ChatCallbacks {
  /** 流式文本增量回调 */
  onText?: (delta: string) => void;
  /** 工具开始执行时回调 */
  onToolStart?: (toolName: string, args: unknown) => void;
  /** 工具执行结束时回调 */
  onToolEnd?: (toolName: string, isError: boolean, durationMs?: number) => void;
  /** 上下文自动压缩开始/结束时回调 */
  onCompaction?: (phase: "start" | "end") => void;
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

  const unsubscribe = session.subscribe((event) => {
    if (event.type === "message_end" && event.message.role === "assistant") {
      if (event.message.stopReason === "error") {
        failure = event.message.errorMessage ?? "请求失败（模型返回错误）";
      } else if (event.message.stopReason === "aborted") {
        failure = "请求已中止";
      } else {
        failure = undefined;
      }
    }

    if (callbacks.onText && event.type === "message_update" && event.assistantMessageEvent.type === "text_delta") {
      callbacks.onText(event.assistantMessageEvent.delta);
    }

    if (event.type === "tool_execution_start") {
      callbacks.onToolStart?.(event.toolName, event.args);
    } else if (event.type === "tool_execution_end") {
      callbacks.onToolEnd?.(event.toolName, event.isError, event.durationMs);
    } else if (event.type === "compaction_start") {
      callbacks.onCompaction?.("start");
    } else if (event.type === "compaction_end") {
      callbacks.onCompaction?.("end");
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
