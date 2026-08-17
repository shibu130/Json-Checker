import { describe, expect, it } from 'vitest';
import { duplicateKeyChoices, duplicateKeyPaths, findDuplicateKeys } from './duplicate-keys';

describe('findDuplicateKeys', () => {
  it('detects duplicate keys in the same object', () => {
    // Internal map is keyed by unambiguous segment arrays.
    expect(findDuplicateKeys('{"a": 1, "a": 2}').get('["a"]')).toBe(2);
    expect(duplicateKeyPaths('{"a": 1, "a": 2}')).toEqual(['a']);
  });

  it('detects duplicate nested keys', () => {
    expect(duplicateKeyPaths('{"menu": {"x": 1}, "menu": {"y": 2}}')).toEqual(['menu']);
  });

  it('does not flag the same key in different objects', () => {
    expect(duplicateKeyPaths('{"a": {"k": 1}, "b": {"k": 2}}')).toEqual([]);
  });

  it('allows the same key name under different root keys', () => {
    const text = '{"menu": {"title": "Home"}, "settings": {"title": "Settings"}}';
    expect(duplicateKeyPaths(text)).toEqual([]);
    expect(duplicateKeyChoices(text)).toEqual([]);
  });

  it('does not count keys inside string values', () => {
    expect(duplicateKeyPaths('{"a": "b: c", "b": 2}')).toEqual([]);
  });

  it('does not flag repeated keys in different array elements', () => {
    expect(duplicateKeyPaths('[{"a": 1}, {"a": 2}]')).toEqual([]);
  });

  it('handles escaped quotes inside string values', () => {
    expect(findDuplicateKeys('{"a": "x \\"y\\"", "a": 1}').get('["a"]')).toBe(2);
  });

  it('detects duplicates at the root of a nested structure', () => {
    const text = '{"title": "Hi", "body": {"p": "x"}, "title": "Hello"}';
    expect(duplicateKeyPaths(text)).toEqual(['title']);
  });
});

describe('duplicateKeyChoices', () => {
  it('collects every value of a duplicated key in file order', () => {
    const choices = duplicateKeyChoices('{"a": 1, "a": 2}');
    expect(choices).toEqual([
      { path: 'a', segments: ['a'], values: [1, 2], chosen: 2, resolved: false },
    ]);
  });

  it('handles string and object values', () => {
    const choices = duplicateKeyChoices('{"x": "one", "x": {"n": 2}}');
    expect(choices[0].values).toEqual(['one', { n: 2 }]);
  });

  it('keeps a literal dotted key distinct from nesting', () => {
    const choices = duplicateKeyChoices('{"a.b": 1, "a.b": 2}');
    expect(choices[0].path).toBe('a.b');
    expect(choices[0].segments).toEqual(['a.b']);
    expect(choices[0].values).toEqual([1, 2]);
  });

  it('groups nested duplicates correctly', () => {
    const choices = duplicateKeyChoices('{"a": {"b": 1, "b": 2}}');
    expect(choices[0].path).toBe('a.b');
    expect(choices[0].segments).toEqual(['a', 'b']);
    expect(choices[0].values).toEqual([1, 2]);
  });
});
