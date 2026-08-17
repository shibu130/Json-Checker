import { describe, expect, it } from 'vitest';
import {
  flattenJson,
  renderTranslatedDraft,
  renderTree,
  setPath,
  translateTemplate,
} from './json-flatten';
import type { JsonValue } from '../models/session';

describe('flattenJson', () => {
  it('flattens nested objects into dotted keys', () => {
    const flat = flattenJson({
      menu: { home: { title: 'Home', subtitle: 'Welcome' } },
      ok: 'OK',
    });
    expect(flat).toEqual({
      'menu.home.title': 'Home',
      'menu.home.subtitle': 'Welcome',
      ok: 'OK',
    });
  });

  it('ignores non-string leaves', () => {
    const flat = flattenJson({
      count: 5,
      flag: true,
      none: null,
      arr: [{ a: 'x' }],
    });
    expect(flat).toEqual({ 'arr.0.a': 'x' });
  });

  it('handles an array at the root', () => {
    const flat = flattenJson(['one', 'two']);
    expect(flat).toEqual({ '0': 'one', '1': 'two' });
  });
});

describe('translateTemplate', () => {
  it('rebuilds nested structure with translations and falls back to source', () => {
    const source = { menu: { home: { title: 'Home', subtitle: 'Welcome' } }, count: 3 };
    const translated = translateTemplate(source, { 'menu.home.title': 'Inicio' });
    expect(translated).toEqual({
      menu: { home: { title: 'Inicio', subtitle: 'Welcome' } },
      count: 3,
    });
  });

  it('keeps the source value when the translation is empty', () => {
    const source = { hello: 'Hello' };
    const translated = translateTemplate(source, { hello: '' });
    expect(translated).toEqual({ hello: 'Hello' });
  });
});

describe('renderTranslatedDraft', () => {
  it('mirrors the source structure with translations and blanks for missing', () => {
    const source = { menu: { home: { title: 'Home', subtitle: 'Welcome' } }, count: 3 };
    const draft = renderTranslatedDraft(source, { 'menu.home.title': 'Inicio' });
    expect(draft).toEqual({
      menu: { home: { title: 'Inicio', subtitle: '' } },
      count: 3,
    });
  });

  it('round-trips through flattenJson back to the same translation map', () => {
    const source = { a: { b: 'B' }, c: 'C' };
    const flat = { 'a.b': 'Bé', c: 'Cé' };
    const draft = renderTranslatedDraft(source, flat);
    expect(flattenJson(draft as never)).toEqual(flat);
  });

  it('keeps blank entries for untranslated strings', () => {
    const source = { hello: 'Hello', bye: 'Bye' };
    const draft = renderTranslatedDraft(source, { bye: 'Adiós' });
    expect(draft).toEqual({ hello: '', bye: 'Adiós' });
  });
});

describe('setPath', () => {
  it('sets a nested value by segments', () => {
    const obj: Record<string, JsonValue> = { a: { b: 1 } };
    setPath(obj, ['a', 'b'], 2);
    expect(obj['a']).toEqual({ b: 2 });
  });

  it('sets a literal dotted key without treating it as nesting', () => {
    const obj: Record<string, JsonValue> = { 'a.b': 'x' };
    setPath(obj, ['a.b'], 'y');
    expect(obj['a.b']).toBe('y');
  });

  it('creates intermediate containers when missing', () => {
    const obj: Record<string, JsonValue> = {};
    setPath(obj, ['a', 'b', 'c'], 'v');
    expect(obj['a']).toEqual({ b: { c: 'v' } });
  });
});

describe('renderTree', () => {
  it('renders nested values as indented draft text', () => {
    expect(renderTree({ a: { b: 'x' }, c: 1 })).toBe('a\n  b: "x"\nc: 1');
  });
});
