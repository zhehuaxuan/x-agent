/**
 * security/index.ts —— 安全沙箱与拦截模块统一导出
 */

export { createSecurityGuardExtension, type SecurityGuardOptions } from "./guard.js";
export {
  DEFAULT_SECURITY_POLICY,
  evaluateToolSecurity,
  isPathWithinWorkspace,
  isSensitivePath,
  matchDangerousCommand,
} from "./policy.js";
export type {
  SecurityAction,
  SecurityDecision,
  SecurityPolicy,
  ToolSecurityContext,
  UserInteractionHandler,
} from "./types.js";
