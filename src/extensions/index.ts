/**
 * extensions/index.ts —— 内置扩展插件统一导出
 */

import type { InlineExtension } from "@earendil-works/pi-coding-agent";
import persistContextExtension from "./persist-context.js";

/** 随程序内置加载的扩展插件列表，通过 DefaultResourceLoader.extensionFactories 注入。 */
export const BUILTIN_EXTENSIONS: InlineExtension[] = [
  {
    name: "persist-context",
    factory: persistContextExtension,
  },
];

export { getContextLogDir, getContextLogPath, default as persistContextExtension } from "./persist-context.js";
