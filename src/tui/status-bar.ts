/**
 * tui/status-bar.ts —— 固定底部上下文状态栏与用量摘要格式化
 */

import { stdout } from "node:process";
import type { createChatAgent, StepUsageInfo } from "../agent/index.js";
import { formatContextUsage, getContextSnapshot } from "../harness/context/index.js";
import { ANSI, colorize, getUsageBarColor, USE_COLOR } from "./theme.js";

type Session = Awaited<ReturnType<typeof createChatAgent>>;

/** 固定在终端底部的上下文状态栏（使用 ANSI 滚动区域，仅在交互式 TTY 启用）。 */
export class ContextStatusBar {
  private readonly enabled: boolean;
  private text = "";
  private readonly onResize = () => {
    if (!this.enabled) return;
    this.applyScrollRegion(false);
    this.render();
  };

  constructor() {
    this.enabled = Boolean(USE_COLOR && (stdout.rows ?? 0) >= 5);
  }

  init(): void {
    if (!this.enabled) return;
    this.applyScrollRegion(true);
    stdout.on("resize", this.onResize);
    this.render();
  }

  update(plainText: string, color: string): void {
    const maxWidth = Math.max(20, (stdout.columns ?? 80) - 1);
    const clipped = plainText.length > maxWidth ? `${plainText.slice(0, maxWidth - 1)}…` : plainText;
    const padded = clipped.padEnd(Math.min(maxWidth, clipped.length), " ");
    this.text = colorize(padded, color);
    if (this.enabled) {
      this.render();
    }
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  dispose(): void {
    if (!this.enabled) return;
    stdout.off("resize", this.onResize);
    const rows = stdout.rows ?? 24;
    // 清空底部状态栏并恢复全屏滚动区域，把光标停在倒数第二行，避免破坏退出后的终端。
    stdout.write(`\x1b[${rows};1H\x1b[2K\x1b[r\x1b[${Math.max(1, rows - 1)};1H`);
  }

  private applyScrollRegion(resetCursor: boolean): void {
    const rows = stdout.rows ?? 24;
    if (rows < 5) return;
    if (resetCursor) {
      // 清屏并设置滚动区域，避免 npm warn 等启动前残留文本与首屏内容重叠。
      stdout.write(`\x1b[2J\x1b[1;${rows - 1}r\x1b[1;1H`);
    } else {
      stdout.write(`\x1b7\x1b[1;${rows - 1}r\x1b8`);
    }
  }

  private render(): void {
    const rows = stdout.rows ?? 24;
    if (rows < 5) return;
    // 保存光标 → 跳到最后一行 → 清除整行 → 绘制状态栏 → 恢复光标
    stdout.write(`\x1b7\x1b[${rows};1H\x1b[2K${this.text}\x1b8`);
  }
}

export function formatUsageDetail(info: StepUsageInfo): string {
  const promptTokens = info.input + info.cacheRead;
  const hitText = promptTokens > 0 ? ` hit:${((info.cacheRead / promptTokens) * 100).toFixed(1)}%` : "";
  return `[in:${info.input} cache:${info.cacheRead} out:${info.output}${hitText}]`;
}

export function refreshStatusBarFromSnapshot(
  statusBar: ContextStatusBar,
  session: Session,
  tag: string,
): void {
  const usage = session.getContextUsage();
  const modelName = session.model ? `${session.model.provider}/${session.model.id}` : "unknown";
  if (!usage) {
    statusBar.update(` [上下文] ${tag} · 暂无统计  |  ${modelName}`, ANSI.gray);
    return;
  }
  const pct = usage.percent !== null ? ` (${usage.percent.toFixed(1)}%)` : "";
  const tokensText = usage.tokens !== null ? `${usage.tokens}` : "未知";
  statusBar.update(
    ` [上下文] ${tokensText} / ${usage.contextWindow} tokens${pct} · ${tag}  |  ${modelName}`,
    getUsageBarColor(usage.percent),
  );
}

export function printContextSummaryLine(session: Session, stepUsage?: StepUsageInfo): void {
  const modelName = session.model ? `${session.model.provider}/${session.model.id}` : "unknown";
  if (stepUsage) {
    const pct = stepUsage.percent !== null ? ` (${stepUsage.percent.toFixed(1)}%)` : "";
    const headline = colorize(
      `[上下文] ${stepUsage.tokens} / ${stepUsage.contextWindow} tokens${pct}`,
      ANSI.magenta,
    );
    const detail = colorize(` ${formatUsageDetail(stepUsage)} | ${modelName}`, ANSI.dim);
    stdout.write(`${headline}${detail}\n`);
    return;
  }
  const snapshot = getContextSnapshot(session);
  const usageText = formatContextUsage(snapshot.usage);
  const headline = colorize(`[上下文] ${usageText}`, ANSI.magenta);
  const detail = colorize(` | ${modelName}`, ANSI.dim);
  stdout.write(`${headline}${detail}\n`);
}
