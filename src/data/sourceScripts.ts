import type { SourceConfig } from "../types";

/**
 * Packaged builds intentionally ship with no built-in music sources.
 * Users import LX-compatible scripts from Settings after installation.
 */
export const BUILTIN_SOURCE_SCRIPTS: SourceConfig[] = [];
