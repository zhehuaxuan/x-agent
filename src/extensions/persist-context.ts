/**
 * extensions/persist-context.ts —— 请求上下文持久化插件
 *
 * 监听 Pi SDK 的 `before_provider_request` 钩子，在每次向模型发送 HTTP 请求前，
 * 将完整的请求上下文（model、messages、tools 等 payload）追加写入本地 JSONL 日志：
 *   `<cwd>/.pi/logs/context-<sessionId>.jsonl`
 *
 * 便于排查上下文组装、验证 KV Cache 前缀稳定性及后续 Harness 离线回放。
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

export default function persistContextExtension(pi: ExtensionAPI) {
  let turnIndex = 0;

  pi.on("session_start", () => {
    turnIndex = 0;
  });

  pi.on("before_provider_request", (event, ctx) => {
    turnIndex += 1;
    const sessionId = ctx.sessionManager.getSessionId();
    const logDir = join(ctx.cwd, ".pi", "logs");
    const logFile = join(logDir, `context-${sessionId}.jsonl`);

    const record = {
      timestamp: new Date().toISOString(),
      sessionId,
      requestIndex: turnIndex,
      payload: event.payload,
    };

    try {
      mkdirSync(logDir, { recursive: true });
      appendFileSync(logFile, `${JSON.stringify(record)}\n`, "utf8");
    } catch (error) {
      // 日志落盘失败不应阻塞正常的模型请求。
      console.warn(
        `[persist-context] 写入请求上下文日志失败: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  });
}
