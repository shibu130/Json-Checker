// See AGENTS.md §6 — flatten/rebuild nested JSON semantics.
import type { JsonValue } from '../models/session';

/**
 * Flattens a nested JSON object into a map of dotted-path keys to string
 * values. Only string leaves are collected — numbers, booleans and nulls are
 * not translatable and are copied verbatim when rebuilding.
 *
 * Example:
 *   { menu: { home: { title: 'Home' } } } -> { 'menu.home.title': 'Home' }
 */
export function flattenJson(
  value: JsonValue,
  prefix = '',
  out: Record<string, string> = {},
): Record<string, string> {
  if (typeof value === 'string') {
    out[prefix === '' ? 'root' : prefix] = value;
    return out;
  }
  if (value === null || typeof value !== 'object') {
    return out; // number | boolean | null — not translatable
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      flattenJson(item, prefix === '' ? `${index}` : `${prefix}.${index}`, out);
    });
    return out;
  }
  for (const key of Object.keys(value)) {
    flattenJson(
      value[key],
      prefix === '' ? key : `${prefix}.${key}`,
      out,
    );
  }
  return out;
}

/**
 * Rebuilds a nested JSON object from a translation map, mirroring the
 * structure of the source template. String leaves are replaced by their
 * translation when one exists (non-empty); otherwise the source value is kept.
 */
export function translateTemplate(
  template: JsonValue,
  flat: Record<string, string>,
  prefix = '',
): JsonValue {
  if (typeof template === 'string') {
    const path = prefix === '' ? 'root' : prefix;
    const translated = flat[path];
    return translated !== undefined && translated !== '' ? translated : template;
  }
  if (Array.isArray(template)) {
    return template.map((item, index) =>
      translateTemplate(item, flat, prefix === '' ? `${index}` : `${prefix}.${index}`),
    );
  }
  if (template !== null && typeof template === 'object') {
    const out: { [key: string]: JsonValue } = {};
    for (const key of Object.keys(template)) {
      out[key] = translateTemplate(
        template[key],
        flat,
        prefix === '' ? key : `${prefix}.${key}`,
      );
    }
    return out;
  }
  return template;
}

/**
 * Builds the editable draft for one language: mirrors the source template's
 * structure, replaces translated string leaves with their translation, and
 * shows untranslated leaves as empty strings. Non-string leaves (numbers,
 * booleans, null) are copied as-is since they are not translatable.
 *
 * Unlike `translateTemplate`, missing translations stay blank instead of
 * falling back to the source value, so flattening the draft round-trips to
 * the same translation map without accidentally filling in English text.
 */
export function renderTranslatedDraft(
  template: JsonValue,
  flat: Record<string, string>,
  prefix = '',
): JsonValue {
  if (typeof template === 'string') {
    const path = prefix === '' ? 'root' : prefix;
    const translated = flat[path];
    return translated !== undefined && translated !== '' ? translated : '';
  }
  if (Array.isArray(template)) {
    return template.map((item, index) =>
      renderTranslatedDraft(item, flat, prefix === '' ? `${index}` : `${prefix}.${index}`),
    );
  }
  if (template !== null && typeof template === 'object') {
    const out: { [key: string]: JsonValue } = {};
    for (const key of Object.keys(template)) {
      out[key] = renderTranslatedDraft(
        template[key],
        flat,
        prefix === '' ? key : `${prefix}.${key}`,
      );
    }
    return out;
  }
  return template;
}

/**
 * Renders a nested JSON value as indented draft text (keys without quotes,
 * string values quoted), for readable final-output previews.
 */
export function renderTree(value: JsonValue, prefix = ''): string {
  if (value === null || typeof value !== 'object') {
    return `${prefix}${JSON.stringify(value)}`;
  }
  const lines: string[] = [];
  for (const [key, child] of Object.entries(value)) {
    if (child !== null && typeof child === 'object') {
      lines.push(`${prefix}${key}`);
      lines.push(renderTree(child, `${prefix}  `));
    } else {
      lines.push(`${prefix}${key}: ${JSON.stringify(child ?? '')}`);
    }
  }
  return lines.join('\n');
}

/**
 * Sets a value at a key path inside a parsed JSON object. `segments` are the
 * actual key names (e.g. `['home', 'title']` for nesting, `['home.title']` for
 * a literal dotted key), so flat dotted keys are never confused with nesting.
 */
export function setPath(
  target: Record<string, JsonValue>,
  segments: string[],
  value: JsonValue,
): void {
  let node: Record<string, JsonValue> | JsonValue[] = target;
  for (let p = 0; p < segments.length - 1; p++) {
    if (Array.isArray(node)) {
      node = node[Number(segments[p])] as Record<string, JsonValue> | JsonValue[];
      continue;
    }
    const container = node as Record<string, JsonValue>;
    let next = container[segments[p]];
    if (next === undefined || next === null || typeof next !== 'object') {
      next = /^\d+$/.test(segments[p + 1]) ? [] : {};
      container[segments[p]] = next;
    }
    node = next as Record<string, JsonValue> | JsonValue[];
  }
  const last = segments[segments.length - 1];
  if (Array.isArray(node)) {
    (node as JsonValue[])[Number(last)] = value;
  } else {
    (node as Record<string, JsonValue>)[last] = value;
  }
}
