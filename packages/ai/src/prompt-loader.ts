import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { AITask } from "./types";

export const UNTRUSTED_OPEN = "<<<UNTRUSTED_SOURCE_CONTENT>>>";
export const UNTRUSTED_CLOSE = "<<<END_UNTRUSTED_SOURCE_CONTENT>>>";

/** Sequences that could let source text escape its data block or impersonate the system. */
const DELIMITER_LOOKALIKE = /<{2,}\/?\s*[a-z_ ]*untrusted[a-z_ ]*\s*>{2,}/gi;
const ROLE_INJECTION = /^\s*(system|assistant|developer|user)\s*:/gim;

/**
 * Neutralizes third-party text before it is embedded in a prompt.
 * Strips delimiter lookalikes and role prefixes, collapses whitespace, and bounds the length.
 */
export function sanitizeUntrustedText(raw: string | null | undefined, maxLength = 1_500): string {
  if (!raw) {
    return "";
  }
  const cleaned = raw
    .replace(DELIMITER_LOOKALIKE, " ")
    .replace(/<{3,}|>{3,}/g, " ")
    .replace(ROLE_INJECTION, " ")
    .replace(/```/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return cleaned.length <= maxLength ? cleaned : `${cleaned.slice(0, maxLength).trimEnd()}...`;
}

/** Wraps already-sanitized third-party text in explicit untrusted-data delimiters. */
export function wrapUntrusted(blocks: ReadonlyArray<{ label: string; text: string }>): string {
  const body = blocks
    .map((block) => `${block.label}\n${sanitizeUntrustedText(block.text)}`)
    .join("\n\n");
  return `${UNTRUSTED_OPEN}\n${body}\n${UNTRUSTED_CLOSE}`;
}

/** Replaces `{{name}}` placeholders in a single non-recursive pass. */
export function renderPromptTemplate(
  template: string,
  variables: Readonly<Record<string, string>>,
): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, key: string) => {
    const value = variables[key];
    return value === undefined ? match : value;
  });
}

function defaultPromptsDir(): string {
  return process.env.PROMPTS_DIR ?? resolve(import.meta.dirname, "../../../prompts");
}

const templateCache = new Map<string, string>();

/** Loads a versioned prompt template from `prompts/<task>/<version>.md`, with caching. */
export async function loadPromptTemplate(
  task: AITask,
  version = "v1",
  promptsDir = defaultPromptsDir(),
): Promise<string> {
  const path = resolve(promptsDir, task, `${version}.md`);
  const cached = templateCache.get(path);
  if (cached !== undefined) {
    return cached;
  }
  const contents = await readFile(path, "utf8");
  templateCache.set(path, contents);
  return contents;
}

/** Clears the prompt cache; used by tests and prompt hot-reloading. */
export function clearPromptCache(): void {
  templateCache.clear();
}
