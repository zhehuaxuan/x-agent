/**
 * context/index.ts —— 上下文管理模块统一导出
 */

export {
  createContextResourceLoader,
  ensureProjectAgentContext,
  ensureProjectSkills,
  getLoadedSkills,
  getLocalDateString,
  type ContextResourceOptions,
} from "./loader.js";
export { getContextLogDir, getContextLogPath, default as persistContextExtension } from "./persist-context.js";
export {
  computeCompactionBudgets,
  createContextSettings,
  createSessionManager,
  formatContextSnapshot,
  formatContextUsage,
  getContextSnapshot,
  type ContextOptions,
  type ContextSnapshot,
} from "./session-manager.js";
export {
  DEFAULT_MAX_INLINE_TOOL_CHARS,
  offloadToolOutput,
  default as toolOffloadExtension,
  type OffloadOptions,
  type OffloadResult,
} from "./tool-offload.js";
export {
  checkContextHardLimit,
  createTurnCompactionExtension,
  DEFAULT_KEEP_RECENT_TURNS,
  estimateMessagesTokenCount,
  MIN_COMPACTABLE_TOKENS,
  MIN_REQUIRED_OUTPUT_ROOM,
  planTurnCompaction,
  type TurnCompactionPlan,
} from "./turn-compaction.js";
