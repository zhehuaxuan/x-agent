# AGENTS.md

这里是当前项目的上下文说明，供 Agent 在执行任务前了解项目背景与约定。

## 项目概览

- 项目名称：x-agent
- 技术栈：TypeScript + Node.js（ESM / NodeNext）+ Pi Agent SDK
- 常用命令：
  - 启动交互式命令行：`npm run dev`
  - 类型检查：`npm run typecheck`

## 工作约定

- 修改代码前先使用 `read` / `grep` / `ls` 等工具确认真实文件结构，不要凭猜测修改。
- 修改 TypeScript 代码后，运行 `npm run typecheck` 确认无类型错误。
- 涉及密钥、凭证的配置文件（如 `config.yaml`、`.env`）不要提交或打印明文密钥。
