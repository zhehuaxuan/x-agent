/**
 * extensions/turn-compaction.ts —— 按完整对话轮数（Turn）保留最近上下文的压缩扩展
 *
 * 监听 Pi SDK 的 `session_before_compact` 钩子：
 *   - 默认保留最近 N 轮完整对话（user → assistant → toolResult...），其余更早历史压缩为摘要；
 *   - 若当前不足 N 轮但上下文已超阈值（如单轮内多次大工具输出），自动退化保留最近 1 轮或最新工具步，
 *     避免出现“总占用超限但没有可压缩消息”的死锁。
 */

import {
  buildSessionProjection,
  compact,
  estimateTokens,
  type ExtensionAPI,
  type SessionBeforeCompactEvent,
  type SessionEntry,
} from "@earendil-works/pi-coding-agent";

type CompactionPreparation = SessionBeforeCompactEvent["preparation"];
type CompactionMessage = CompactionPreparation["messagesToSummarize"][number];

export const DEFAULT_KEEP_RECENT_TURNS = 2;
/** 待压缩历史低于该阈值时（按估算 tokens），说明压缩收益极低甚至为负，阈值触发时直接跳过。 */
export const MIN_COMPACTABLE_TOKENS = 1024;
/** 对齐 pi-ai 的上下文安全余量（低于该空间时 max_tokens 会被大幅夹逼直至 1）。 */
export const MIN_REQUIRED_OUTPUT_ROOM = 4096;

export interface TurnCompactionPlan {
  firstKeptEntryId: string;
  messagesToSummarize: CompactionMessage[];
}

function sanitizeHeaders(
  headers: Record<string, string | null> | undefined,
): Record<string, string> | undefined {
  if (!headers) return undefined;
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (typeof value === "string") {
      result[key] = value;
    }
  }
  return result;
}

/**
 * 按“保留倒数 N 轮完整对话”规划压缩切分点。
 *
 * @param branchEntries 当前分支上的全部会话条目
 * @param keepRecentTurns 期望保留的最近完整对话轮数（默认 2）
 */
/** 估算待压缩消息列表的 token 总量（排除不会被压缩删除的 system 消息）。 */
export function estimateMessagesTokenCount(messages: CompactionMessage[]): number {
  let total = 0;
  for (const message of messages) {
    if ("role" in message && message.role === "system") continue;
    total += estimateTokens(message);
  }
  return total;
}

/**
 * 按“保留倒数 N 轮完整对话”规划压缩切分点：
 *   - 剔除不会被删除的 system 消息，避免虚报可压缩收益；
 *   - 若保留 N 轮时待压缩内容低于 `minCompactableTokens`，自动逐级退让轮数（最少保留 1 轮），
 *     防止出现“前几轮很短、大头全在近期轮次里，导致越压越大”。
 */
export function planTurnCompaction(
  branchEntries: SessionEntry[],
  keepRecentTurns = DEFAULT_KEEP_RECENT_TURNS,
  minCompactableTokens = 0,
): TurnCompactionPlan | undefined {
  if (branchEntries.length === 0) return undefined;
  if (branchEntries[branchEntries.length - 1]?.type === "compaction") return undefined;

  const projection = buildSessionProjection(branchEntries);
  const projectedEntries = projection.entries;
  const prevCompactionIndex = projectedEntries.findIndex(
    (entry) => entry.sourceEntry.type === "compaction" && entry.messages.length > 0,
  );
  const boundaryStart = prevCompactionIndex >= 0 ? prevCompactionIndex + 1 : 0;
  if (boundaryStart >= projectedEntries.length) return undefined;

  const userTurnIndices: number[] = [];
  const assistantIndices: number[] = [];
  for (let i = boundaryStart; i < projectedEntries.length; i += 1) {
    const entry = projectedEntries[i]!;
    if (entry.messages.length === 0 || entry.sourceEntry.type !== "message") continue;
    if (entry.sourceEntry.message.role === "user") {
      userTurnIndices.push(i);
    } else if (entry.sourceEntry.message.role === "assistant") {
      assistantIndices.push(i);
    }
  }

  const buildPlanAt = (cutIndex: number): TurnCompactionPlan | undefined => {
    if (cutIndex <= boundaryStart) return undefined;
    const firstKeptEntryId = projectedEntries[cutIndex]?.sourceEntry.id;
    if (!firstKeptEntryId) return undefined;
    const messagesToSummarize = projectedEntries
      .slice(boundaryStart, cutIndex)
      .flatMap((entry) => entry.messages)
      .filter((message) => !("role" in message && message.role === "system"));
    if (messagesToSummarize.length === 0) return undefined;
    return { firstKeptEntryId, messagesToSummarize };
  };

  const desiredTurns = Math.max(0, Math.floor(keepRecentTurns));

  if (desiredTurns === 0) {
    return buildPlanAt(projectedEntries.length - 1);
  }

  if (userTurnIndices.length >= 2) {
    const maxTurnsToKeep = Math.min(desiredTurns, userTurnIndices.length - 1);
    let fallbackPlan: TurnCompactionPlan | undefined;
    for (let turns = maxTurnsToKeep; turns >= 1; turns -= 1) {
      const cutIndex = userTurnIndices[userTurnIndices.length - turns]!;
      const candidate = buildPlanAt(cutIndex);
      if (!candidate) continue;
      if (!fallbackPlan) fallbackPlan = candidate;
      if (minCompactableTokens <= 0 || estimateMessagesTokenCount(candidate.messagesToSummarize) >= minCompactableTokens) {
        return candidate;
      }
    }
    return fallbackPlan;
  }

  if (assistantIndices.length >= 2) {
    // 单轮长工具循环内触顶时，保留最新一次 assistant 调用及其后续结果，压缩更早的工具步。
    return buildPlanAt(assistantIndices[assistantIndices.length - 1]!);
  }

  return undefined;
}

