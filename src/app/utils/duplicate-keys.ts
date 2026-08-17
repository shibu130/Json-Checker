// See AGENTS.md §7 — path-based duplicate key detection.
import type { JsonValue } from '../models/session';

/**
 * Scans raw JSON text for keys that appear more than once inside the same
 * object. `JSON.parse` silently keeps the last value, so duplicate keys are
 * otherwise invisible.
 *
 * Key paths are tracked as segment arrays (e.g. `['home', 'title']` for
 * nesting, `['home.title']` for a literal dotted key) so the two can never be
 * confused when applying chosen values back.
 */

interface KeyOccurrence {
  /** Actual key segments walked from the root (unambiguous). */
  segments: string[];
  /** Index of the ':' that follows the key string. */
  colonIndex: number;
}

/** Walks the text (assumed valid JSON) and reports every object key. */
function scanKeys(text: string): KeyOccurrence[] {
  const occurrences: KeyOccurrence[] = [];
  const stack: { segments: string[]; isArray: boolean; index: number }[] = [];
  let pendingSegments: string[] | null = null;
  let i = 0;
  const n = text.length;

  const isWhitespace = (ch: string): boolean =>
    ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';
  const skipWhitespace = (): void => {
    while (i < n && isWhitespace(text[i])) {
      i++;
    }
  };
  const skipLiteral = (): void => {
    while (
      i < n &&
      !isWhitespace(text[i]) &&
      text[i] !== ',' &&
      text[i] !== '}' &&
      text[i] !== ']'
    ) {
      i++;
    }
  };
  const readString = (): string => {
    i++;
    let out = '';
    while (i < n) {
      const ch = text[i];
      if (ch === '\\') {
        if (i + 1 < n) {
          out += text[i + 1];
          i += 2;
        } else {
          i++;
        }
      } else if (ch === '"') {
        i++;
        break;
      } else {
        out += ch;
        i++;
      }
    }
    return out;
  };
  const arrayElementSegments = (): string[] | null => {
    const top = stack[stack.length - 1];
    return top && top.isArray ? [...top.segments, String(top.index)] : null;
  };

  while (i < n) {
    skipWhitespace();
    if (i >= n) {
      break;
    }
    const ch = text[i];

    if (ch === '"') {
      const value = readString();
      skipWhitespace();
      if (text[i] === ':') {
        const top = stack[stack.length - 1];
        const base = top && !top.isArray ? top.segments : [];
        pendingSegments = [...base, value];
        occurrences.push({ segments: pendingSegments, colonIndex: i });
      }
      continue;
    }
    if (ch === '{') {
      stack.push({
        segments: pendingSegments ?? arrayElementSegments() ?? [],
        isArray: false,
        index: 0,
      });
      pendingSegments = null;
      i++;
      continue;
    }
    if (ch === '[') {
      stack.push({
        segments: pendingSegments ?? arrayElementSegments() ?? [],
        isArray: true,
        index: 0,
      });
      pendingSegments = null;
      i++;
      continue;
    }
    if (ch === '}') {
      if (stack.length > 0 && !stack[stack.length - 1].isArray) {
        stack.pop();
      }
      i++;
      continue;
    }
    if (ch === ']') {
      if (stack.length > 0 && stack[stack.length - 1].isArray) {
        stack.pop();
      }
      i++;
      continue;
    }
    if (ch === ',') {
      const top = stack[stack.length - 1];
      if (top && top.isArray) {
        top.index++;
      }
      i++;
      continue;
    }
    if (ch === ':') {
      i++;
      continue;
    }
    skipLiteral();
  }
  return occurrences;
}

function groupKey(segments: string[]): string {
  return JSON.stringify(segments);
}

function displayPath(segments: string[]): string {
  return segments.join('.');
}

/** Maps key path -> number of occurrences. */
export function findDuplicateKeys(text: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const occurrence of scanKeys(text)) {
    const key = groupKey(occurrence.segments);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

/** Dotted paths of keys that appear more than once, sorted. */
export function duplicateKeyPaths(text: string): string[] {
  return [...findDuplicateKeys(text).entries()]
    .filter(([, count]) => count > 1)
    .map(([key]) => displayPath(JSON.parse(key) as string[]))
    .sort();
}

/** One duplicated key with every value it had, in file order. */
export interface DuplicateKeyChoice {
  /** Display path (segments joined with '.'). */
  path: string;
  /** Unambiguous key segments, for applying the chosen value. */
  segments: string[];
  /** Every value the key had, in file order. */
  values: JsonValue[];
  /** The value currently kept (starts as the last value, like JSON.parse). */
  chosen: JsonValue;
  /** True once the user has explicitly picked a value to keep (the fix). */
  resolved: boolean;
}

/** Duplicated keys with their values, so the user can pick which to keep. */
export function duplicateKeyChoices(text: string): DuplicateKeyChoice[] {
  const byPath = new Map<string, DuplicateKeyChoice>();
  for (const occurrence of scanKeys(text)) {
    const key = groupKey(occurrence.segments);
    const span = valueSpanAfterColon(text, occurrence.colonIndex);
    if (span === null) {
      continue;
    }
    let value: JsonValue;
    try {
      value = JSON.parse(text.slice(span[0], span[1])) as JsonValue;
    } catch {
      continue;
    }
    const existing = byPath.get(key);
    if (existing) {
      existing.values.push(value);
    } else {
      byPath.set(key, {
        path: displayPath(occurrence.segments),
        segments: occurrence.segments,
        values: [value],
        chosen: value,
        resolved: false,
      });
    }
  }
  return [...byPath.values()]
    .filter((choice) => choice.values.length > 1)
    .map((choice) => ({
      ...choice,
      // Default to the last value — that is what JSON.parse would keep.
      chosen: choice.values[choice.values.length - 1],
    }));
}

/** [start, end) of the JSON value that follows ':' at colonIndex, or null. */
function valueSpanAfterColon(text: string, colonIndex: number): [number, number] | null {
  let i = colonIndex + 1;
  while (i < text.length && isWhitespaceChar(text[i])) {
    i++;
  }
  if (i >= text.length) {
    return null;
  }
  const start = i;
  const ch = text[i];
  if (ch === '"') {
    i++;
    while (i < text.length) {
      if (text[i] === '\\') {
        i += 2;
      } else if (text[i] === '"') {
        i++;
        break;
      } else {
        i++;
      }
    }
    return [start, i];
  }
  if (ch === '{' || ch === '[') {
    const close = ch === '{' ? '}' : ']';
    let depth = 0;
    let inString = false;
    for (; i < text.length; i++) {
      const c = text[i];
      if (inString) {
        if (c === '\\') {
          i++;
        } else if (c === '"') {
          inString = false;
        }
      } else if (c === '"') {
        inString = true;
      } else if (c === ch) {
        depth++;
      } else if (c === close) {
        depth--;
        if (depth === 0) {
          i++;
          break;
        }
      }
    }
    return [start, i];
  }
  while (
    i < text.length &&
    !isWhitespaceChar(text[i]) &&
    text[i] !== ',' &&
    text[i] !== '}' &&
    text[i] !== ']'
  ) {
    i++;
  }
  return [start, i];
}

function isWhitespaceChar(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';
}
