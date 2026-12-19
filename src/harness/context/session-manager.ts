/**
 * context/session-manager.ts —— 会话持久化、运行策略与状态快照
 *
 * 封装 Pi SDK 的 SessionManager、SettingsManager 与上下文状态读取。
 */

import {
  SessionManager,
  SettingsManager,
  type AgentSession,
  type ContextUsage,
} from "@earendil-works/pi-coding-agent";

/** 会话上下文模式配置。 */
export interface ContextOptions {
  /** 是否延续当前目录最近一次持久化会话，默认 false（每次启动按 sessionId 隔离新建会话） */
  continueSession?: boolean;
  /** 是否仅保存在内存中（不落盘），默认 false */
  inMemory?: boolean;
}

/** 当前会话的上下文状态快照。 */
export interface ContextSnapshot {
  /** 当前会话唯一 ID */
  sessionId: string;
  /** 当前会话中的消息条数（包含用户消息、助手回复、工具调用与工具结果） */
  messageCount: number;
  /** 持久化会话文件路径（JSONL 格式）；内存模式或尚未产生对话时为 undefined */
  sessionFile: string | undefined;
  /** 模型上下文窗口与 token 占用统计 */
  usage: ContextUsage | undefined;
}

/**
 * 根据上下文策略创建 SessionManager：
 *   - inMemory=true：纯内存模式，进程退出即清空（适合测试或 Harness 沙箱单次运行）
 *   - continueSession=false（默认）：每次启动按新的 sessionId 隔离新建持久化会话
 *   - continueSession=true：恢复当前目录最近一次持久化会话
 */
export function createSessionManager(cwd: string, options: ContextOptions = {}): SessionManager {
  if (options.inMemory) {
    return SessionManager.inMemory(cwd);
  }
  return options.continueSession
    ? SessionManager.continueRecent(cwd)
    : SessionManager.create(cwd);
}

const DEFAULT_RESERVE_TOKENS = 16_384;
const DEFAULT_COMPACTION_THRESHOLD = 0.8;

/**
 * 根据模型的 contextWindow 与触发阈值（默认 0.8 = 80%）计算 Pi SDK 所需的压缩参数：
 *   - reserveTokens = contextWindow - floor(contextWindow * threshold)，保证在占用超过 threshold 时精准触发压缩
 *   - keepRecentTokens 设为 1，让 SDK 始终进入 session_before_compact，由 turn-compaction 扩展按完整对话轮数切分
 */
export function computeCompactionBudgets(
  model?: { contextWindow: number },
  compactionThreshold = DEFAULT_COMPACTION_THRESHOLD,
): { reserveTokens: number; keepRecentTokens: number } {
  if (!model || !Number.isFinite(model.contextWindow) || model.contextWindow <= 0) {
    return {
      reserveTokens: DEFAULT_RESERVE_TOKENS,
      keepRecentTokens: 1,
    };
  }

  const threshold =
    Number.isFinite(compactionThreshold) && compactionThreshold > 0 && compactionThreshold < 1
      ? compactionThreshold
      : DEFAULT_COMPACTION_THRESHOLD;
  const triggerTokens = Math.floor(model.contextWindow * threshold);
  const reserveTokens = Math.max(1, model.contextWindow - triggerTokens);

  return { reserveTokens, keepRecentTokens: 1 };
}

/**
 * 创建上下文运行策略（SettingsManager）：
 *   - compaction.enabled=true：上下文占用超过阈值时自动摘要压缩
 *   - retry.enabled=true：网络抖动或限流时最多自动重试 2 次
 */
export function createContextSettings(
  model?: { contextWindow: number },
  compactionThreshold?: number,
): SettingsManager {
  const { reserveTokens, keepRecentTokens } = computeCompactionBudgets(model, compactionThreshold);
  return SettingsManager.inMemory({
    compaction: { enabled: true, reserveTokens, keepRecentTokens },
    retry: { enabled: true, maxRetries: 2 },
  });
}

/** 读取当前会话的上下文状态快照。 */
export function getContextSnapshot(session: AgentSession): ContextSnapshot {
  return {
    sessionId: session.sessionId,
    messageCount: session.messages.length,
    sessionFile: session.sessionFile,
    usage: session.getContextUsage(),
  };
}

/** 格式化上下文 Token 占用与窗口百分比。 */
export function formatContextUsage(usage: ContextUsage | undefined): string {
  if (!usage) return "暂无统计";
  const pct = usage.percent !== null ? ` (${usage.percent.toFixed(1)}%)` : "";
  return `${usage.tokens ?? "未知"} / ${usage.contextWindow} tokens${pct}`;
}

/** 将会话历史与状态快照格式化为可读文本，供命令行展示。 */
export function formatContextSnapshot(snapshot: ContextSnapshot): string[] {
  const { sessionId, usage, messageCount, sessionFile } = snapshot;

  return [
    `会话 ID: ${sessionId}`,
    `消息数: ${messageCount}`,
    `上下文占用: ${formatContextUsage(usage)}`,
    `历史文件: ${sessionFile ?? "内存模式（未落盘）"}`,
  ];
}