/**
 * 检查上下文是否处于“不可压缩且逼近硬上限”的必败状态。
 * 若剩余可用空间不足安全输出预算且无可压缩历史，返回明确错误提示，否则返回 undefined。
 */
export function checkContextHardLimit(
  usage: { tokens: number | null; contextWindow: number } | undefined,
  branchEntries: SessionEntry[],
  keepRecentTurns = DEFAULT_KEEP_RECENT_TURNS,
  minRequiredRoom = MIN_REQUIRED_OUTPUT_ROOM,
): string | undefined {
  if (!usage || usage.tokens === null || usage.contextWindow <= 0) return undefined;
  const remaining = usage.contextWindow - usage.tokens;
  if (remaining >= minRequiredRoom) return undefined;

  const canCompact = planTurnCompaction(branchEntries, keepRecentTurns) !== undefined;
  if (canCompact) return undefined;

  return (
    `上下文已达硬上限（${usage.tokens} / ${usage.contextWindow} tokens，剩余 ${Math.max(0, remaining)} tokens ` +
    `不足安全输出空间）且无可压缩历史，请使用 /new 开启新会话或调大 contextWindow。`
  );
}

/** 创建按完整对话轮数保留上下文的内置扩展（含无效压缩熔断与硬上限快速失败）。 */
export function createTurnCompactionExtension(keepRecentTurns = DEFAULT_KEEP_RECENT_TURNS) {
  return function turnCompactionExtension(pi: ExtensionAPI) {
    // 区分“新一轮发请求前（_prepareRun）”与“最终回答结束后（_handlePostAgentRun）”：
    // 回答结束后不主动做阈值压缩，推迟到下一轮发请求前再执行，避免答完还卡住用户。
    let inPostRun = false;

    pi.on("session_start", () => {
      inPostRun = false;
    });

    pi.on("input", () => {
      inPostRun = false;
    });

    pi.on("agent_start", () => {
      inPostRun = false;
    });

    pi.on("agent_end", () => {
      inPostRun = true;
    });

    pi.on("before_agent_start", (_event, ctx) => {
      const limitError = checkContextHardLimit(
        ctx.getContextUsage(),
        ctx.sessionManager.getBranch(),
        keepRecentTurns,
      );
      if (limitError) {
        throw new Error(limitError);
      }
    });

    pi.on("session_before_compact", async (event, ctx) => {
      if (event.reason === "threshold" && inPostRun) {
        return { cancel: true };
      }

      if (!ctx.model) return undefined;

      const plan = planTurnCompaction(event.branchEntries, keepRecentTurns, MIN_COMPACTABLE_TOKENS);
      if (!plan) return undefined;

      // 无效压缩熔断：阈值触发时若待压缩历史过少，跳过压缩避免“越压越长”或白耗算力。
      if (event.reason === "threshold") {
        const summarizableTokens = estimateMessagesTokenCount(plan.messagesToSummarize);
        if (summarizableTokens < MIN_COMPACTABLE_TOKENS) {
          return { cancel: true };
        }
      }

      const auth = await ctx.modelRegistry.getApiKeyAndHeaders(ctx.model);
      if (!auth.ok) return undefined;

      const preparation: CompactionPreparation = {
        ...event.preparation,
        firstKeptEntryId: plan.firstKeptEntryId,
        messagesToSummarize: plan.messagesToSummarize,
        turnPrefixMessages: [],
        isSplitTurn: false,
      };

      const compaction = await compact(
        preparation,
        ctx.model,
        auth.apiKey,
        sanitizeHeaders(auth.headers),
        event.customInstructions,
        event.signal,
        ctx.thinkingLevel,
        undefined,
        undefined,
        undefined,
        undefined,
        ctx.sessionManager.getSessionId(),
      );

      return { compaction };
    });
  };
}
