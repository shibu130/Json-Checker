import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { Workspace } from './workspace';
import { SessionService } from '../../services/session.service';
import { SESSION_STORAGE } from '../../services/session-storage.service';
import { FakeStorage } from '../../testing/fake-storage';

type ComponentWithInternals = Workspace & {
  validation: () => Record<string, { missing: string[]; mismatches: { key: string }[] }>;
  reviewEntries: () => [string, string][];
  reviewMode: { set: (v: boolean) => void };
  previewBlocked: () => boolean;
  previewOpen: { (): boolean; set: (v: boolean) => void };
  togglePreview: () => void;
  activeLang: { (): string; set: (v: string) => void };
  jsonEditorOpen: () => boolean;
  jsonLang: { (): string; set: (v: string) => void };
  jsonDraft: { (): string; set: (v: string) => void };
  openJsonEditor: () => void;
  selectJsonLang: (lang: string) => void;
  applyJsonEdits: () => void;
};

describe('Workspace', () => {
  let store: FakeStorage;
  let session: SessionService;

  beforeEach(async () => {
    store = new FakeStorage();
    await TestBed.configureTestingModule({
      imports: [Workspace],
      providers: [{ provide: SESSION_STORAGE, useValue: store }],
    }).compileComponents();
    session = TestBed.inject(SessionService);
    session.initialize();
    session.loadEnglishSource(
      { hello: 'Hello {name}!', bye: 'Bye %s', world: 'World' },
      'app',
    );
    session.addTargetLanguage('es');
    session.setTranslation('es', 'hello', 'Hola {name}!');
  });

  it('flags missing translations', () => {
    const fixture = TestBed.createComponent(Workspace);
    const component = fixture.componentInstance as ComponentWithInternals;
    const validation = component.validation()['es'];
    expect(validation.missing).toEqual(['bye', 'world']);
    expect(validation.mismatches).toEqual([]);
  });

  it('reports placeholder mismatches', () => {
    session.setTranslation('es', 'bye', 'Adiós'); // source has %s, translation has none
    const fixture = TestBed.createComponent(Workspace);
    const component = fixture.componentInstance as ComponentWithInternals;
    const validation = component.validation()['es'];
    expect(validation.mismatches.length).toBe(1);
    expect(validation.mismatches[0].key).toBe('bye');
  });

  it('review mode lists only keys with issues', () => {
    const fixture = TestBed.createComponent(Workspace);
    fixture.detectChanges();
    const component = fixture.componentInstance as ComponentWithInternals;
    component.activeLang.set('es'); // review is per-target-language
    component.reviewMode.set(true);
    const keys = component.reviewEntries().map(([key]) => key).sort();
    expect(keys).toEqual(['bye', 'world']);
  });

  it('locks preview while validation issues remain and unlocks once fixed', () => {
    const fixture = TestBed.createComponent(Workspace);
    fixture.detectChanges();
    const component = fixture.componentInstance as ComponentWithInternals;

    // 'bye' and 'world' are missing for 'es' → preview is blocked.
    expect(component.previewBlocked()).toBe(true);
    component.togglePreview();
    expect(component.previewOpen()).toBe(false);

    // Fill the missing translations → preview unlocks.
    session.setTranslation('es', 'bye', 'Adiós %s');
    session.setTranslation('es', 'world', 'Mundo');
    fixture.detectChanges();
    expect(component.previewBlocked()).toBe(false);
    component.togglePreview();
    expect(component.previewOpen()).toBe(true);
  });

  it('scopes the JSON editor to the active tab', () => {
    const fixture = TestBed.createComponent(Workspace);
    fixture.detectChanges();
    const component = fixture.componentInstance as ComponentWithInternals;

    // English tab ('' is the default) → editor opens the source.
    component.activeLang.set('');
    component.openJsonEditor();
    expect(component.jsonLang()).toBe('');
    expect(component.jsonDraft()).toContain('"hello": "Hello {name}!"');

    // Target tab → editor opens that language's draft.
    component.activeLang.set('es');
    component.openJsonEditor();
    expect(component.jsonLang()).toBe('es');
    expect(component.jsonDraft()).toContain('"bye": ""');
  });

  it('edits a target language in the JSON editor', () => {
    const fixture = TestBed.createComponent(Workspace);
    fixture.detectChanges();
    const component = fixture.componentInstance as ComponentWithInternals;

    component.openJsonEditor();
    component.selectJsonLang('es');
    // Draft mirrors the source structure with blanks for missing translations.
    expect(component.jsonDraft()).toContain('"hello": "Hola {name}!"');
    expect(component.jsonDraft()).toContain('"bye": ""');

    component.jsonDraft.set('{"hello": "Hola {name}!", "bye": "Adiós %s", "world": "Mundo"}');
    component.applyJsonEdits();

    expect(session.languages()['es']).toEqual({
      hello: 'Hola {name}!',
      bye: 'Adiós %s',
      world: 'Mundo',
    });
    expect(session.decisions()['world']['es']).toBe('manual');
  });

  it('opens the JSON editor with the current source and applies edits', () => {
    const fixture = TestBed.createComponent(Workspace);
    fixture.detectChanges();
    const component = fixture.componentInstance as ComponentWithInternals;

    component.openJsonEditor();
    expect(component.jsonEditorOpen()).toBe(true);
    expect(component.jsonDraft()).toContain('"hello": "Hello {name}!"');

    component.jsonDraft.set('{"hello": "Hi {name}!"}');
    component.applyJsonEdits();

    // Editor closes and the session live-updates (removed keys are dropped).
    expect(component.jsonEditorOpen()).toBe(false);
    expect(session.english()).toEqual({ hello: 'Hi {name}!' });
  });

  it('closes an open preview if validation issues appear', () => {
    const fixture = TestBed.createComponent(Workspace);
    fixture.detectChanges();
    const component = fixture.componentInstance as ComponentWithInternals;

    // Reach a clean state and open the preview.
    session.setTranslation('es', 'bye', 'Adiós %s');
    session.setTranslation('es', 'world', 'Mundo');
    fixture.detectChanges();
    component.togglePreview();
    expect(component.previewOpen()).toBe(true);

    // Drop the %s placeholder → placeholder mismatch → preview closes itself.
    session.setTranslation('es', 'bye', 'Adiós');
    fixture.detectChanges();
    expect(component.previewBlocked()).toBe(true);
    expect(component.previewOpen()).toBe(false);
  });
});
