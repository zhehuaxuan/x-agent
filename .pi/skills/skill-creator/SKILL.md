---
name: skill-creator
description: 指导创建、结构化与完善 Pi Agent Skill（.pi/skills/<name>/SKILL.md）。当用户需要新建或修改一个技能包时使用。
---

# Skill Creator

用于帮助用户在当前项目中创建规范、可被 Pi Agent SDK 自动发现的 Skill。

## Skill 目录规范

- 项目级存放路径：`.pi/skills/<skill-name>/SKILL.md`
- 全局级存放路径：`~/.pi/agent/skills/<skill-name>/SKILL.md`

## SKILL.md 编写要求

1. **YAML Frontmatter（必须）**
   - `name`：小写字母、数字与连字符组成，必须与所在目录名 `<skill-name>` 一致。
   - `description`：清晰描述这个 Skill 的用途与适用场景（模型会根据它决定何时调用或匹配）。
2. **正文指令**
   - 明确说明执行步骤、输入输出要求、注意事项与边界条件。
   - 保持指令具体、可执行，避免空泛描述。

## 创建步骤

1. 先向用户确认新 Skill 的名称、触发场景与核心工作流。
2. 使用 `ls` / `find` 检查 `.pi/skills/` 下是否已有同名技能。
3. 使用 `write` 创建 `.pi/skills/<skill-name>/SKILL.md`。
4. 完成后提醒用户可以通过 `/skills` 命令查询并选中新创建的技能。
