const LEAKED_TAGS =
  'tour_card|tour-card|tour_cards|tour_id|slot_id|card|cards|data|tool_call|tool_code|function_call|function_calls|thought|thinking|reasoning';

const NON_FENCE = '(?:(?!```)[\\s\\S])*?';

const LEAKED_FENCE_RE = new RegExp(
  '```(?:xml|html|json)?\\s*' +
    NON_FENCE +
    '(?:<(?:' +
    LEAKED_TAGS +
    ')\\b|"(?:tour_id|slot_id)")' +
    NON_FENCE +
    '```',
  'gi'
);

const LEAKED_UNCLOSED_FENCE_RE = new RegExp(
  '```(?:xml|html|json)?\\s*' +
    NON_FENCE +
    '(?:<(?:' +
    LEAKED_TAGS +
    ')\\b|"(?:tour_id|slot_id)")(?:(?!```)[\\s\\S])*$',
  'gi'
);

const LEAKED_BLOCK_RE = new RegExp(
  `<(${LEAKED_TAGS})\\b[^>]*>[\\s\\S]*?<\\/\\1\\s*>`,
  'gi'
);

const LEAKED_UNCLOSED_BLOCK_RE = new RegExp(
  `<(?:${LEAKED_TAGS})\\b[\\s\\S]*$`,
  'gi'
);

const LEAKED_ORPHAN_TAG_RE = new RegExp(
  `<\\/?(?:${LEAKED_TAGS})\\b[^>]*>`,
  'gi'
);

/**
 * Defense-in-depth sanitizer for AI assistant messages displayed in ChatWidget.
 * Strips leaked pseudo-XML/HTML/JSON tour cards or internal tool markup while
 * preserving normal Vietnamese text and comparisons such as "< 24 giờ".
 */
export function sanitizeAssistantText(raw: string): string {
  if (!raw) return '';
  let cleaned = raw.replace(LEAKED_FENCE_RE, '');
  cleaned = cleaned.replace(LEAKED_UNCLOSED_FENCE_RE, '');
  let prev = '';
  while (prev !== cleaned) {
    prev = cleaned;
    cleaned = cleaned.replace(LEAKED_BLOCK_RE, '');
  }
  cleaned = cleaned.replace(LEAKED_UNCLOSED_BLOCK_RE, '');
  cleaned = cleaned.replace(LEAKED_ORPHAN_TAG_RE, '');
  cleaned = cleaned.replace(/^[ \t]*\*[ \t]+/gm, '• ');
  cleaned = cleaned.replace(/[ \t]+\n/g, '\n');
  cleaned = cleaned.replace(/\n{3,}/g, '\n\n');
  return cleaned.trim();
}
