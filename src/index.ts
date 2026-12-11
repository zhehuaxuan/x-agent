/**
 * index.ts —— 命令行外壳
 *
 * 这里刻意不写任何 Agent 逻辑，只负责交互式输入输出：
 * 启动后进入 REPL，循环"读一行 → 交给 Agent → 流式打印回复"。
 *
 * Agent 能力全部来自 ./agent.ts，以后想换成 HTTP 服务、TUI 或桌面端，
 * 只需要替换这个文件，内核不用动。
 */

import { existsSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { chat, createChatAgent } from "./agent/index.js";
import { loadConfig } from "./config/index.js";
import { formatContextSnapshot, getContextSnapshot, getLoadedSkills } from "./context/index.js";
import { getContextLogPath } from "./extensions/index.js";

// 注意：NodeNext 模块解析下，TypeScript 源码里引用相对路径也要写 .js 后缀，
// 运行时由 tsx 负责映射回 .ts 文件。

const BANNER = "x-agent · 支持上下文与工具调用的 Agent（/help 查看命令，/exit 退出）";

const HELP_TEXT = `可用命令：
  /help                  显示帮助
  /tools                 查看当前已注册的工具
  /skills [关键词]       查询全部或按关键词筛选已加载的 Skills
  /skills select [目标]  选中某个 Skill（支持编号或名称，后续对话自动应用）
  /skills clear          取消当前选中的 Skill
  /context               查看当前扩展插件落盘的请求上下文路径
  /history               查看当前会话历史记录与占用状态
  /new                   开启全新会话（分配新的 sessionId）
  /exit                  退出程序`;

function printSessionInfo(session: Awaited<ReturnType<typeof createChatAgent>>) {
  console.log(`session: ${session.sessionId}`);
  console.log(`model: ${session.model?.provider}/${session.model?.id}`);
  console.log(`tools: ${session.getActiveToolNames().join(", ") || "无"}`);
  const skills = getLoadedSkills(session);
  console.log(`skills: ${skills.map((s) => s.name).join(", ") || "无"}`);
  const messageCount = session.messages.length;
  if (messageCount > 0) {
    console.log(`history: 已恢复 ${messageCount} 条历史消息`);
  }
}

function printSkillsList(
  skills: ReturnType<typeof getLoadedSkills>,
  activeSkill?: string,
  keyword?: string,
) {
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

function resolveSkillSelection(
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
  // 展示方式：config.yaml 的 stream（默认 true）。回落逻辑与模型配置一致。
  const stream = loadConfig(process.cwd()).stream ?? true;

  // 建会话：默认延续当前目录最近一次持久化上下文。
  let session = await createChatAgent();
  let activeSkill: string | undefined;

  console.log(BANNER);
  printSessionInfo(session);

  try {
    // REPL：node:readline/promises 提供 await 版本的 question()。
    const rl = createInterface({ input: stdin, output: stdout });
    try {
      while (true) {
        const promptLabel = activeSkill ? `\n你 [skill:${activeSkill}] > ` : "\n你 > ";
        let line: string;
        try {
          line = await rl.question(promptLabel);
        } catch {
          // Ctrl+C 或 stdin 被关闭时 question() 会 reject，这里当作正常退出。
          break;
        }

        const input = line.trim();
        if (!input) continue; // 空行直接跳过
        if (input === "/exit" || input === "/quit") break;
        if (input === "/help") {
          console.log(HELP_TEXT);
          continue;
        }
        if (input === "/tools") {
          console.log(`当前工具: ${session.getActiveToolNames().join(", ") || "无"}`);
          continue;
        }
        if (input === "/skills" || input.startsWith("/skills ")) {
          const skills = getLoadedSkills(session);
          const rest = input.slice("/skills".length).trim();

          if (!rest) {
            printSkillsList(skills, activeSkill);
            continue;
          }
          if (rest === "clear" || rest === "off") {
            activeSkill = undefined;
            console.log("已取消选中的 Skill。");
            continue;
          }
          if (rest === "select" || rest.startsWith("select ")) {
            let target = rest.slice("select".length).trim();
            if (!target) {
              printSkillsList(skills, activeSkill);
              if (skills.length === 0) continue;
              try {
                target = (await rl.question("请输入要选中的 Skill 编号或名称（直接回车取消）> ")).trim();
              } catch {
                break;
              }
              if (!target) continue;
            }
            const matched = resolveSkillSelection(skills, target);
            if (!matched) {
              console.log(`未找到 Skill "${target}"，请使用 /skills 查看可用列表。`);
              continue;
            }
            activeSkill = matched.name;
            console.log(`已选中 Skill: ${activeSkill}（后续输入将自动应用该技能，输入 /skills clear 可取消）`);
            continue;
          }

          printSkillsList(skills, activeSkill, rest);
          continue;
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
          continue;
        }
        if (input === "/history") {
          const lines = formatContextSnapshot(getContextSnapshot(session));
          for (const line of lines) {
            console.log(line);
          }
          continue;
        }
        if (input === "/new") {
          session.dispose();
          session = await createChatAgent({ continueSession: false });
          activeSkill = undefined;
          console.log("已开启新会话。");
          printSessionInfo(session);
          continue;
        }

        const promptInput =
          activeSkill && !input.startsWith("/skill:")
            ? `/skill:${activeSkill} ${input}`
            : input;
        await ask(session, promptInput, stream);
      }
    } finally {
      rl.close();
    }
  } finally {
    // dispose() 会中止进行中的请求、清空事件监听器。进程退出前必须调用。
    session.dispose();
    console.log("\n已退出。");
  }
}

/**
 * 单轮问答的展示层：
 *   1. 先打印提示符
 *   2. stream=true 时逐字打印增量；false 时等完整回复后一次性打印
 *   3. 工具调用与上下文压缩时打印简明状态提示
 *   4. 出错只打印消息、不抛出，避免一次请求失败把整个 REPL 打断
 */
async function ask(
  session: Awaited<ReturnType<typeof createChatAgent>>,
  input: string,
  stream: boolean,
) {
  stdout.write("\nagent > ");
  let wroteText = false;
  try {
    const callbacks = {
      onText: stream
        ? (delta: string) => {
            wroteText = true;
            stdout.write(delta);
          }
        : undefined,
      onToolStart: (toolName: string, args: unknown) => {
        if (wroteText) {
          stdout.write("\n");
          wroteText = false;
        }
        const detail = formatArgs(args);
        stdout.write(`[工具调用] ${toolName}${detail ? ` ${detail}` : ""}\n`);
      },
      onToolEnd: (toolName: string, isError: boolean, durationMs?: number) => {
        const status = isError ? "失败" : "完成";
        const cost = durationMs !== undefined ? ` (${durationMs}ms)` : "";
        stdout.write(`[工具${status}] ${toolName}${cost}\n`);
      },
      onCompaction: (phase: "start" | "end") => {
        stdout.write(phase === "start" ? "\n[上下文压缩中...]\n" : "[上下文压缩完成]\n");
      },
    };

    if (stream) {
      await chat(session, input, callbacks);
    } else {
      const reply = await chat(session, input, callbacks);
      stdout.write(reply);
    }
    stdout.write("\n");
  } catch (error) {
    stdout.write(`\n[请求失败] ${error instanceof Error ? error.message : String(error)}\n`);
  }
}

// 顶层兜底：建会话阶段出错（模型不存在、缺少凭证等）时，给出干净的错误信息。
main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
