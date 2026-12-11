/**
 * get-current-time.ts —— 自定义时间查询工具
 *
 * 按需查询精确到秒的本地时间、时区与 ISO 8601 时间戳，
 * 避免将动态时间戳写入 System Prompt 破坏 KV Cache。
 */

import { defineTool, type ToolDefinition } from "@earendil-works/pi-coding-agent";

export const currentTimeTool: ToolDefinition = defineTool({
  name: "get_current_time",
  label: "获取当前时间",
  description: "获取本机当前的精确日期、时间（含时分秒）与时区信息。仅在需要精确时间或时间戳时调用。",
  promptSnippet: "get_current_time: 获取精确的当前时间（含时分秒与时区）",
  parameters: {
    type: "object",
    properties: {},
    additionalProperties: false,
  } as unknown as ToolDefinition["parameters"],
  async execute() {
    const now = new Date();
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const local = now.toLocaleString("zh-CN", { hour12: false, timeZone: tz });
    return {
      content: [
        {
          type: "text",
          text: `本地时间: ${local} (${tz})\nISO 8601: ${now.toISOString()}`,
        },
      ],
      details: undefined,
    };
  },
});
