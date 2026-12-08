/**
 * agent.ts —— Agent 的最小内核
 *
 * 这个文件只做三件事：
 *   1. 选模型（provider/modelId）
 *   2. 建会话（限定资源、工具、状态）
 *   3. 发消息 / 收流式回复
 *
 * 读这个文件时，可以先记住 Pi SDK 的心智模型：
 *
 *   AgentSession  =  模型 + 系统提示词 + 消息历史 + 工具 + 资源
 *        │
 *        ├─ ModelRuntime     决定"用哪个模型、凭证从哪来"
 *        ├─ ResourceLoader   决定"系统提示词、扩展、技能从哪来"
 *        ├─ SessionManager   决定"消息历史存在哪"
 *        └─ SettingsManager  决定"压缩、重试等运行策略"
 *
 * createAgentSession() 在不传参数时会自动创建这些组件的默认实现：
 * 会读磁盘上的配置和会话、会启用 read/bash/edit/write 四个工具。
 * 我们这里逐项显式替换，得到一个"纯对话"的最小内核。
 */

import {
  createAgentSession,
  DefaultResourceLoader,
  getAgentDir,
  SessionManager,
  SettingsManager,
  type AgentSession,
} from "@earendil-works/pi-coding-agent";
// 内置模型目录（静态数据，不发网络请求）。需要自定义模型时可改为 ModelRuntime。
import { builtinModels } from "@earendil-works/pi-ai/providers/all";

/** 默认模型：provider/modelId。可用环境变量 PI_MODEL 覆盖，无需改代码。 */
export const DEFAULT_MODEL = "opencode-go/deepseek-v4.1-flash";

/**
 * 系统提示词。
 *
 * 注意这里没有写"你可以使用某某工具"：会话创建时已通过 noTools: "all" 关掉全部工具，
 * 提示词只约束角色和语言，不描述不存在的能力，减少模型"假装调用工具"的概率。
 */
export const DEFAULT_SYSTEM_PROMPT = `你是一个乐于助人的 AI 助手。
请用简体中文回答，除非用户使用其他语言。
回答要准确、直接、简洁。`;

/** createChatAgent() 的入参，所有字段都是可选的，默认值见函数内部。 */
export interface ChatAgentOptions {
  /** 系统提示词，默认 DEFAULT_SYSTEM_PROMPT */
  systemPrompt?: string;
  /** 模型引用，格式 "provider/modelId"，默认取环境变量 PI_MODEL 或 DEFAULT_MODEL */
  model?: string;
  /** 工作目录，默认 process.cwd() */
  cwd?: string;
}

/**
 * 把 "provider/modelId" 拆开，再到 Pi 的内置模型目录里查对应模型。
 *
 * 例："opencode-go/deepseek-v4.1-flash"
 *      provider = "opencode-go", modelId = "deepseek-v4.1-flash"
 */
function resolveModel(ref: string) {
  // "/" 之前是 provider，之后是模型 id；缺任何一段都视为格式错误。
  const slash = ref.indexOf("/");
  if (slash <= 0 || slash === ref.length - 1) {
    throw new Error(`模型格式应为 "provider/modelId"，当前为 "${ref}"`);
  }
  const provider = ref.slice(0, slash);
  const modelId = ref.slice(slash + 1);

  // builtinModels() 每次都返回一份全新的内置目录；getModel() 只查表，不发网络请求。
  const model = builtinModels().getModel(provider, modelId);
  if (!model) {
    throw new Error(`找不到模型 "${ref}"，请检查 provider/modelId 是否正确`);
  }
  return model;
}

/**
 * 创建一个"只能对话"的 Agent 会话：
 *   - 不启用任何工具（noTools: "all"）
 *   - 不加载扩展、技能、提示词模板、主题、上下文文件
 *   - 会话只保存在内存中，不落盘
 *
 * 返回的 AgentSession 自己维护多轮历史，直接反复调用 chat() 即可。
 * 用完必须调用 session.dispose() 释放资源。
 */
