/**
 * security/guard.ts —— 工具调用前安全护栏扩展（tool_call 钩子）
 *
 * 在每次工具真正执行前调用 `evaluateToolSecurity()`：
 *   - "allow"：直接放行
 *   - "block"：硬拦截敏感路径与工作区越界访问
 *   - "confirm"：对高危命令发起人工二次确认；无交互通道时默认安全拦截
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { DEFAULT_SECURITY_POLICY, evaluateToolSecurity } from "./policy.js";
import type { SecurityPolicy, UserInteractionHandler } from "./types.js";

export interface SecurityGuardOptions {
  policy?: SecurityPolicy;
  onConfirm?: UserInteractionHandler["confirm"];
}

/** 创建接入 Pi SDK `tool_call` 钩子的内置安全护栏扩展。 */
export function createSecurityGuardExtension(options: SecurityGuardOptions = {}) {
  const policy = options.policy ?? DEFAULT_SECURITY_POLICY;

  return function securityGuardExtension(pi: ExtensionAPI) {
    pi.on("tool_call", async (event, ctx) => {
      const toolCtx = {
        toolName: event.toolName,
        input: event.input,
        cwd: ctx.cwd,
      };
      const decision = evaluateToolSecurity(toolCtx, policy);

      if (decision.action === "allow") {
        return undefined;
      }

      const reason = decision.reason ?? `安全策略拦截了工具 ${event.toolName}`;
      if (decision.action === "block") {
        return { block: true, reason };
      }

      // action === "confirm"：无交互通道时默认拦截（fail-closed）
      if (!options.onConfirm) {
        return {
          block: true,
          reason: `${reason}（当前无交互审批通道，已默认拦截）`,
        };
      }

      const approved = await options.onConfirm(reason, toolCtx);
      if (!approved) {
        return { block: true, reason: `用户已拒绝执行：${reason}` };
      }
      return undefined;
    });
  };
}
