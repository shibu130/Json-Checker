import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { SESSION_STORAGE } from './session-storage.service';
import { SessionService } from './session.service';
import { BackupProjectFile, SESSION_KEYS } from '../models/session';
import { FakeStorage } from '../testing/fake-storage';

describe('SessionService', () => {
  let store: FakeStorage;

  beforeEach(() => {
    store = new FakeStorage();
    TestBed.configureTestingModule({
      providers: [{ provide: SESSION_STORAGE, useValue: store }],
    });
  });

  it('initializes a fresh empty session with a session id', () => {
    const service = TestBed.inject(SessionService);
    service.initialize();

    expect(service.hasProject()).toBe(false);
    expect(service.project()?.sessionId).toMatch(/^[0-9a-f-]{8,}$/i);
    expect(service.totalKeys()).toBe(0);
    expect(service.dirty()).toBe(false);
    expect(service.targetLangs()).toEqual([]);
  });

  it('loads an English source and flattens it into keys', () => {
    const service = TestBed.inject(SessionService);
    service.initialize();
    service.loadEnglishSource({ a: { b: 'Hello' }, c: 'World' }, 'app');

    expect(service.hasProject()).toBe(true);
    expect(service.english()).toEqual({ 'a.b': 'Hello', c: 'World' });
    expect(service.totalKeys()).toBe(2);
    expect(service.dirty()).toBe(false);
  });

  it('rejects a source with no translatable strings', () => {
    const service = TestBed.inject(SessionService);
    service.initialize();
    expect(() => service.loadEnglishSource({ count: 5, flag: true }, 'app')).toThrow();
  });

  it('tracks manual edits as manual decisions and marks dirty', () => {
    const service = TestBed.inject(SessionService);
    service.initialize();
    service.loadEnglishSource({ hello: 'Hello' }, 'app');
    service.addTargetLanguage('es');
    service.setTranslation('es', 'hello', 'Hola');

    expect(service.languages()['es']['hello']).toBe('Hola');
    expect(service.decisions()['hello']['es']).toBe('manual');
    expect(service.dirty()).toBe(true);
  });

  it('auto-fills empty translations and marks them auto', () => {
    const service = TestBed.inject(SessionService);
    service.initialize();
    service.loadEnglishSource({ hello: 'Hello', bye: 'Bye' }, 'app');
    service.addTargetLanguage('es');

    const count = service.autoFill('es');
    expect(count).toBe(2);
    expect(service.languages()['es']['hello']).toBe('Hello');
    expect(service.decisions()['hello']['es']).toBe('auto');
  });

  it('persists state under the localization-app: namespace', () => {
    const service = TestBed.inject(SessionService);
    service.initialize();
    service.loadEnglishSource({ hello: 'Hello' }, 'app');
    service.addTargetLanguage('es');
    service.setTranslation('es', 'hello', 'Hola');
    service.flush();

    expect(store.getItem(SESSION_KEYS.project)).toContain('sessionId');
    expect(store.getItem(SESSION_KEYS.english)).toContain('Hello');
    expect(store.getItem(SESSION_KEYS.languages)).toContain('Hola');
    expect(store.getItem(SESSION_KEYS.decisions)).toContain('manual');
  });

  it('restores a persisted session on a fresh service instance', () => {
    const service = TestBed.inject(SessionService);
    service.initialize();
    service.loadEnglishSource({ hello: 'Hello' }, 'app');
    service.addTargetLanguage('es');
    service.setTranslation('es', 'hello', 'Hola');
    service.flush();
    const firstId = service.project()?.sessionId;

    // Simulate a new page load in the same tab: same storage, new instance.
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: SESSION_STORAGE, useValue: store }],
    });
    const restored = TestBed.inject(SessionService);
    restored.initialize();

    expect(restored.hasProject()).toBe(true);
    expect(restored.project()?.sessionId).toBe(firstId);
    expect(restored.english()).toEqual({ hello: 'Hello' });
    expect(restored.languages()['es']['hello']).toBe('Hola');
    expect(restored.decisions()['hello']['es']).toBe('manual');
    expect(restored.dirty()).toBe(false);
  });

  it('startNewSession clears old project data, keeps foreign keys, and creates a fresh id', () => {
    const service = TestBed.inject(SessionService);
    service.initialize();
    service.loadEnglishSource({ hello: 'Hello' }, 'app');
    service.addTargetLanguage('es');
    service.setTranslation('es', 'hello', 'Hola');
    const oldId = service.project()?.sessionId;
    store.setItem('other-app:data', '{"keep":true}');

    service.startNewSession();

    // Old project data is gone; only the fresh empty session remains.
    expect(store.getItem(SESSION_KEYS.english)).toBe('{}');
    expect(store.getItem(SESSION_KEYS.languages)).toBe('{}');
    const stored = store.getItem(SESSION_KEYS.project);
    expect(stored).not.toBeNull();
    expect(stored).not.toContain('Hola');
    expect(JSON.parse(stored!).targetLangs).toEqual([]);
    // Unrelated session data stays untouched (never sessionStorage.clear()).
    expect(store.getItem('other-app:data')).toBe('{"keep":true}');

    expect(service.project()?.sessionId).not.toBe(oldId);
    expect(service.totalKeys()).toBe(0);
    expect(service.hasProject()).toBe(false);
    expect(service.dirty()).toBe(false);
  });

  it('does not lose the session when the source is reloaded', () => {
    const service = TestBed.inject(SessionService);
    service.initialize();
    service.loadEnglishSource({ a: 'A' }, 'one');
    const id = service.project()?.sessionId;
    service.loadEnglishSource({ b: 'B' }, 'two');

    expect(service.project()?.sessionId).toBe(id);
    expect(service.english()).toEqual({ b: 'B' });
  });

  it('replaces the English source from the JSON editor and prunes removed keys', () => {
    const service = TestBed.inject(SessionService);
    service.initialize();
    service.loadEnglishSource({ hello: 'Hello', bye: 'Bye' }, 'app');
    service.addTargetLanguage('es');
    service.setTranslation('es', 'hello', 'Hola');

    service.replaceEnglishSource('{"hello": "Hi", "new": "New key"}');

    expect(service.english()).toEqual({ hello: 'Hi', new: 'New key' });
    expect(service.englishSource()).toEqual({ hello: 'Hi', new: 'New key' });
    // Translations for removed keys are pruned, kept ones survive.
    expect(service.languages()['es']['hello']).toBe('Hola');
    expect(service.languages()['es']['bye']).toBeUndefined();
    expect(service.decisions()['bye']).toBeUndefined();
    expect(service.dirty()).toBe(true);
  });

  it('rejects invalid or non-object JSON in the editor without changing state', () => {
    const service = TestBed.inject(SessionService);
    service.initialize();
    service.loadEnglishSource({ hello: 'Hello' }, 'app');

    expect(() => service.replaceEnglishSource('{ invalid')).toThrow();
    expect(() => service.replaceEnglishSource('["a"]')).toThrow();
    expect(() => service.replaceEnglishSource('{"n": 5}')).toThrow('No translatable strings');
    expect(service.english()).toEqual({ hello: 'Hello' });
    expect(service.dirty()).toBe(false);
  });

  it('replaces a target language from the JSON editor, ignoring unknown keys', () => {
    const service = TestBed.inject(SessionService);
    service.initialize();
    service.loadEnglishSource({ hello: 'Hello', bye: 'Bye' }, 'app');
    service.addTargetLanguage('es');
    service.setTranslation('es', 'hello', 'Hola');

    const count = service.replaceTranslationsJson(
      'es',
      '{"hello": "Hola!", "bye": "Adiós", "unknown": "X"}',
    );

    expect(count).toBe(2);
    expect(service.languages()['es']).toEqual({ hello: 'Hola!', bye: 'Adiós' });
    expect(service.decisions()['hello']['es']).toBe('manual');
    expect(service.decisions()['bye']['es']).toBe('manual');
    expect(service.dirty()).toBe(true);
  });

  it('removes translations and decisions for keys emptied in the JSON editor', () => {
    const service = TestBed.inject(SessionService);
    service.initialize();
    service.loadEnglishSource({ hello: 'Hello', bye: 'Bye' }, 'app');
    service.addTargetLanguage('es');
    service.setTranslation('es', 'hello', 'Hola');
    service.setTranslation('es', 'bye', 'Adiós');

    service.replaceTranslationsJson('es', '{"hello": "Hola", "bye": ""}');

    expect(service.languages()['es']).toEqual({ hello: 'Hola' });
    expect(service.decisions()['bye']).toBeUndefined();
    expect(service.decisions()['hello']['es']).toBe('manual');
  });

  it('rejects invalid or non-object JSON for a target language', () => {
    const service = TestBed.inject(SessionService);
    service.initialize();
    service.loadEnglishSource({ hello: 'Hello' }, 'app');
    service.addTargetLanguage('es');

    expect(() => service.replaceTranslationsJson('es', '{ nope')).toThrow();
    expect(() => service.replaceTranslationsJson('es', '"just a string"')).toThrow();
    expect(service.languages()['es']).toEqual({});
  });

  it('detects duplicate keys in the edited JSON', () => {
    const service = TestBed.inject(SessionService);
    service.initialize();
    service.loadEnglishSource({ hello: 'Hello' }, 'app');

    service.replaceEnglishSource('{"title": "Welcome", "title": "Hello"}');

    expect(service.duplicateChoices().map((c) => c.path)).toEqual(['title']);
    expect(service.english()['title']).toBe('Hello'); // last value wins, like JSON.parse
  });

  it('renames the project', () => {
    const service = TestBed.inject(SessionService);
    service.initialize();
    service.loadEnglishSource({ a: 'A' }, 'old name');
    service.renameProject('New Name');
    expect(service.project()?.name).toBe('New Name');
  });

  it('edits an English value and clears stale auto-filled copies', () => {
    const service = TestBed.inject(SessionService);
    service.initialize();
    service.loadEnglishSource({ hello: 'Hello' }, 'app');
    service.addTargetLanguage('es');
    service.autoFill('es');
    expect(service.languages()['es']['hello']).toBe('Hello');

    service.editEnglishKey('hello', 'Hi');

    expect(service.english()['hello']).toBe('Hi');
    expect(service.languages()['es']['hello']).toBeUndefined();
    expect(service.decisions()['hello']['es']).toBe('pending');
  });

  it('keeps manual translations when the English value changes', () => {
    const service = TestBed.inject(SessionService);
    service.initialize();
    service.loadEnglishSource({ hello: 'Hello' }, 'app');
    service.addTargetLanguage('es');
    service.setTranslation('es', 'hello', 'Hola');

    service.editEnglishKey('hello', 'Hi');

    expect(service.languages()['es']['hello']).toBe('Hola');
    expect(service.decisions()['hello']['es']).toBe('manual');
  });

  it('adds and removes keys', () => {
    const service = TestBed.inject(SessionService);
    service.initialize();
    service.loadEnglishSource({ a: 'A' }, 'app');

    service.addKey('b.c', 'B');
    expect(service.english()['b.c']).toBe('B');
    expect(() => service.addKey('a', 'dup')).toThrow();
    expect(() => service.addKey('  ', 'x')).toThrow();

    service.removeKey('a');
    expect(service.english()['a']).toBeUndefined();
  });

  it('imports translations for a language, ignoring unknown keys', () => {
    const service = TestBed.inject(SessionService);
    service.initialize();
    service.loadEnglishSource({ hello: 'Hello', bye: 'Bye' }, 'app');

    const count = service.importLanguageTranslations('es', {
      hello: 'Hola',
      bye: 'Adiós',
      unknown: 'X',
    });

    expect(count).toBe(2);
    expect(service.targetLangs()).toContain('es');
    expect(service.languages()['es']['hello']).toBe('Hola');
    expect(service.languages()['es']['unknown']).toBeUndefined();
    expect(service.decisions()['hello']['es']).toBe('manual');
  });

  it('undoes and redoes edits', () => {
    const service = TestBed.inject(SessionService);
    service.initialize();
    service.loadEnglishSource({ hello: 'Hello' }, 'app');
    service.addTargetLanguage('es');
    service.setTranslation('es', 'hello', 'Hola');
    expect(service.languages()['es']['hello']).toBe('Hola');
    expect(service.canUndo()).toBe(true);

    service.undo();
    expect(service.languages()['es']['hello']).toBeUndefined();
    expect(service.canRedo()).toBe(true);

    service.redo();
    expect(service.languages()['es']['hello']).toBe('Hola');
    expect(service.canUndo()).toBe(true);
  });

  it('imports a project backup and rejects invalid files', () => {
    const service = TestBed.inject(SessionService);
    service.initialize();
    service.loadEnglishSource({ hello: 'Hello' }, 'app');
    service.addTargetLanguage('es');
    service.setTranslation('es', 'hello', 'Hola');
    service.flush();

    const backup: BackupProjectFile = {
      kind: 'localization-app-backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      project: service.project()!,
      source: service.englishSource()!,
      english: service.english(),
      languages: service.languages(),
      decisions: service.decisions(),
      history: service.history(),
    };

    service.startNewSession();
    expect(service.hasProject()).toBe(false);

    service.importProjectBackup(backup);
    expect(service.hasProject()).toBe(true);
    expect(service.english()['hello']).toBe('Hello');
    expect(service.languages()['es']['hello']).toBe('Hola');
    expect(service.decisions()['hello']['es']).toBe('manual');

    expect(() => service.importProjectBackup({ foo: 1 })).toThrow();
    expect(() =>
      service.importProjectBackup({ kind: 'localization-app-backup', version: 1, project: {} }),
    ).toThrow();
  });
});
