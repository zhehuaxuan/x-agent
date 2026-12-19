/**
 * index.ts —— 命令行外壳
 *
 * 只负责 REPL 主循环与单轮流式展示，不写任何 Agent 逻辑：
 * 终端配色、状态栏与斜杠命令分别拆在 ./tui/ 下。
 */

import { createInterface, type Interface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { chat, createChatAgent, type StepUsageInfo } from "./agent/index.js";
import { loadConfig } from "./config/index.js";
import { handleSlashCommand, printSessionInfo } from "./tui/commands.js";
import { createTuiInteractionHandler } from "./tui/prompt.js";
import {
  ContextStatusBar,
  formatUsageDetail,
  printContextSummaryLine,
  refreshStatusBarFromSnapshot,
} from "./tui/status-bar.js";
import { ANSI, colorize, getUsageBarColor } from "./tui/theme.js";

const BANNER = "x-agent · 支持上下文与工具调用的 Agent（/help 查看命令，/exit 退出）";

function formatArgs(args: unknown): string {
  if (args === null || args === undefined) return "";
  try {
    const raw = JSON.stringify(args);
    return raw.length > 120 ? `${raw.slice(0, 117)}...` : raw;
  } catch {
    return String(args);
  }
}

async function main() {
  const stream = loadConfig(process.cwd()).stream ?? true;

  let activeRl: Interface | undefined;
  const interaction = createTuiInteractionHandler(() => activeRl);
  let session = await createChatAgent({ interaction });
  let activeSkill: string | undefined;
  const statusBar = new ContextStatusBar();
  statusBar.init();

  console.log(BANNER);
  printSessionInfo(session);
  printContextSummaryLine(session);
  refreshStatusBarFromSnapshot(statusBar, session, "就绪");

  try {
    const rl = createInterface({ input: stdin, output: stdout });
    activeRl = rl;
    try {
      while (true) {
        const promptLabel = activeSkill ? `\n你 [skill:${activeSkill}] > ` : "\n你 > ";
        let line: string;
        try {
          line = await rl.question(promptLabel);
        } catch {
          break;
        }

        const input = line.trim();
        if (!input) continue;

        const cmd = await handleSlashCommand(input, { rl, session, activeSkill, statusBar, interaction });
        session = cmd.session;
        activeSkill = cmd.activeSkill;
        if (cmd.exit) break;
        if (cmd.handled) continue;

        const promptInput =
          activeSkill && !input.startsWith("/skill:")
            ? `/skill:${activeSkill} ${input}`
            : input;
        await ask(session, promptInput, stream, statusBar);
      }
    } finally {
      rl.close();
    }
  } finally {
    statusBar.dispose();
    session.dispose();
    console.log("\n已退出。");
  }
}

/** 单轮问答的流式展示层。 */
async function ask(
  session: Awaited<ReturnType<typeof createChatAgent>>,
  input: string,
  stream: boolean,
  statusBar: ContextStatusBar,
) {
  stdout.write(colorize("\nagent > ", ANSI.bold));
  let wroteText = false;
  let wroteThinking = false;
  let lastStepUsage: StepUsageInfo | undefined;
  const breakStreamLine = () => {
    if (wroteText || wroteThinking) {
      stdout.write("\n");
      wroteText = false;
      wroteThinking = false;
    }
  };
  try {
    const callbacks = {
      onText: stream
        ? (delta: string) => {
            if (wroteThinking) {
              stdout.write("\n");
              wroteThinking = false;
            }
            wroteText = true;
            stdout.write(delta);
          }
        : undefined,
      onThinking: (phase: "start" | "end") => {
        if (phase === "start") {
          breakStreamLine();
          if (stream) {
            stdout.write(colorize("[思考] ", `${ANSI.gray}${ANSI.bold}`));
            wroteThinking = true;
          } else {
            stdout.write(colorize("[思考中...]\n", ANSI.gray));
          }
        } else if (phase === "end" && wroteThinking) {
          stdout.write("\n");
          wroteThinking = false;
        }
      },
      onThinkingDelta: stream
        ? (delta: string) => {
            if (!wroteThinking) {
              stdout.write(colorize("[思考] ", `${ANSI.gray}${ANSI.bold}`));
              wroteThinking = true;
            }
            stdout.write(colorize(delta, ANSI.gray));
          }
        : undefined,
      onToolStart: (toolName: string, args: unknown) => {
        breakStreamLine();
        const detail = formatArgs(args);
        const label = colorize(`[工具调用] ${toolName}`, `${ANSI.cyan}${ANSI.bold}`);
        const argsText = detail ? colorize(` ${detail}`, ANSI.dim) : "";
        stdout.write(`${label}${argsText}\n`);
      },
      onToolEnd: (toolName: string, isError: boolean, durationMs?: number) => {
        breakStreamLine();
        const status = isError ? "失败" : "完成";
        const cost = durationMs !== undefined ? ` (${durationMs}ms)` : "";
        const color = isError ? ANSI.red : ANSI.green;
        stdout.write(colorize(`[工具${status}] ${toolName}${cost}\n`, color));
      },
      onBeforeModelCall: () => {
        refreshStatusBarFromSnapshot(statusBar, session, "调用前");
      },
      onStepUsage: (info: StepUsageInfo) => {
        lastStepUsage = info;
        const pct = info.percent !== null ? ` (${info.percent.toFixed(1)}%)` : "";
        const modelName = session.model ? `${session.model.provider}/${session.model.id}` : "unknown";
        statusBar.update(
          ` [上下文] ${info.tokens} / ${info.contextWindow} tokens${pct} ${formatUsageDetail(info)}  |  ${modelName}`,
          getUsageBarColor(info.percent),
        );
      },
      onCompaction: (
        phase: "start" | "end",
        info?: {
          aborted?: boolean;
          errorMessage?: string;
          tokensBefore?: number;
          estimatedTokensAfter?: number;
        },
      ) => {
        breakStreamLine();
        if (phase === "start") {
          statusBar.update(" [上下文] 压缩中...", ANSI.yellow);
          stdout.write(colorize("\n[上下文压缩中...]\n", ANSI.yellow));
          return;
        }
        if (info?.errorMessage) {
          refreshStatusBarFromSnapshot(statusBar, session, "压缩失败");
          stdout.write(colorize(`[上下文压缩失败] ${info.errorMessage}\n`, ANSI.red));
        } else if (info?.aborted) {
          refreshStatusBarFromSnapshot(statusBar, session, "压缩跳过");
          stdout.write(colorize("[上下文压缩已取消]\n", ANSI.yellow));
        } else if (info?.tokensBefore !== undefined) {
          refreshStatusBarFromSnapshot(statusBar, session, "已压缩");
          stdout.write(
            colorize(
              `[上下文压缩完成] 压缩前 ${info.tokensBefore} tokens（真实占用将在下次模型请求后更新）\n`,
              ANSI.green,
            ),
          );
        } else {
          refreshStatusBarFromSnapshot(statusBar, session, "已压缩");
          stdout.write(colorize("[上下文压缩完成]\n", ANSI.green));
        }
      },
      onTruncated: () => {
        breakStreamLine();
        stdout.write(colorize("\n[提示] 输出达到 maxTokens 上限被截断\n", ANSI.yellow));
      },
    };

    if (stream) {
      await chat(session, input, callbacks);
    } else {
      const reply = await chat(session, input, callbacks);
      stdout.write(reply);
    }
    breakStreamLine();
    if (!lastStepUsage) {
      refreshStatusBarFromSnapshot(statusBar, session, "就绪");
    }
    printContextSummaryLine(session, lastStepUsage);
  } catch (error) {
    stdout.write(colorize(`\n[请求失败] ${error instanceof Error ? error.message : String(error)}\n`, ANSI.red));
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
