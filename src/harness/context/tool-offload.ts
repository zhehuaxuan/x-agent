/**
 * extensions/tool-offload.ts —— 工具超长输出自动截断与落盘（Offload）扩展
 *
 * 监听 Pi SDK 的 `tool_result` 钩子：
 *   - 当单次工具返回的文本总长度超过阈值（默认 12,000 字符）时，将完整输出写入
 *     `<cwd>/.pi/offload/<sessionId>/` 下的临时文件；
 *   - 上下文中仅保留头尾预览与落盘路径，避免单次搜索或命令输出直接打穿上下文窗口。
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const DEFAULT_MAX_INLINE_TOOL_CHARS = 12_000;
const PREVIEW_HEAD_CHARS = 6_000;
const PREVIEW_TAIL_CHARS = 2_000;

export interface OffloadOptions {
  cwd: string;
  sessionId: string;
  toolName: string;
  callIndex: number;
  maxChars?: number;
}

export interface OffloadResult {
  offloaded: boolean;
  text: string;
  filePath?: string;
  originalChars: number;
}

/**
 * 若文本超过 `maxChars`，将其完整写入 `<cwd>/.pi/offload/<sessionId>/` 并返回头尾预览文本。
 */
export function offloadToolOutput(text: string, options: OffloadOptions): OffloadResult {
  const maxChars = options.maxChars ?? DEFAULT_MAX_INLINE_TOOL_CHARS;
  if (text.length <= maxChars) {
    return { offloaded: false, text, originalChars: text.length };
  }

  const safeTool = options.toolName.replace(/[^a-zA-Z0-9_-]/g, "_") || "tool";
  const relDir = join(".pi", "offload", options.sessionId);
  const absDir = join(options.cwd, relDir);
  const filename = `${safeTool}-${Date.now()}-${options.callIndex}.txt`;
  const relPath = join(relDir, filename).replace(/\\/g, "/");
  const absPath = join(absDir, filename);

  mkdirSync(absDir, { recursive: true });
  writeFileSync(absPath, text, "utf8");

  const head = text.slice(0, PREVIEW_HEAD_CHARS);
  const tail = text.slice(-PREVIEW_TAIL_CHARS);
  const omittedChars = text.length - PREVIEW_HEAD_CHARS - PREVIEW_TAIL_CHARS;
  const notice =
    `\n\n... [工具输出过长已自动截断并落盘：原始 ${text.length} 字符，省略中间 ${omittedChars} 字符。` +
    `完整内容已保存至 ${relPath} ，如需查看细节请分段读取该文件] ...\n\n`;

  return {
    offloaded: true,
    text: `${head}${notice}${tail}`,
    filePath: absPath,
    originalChars: text.length,
  };
}

export default function toolOffloadExtension(pi: ExtensionAPI) {
  let callIndex = 0;

  pi.on("session_start", () => {
    callIndex = 0;
  });

  pi.on("tool_result", (event, ctx) => {
    const textParts = event.content.filter((part) => part.type === "text");
    if (textParts.length === 0) return undefined;

    const combinedText = textParts.map((part) => part.text).join("\n");
    if (combinedText.length <= DEFAULT_MAX_INLINE_TOOL_CHARS) return undefined;

    callIndex += 1;
    try {
      const result = offloadToolOutput(combinedText, {
        cwd: ctx.cwd,
        sessionId: ctx.sessionManager.getSessionId(),
        toolName: event.toolName,
        callIndex,
      });
      if (!result.offloaded) return undefined;

      const nonTextParts = event.content.filter((part) => part.type !== "text");
      return {
        content: [{ type: "text", text: result.text }, ...nonTextParts],
      };
    } catch {
      // 落盘失败时不阻塞正常工具返回。
      return undefined;
    }
  });
}
