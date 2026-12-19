/**
 * extensions/index.ts —— 开发者自定义扩展插件统一导出
 *
 * 本目录预留给开发者进行二次开发扩展（默认内置的 Harness 上下文能力位于 `src/harness/context/`）。
 * 在此导出到 `BUILTIN_EXTENSIONS` 的插件会通过 `DefaultResourceLoader.extensionFactories` 自动挂载；
 * 也可以直接将外部插件放到 `<cwd>/.pi/extensions/` 下由 SDK 自动发现加载。
 */

import type { InlineExtension } from "@earendil-works/pi-coding-agent";

/** 开发者自定义内置扩展插件列表（默认为空）。 */
export const BUILTIN_EXTENSIONS: InlineExtension[] = [];
