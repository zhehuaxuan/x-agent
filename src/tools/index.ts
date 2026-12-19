/**
 * tools/index.ts —— 工具注册统一入口
 *
 * 集中汇总：
 *   1. CUSTOM_TOOLS：所有自定义工具实例（每个工具独立文件维护）
 *   2. DEFAULT_TOOLS：默认启用的工具白名单（SDK 全部内置工具 + 自定义工具）
 */

import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import { ASK_USER_TOOL_NAME, createAskUserTool } from "./ask-user.js";
import { currentTimeTool } from "./get-current-time.js";
import { weatherTool } from "./get-weather.js";

/** 所有自定义工具集合，传给 createAgentSession({ customTools })。 */
export const CUSTOM_TOOLS: ToolDefinition[] = [currentTimeTool, weatherTool];

/**
 * 默认启用的全部工具：包含 @earendil-works/pi-coding-agent SDK 的全部 8 个内置工具 + 自定义工具。
 *
 * SDK 内置工具清单：
 *   - read:       读取文件内容（支持指定起始行与行数范围）
 *   - write:      创建新文件或覆盖写入文件
 *   - edit:       按精确文本匹配对文件进行局部修改
 *   - ls:         列出指定目录下的文件与子目录
 *   - find:       按 glob 模式查找文件路径
 *   - grep:       在文件内容中进行正则/文本搜索
 *   - bash:       通过 Bash 执行命令行脚本（POSIX / Git Bash）
 *   - powershell: 通过 PowerShell 执行命令行脚本（Windows 原生）
 *
 * 自定义工具（详见同目录各独立文件）：
 *   - get_current_time: 按需查询精确到秒的本地时间、时区与 ISO 时间戳
 *   - get_weather:      查询指定城市（默认上海）的实时天气与未来 3 天预报
 */
export const DEFAULT_TOOLS: string[] = [
  "read",
  "write",
  "edit",
  "ls",
  "find",
  "grep",
  "bash",
  "powershell",
  ...CUSTOM_TOOLS.map((tool) => tool.name),
  ASK_USER_TOOL_NAME,
];

export { ASK_USER_TOOL_NAME, createAskUserTool, currentTimeTool, weatherTool };
