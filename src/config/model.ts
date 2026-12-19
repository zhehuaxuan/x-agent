/**
 * config/model.ts —— 模型解析与运行时凭证注入
 */

import { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { builtinModels } from "@earendil-works/pi-ai/providers/all";
import { join } from "node:path";
import type { ModelConfig } from "./index.js";

/** 默认模型：provider/modelId。可用环境变量 PI_MODEL 覆盖，无需改代码。 */
export const DEFAULT_MODEL = "opencode-go/deepseek-v4.1-flash";

/**
 * 根据配置解析出模型对象；如果配置了 apiKey，还会创建一个带凭证的 ModelRuntime。
 *
 * - baseUrl：直接覆盖在模型对象上（SDK 请求时读取 model.baseUrl）。
 * - apiKey：通过 ModelRuntime.setRuntimeApiKey() 注入，不写盘、只作用于当前进程。
 */
export async function resolveModel(cfg: ModelConfig, agentDir: string) {
  const base = builtinModels().getModel(cfg.provider, cfg.id);
  if (!base) {
    throw new Error(`找不到模型 "${cfg.provider}/${cfg.id}"，请检查 provider/id 是否正确`);
  }

  const model = {
    ...base,
    ...(cfg.baseUrl ? { baseUrl: cfg.baseUrl } : {}),
    ...(cfg.contextWindow !== undefined ? { contextWindow: cfg.contextWindow } : {}),
    ...(cfg.maxTokens !== undefined ? { maxTokens: cfg.maxTokens } : {}),
  };
  if (!cfg.apiKey) return { model };

  const modelRuntime = await ModelRuntime.create({
    authPath: join(agentDir, "auth.json"),
    modelsPath: join(agentDir, "models.json"),
  });
  await modelRuntime.setRuntimeApiKey(cfg.provider, cfg.apiKey);
  return { model, modelRuntime };
}
