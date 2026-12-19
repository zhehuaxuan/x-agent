/**
 * config/index.ts —— 项目级配置加载与校验
 *
 * 读取配置文件：优先 `<cwd>/config.yaml`，其次 `<cwd>/.pi/config.yaml`，不存在时回退到 `src/resource/config.yaml`。
 * 启动时若 `<cwd>/.pi/config.yaml` 不存在，自动从 `src/resource/config.yaml` 复制一份默认模板。
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

/** 模型连接配置。provider/id 必填，apiKey/baseUrl/contextWindow/maxTokens 可选。 */
export interface ModelConfig {
  /** 模型提供方，例如 "opencode-go"。 */
  provider: string;
  /** 模型 id，例如 "deepseek-v4.1-flash"。 */
  id: string;
  /** API 密钥。留空则沿用环境变量 / auth.json。 */
  apiKey?: string;
  /** 自定义接口地址。留空则使用内置模型默认地址。 */
  baseUrl?: string;
  /** 可选：覆盖模型上下文窗口大小（tokens）。 */
  contextWindow?: number;
  /** 可选：覆盖模型单次最大输出上限（tokens）。 */
  maxTokens?: number;
}

/** Harness 熔断与预算默认配置（传 0 表示不限制）。 */
export interface HarnessConfig {
  /** 连续工具失败熔断阈值，默认 3 */
  maxConsecutiveToolErrors?: number;
  /** 连续相同调用死循环熔断阈值，默认 3 */
  maxRepeatedToolCalls?: number;
  /** 单次任务最大工具调用总步数，默认 100 */
  maxToolCalls?: number;
  /** 单次任务最大超时时间（毫秒），默认 300000 */
  timeoutMs?: number;
  /** 自动压缩触发阈值（(0, 1)，默认 0.8 表示上下文占用超过 80% 时触发压缩） */
  compactionThreshold?: number;
  /** 压缩时保留最近完整对话轮数（非负整数，默认 2 轮，其余更早历史压缩为摘要） */
  keepRecentTurns?: number;
  /** @deprecated 请改用 compactionThreshold（保留向后兼容） */
  compactionReserveRatio?: number;
}

/** 项目配置。 */
export interface AppConfig {
  model?: ModelConfig;
  /** 是否流式展示回复：true 逐字打印，false 等完整回复后一次性打印。默认 true。 */
  stream?: boolean;
  /** Harness 默认熔断配置 */
  harness?: HarnessConfig;
}

const CONFIG_FILENAME = "config.yaml";
const PROJECT_PI_DIR = ".pi";
const RESOURCE_CONFIG_PATH = fileURLToPath(new URL("../resource/config.yaml", import.meta.url));

/** 把 "provider/modelId" 拆成结构化配置。 */
export function parseModelRef(ref: string): ModelConfig {
  const slash = ref.indexOf("/");
  if (slash <= 0 || slash === ref.length - 1) {
    throw new Error(`模型格式应为 "provider/modelId"，当前为 "${ref}"`);
  }
  return { provider: ref.slice(0, slash), id: ref.slice(slash + 1) };
}

function optionalString(value: unknown, field: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") {
    throw new Error(`${CONFIG_FILENAME} 中的 "${field}" 必须是字符串`);
  }
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

function optionalNonNegativeInt(value: unknown, field: string): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new Error(`${CONFIG_FILENAME} 中的 "${field}" 必须是非负整数`);
  }
  return value;
}

function optionalPositiveInt(value: unknown, field: string): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    throw new Error(`${CONFIG_FILENAME} 中的 "${field}" 必须是正整数`);
  }
  return value;
}

function optionalReserveRatio(value: unknown, field: string): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > 0.5) {
    throw new Error(`${CONFIG_FILENAME} 中的 "${field}" 必须是 (0, 0.5] 之间的小数（如 0.2）`);
  }
  return value;
}

function optionalThreshold(value: unknown, field: string): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value >= 1) {
    throw new Error(`${CONFIG_FILENAME} 中的 "${field}" 必须是 (0, 1) 之间的小数（如 0.8）`);
  }
  return value;
}

