/**
 * index.ts —— 命令行外壳
 *
 * 这里刻意不写任何 Agent 逻辑，只负责交互式输入输出：
 * 启动后进入 REPL，循环"读一行 → 交给 Agent → 流式打印回复"。
 *
 * Agent 能力全部来自 ./agent.ts，以后想换成 HTTP 服务、TUI 或桌面端，
 * 只需要替换这个文件，内核不用动。
 */

import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { chat, createChatAgent } from "./agent.js";

// 注意：NodeNext 模块解析下，TypeScript 源码里引用相对路径也要写 .js 后缀，
// 运行时由 tsx 负责映射回 .ts 文件。

const BANNER = "x-agent · 最小对话 Agent（/exit 退出）";

async function main() {
  // 建会话：整个进程只建一次，所有轮次共享同一份内存历史。
  const session = await createChatAgent();

  console.log(BANNER);
  console.log(`model: ${session.model?.provider}/${session.model?.id}`);

  // 自检：这里应该始终为空。如果不为空，说明 noTools 配置被改坏了，属于回归。
  if (session.getActiveToolNames().length > 0) {
    console.warn("警告：当前会话意外启用了工具：", session.getActiveToolNames());
  }

  try {
    // REPL：node:readline/promises 提供 await 版本的 question()。
    const rl = createInterface({ input: stdin, output: stdout });
    try {
      while (true) {
        let line: string;
        try {
          line = await rl.question("\n你 > ");
        } catch {
          // Ctrl+C 或 stdin 被关闭时 question() 会 reject，这里当作正常退出。
          break;
        }

        const input = line.trim();
        if (!input) continue; // 空行直接跳过
        if (input === "/exit" || input === "/quit") break;

        await ask(session, input);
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
 *   2. 把流式增量直接写到 stdout（打字机效果）
 *   3. 出错只打印消息、不抛出，避免一次请求失败把整个 REPL 打断
 */
async function ask(session: Awaited<ReturnType<typeof createChatAgent>>, input: string) {
  stdout.write("\nagent > ");
  try {
    await chat(session, input, (delta) => stdout.write(delta));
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
