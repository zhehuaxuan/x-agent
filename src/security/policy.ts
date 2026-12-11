/**
 * security/policy.ts —— 默认安全策略与基础校验函数
 *
 * 后续可在此扩展工作区沙箱路径校验、命令白名单/黑名单以及人工审批接入。
 */

import { isAbsolute, normalize, relative, resolve } from "node:path";
import type { SecurityDecision, SecurityPolicy, ToolSecurityContext } from "./types.js";

/** 默认安全策略配置（供后续沙箱与拦截器引用）。 */
export const DEFAULT_SECURITY_POLICY: SecurityPolicy = {
  restrictToWorkspace: true,
  blockedPathPatterns: [".env", "config.yaml", "auth.json"],
  dangerousCommandPatterns: ["rm -rf", "Remove-Item -Recurse -Force", "Format-Volume"],
};

/** 判断目标路径是否落在工作目录 `cwd` 之内（防止路径穿越逃逸）。 */
export function isPathWithinWorkspace(targetPath: string, cwd: string): boolean {
  const resolvedTarget = isAbsolute(targetPath) ? normalize(targetPath) : resolve(cwd, targetPath);
  const resolvedCwd = resolve(cwd);
  const rel = relative(resolvedCwd, resolvedTarget);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

/** 判断路径是否命中敏感文件规则。 */
export function isSensitivePath(targetPath: string, policy: SecurityPolicy = DEFAULT_SECURITY_POLICY): boolean {
  const normalized = targetPath.replace(/\\/g, "/").toLowerCase();
  return policy.blockedPathPatterns.some((pattern) => {
    const p = pattern.toLowerCase();
    return normalized === p || normalized.endsWith(`/${p}`);
  });
}

/**
 * 评估单次工具调用的安全性（基础实现，后续可按工具类型持续扩充规则）。
 */
export function evaluateToolSecurity(
  ctx: ToolSecurityContext,
  policy: SecurityPolicy = DEFAULT_SECURITY_POLICY,
): SecurityDecision {
  const inputObj = (ctx.input && typeof ctx.input === "object" ? ctx.input : {}) as Record<string, unknown>;
  const pathArg = typeof inputObj.path === "string" ? inputObj.path : undefined;

  if (pathArg) {
    if (isSensitivePath(pathArg, policy)) {
      return { action: "block", reason: `安全策略拦截：禁止访问敏感路径 (${pathArg})` };
    }
    if (policy.restrictToWorkspace && !isPathWithinWorkspace(pathArg, ctx.cwd)) {
      return { action: "block", reason: `沙箱拦截：路径超出工作目录范围 (${pathArg})` };
    }
  }

  return { action: "allow" };
}
