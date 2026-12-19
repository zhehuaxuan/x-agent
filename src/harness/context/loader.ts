/**
 * context/loader.ts —— 项目上下文资源与日期环境注入
 *
 * 负责：
 *   1. 按天粒度生成本地日期（YYYY-MM-DD），兼顾时间感知与 KV Cache 命中率
 *   2. 自动将 src/resource/AGENTS.md 初始化到 `<cwd>/.pi/AGENTS.md`（若不存在）
 *   3. 封装 Pi SDK 的 DefaultResourceLoader，加载项目上下文并注入系统提示词
 */

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DefaultResourceLoader, type AgentSession, type Skill } from "@earendil-works/pi-coding-agent";
import { BUILTIN_EXTENSIONS } from "../../extensions/index.js";
import {
  createSecurityGuardExtension,
  type SecurityPolicy,
  type UserInteractionHandler,
} from "../security/index.js";
import persistContextExtension from "./persist-context.js";
import toolOffloadExtension from "./tool-offload.js";
import { createTurnCompactionExtension } from "./turn-compaction.js";

const RESOURCE_AGENTS_PATH = fileURLToPath(new URL("../../resource/AGENTS.md", import.meta.url));
const RESOURCE_SKILLS_DIR = fileURLToPath(new URL("../../resource/skills", import.meta.url));
const PROJECT_PI_DIR = ".pi";
const PROJECT_AGENTS_FILENAME = "AGENTS.md";
const PROJECT_SKILLS_DIR = "skills";

/** 创建上下文资源加载器的入参。 */
export interface ContextResourceOptions {
  /** 当前工作目录（通常为 process.cwd()），SDK 会以此目录为根查找项目级上下文文件 */
  cwd: string;
  /** Pi 全局配置目录（默认 ~/.pi/agent） */
  agentDir: string;
  /** 基础系统提示词，会替换 SDK 默认的 system prompt 前导文本 */
  systemPrompt: string;
  /** 压缩时保留最近完整对话轮数，默认 2 */
  keepRecentTurns?: number;
  /** 安全护栏策略（默认 DEFAULT_SECURITY_POLICY） */
  securityPolicy?: SecurityPolicy;
  /** 高危操作人工审批回调（不传则默认 fail-closed 拦截） */
  onConfirm?: UserInteractionHandler["confirm"];
}

/** 返回本地时区的当天日期（YYYY-MM-DD），同一天内保持不变以保证 KV Cache 命中率。 */
export function getLocalDateString(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * 确保 `<cwd>/.pi/AGENTS.md` 已初始化：
 * 若目标文件不存在，则从 `src/resource/AGENTS.md` 复制一份默认模板；
 * 若已存在则保持原样，不覆盖用户自定义内容。
 */
export function ensureProjectAgentContext(cwd: string): string {
  const piDir = join(cwd, PROJECT_PI_DIR);
  const targetPath = join(piDir, PROJECT_AGENTS_FILENAME);
  if (!existsSync(targetPath) && existsSync(RESOURCE_AGENTS_PATH)) {
    mkdirSync(piDir, { recursive: true });
    const template = readFileSync(RESOURCE_AGENTS_PATH, "utf8");
    try {
      // flag: "wx" 仅在文件不存在时创建，避免并发启动时互相覆盖。
      writeFileSync(targetPath, template, { encoding: "utf8", flag: "wx" });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  return targetPath;
}

/** 递归复制目录（使用 copyFileSync 规避 Node 24 Windows 中文路径下 cpSync 静默退出的问题）。 */
function copyDirRecursive(srcDir: string, dstDir: string): void {
  mkdirSync(dstDir, { recursive: true });
  for (const entry of readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = join(srcDir, entry.name);
    const dstPath = join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, dstPath);
    } else if (!existsSync(dstPath)) {
      copyFileSync(srcPath, dstPath);
    }
  }
}

/**
 * 确保预制 Skills 已初始化到 `<cwd>/.pi/skills/`：
 * 遍历 `src/resource/skills/` 下的每个技能目录，若目标目录尚不存在则复制过去；
 * 已存在则跳过，避免覆盖用户自定义的修改。
 */
export function ensureProjectSkills(cwd: string): string {
  const targetSkillsDir = join(cwd, PROJECT_PI_DIR, PROJECT_SKILLS_DIR);
  if (!existsSync(RESOURCE_SKILLS_DIR)) return targetSkillsDir;

  mkdirSync(targetSkillsDir, { recursive: true });
  for (const entry of readdirSync(RESOURCE_SKILLS_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const srcSkillDir = join(RESOURCE_SKILLS_DIR, entry.name);
    const dstSkillDir = join(targetSkillsDir, entry.name);
    if (!existsSync(dstSkillDir)) {
      copyDirRecursive(srcSkillDir, dstSkillDir);
    }
  }
  return targetSkillsDir;
}

/** 获取当前会话已加载的全部 Skills。 */
export function getLoadedSkills(session: AgentSession): Skill[] {
  return session.resourceLoader.getSkills().skills;
}

/**
 * 创建并初始化上下文资源加载器（DefaultResourceLoader）。
 *
 * Pi SDK 参数释义：
 *   - noExtensions: false，允许自动发现与加载扩展插件
 *   - noSkills: false，允许自动发现与加载 Skills 技能包
 *   - noPromptTemplates: true，禁用提示词模板发现
 *   - noThemes: false，允许加载 TUI 主题资源
 *   - noContextFiles: false，允许加载工作目录下的 AGENTS.md 等项目上下文文件
 *   - agentsFilesOverride: 将 `<cwd>/.pi/AGENTS.md` 合并进上下文文件列表
 *   - systemPromptOverride: 注入基础系统提示词，并附带按天粒度的本地日期
 *   - appendSystemPromptOverride: 返回 []，避免被磁盘上额外文件意外修改
 */
export async function createContextResourceLoader(
  options: ContextResourceOptions,
): Promise<DefaultResourceLoader> {
  const projectPiAgentsPath = ensureProjectAgentContext(options.cwd);
  ensureProjectSkills(options.cwd);

  const resourceLoader = new DefaultResourceLoader({
    cwd: options.cwd,
    agentDir: options.agentDir,
    noExtensions: false,
    noSkills: false,
    noPromptTemplates: true,
    noThemes: false,
    noContextFiles: false,
    extensionFactories: [
      {
        name: "persist-context",
        factory: persistContextExtension,
      },
      {
        name: "tool-offload",
        factory: toolOffloadExtension,
      },
      {
        name: "turn-compaction",
        factory: createTurnCompactionExtension(options.keepRecentTurns),
      },
      {
        name: "security-guard",
        factory: createSecurityGuardExtension({
          policy: options.securityPolicy,
          onConfirm: options.onConfirm,
        }),
      },
      ...BUILTIN_EXTENSIONS,
    ],
    agentsFilesOverride: (base) => {
      if (!existsSync(projectPiAgentsPath)) return base;
      const alreadyLoaded = base.agentsFiles.some((file) => file.path === projectPiAgentsPath);
      if (alreadyLoaded) return base;
      return {
        agentsFiles: [
          ...base.agentsFiles,
          { path: projectPiAgentsPath, content: readFileSync(projectPiAgentsPath, "utf8") },
        ],
      };
    },
    systemPromptOverride: () => `${options.systemPrompt}\n\n当前日期：${getLocalDateString()}`,
    appendSystemPromptOverride: () => [],
  });

  await resourceLoader.reload();
  return resourceLoader;
}
