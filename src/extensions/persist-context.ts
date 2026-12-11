/**
 * extensions/persist-context.ts —— 请求上下文持久化插件
 *
 * 监听 Pi SDK 的 `before_provider_request` 钩子，在每次向模型发送 HTTP 请求前，
 * 将完整的请求上下文（model、messages、tools 等 payload）追加写入本地 JSONL 日志：
 *   `~/.pi/logs/context-<sessionId>.jsonl`（Windows 下为 `C:\Users\<用户名>\.pi\logs\...`）
 *
 * 便于排查上下文组装、验证 KV Cache 前缀稳定性及后续 Harness 离线回放。
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { appendFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** 获取请求上下文持久化日志目录（~/.pi/logs）。 */
export function getContextLogDir(): string {
  return join(homedir(), ".pi", "logs");
}

/** 根据 sessionId 计算对应的请求上下文持久化文件路径。 */
export function getContextLogPath(sessionId: string): string {
  return join(getContextLogDir(), `context-${sessionId}.jsonl`);
}

export default function persistContextExtension(pi: ExtensionAPI) {
  let turnIndex = 0;

  pi.on("session_start", () => {
    turnIndex = 0;
  });

  pi.on("before_provider_request", (event, ctx) => {
    turnIndex += 1;
    const sessionId = ctx.sessionManager.getSessionId();
    const logDir = getContextLogDir();
    const logFile = getContextLogPath(sessionId);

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
