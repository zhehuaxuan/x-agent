/**
 * agent/session.ts —— Agent 会话组装
 *
 * 负责将模型、系统提示词、上下文管理与工具列表组装为可运行的 AgentSession。
 */

import {
  createAgentSession,
  getAgentDir,
  type AgentSession,
} from "@earendil-works/pi-coding-agent";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DEFAULT_MODEL, loadConfig, parseModelRef, resolveModel, type ModelConfig } from "../config/index.js";
import {
  createContextResourceLoader,
  createContextSettings,
  createSessionManager,
  type ContextOptions,
} from "../harness/context/index.js";
import type { SecurityPolicy, UserInteractionHandler } from "../harness/security/index.js";
import { createAskUserTool, CUSTOM_TOOLS, DEFAULT_TOOLS } from "../tools/index.js";

const SYSTEM_PROMPT_PATH = fileURLToPath(new URL("../resource/system-prompt.md", import.meta.url));

/** 默认系统提示词（从 src/resource/system-prompt.md 读取）。 */
export const DEFAULT_SYSTEM_PROMPT = readFileSync(SYSTEM_PROMPT_PATH, "utf8").trim();

/** createChatAgent() 的入参，所有字段都是可选的，默认值见函数内部。 */
export interface ChatAgentOptions extends ContextOptions {
  /** 系统提示词，默认 DEFAULT_SYSTEM_PROMPT */
  systemPrompt?: string;
  /** 模型引用，格式 "provider/modelId"，默认取环境变量 PI_MODEL 或 DEFAULT_MODEL */
  model?: string;
  /** 工作目录，默认 process.cwd() */
  cwd?: string;
  /** 启用的工具名称列表，默认 DEFAULT_TOOLS */
  tools?: string[];
  /** 安全护栏策略（默认 DEFAULT_SECURITY_POLICY） */
  securityPolicy?: SecurityPolicy;
  /** 交互式确认与 ask_user 提问回调（由 TUI / Web 外壳注入） */
  interaction?: UserInteractionHandler;
}

/**
 * 创建一个支持上下文与工具调用的 Agent 会话：
 *   - 默认启用 SDK 全部内置工具 + 自定义工具（见 src/tools/index.ts）
 *   - 自动加载项目上下文文件（.pi/AGENTS.md 等）与按天粒度的本地日期
 *   - 默认持久化会话到磁盘并自动延续最近上下文，支持长对话自动压缩
 *
 * 用完必须调用 session.dispose() 释放资源。
 */
export async function createChatAgent(options: ChatAgentOptions = {}): Promise<AgentSession> {
  const cwd = options.cwd ?? process.cwd();
  const agentDir = getAgentDir();
  const config = loadConfig(cwd);
  const systemPrompt = options.systemPrompt ?? DEFAULT_SYSTEM_PROMPT;

  // 模型来源优先级：显式传参 > 环境变量 > config.yaml > 代码里的默认值。
  const modelConfig: ModelConfig = options.model
    ? parseModelRef(options.model)
    : process.env.PI_MODEL
      ? parseModelRef(process.env.PI_MODEL)
      : (config.model ?? parseModelRef(DEFAULT_MODEL));

  const { model, modelRuntime } = await resolveModel(modelConfig, agentDir);

  const resourceLoader = await createContextResourceLoader({
    cwd,
    agentDir,
    systemPrompt,
    keepRecentTurns: config.harness?.keepRecentTurns,
    securityPolicy: options.securityPolicy,
    onConfirm: options.interaction?.confirm,
  });
  const sessionManager = createSessionManager(cwd, {
    continueSession: options.continueSession,
    inMemory: options.inMemory,
  });
  const compactionThreshold =
    config.harness?.compactionThreshold ??
    (config.harness?.compactionReserveRatio !== undefined
      ? 1 - config.harness.compactionReserveRatio
      : undefined);
  const settingsManager = createContextSettings(model, compactionThreshold);

  const { session } = await createAgentSession({
    cwd,
    agentDir,
    model,
    modelRuntime,
    thinkingLevel: "off",
    tools: options.tools ?? DEFAULT_TOOLS,
    customTools: [...CUSTOM_TOOLS, createAskUserTool(options.interaction?.askUser)],
    resourceLoader,
    sessionManager,
    settingsManager,
  });

  return session;
}