export async function createChatAgent(options: ChatAgentOptions = {}): Promise<AgentSession> {
  // cwd 是"项目级资源"的查找根目录。纯对话用不到，但 ResourceLoader 需要一个工作目录。
  const cwd = options.cwd ?? process.cwd();
  // agentDir 是 Pi 的全局配置目录，默认 ~/.pi/agent（auth.json / models.json / settings.json 都在这里）。
  const agentDir = getAgentDir();

  // 优先级：显式传参 > 环境变量 > 代码里的默认值。
  const systemPrompt = options.systemPrompt ?? DEFAULT_SYSTEM_PROMPT;
  const modelRef = options.model ?? process.env.PI_MODEL ?? DEFAULT_MODEL;

  // ── 1) 资源层：只保留"一个系统提示词"，其余全部关掉 ──────────────────────
  const resourceLoader = new DefaultResourceLoader({
    cwd,
    agentDir,
    // 下面五个开关相当于把默认的"发现式加载"全部拔掉：
    noExtensions: true, // 不加载扩展（扩展可以注册工具、命令、生命周期钩子）
    noSkills: true, // 不加载 skills
    noPromptTemplates: true, // 不加载提示词模板
    noThemes: true, // 不加载主题（对话场景用不到）
    noContextFiles: true, // 不读 AGENTS.md 之类的项目上下文文件
    // systemPromptOverride 是"替换"而不是"追加"：返回值就是最终的系统提示词。
    systemPromptOverride: () => systemPrompt,
    // 默认还会追加 APPEND_SYSTEM.md；这里强制返回空数组，避免被磁盘文件影响。
    appendSystemPromptOverride: () => [],
  });
  // reload() 才真正执行资源探测。即使开关全关，也必须调用一次，让 loader 进入就绪状态。
  await resourceLoader.reload();

  // ── 2) 会话层：把模型、工具、资源、状态组装成 AgentSession ───────────────
  const { session } = await createAgentSession({
    cwd,
    agentDir,
    model: resolveModel(modelRef),
    // 不开启思考链：最小对话不需要额外推理开销。
    // 如果换成支持思考的模型，可改为 "low" / "medium" / "high"。
    thinkingLevel: "off",
    // 关键开关：禁用全部工具。请求里不会出现工具定义，模型也就不可能发起工具调用。
    noTools: "all",
    resourceLoader,
    // 会话历史只放内存。改成 SessionManager.create(cwd) 就会持久化成 JSONL 文件。
    sessionManager: SessionManager.inMemory(cwd),
    settingsManager: SettingsManager.inMemory({
      // 关闭自动压缩：否则长对话达到阈值时，SDK 会自动多调一次模型做摘要。
      compaction: { enabled: false },
      // 保留自动重试：网络抖动 / 限流时最多重试 2 次，对体验更友好。
      retry: { enabled: true, maxRetries: 2 },
    }),
  });

  return session;
}

/**
 * 向会话发送一条用户消息，等这一轮跑完后返回完整回复文本。
 *
 * 参数：
 *   - session：createChatAgent() 创建的会话（多轮历史由它维护）
 *   - input：用户输入
 *   - onText：可选。传入时逐字回调流式增量，用于打字机效果
 */
export async function chat(
  session: AgentSession,
  input: string,
  onText?: (delta: string) => void,
): Promise<string> {
  // 订阅必须在 prompt() 之前建立，否则会漏掉开头几个增量。
  const unsubscribe = onText
    ? session.subscribe((event) => {
        // 会话事件很多（工具、压缩、重试……），这里只关心"助手消息的文本增量"。
        if (event.type === "message_update" && event.assistantMessageEvent.type === "text_delta") {
          onText(event.assistantMessageEvent.delta);
        }
      })
    : undefined;

  try {
    // prompt() 会一直等到本轮结束（包含自动重试）。prompt 内部自动把消息追加进历史。
    await session.prompt(input);
    // 流式增量只用于展示；最终文本以消息记录为准，避免自己拼接出现误差。
    return session.getLastAssistantText() ?? "";
  } finally {
    // 一定要退订，否则每轮都会多挂一个监听器，后续事件会被重复回调。
    unsubscribe?.();
  }
}
