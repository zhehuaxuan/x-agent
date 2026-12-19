/**
 * security/types.ts —— 安全沙箱与拦截策略类型定义
 *
 * 为后续接入路径沙箱校验、敏感文件保护、高危命令拦截与人工审批预留标准契约。
 */

/** 安全检查决策结果。 */
export type SecurityAction = "allow" | "block" | "confirm";

export interface SecurityDecision {
  action: SecurityAction;
  reason?: string;
}

/** 单次工具调用的安全检查上下文。 */
export interface ToolSecurityContext {
  toolName: string;
  input: unknown;
  cwd: string;
}

/** 安全沙箱与拦截策略配置。 */
export interface SecurityPolicy {
  /** 是否限制文件读写只能在 cwd 工作目录内 */
  restrictToWorkspace: boolean;
  /** 禁止读写/修改的敏感文件名或后缀模式 */
  blockedPathPatterns: string[];
  /** 需要拦截或二次确认的高危命令关键词 */
  dangerousCommandPatterns: string[];
}

/** 交互式人工确认与提问回调接口（由 TUI / Web 外壳实现并注入）。 */
export interface UserInteractionHandler {
  /** 高危操作人工审批：返回 true 允许执行，false 拦截。 */
  confirm(reason: string, ctx: ToolSecurityContext): Promise<boolean>;
  /** ask_user 工具向用户提问并返回回答文本。 */
  askUser(question: string, options?: string[]): Promise<string>;
}