function parseHarness(value: unknown): HarnessConfig {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${CONFIG_FILENAME} 中的 "harness" 必须是键值对象`);
  }
  const raw = value as Record<string, unknown>;
  return {
    maxConsecutiveToolErrors: optionalNonNegativeInt(
      raw.maxConsecutiveToolErrors,
      "harness.maxConsecutiveToolErrors",
    ),
    maxRepeatedToolCalls: optionalNonNegativeInt(
      raw.maxRepeatedToolCalls,
      "harness.maxRepeatedToolCalls",
    ),
    maxToolCalls: optionalNonNegativeInt(raw.maxToolCalls, "harness.maxToolCalls"),
    timeoutMs: optionalNonNegativeInt(raw.timeoutMs, "harness.timeoutMs"),
    compactionThreshold: optionalThreshold(raw.compactionThreshold, "harness.compactionThreshold"),
    keepRecentTurns: optionalNonNegativeInt(raw.keepRecentTurns, "harness.keepRecentTurns"),
    compactionReserveRatio: optionalReserveRatio(
      raw.compactionReserveRatio,
      "harness.compactionReserveRatio",
    ),
  };
}

function parseModel(value: unknown): ModelConfig {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed === "") {
      throw new Error(`${CONFIG_FILENAME} 中的 "model" 必须是非空字符串或对象`);
    }
    return parseModelRef(trimmed);
  }

  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${CONFIG_FILENAME} 中的 "model" 必须是字符串或键值对象`);
  }

  const raw = value as Record<string, unknown>;
  const provider = optionalString(raw.provider, "model.provider");
  const id = optionalString(raw.id, "model.id");
  if (!provider) {
    throw new Error(`${CONFIG_FILENAME} 中的 "model.provider" 必须是非空字符串`);
  }
  if (!id) {
    throw new Error(`${CONFIG_FILENAME} 中的 "model.id" 必须是非空字符串`);
  }

  return {
    provider,
    id,
    apiKey: optionalString(raw.apiKey, "model.apiKey"),
    baseUrl: optionalString(raw.baseUrl, "model.baseUrl"),
    contextWindow: optionalPositiveInt(raw.contextWindow, "model.contextWindow"),
    maxTokens: optionalPositiveInt(raw.maxTokens, "model.maxTokens"),
  };
}

/**
 * 确保 `<cwd>/.pi/config.yaml` 已初始化：
 * 若目标文件不存在，则从 `src/resource/config.yaml` 复制一份默认模板；
 * 若已存在则保持原样，不覆盖用户自定义内容。
 */
export function ensureProjectConfig(cwd: string): string {
  const piDir = join(cwd, PROJECT_PI_DIR);
  const targetPath = join(piDir, CONFIG_FILENAME);
  if (!existsSync(targetPath) && existsSync(RESOURCE_CONFIG_PATH)) {
    mkdirSync(piDir, { recursive: true });
    const template = readFileSync(RESOURCE_CONFIG_PATH, "utf8");
    try {
      // flag: "wx" 仅在文件不存在时创建，避免并发启动时互相覆盖。
      writeFileSync(targetPath, template, { encoding: "utf8", flag: "wx" });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  return targetPath;
}

/**
 * 读取配置文件：优先 `<cwd>/config.yaml`，其次 `<cwd>/.pi/config.yaml`，不存在时回退到 `src/resource/config.yaml`。
 *
 * @param cwd 项目根目录，通常是 process.cwd()
 * @throws 文件存在但格式非法时抛错
 */
export function loadConfig(cwd: string): AppConfig {
  const projectPiConfigPath = ensureProjectConfig(cwd);
  const cwdPath = join(cwd, CONFIG_FILENAME);
  const path = existsSync(cwdPath)
    ? cwdPath
    : existsSync(projectPiConfigPath)
      ? projectPiConfigPath
      : RESOURCE_CONFIG_PATH;
  if (!existsSync(path)) return {};

  const data = parse(readFileSync(path, "utf8"));
  if (data === null || data === undefined) return {};

  if (typeof data !== "object" || Array.isArray(data)) {
    throw new Error(`${CONFIG_FILENAME} 顶层必须是键值对象`);
  }

  const raw = data as Record<string, unknown>;
  const model = raw.model === undefined ? undefined : parseModel(raw.model);

  const stream = raw.stream;
  if (stream !== undefined && stream !== null && typeof stream !== "boolean") {
    throw new Error(`${CONFIG_FILENAME} 中的 "stream" 必须是 true 或 false`);
  }

  const harness = raw.harness === undefined ? undefined : parseHarness(raw.harness);

  return {
    ...(model ? { model } : {}),
    ...(typeof stream === "boolean" ? { stream } : {}),
    ...(harness ? { harness } : {}),
  };
}

export { DEFAULT_MODEL, resolveModel } from "./model.js";
