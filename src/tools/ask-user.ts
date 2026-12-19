/**
 * ask-user.ts —— 交互式向用户提问工具（ask_user）
 *
 * 当需求存在歧义、需要用户在多个方案间做决策，或在关键操作前需要人工澄清时，
 * 模型可调用此工具向用户发起提问（支持可选选项列表与自由文本输入）。
 * 在无交互通道（如自动化评测 Harness）下会安全返回提示，不会阻塞或崩溃。
 */

import { defineTool, type ToolDefinition } from "@earendil-works/pi-coding-agent";
import type { UserInteractionHandler } from "../harness/security/index.js";

export const ASK_USER_TOOL_NAME = "ask_user";

export function createAskUserTool(
  onAskUser?: UserInteractionHandler["askUser"],
): ToolDefinition {
  return defineTool({
    name: ASK_USER_TOOL_NAME,
    label: "向用户提问",
    description:
      "当需求不明确、存在多个合理方案需要用户拍板、或缺少必要上下文信息时，向用户发起提问并等待回答。",
    promptSnippet: "ask_user: 遇到歧义或需要用户决策时向用户提问（可选提供选项列表）",
    parameters: {
      type: "object",
      properties: {
        question: {
          type: "string",
          description: "要向用户提出的清晰、具体的问题。",
        },
        options: {
          type: "array",
          items: { type: "string" },
          description: "可选：提供给用户选择的候选答案列表。",
        },
      },
      required: ["question"],
      additionalProperties: false,
    } as unknown as ToolDefinition["parameters"],
    async execute(_toolCallId, params) {
      const { question, options } = params as { question: string; options?: string[] };
      if (!onAskUser) {
        return {
          content: [
            {
              type: "text",
              text: "当前运行环境无交互式用户通道（非交互模式），请基于现有信息做出合理假设继续处理，或在最终回复中向用户说明待确认事项。",
            },
          ],
          details: undefined,
        };
      }

      const answer = await onAskUser(question, options);
      return {
        content: [
          {
            type: "text",
            text: answer.trim() ? `用户回答：${answer.trim()}` : "用户未输入回答（已跳过）。",
          },
        ],
        details: undefined,
      };
    },
  });
}
