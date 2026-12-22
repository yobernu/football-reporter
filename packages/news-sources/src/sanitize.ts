/**
 * Sanitization for untrusted feed content (NFR-SEC-009).
 *
 * RSS and Atom descriptions routinely carry markup, tracking pixels and occasionally script
 * tags. V1 stores and renders plain text only, so nothing here tries to keep "safe" HTML:
 * markup is removed outright at the ingestion boundary, before the text is stored, shown to
 * an administrator, or placed inside an AI prompt.
 */

/** Elements whose *contents* are code or styling, not readable text. */
const CODE_ELEMENTS =
  /<(script|style|template|noscript|iframe|object|embed)\b[^>]*>[\S\s]*?<\/\1>/gi;

/** An unclosed code element at the end of a truncated feed value. */
const UNTERMINATED_CODE_ELEMENT =
  /<(script|style|template|noscript|iframe|object|embed)\b[^>]*>[\S\s]*$/i;

/** Block-level tags that should become a space so words do not run together. */
const BLOCK_ELEMENTS = /<\/?(p|div|br|li|tr|h[1-6]|blockquote|section|article)\b[^>]*>/gi;

const ANY_TAG = /<[^>]*>/g;

/** HTML comments, including conditional comments. */
const COMMENTS = /<!--[\S\s]*?-->/g;

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  lsquo: "\u2018",
  rsquo: "\u2019",
  ldquo: "\u201C",
  rdquo: "\u201D",
};

const ENTITY = /&(#x?[\da-f]+|[a-z]+);/gi;

/** Control characters that have no place in a headline or excerpt. */
// oxlint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;

function decodeEntity(entity: string): string {
  if (entity.startsWith("#")) {
    const codePoint =
      entity.startsWith("#x") || entity.startsWith("#X")
        ? Number.parseInt(entity.slice(2), 16)
        : Number.parseInt(entity.slice(1), 10);

    // Reject anything outside the Unicode range, surrogates, and the C0/C1 control blocks.
    if (!Number.isFinite(codePoint) || codePoint <= 0 || codePoint > 0x10_ff_ff) {
      return "";
    }
    if (codePoint >= 0xd8_00 && codePoint <= 0xdf_ff) {
      return "";
    }
    return String.fromCodePoint(codePoint);
  }

  return NAMED_ENTITIES[entity.toLowerCase()] ?? "";
}

/**
 * Strips markup from a single untrusted feed value and returns readable plain text.
 *
 * Entities are decoded *after* tags are removed, and then any markup those entities produced
 * is removed as well, so an encoded `&lt;script&gt;` cannot survive one pass and reappear
 * as a tag in the stored text.
 */
export function sanitizeFeedText(raw: string | null | undefined): string {
  if (!raw) {
    return "";
  }

  let text = String(raw);

  for (let pass = 0; pass < 2; pass += 1) {
    text = text
      .replace(COMMENTS, " ")
      .replace(CODE_ELEMENTS, " ")
      .replace(UNTERMINATED_CODE_ELEMENT, " ")
      .replace(BLOCK_ELEMENTS, " ")
      .replace(ANY_TAG, " ");

    const decoded = text.replace(ENTITY, (_match, entity: string) => decodeEntity(entity));
    if (decoded === text) {
      break;
    }
    text = decoded;
  }

  return text.replace(CONTROL_CHARS, " ").replace(/\s+/g, " ").trim();
}

/** True when a value still contains markup after sanitization would have removed it. */
export function containsMarkup(raw: string | null | undefined): boolean {
  if (!raw) {
    return false;
  }
  return /<[a-z/!][^>]*>/i.test(raw);
}
