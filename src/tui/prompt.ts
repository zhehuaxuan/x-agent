/**
 * tui/prompt.ts —— TUI 交互式确认与 ask_user 提问适配器
 *
 * 复用 REPL 当前的 readline.Interface，避免与主输入循环竞争 stdin。
 * 后续开发 Web 版本时，只需在 src/web/ 下实现同一套 UserInteractionHandler 即可。
 */

import { stdout } from "node:process";
import type { Interface } from "node:readline/promises";
import type { ToolSecurityContext, UserInteractionHandler } from "../harness/security/index.js";
import { ANSI, colorize } from "./theme.js";

function extractCommandPreview(ctx: ToolSecurityContext): string | undefined {
  if (!ctx.input || typeof ctx.input !== "object") return undefined;
  const cmd = (ctx.input as Record<string, unknown>).command;
  if (typeof cmd !== "string") return undefined;
  const trimmed = cmd.trim();
  return trimmed.length > 200 ? `${trimmed.slice(0, 197)}...` : trimmed;
}

export function createTuiInteractionHandler(
  getRl: () => Interface | undefined,
): UserInteractionHandler {
  return {
    async confirm(reason: string, ctx: ToolSecurityContext): Promise<boolean> {
      const rl = getRl();
      if (!rl) return false;

      stdout.write(colorize(`\n[安全确认] ${reason}\n`, `${ANSI.yellow}${ANSI.bold}`));
      stdout.write(colorize(`工具: ${ctx.toolName}\n`, ANSI.dim));
      const cmdPreview = extractCommandPreview(ctx);
      if (cmdPreview) {
        stdout.write(colorize(`命令: ${cmdPreview}\n`, ANSI.dim));
      }

      try {
        const answer = await rl.question(colorize("是否允许执行？(y/N) > ", ANSI.yellow));
        const normalized = answer.trim().toLowerCase();
        return normalized === "y" || normalized === "yes";
      } catch {
        return false;
      }
    },

    async askUser(question: string, options?: string[]): Promise<string> {
      const rl = getRl();
      if (!rl) return "";

      stdout.write(colorize(`\n[需要你确认] ${question}\n`, `${ANSI.cyan}${ANSI.bold}`));
      const validOptions = options?.filter((o) => o.trim() !== "") ?? [];
      validOptions.forEach((opt, idx) => {
        stdout.write(colorize(`  [${idx + 1}] ${opt}\n`, ANSI.dim));
      });

      const promptLabel =
        validOptions.length > 0
          ? colorize("请输入编号或直接输入回答 > ", ANSI.cyan)
          : colorize("你的回答 > ", ANSI.cyan);

      try {
        const raw = (await rl.question(promptLabel)).trim();
        if (validOptions.length > 0 && /^\d+$/.test(raw)) {
          const picked = validOptions[Number(raw) - 1];
          if (picked !== undefined) return picked;
        }
        return raw;
      } catch {
        return "";
      }
    },
  };
}
