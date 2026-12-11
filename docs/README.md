# x-agent 代码文档

`x-agent` 是一个基于 Pi Agent SDK（`@earendil-works/pi-coding-agent`）构建的模块化 AI Agent，支持流式输出、上下文持久化与自动压缩、内置及自定义工具调用，并预留了面向评测与回归测试的 Harness 扩展底座。

## 文档导航

| 文档 | 内容说明 |
|---|---|
| [架构与核心流程](./architecture.md) | 目录分层、模块职责、流式事件处理与 OpenAI HTTP 请求映射 |
| [上下文与工具系统](./context-and-tools.md) | 上下文工程（`AGENTS.md`、日期与 KV Cache、持久化压缩）及工具注册与扩展 |
| [插件开发指南](./extension.md) | Pi 扩展插件的发现加载机制、编写示例与 41 个生命周期钩子全览 |
| [Harness 扩展指南](./harness.md) | `src/harness/` 隔离执行契约、轨迹采集与后续评测/护栏扩展方向 |

## 源码目录速览

```text
src/
├─ index.ts                     # 命令行 REPL 入口与展示层
├─ agent/                       # Agent 核心运行时（session.ts, chat.ts）
├─ context/                     # 上下文管理（loader.ts, session-manager.ts）
├─ config/                      # 配置加载与模型解析（index.ts, model.ts）
├─ tools/                       # 工具清单与自定义工具（get-current-time.ts, get-weather.ts）
├─ harness/                     # Harness 扩展底座（types.ts, index.ts）
├─ extensions/                  # 内置扩展插件（index.ts, persist-context.ts）
└─ resource/                    # 资源模板与本地配置（AGENTS.md, config.yaml, system-prompt.md, skills/）
```

## 交互式 CLI 命令

- `/help`：查看全部可用命令
- `/tools`：查看当前已注册并激活的工具清单
- `/skills [关键词]`：列出全部或按关键词筛选已加载的 Skills（含 `project` / `user` 来源）
- `/skills select [编号或名称]`：选中某个 Skill，后续提问自动附带 `/skill:<name>` 应用该技能
- `/skills clear`：取消当前选中的 Skill
- `/context`：查看当前 `persist-context` 扩展落盘的请求上下文路径及记录数
- `/history`：查看当前会话 ID、消息数、Token 占用与历史会话文件路径
- `/new`：开启全新持久化会话（分配新的 `sessionId` 并取消选中 Skill）
- `/exit` / `/quit`：退出程序

## 常用命令

```powershell
# 启动交互式命令行（推荐，自动注入 OpenCode 凭证）
powershell -NoProfile -ExecutionPolicy Bypass -File .\run.ps1

# 直接启动（已配置 src/resource/config.yaml 或环境变量时）
npm run dev

# TypeScript 类型检查
npm run typecheck
```
