/**
 * security/policy.ts —— 默认安全策略与基础校验函数
 *
 * 后续可在此扩展工作区沙箱路径校验、命令白名单/黑名单以及人工审批接入。
 */

import { existsSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, normalize, relative, resolve } from "node:path";
import type { SecurityDecision, SecurityPolicy, ToolSecurityContext } from "./types.js";

/** 默认安全策略配置。 */
export const DEFAULT_SECURITY_POLICY: SecurityPolicy = {
  restrictToWorkspace: true,
  blockedPathPatterns: [".env", "config.yaml", "auth.json", "id_rsa", "id_ed25519"],
  dangerousCommandPatterns: ["rm -rf", "Remove-Item -Recurse -Force", "Format-Volume"],
};

const SENSITIVE_SUFFIXES = [".pem", ".key", ".p12", ".pfx"];

const DANGEROUS_COMMAND_RULES: Array<{ label: string; regex: RegExp }> = [
  { label: "递归强制删除 (rm -rf)", regex: /\brm\s+(?:-[a-z]*r[a-z]*f|-[a-z]*f[a-z]*r)\b/i },
  {
    label: "PowerShell 递归强制删除 (Remove-Item)",
    regex: /\bremove-item\b(?=.*-recurse)(?=.*-force)/i,
  },
  { label: "Windows 递归删除 (del/rmdir /s)", regex: /\b(?:del|rmdir|rd)\b[^\n]*\s\/s\b/i },
  { label: "磁盘格式化或底层写入", regex: /\b(?:format-volume|mkfs(?:\.[a-z0-9]+)?|dd\s+if=)\b/i },
  {
    label: "Git 破坏性操作 (force push / reset --hard / clean -fd)",
    regex: /\bgit\s+(?:push\s+(?:--force|-f)\b|reset\s+--hard\b|clean\s+-[a-z]*f[a-z]*d\b)/i,
  },
  {
    label: "远端脚本直接执行 (curl/wget | sh 或 iex)",
    regex: /(?:\b(?:curl|wget)\b[^\n|]*\|\s*(?:sh|bash|zsh)\b|\b(?:iex|invoke-expression)\b)/i,
  },
];

/** 沿父目录向上解析真实路径（防范符号链接穿透逃逸，且兼容尚未创建的新文件）。 */
function resolveRealPath(inputPath: string): string {
  const abs = normalize(inputPath);
  if (existsSync(abs)) {
    return realpathSync(abs);
  }
  const missingSegments: string[] = [];
  let current = abs;
  while (!existsSync(current)) {
    const parent = dirname(current);
    if (parent === current) return abs;
    missingSegments.unshift(relative(parent, current));
    current = parent;
  }
  return join(realpathSync(current), ...missingSegments);
}

/** 判断目标路径是否落在工作目录 `cwd` 之内（防止路径穿越与符号链接逃逸）。 */
export function isPathWithinWorkspace(targetPath: string, cwd: string): boolean {
  const resolvedTarget = isAbsolute(targetPath) ? normalize(targetPath) : resolve(cwd, targetPath);
  const realTarget = resolveRealPath(resolvedTarget);
  const realCwd = resolveRealPath(resolve(cwd));
  const rel = relative(realCwd, realTarget);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

/** 判断路径是否命中敏感文件规则（含 `.env.*` 与私钥后缀）。 */
export function isSensitivePath(targetPath: string, policy: SecurityPolicy = DEFAULT_SECURITY_POLICY): boolean {
  const normalized = targetPath.replace(/\\/g, "/").toLowerCase();
  const baseName = normalized.split("/").pop() ?? normalized;

  if (baseName.startsWith(".env.")) return true;
  if (SENSITIVE_SUFFIXES.some((suffix) => baseName.endsWith(suffix))) return true;

  return policy.blockedPathPatterns.some((pattern) => {
    const p = pattern.toLowerCase();
    return normalized === p || normalized.endsWith(`/${p}`);
  });
}

/** 检查 Shell / PowerShell 命令是否命中高危规则；命中返回规则说明，否则返回 undefined。 */
export function matchDangerousCommand(
  command: string,
  policy: SecurityPolicy = DEFAULT_SECURITY_POLICY,
): string | undefined {
  for (const rule of DANGEROUS_COMMAND_RULES) {
    if (rule.regex.test(command)) {
      return rule.label;
    }
  }
  const lower = command.toLowerCase();
  for (const pattern of policy.dangerousCommandPatterns) {
    if (pattern && lower.includes(pattern.toLowerCase())) {
      return `命中高危关键词 (${pattern})`;
    }
  }
  return undefined;
}

/**
 * 评估单次工具调用的安全性：
 *   - 文件类工具：校验敏感路径与工作区越界（直接 block）
 *   - 命令类工具：校验高危命令模式（返回 confirm 交由人工审批）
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

  if (ctx.toolName === "bash" || ctx.toolName === "powershell") {
    const commandArg = typeof inputObj.command === "string" ? inputObj.command : undefined;
    if (commandArg) {
      const matched = matchDangerousCommand(commandArg, policy);
      if (matched) {
        return { action: "confirm", reason: `高危命令需要人工确认：${matched}` };
      }
    }
  }

  return { action: "allow" };
}
