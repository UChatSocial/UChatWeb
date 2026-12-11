export const RICH_TEXT_TOKEN_REGEX =
  /\[(\/?)(b|i|u|s|color)(?:=(#[0-9A-Fa-f]{6}))?\]/gi;

const STRICT_HEX_COLOR_REGEX = /^#[0-9A-Fa-f]{6}$/;
const URL_SPLIT_REGEX = /(https?:\/\/[^\s<]+)/g;

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Strips all supported Android BBCode-style rich-text tags for single-line previews
 * (sidebar conversation list, reply quotes, starred previews, browser notifications).
 */
export function stripRichFormatting(rawText: string | null | undefined): string {
  if (!rawText || typeof rawText !== 'string') return '';
  return rawText.replace(
    /\[(\/?)(b|i|u|s|color)(?:=#[0-9A-Fa-f]{6})?\]/gi,
    ''
  );
}

interface ActiveFormatState {
  boldDepth: number;
  italicDepth: number;
  underlineDepth: number;
  strikeDepth: number;
  colorStack: string[];
}

function applyFormatStyles(el: HTMLElement, state: ActiveFormatState, isLink: boolean): void {
  if (state.boldDepth > 0) {
    el.style.fontWeight = '700';
  }
  if (state.italicDepth > 0) {
    el.style.fontStyle = 'italic';
  }

  const decorations: string[] = [];
  if (state.underlineDepth > 0 || isLink) {
    decorations.push('underline');
  }
  if (state.strikeDepth > 0) {
    decorations.push('line-through');
  }
  if (decorations.length > 0) {
    el.style.textDecoration = decorations.join(' ');
  }

  const activeColor = state.colorStack[state.colorStack.length - 1];
  if (activeColor && STRICT_HEX_COLOR_REGEX.test(activeColor)) {
    el.style.color = activeColor;
  }
}

function appendTextSegment(
  parent: HTMLElement,
  segment: string,
  state: ActiveFormatState
): void {
  if (!segment) return;

  const parts = segment.split(URL_SPLIT_REGEX);
  for (const part of parts) {
    if (!part) continue;

    if (
      (part.startsWith('http://') || part.startsWith('https://')) &&
      isSafeHttpUrl(part)
    ) {
      const link = document.createElement('a');
      link.href = part;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.className =
        'underline decoration-[#118746]/60 underline-offset-2 hover:text-[#0B6633] dark:decoration-[#25D366]/60 dark:hover:text-[#6FF2A0]';
      link.textContent = part;
      applyFormatStyles(link, state, true);
      parent.appendChild(link);
      continue;
    }

    const span = document.createElement('span');
    span.textContent = part;
    applyFormatStyles(span, state, false);
    parent.appendChild(span);
  }
}

/**
 * Safe DOM renderer for UChat Android BBCode-style rich text formatting.
 * Supports nested [b], [i], [u], [s], and [color=#RRGGBB] tags using `textContent`
 * exclusively (never `innerHTML`) to prevent XSS.
 */
export function renderRichText(containerEl: HTMLElement, rawText: string): void {
  containerEl.textContent = '';
  containerEl.style.whiteSpace = 'pre-wrap';

  if (!rawText) return;

  const state: ActiveFormatState = {
    boldDepth: 0,
    italicDepth: 0,
    underlineDepth: 0,
    strikeDepth: 0,
    colorStack: [],
  };

  const regex = new RegExp(RICH_TEXT_TOKEN_REGEX.source, 'gi');
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(rawText)) !== null) {
    if (match.index > lastIndex) {
      appendTextSegment(containerEl, rawText.slice(lastIndex, match.index), state);
    }

    const isClosing = match[1] === '/';
    const tag = match[2].toLowerCase();
    const colorArg = match[3];

    if (tag === 'color') {
      if (isClosing) {
        // Ignore [ /color=#RRGGBB ] if someone attached an arg to a closing tag,
        // or pop stack for valid [/color]
        if (!colorArg && state.colorStack.length > 0) {
          state.colorStack.pop();
        } else if (colorArg) {
          // Malformed closing tag with value -> render literally
          appendTextSegment(containerEl, match[0], state);
        }
      } else if (colorArg && STRICT_HEX_COLOR_REGEX.test(colorArg)) {
        state.colorStack.push(colorArg);
      } else {
        // Opening [color] without valid 6-digit hex -> render literally
        appendTextSegment(containerEl, match[0], state);
      }
    } else if (colorArg) {
      // Non-color tag with =#RRGGBB is invalid -> render literally
      appendTextSegment(containerEl, match[0], state);
    } else if (tag === 'b') {
      state.boldDepth = isClosing ? Math.max(0, state.boldDepth - 1) : state.boldDepth + 1;
    } else if (tag === 'i') {
      state.italicDepth = isClosing ? Math.max(0, state.italicDepth - 1) : state.italicDepth + 1;
    } else if (tag === 'u') {
      state.underlineDepth = isClosing
        ? Math.max(0, state.underlineDepth - 1)
        : state.underlineDepth + 1;
    } else if (tag === 's') {
      state.strikeDepth = isClosing ? Math.max(0, state.strikeDepth - 1) : state.strikeDepth + 1;
    }

    lastIndex = regex.lastIndex;
  }

  if (lastIndex < rawText.length) {
    appendTextSegment(containerEl, rawText.slice(lastIndex), state);
  }
}
