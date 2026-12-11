/**
 * security/index.ts —— 安全沙箱与拦截模块统一导出
 */

export {
  DEFAULT_SECURITY_POLICY,
  evaluateToolSecurity,
  isPathWithinWorkspace,
  isSensitivePath,
} from "./policy.js";
export type { SecurityAction, SecurityDecision, SecurityPolicy, ToolSecurityContext } from "./types.js";
