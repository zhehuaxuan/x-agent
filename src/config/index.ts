/**
 * config/index.ts —— 项目级配置加载与校验
 *
 * 读取配置文件：优先 `<cwd>/config.yaml`，不存在时回退到 `src/resource/config.yaml`。
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

/** 模型连接配置。provider/id 必填，apiKey/baseUrl 可选。 */
export interface ModelConfig {
  /** 模型提供方，例如 "opencode-go"。 */
  provider: string;
  /** 模型 id，例如 "deepseek-v4.1-flash"。 */
  id: string;
  /** API 密钥。留空则沿用环境变量 / auth.json。 */
  apiKey?: string;
  /** 自定义接口地址。留空则使用内置模型默认地址。 */
  baseUrl?: string;
}

/** 项目配置。 */
export interface AppConfig {
  model?: ModelConfig;
  /** 是否流式展示回复：true 逐字打印，false 等完整回复后一次性打印。默认 true。 */
  stream?: boolean;
}

const CONFIG_FILENAME = "config.yaml";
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
  };
}

/**
 * 读取配置文件：优先 `<cwd>/config.yaml`，不存在时回退到 `src/resource/config.yaml`。
 *
 * @param cwd 项目根目录，通常是 process.cwd()
 * @throws 文件存在但格式非法时抛错
 */
export function loadConfig(cwd: string): AppConfig {
  const cwdPath = join(cwd, CONFIG_FILENAME);
  const path = existsSync(cwdPath) ? cwdPath : RESOURCE_CONFIG_PATH;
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

  return {
    ...(model ? { model } : {}),
    ...(typeof stream === "boolean" ? { stream } : {}),
  };
}

export { DEFAULT_MODEL, resolveModel } from "./model.js";
