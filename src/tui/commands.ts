/**
 * tui/commands.ts —— REPL 斜杠命令处理与 Skills 选择交互
 */

import { existsSync, readFileSync } from "node:fs";
import type { Interface } from "node:readline/promises";
import { createChatAgent } from "../agent/index.js";
import type { UserInteractionHandler } from "../harness/security/index.js";
import {
  formatContextSnapshot,
  getContextLogPath,
  getContextSnapshot,
  getLoadedSkills,
} from "../harness/context/index.js";
import { printContextSummaryLine, refreshStatusBarFromSnapshot, type ContextStatusBar } from "./status-bar.js";

type Session = Awaited<ReturnType<typeof createChatAgent>>;

export const HELP_TEXT = `可用命令：
  /help                  显示帮助
  /tools                 查看当前已注册的工具
  /skills [关键词]       查询全部或按关键词筛选已加载的 Skills
  /skills select [目标]  选中某个 Skill（支持编号或名称，后续对话自动应用）
  /skills clear          取消当前选中的 Skill
  /context               查看当前落盘的请求上下文路径
  /history               查看当前会话历史记录与占用状态
  /new                   开启全新会话（分配新的 sessionId）
  /exit                  退出程序`;

export function printSessionInfo(session: Session): void {
  console.log(`session: ${session.sessionId}`);
  console.log(`model: ${session.model?.provider}/${session.model?.id}`);
  const messageCount = session.messages.length;
  if (messageCount > 0) {
    console.log(`history: 已恢复 ${messageCount} 条历史消息`);
  }
}

export function printSkillsList(
  skills: ReturnType<typeof getLoadedSkills>,
  activeSkill?: string,
  keyword?: string,
): void {
  const normalized = keyword?.trim().toLowerCase();
  const filtered = normalized
    ? skills.filter(
        (s) =>
          s.name.toLowerCase().includes(normalized) ||
          s.description.toLowerCase().includes(normalized),
      )
    : skills;

  if (filtered.length === 0) {
    console.log(normalized ? `未找到匹配 "${keyword}" 的 Skill。` : "当前没有已加载的 Skill。");
    return;
  }

  console.log(`已加载 Skills（共 ${filtered.length} 个）：`);
  filtered.forEach((skill, idx) => {
    const activeMark = skill.name === activeSkill ? " [当前已选中]" : "";
    console.log(`  [${idx + 1}] ${skill.name} (${skill.sourceInfo.scope})${activeMark}`);
    console.log(`      ${skill.description}`);
  });
}

export function resolveSkillSelection(
  skills: ReturnType<typeof getLoadedSkills>,
  target: string,
) {
  const trimmed = target.trim();
  if (!trimmed) return undefined;
  if (/^\d+$/.test(trimmed)) {
    const index = Number(trimmed) - 1;
    return skills[index];
  }
  return skills.find((s) => s.name.toLowerCase() === trimmed.toLowerCase());
}

export interface CommandContext {
  rl: Interface;
  session: Session;
  activeSkill: string | undefined;
  statusBar: ContextStatusBar;
  interaction?: UserInteractionHandler;
}

export interface CommandResult {
  handled: boolean;
  exit?: boolean;
  session: Session;
  activeSkill: string | undefined;
}

/** 处理 REPL 斜杠命令；非斜杠命令时返回 `{ handled: false }`。 */
export async function handleSlashCommand(input: string, ctx: CommandContext): Promise<CommandResult> {
  const { rl, statusBar } = ctx;
  let { session, activeSkill } = ctx;

  if (input === "/exit" || input === "/quit") {
    return { handled: true, exit: true, session, activeSkill };
  }
  if (input === "/help") {
    console.log(HELP_TEXT);
    return { handled: true, session, activeSkill };
  }
  if (input === "/tools") {
    console.log(`当前工具: ${session.getActiveToolNames().join(", ") || "无"}`);
    return { handled: true, session, activeSkill };
  }
  if (input === "/skills" || input.startsWith("/skills ")) {
    const skills = getLoadedSkills(session);
    const rest = input.slice("/skills".length).trim();

    if (!rest) {
      printSkillsList(skills, activeSkill);
      return { handled: true, session, activeSkill };
    }
    if (rest === "clear" || rest === "off") {
      activeSkill = undefined;
      console.log("已取消选中的 Skill。");
      return { handled: true, session, activeSkill };
    }
    if (rest === "select" || rest.startsWith("select ")) {
      let target = rest.slice("select".length).trim();
      if (!target) {
        printSkillsList(skills, activeSkill);
        if (skills.length === 0) return { handled: true, session, activeSkill };
        try {
          target = (await rl.question("请输入要选中的 Skill 编号或名称（直接回车取消）> ")).trim();
        } catch {
          return { handled: true, exit: true, session, activeSkill };
        }
        if (!target) return { handled: true, session, activeSkill };
      }
      const matched = resolveSkillSelection(skills, target);
      if (!matched) {
        console.log(`未找到 Skill "${target}"，请使用 /skills 查看可用列表。`);
        return { handled: true, session, activeSkill };
      }
      activeSkill = matched.name;
      console.log(`已选中 Skill: ${activeSkill}（后续输入将自动应用该技能，输入 /skills clear 可取消）`);
      return { handled: true, session, activeSkill };
    }

    printSkillsList(skills, activeSkill, rest);
    return { handled: true, session, activeSkill };
  }
  if (input === "/context") {
    const logPath = getContextLogPath(session.sessionId);
    console.log(`会话 ID: ${session.sessionId}`);
    console.log(`请求上下文路径: ${logPath}`);
    if (existsSync(logPath)) {
      const content = readFileSync(logPath, "utf8");
      const count = content.split("\n").filter((line) => line.trim() !== "").length;
      console.log(`状态: 已记录 ${count} 次模型请求`);
    } else {
      console.log("状态: 尚未发起模型请求（发送消息后自动生成）");
    }
    return { handled: true, session, activeSkill };
  }
  if (input === "/history") {
    const lines = formatContextSnapshot(getContextSnapshot(session));
    for (const line of lines) {
      console.log(line);
    }
    return { handled: true, session, activeSkill };
  }
  if (input === "/new") {
    session.dispose();
    session = await createChatAgent({ continueSession: false, interaction: ctx.interaction });
    activeSkill = undefined;
    console.log("已开启新会话。");
    printSessionInfo(session);
    printContextSummaryLine(session);
    refreshStatusBarFromSnapshot(statusBar, session, "就绪");
    return { handled: true, session, activeSkill };
  }

  return { handled: false, session, activeSkill };
}
