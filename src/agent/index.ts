/**
 * agent/index.ts —— Agent 内核统一导出
 */

export { chat, type ChatCallbacks } from "./chat.js";
export { createChatAgent, DEFAULT_SYSTEM_PROMPT, type ChatAgentOptions } from "./session.js";
export { DEFAULT_MODEL } from "../config/index.js";
export { DEFAULT_TOOLS } from "../tools/index.js";
