/**
 * tui/theme.ts —— 终端 ANSI 配色与着色工具
 */

import { stdout } from "node:process";

export const USE_COLOR = Boolean(stdout.isTTY && !process.env.NO_COLOR);

export const ANSI = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  red: "\x1b[31m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  magenta: "\x1b[35m",
  cyan: "\x1b[36m",
  gray: "\x1b[90m",
} as const;

export function colorize(text: string, code: string): string {
  return USE_COLOR ? `${code}${text}${ANSI.reset}` : text;
}

export function getUsageBarColor(percent: number | null): string {
  if (percent === null) return ANSI.gray;
  if (percent >= 80) return ANSI.red;
  if (percent >= 60) return ANSI.yellow;
  return ANSI.cyan;
}
