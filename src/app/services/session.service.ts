// See AGENTS.md §2 & §5 — session state, persistence, undo/redo, lifecycle.
import { computed, Injectable, inject, signal } from '@angular/core';
import { SessionStorageService } from './session-storage.service';
import { flattenJson, setPath } from '../utils/json-flatten';
import { DuplicateKeyChoice, duplicateKeyChoices } from '../utils/duplicate-keys';
import {
  BackupProjectFile,
  DecisionStatus,
  HistoryEntry,
  JsonValue,
  ProjectMeta,
  SESSION_KEYS,
  UiState,
} from '../models/session';

const SAVE_DEBOUNCE_MS = 600;
const MAX_HISTORY = 300;
const MAX_UNDO = 100;

/** Snapshot of the editable project state, used for undo/redo. */
interface Snapshot {
  project: ProjectMeta | null;
  englishSource: JsonValue | null;
  english: Record<string, string>;
  languages: Record<string, Record<string, string>>;
  decisions: Record<string, Record<string, DecisionStatus>>;
}

function uuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // Fallback for non-secure contexts.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

function now(): number {
  return Date.now();
}

/**
 * Central session state for the localization app.
 *
 * Lifecycle: New Session -> Empty Project -> Upload JSON -> Work locally ->
 * Save to sessionStorage (debounced) -> Download results -> New Session.
 *
 * All state is persisted under the `localization-app:` namespace in
 * sessionStorage, which is per-tab, so every browser tab has its own
 * independent session.
 */
@Injectable({ providedIn: 'root' })
export class SessionService {
  private readonly storage = inject(SessionStorageService);

  readonly project = signal<ProjectMeta | null>(null);
  /** Original nested English source, kept for faithful downloads. */
  readonly englishSource = signal<JsonValue | null>(null);
  /** Flattened English strings: dotted key -> value. */
  readonly english = signal<Record<string, string>>({});
  /** Target translations: language -> (dotted key -> value). */
  readonly languages = signal<Record<string, Record<string, string>>>({});
  /** Decisions: dotted key -> (language -> status). */
  readonly decisions = signal<Record<string, Record<string, DecisionStatus>>>({});
  readonly history = signal<HistoryEntry[]>([]);
  readonly ui = signal<UiState>({
    search: '',
    selectedLang: null,
    historyOpen: false,
    theme: null,
    reviewMode: false,
    validationOpen: false,
  });

  /** True when there are in-memory changes not yet persisted. */
  readonly dirty = signal(false);
  readonly savedAt = signal<number | null>(null);
  /** Non-empty when sessionStorage is full and changes cannot be persisted. */
  readonly storageWarning = signal('');
  /** Duplicated keys with all their values, so the user can pick which to keep. */
  readonly duplicateChoices = signal<DuplicateKeyChoice[]>([]);
  /** Dotted paths of keys duplicated in the uploaded source. */
  readonly duplicatePaths = computed(() => this.duplicateChoices().map((c) => c.path));

  /** An "active project" means an English source has been uploaded. */
  readonly hasProject = computed(() => this.englishSource() !== null);
  readonly targetLangs = computed(() => this.project()?.targetLangs ?? []);
  readonly totalKeys = computed(() => Object.keys(this.english()).length);

  /** Undo/redo history of edit operations. */
  private readonly undoStack = signal<Snapshot[]>([]);
  private readonly redoStack = signal<Snapshot[]>([]);
  readonly canUndo = computed(() => this.undoStack().length > 0);
  readonly canRedo = computed(() => this.redoStack().length > 0);

  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * Called once at startup. Restores the stored session if one exists,
   * otherwise initializes a fresh empty session.
   */
  initialize(): void {
    const meta = this.storage.get<ProjectMeta>(SESSION_KEYS.project);
    if (meta?.sessionId && this.storage.hasEnglishSource()) {
      this.hydrate(meta);
    } else {
      this.freshSession();
    }
  }

  /**
   * Starts a brand-new session: removes every `localization-app:` key from
   * sessionStorage (never `sessionStorage.clear()`), then initializes an
   * empty project with a fresh session id.
   */
  startNewSession(): void {
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.undoStack.set([]);
    this.redoStack.set([]);
    this.storage.clearProject();
    this.freshSession();
  }

  /** Records duplicated keys from the uploaded source (empty clears). */
  setDuplicateChoices(choices: DuplicateKeyChoice[]): void {
    this.duplicateChoices.set(choices);
  }

  /**
   * Applies the user's pick for one duplicated key: swaps the value in the
   * nested English source and in the flat map, and persists the choice.
   */
  chooseDuplicateValue(path: string, value: JsonValue): void {
    const choices = this.duplicateChoices();
    const choice = choices.find((c) => c.path === path);
    if (!choice) {
      return;
    }
    this.pushSnapshot();
    const source = this.englishSource();
    if (source !== null && typeof source === 'object' && !Array.isArray(source)) {
      const next = structuredClone(source) as Record<string, JsonValue>;
      setPath(next, choice.segments, value);
      this.englishSource.set(next);
    }
    // Flat map: only string leaves are translatable.
    if (typeof value === 'string') {
      this.english.update((e) => ({ ...e, [path]: value }));
    }
    this.duplicateChoices.set(
      choices.map((c) =>
        c.path === path ? { ...c, chosen: value, resolved: true } : c,
      ),
    );
    const shown = (v: JsonValue): string =>
      typeof v === 'string' ? v : (JSON.stringify(v) ?? '');
    this.pushHistory('edit-source', `Duplicate "${path}": chose the kept value`, {
      key: path,
      prevValue: shown(choice.chosen),
      newValue: shown(value),
    });
    this.markDirty();
  }

  /** Loads an uploaded English JSON file into the session. */
  loadEnglishSource(source: JsonValue, name: string): void {
    const flat = flattenJson(source);
    if (Object.keys(flat).length === 0) {
      throw new Error('No translatable strings found in this JSON file.');
    }
    this.englishSource.set(source);
    this.english.set(flat);
    const base = this.project() ?? this.emptyProject();
    this.project.set({ ...base, name, updatedAt: now() });
    this.pushHistory('upload', `Uploaded "${name}" (${Object.keys(flat).length} strings)`);
    this.persist();
  }

  /**
   * Replaces the English source from the JSON editor. Parses the raw text
   * (duplicate keys are recorded so the user can pick values to keep), updates
   * the flat key map, and prunes translations/decisions for keys that no
   * longer exist. Live-updates the table, validation, history and exports.
   */
  replaceEnglishSource(text: string): void {
    const parsed = JSON.parse(text) as JsonValue;
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('The JSON must contain an object of key/value strings.');
    }
    const flat = flattenJson(parsed);
    if (Object.keys(flat).length === 0) {
      throw new Error('No translatable strings found in this JSON.');
    }
    this.pushSnapshot();
    // Duplicate keys in the raw text are collapsed by JSON.parse (last value
    // wins) — record them so the user can pick which value to keep.
    this.duplicateChoices.set(duplicateKeyChoices(text));
    this.englishSource.set(parsed);
    this.english.set(flat);
    // Drop translations and decisions for keys that no longer exist.
    const existing = new Set(Object.keys(flat));
    this.languages.update((langs) => {
      const next: Record<string, Record<string, string>> = {};
      for (const [lang, map] of Object.entries(langs)) {
        const pruned: Record<string, string> = {};
        for (const [key, value] of Object.entries(map)) {
          if (existing.has(key)) {
            pruned[key] = value;
          }
        }
        next[lang] = pruned;
      }
      return next;
    });
    this.decisions.update((d) => {
      const next: Record<string, Record<string, DecisionStatus>> = {};
      for (const [key, perLang] of Object.entries(d)) {
        if (existing.has(key)) {
          next[key] = perLang;
        }
      }
      return next;
    });
    this.pushHistory('edit-source', `Edited English JSON (${Object.keys(flat).length} strings)`);
    this.markDirty();
  }

  addTargetLanguage(lang: string): void {
    const normalized = lang.trim();
    if (normalized === '' || this.targetLangs().includes(normalized)) {
      return;
    }
    this.pushSnapshot();
    this.project.update((p) =>
      p ? { ...p, targetLangs: [...p.targetLangs, normalized], updatedAt: now() } : p,
    );
    this.languages.update((s) => ({ ...s, [normalized]: {} }));
    this.pushHistory('language-added', `Added target language`, { lang: normalized });
    this.persist();
  }

  removeTargetLanguage(lang: string): void {
    this.pushSnapshot();
    this.project.update((p) =>
      p
        ? { ...p, targetLangs: p.targetLangs.filter((l) => l !== lang), updatedAt: now() }
        : p,
    );
    this.languages.update((s) => {
      const next = { ...s };
      delete next[lang];
      return next;
    });
    this.decisions.update((d) => {
      const next: Record<string, Record<string, DecisionStatus>> = {};
      for (const [key, perLang] of Object.entries(d)) {
        const rest = { ...perLang };
        delete rest[lang];
        next[key] = rest;
      }
      return next;
    });
    this.pushHistory('language-removed', `Removed target language`, { lang });
    this.persist();
  }

  /** Records a manual translation edit (with before/after values). */
  setTranslation(lang: string, key: string, value: string): void {
    this.pushSnapshot();
    const prevValue = this.languages()[lang]?.[key] ?? '';
    this.languages.update((s) => ({
      ...s,
      [lang]: { ...(s[lang] ?? {}), [key]: value },
    }));
    this.decisions.update((d) => {
      const perLang = { ...(d[key] ?? {}) };
      perLang[lang] = value.trim() === '' ? 'pending' : 'manual';
      return { ...d, [key]: perLang };
    });
    this.pushHistory('edit', `${lang}.${key}`, {
      lang,
      key,
      sourceValue: this.english()[key] ?? '',
      prevValue,
      newValue: value,
    });
    this.markDirty();
  }

  /**
   * Fills empty target translations with the English source value and marks
   * them as 'auto'. Returns the number of strings filled.
   */
  autoFill(lang: string): number {
    this.pushSnapshot();
    const current = this.languages()[lang] ?? {};
    const next = { ...current };
    const decisionUpdates: Record<string, Record<string, DecisionStatus>> = {};
    let count = 0;
    for (const [key, value] of Object.entries(this.english())) {
      const existing = next[key] ?? '';
      if (existing.trim() === '') {
        next[key] = value;
        const perLang = { ...(this.decisions()[key] ?? {}) };
        perLang[lang] = 'auto';
        decisionUpdates[key] = perLang;
        count++;
      }
    }
    if (count > 0) {
      this.languages.update((s) => ({ ...s, [lang]: next }));
      this.decisions.update((d) => ({ ...d, ...decisionUpdates }));
      this.pushHistory('auto-fill', `Auto-filled ${count} strings from English`, { lang });
      this.markDirty();
    }
    return count;
  }

  /** Renames the project (e.g. from the workspace title). */
  renameProject(name: string): void {
    const trimmed = name.trim();
    if (trimmed === '') {
      return;
    }
    this.project.update((p) => (p ? { ...p, name: trimmed, updatedAt: now() } : p));
    this.persist();
  }

  /**
   * Edits an English source value. Auto-filled translations that were copied
   * from the old value are cleared again (they are stale by definition).
   */
  editEnglishKey(key: string, value: string): void {
    const oldValue = this.english()[key];
    if (oldValue === undefined || oldValue === value) {
      return;
    }
    this.pushSnapshot();
    const staleLangs = new Set<string>();
    for (const lang of Object.keys(this.languages())) {
      const status = this.decisions()[key]?.[lang];
      if (status === 'auto' && (this.languages()[lang]?.[key] ?? '') === oldValue) {
        staleLangs.add(lang);
      }
    }
    this.english.update((e) => ({ ...e, [key]: value }));
    this.languages.update((langs) => {
      const next: Record<string, Record<string, string>> = {};
      for (const [lang, map] of Object.entries(langs)) {
        const m = { ...map };
        if (staleLangs.has(lang)) {
          delete m[key];
        }
        next[lang] = m;
      }
      return next;
    });
    this.decisions.update((d) => {
      const perLang = { ...(d[key] ?? {}) };
      for (const lang of staleLangs) {
        perLang[lang] = 'pending';
      }
      return { ...d, [key]: perLang };
    });
    const shown = value.length > 40 ? `${value.slice(0, 40)}…` : value;
    this.pushHistory('edit-source', `English "${key}" → "${shown}"`);
    this.markDirty();
  }

  /** Adds a brand-new key with an English value. */
  addKey(path: string, value: string): void {
    const key = path.trim();
    if (key === '') {
      throw new Error('Key path cannot be empty.');
    }
    if (this.english()[key] !== undefined) {
      throw new Error(`Key "${key}" already exists.`);
    }
    this.pushSnapshot();
    this.english.update((e) => ({ ...e, [key]: value }));
    this.pushHistory('key-added', `Added key "${key}"`);
    this.markDirty();
  }

  /** Deletes a key from the source and every language. */
  removeKey(key: string): void {
    if (this.english()[key] === undefined) {
      return;
    }
    this.pushSnapshot();
    this.english.update((e) => {
      const next = { ...e };
      delete next[key];
      return next;
    });
    this.languages.update((langs) => {
      const next: Record<string, Record<string, string>> = {};
      for (const [lang, map] of Object.entries(langs)) {
        const m = { ...map };
        delete m[key];
        next[lang] = m;
      }
      return next;
    });
    this.decisions.update((d) => {
      const next = { ...d };
      delete next[key];
      return next;
    });
    this.pushHistory('key-removed', `Removed key "${key}"`);
    this.markDirty();
  }

  /**
   * Replaces one target language's translations from the JSON editor. Parses
   * the raw text, keeps only keys that exist in the English source, and drops
   * translations that were removed or emptied. Live-updates the table,
   * validation, history and exports — the language-flow equivalent of
   * `replaceEnglishSource`.
   */
  replaceTranslationsJson(lang: string, text: string): number {
    const parsed = JSON.parse(text) as JsonValue;
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('The JSON must contain an object of key/value strings.');
    }
    const flat = flattenJson(parsed);
    this.pushSnapshot();
    const known = this.english();
    const next: Record<string, string> = {};
    for (const [key, value] of Object.entries(flat)) {
      if (known[key] !== undefined && value.trim() !== '') {
        next[key] = value;
      }
    }
    this.languages.update((s) => ({ ...s, [lang]: next }));
    // Translated keys become 'manual'; removed/emptied keys lose the decision.
    this.decisions.update((d) => {
      const nextD: Record<string, Record<string, DecisionStatus>> = {};
      for (const [key, perLang] of Object.entries(d)) {
        if (key in next) {
          nextD[key] = { ...perLang, [lang]: 'manual' };
        } else {
          const rest = { ...perLang };
          delete rest[lang];
          if (Object.keys(rest).length > 0) {
            nextD[key] = rest;
          }
        }
      }
      for (const key of Object.keys(next)) {
        if (nextD[key] === undefined) {
          nextD[key] = { [lang]: 'manual' };
        }
      }
      return nextD;
    });
    const count = Object.keys(next).length;
    this.pushHistory('import', `Edited JSON for "${lang}" (${count} strings)`, { lang });
    this.markDirty();
    return count;
  }

  /**
   * Imports a translated JSON file for one target language. Only keys that
   * exist in the English source are used; unknown keys are ignored.
   * Returns the number of strings imported.
   */
  importLanguageTranslations(lang: string, source: JsonValue): number {
    const flat = flattenJson(source);
    if (Object.keys(flat).length === 0) {
      throw new Error('No translatable strings found in this JSON file.');
    }
    return this.importTranslationsMap(lang, flat);
  }

  /**
   * Fills target-language values from a key -> value map (JSON or CSV import).
   * Unknown keys and empty values are skipped; the language is added if needed.
   */
  importTranslationsMap(lang: string, map: Record<string, string>): number {
    const entries = Object.entries(map);
    if (entries.length === 0) {
      throw new Error('No translatable strings found in this file.');
    }
    this.pushSnapshot();
    if (!this.targetLangs().includes(lang)) {
      this.project.update((p) =>
        p ? { ...p, targetLangs: [...p.targetLangs, lang], updatedAt: now() } : p,
      );
    }
    const current = this.languages()[lang] ?? {};
    const next = { ...current };
    const decisionUpdates: Record<string, Record<string, DecisionStatus>> = {};
    let count = 0;
    for (const [key, value] of entries) {
      if (this.english()[key] === undefined || value.trim() === '') {
        continue;
      }
      next[key] = value;
      const perLang = { ...(this.decisions()[key] ?? {}) };
      perLang[lang] = 'manual';
      decisionUpdates[key] = perLang;
      count++;
    }
    if (count > 0) {
      this.languages.update((s) => ({ ...s, [lang]: next }));
      this.decisions.update((d) => ({ ...d, ...decisionUpdates }));
      this.pushHistory('import', `Imported ${count} strings`, { lang });
      this.markDirty();
    }
    return count;
  }

  /**
   * Copies translations from one target language into another, filling only
   * empty values. Returns the number of strings copied.
   */
  fillFrom(active: string, source: string): number {
    if (active === source) {
      return 0;
    }
    this.pushSnapshot();
    const src = this.languages()[source] ?? {};
    const current = this.languages()[active] ?? {};
    const next = { ...current };
    const decisionUpdates: Record<string, Record<string, DecisionStatus>> = {};
    let count = 0;
    for (const [key, value] of Object.entries(src)) {
      if (value.trim() === '' || (current[key] ?? '').trim() !== '') {
        continue;
      }
      next[key] = value;
      const perLang = { ...(this.decisions()[key] ?? {}) };
      perLang[active] = 'auto';
      decisionUpdates[key] = perLang;
      count++;
    }
    if (count > 0) {
      this.languages.update((s) => ({ ...s, [active]: next }));
      this.decisions.update((d) => ({ ...d, ...decisionUpdates }));
      this.pushHistory('auto-fill', `Copied ${count} strings from "${source}"`, { lang: active });
      this.markDirty();
    }
    return count;
  }

  /** Restores a full project from an exported backup file. */
  importProjectBackup(backup: unknown): void {
    const b = backup as Partial<BackupProjectFile> | null;
    if (!b || b.kind !== 'localization-app-backup' || b.version !== 1 || !b.project?.sessionId) {
      throw new Error('This is not a valid project backup file.');
    }
    if (b.english === undefined || typeof b.english !== 'object') {
      throw new Error('The backup file is missing its translation data.');
    }
    this.pushSnapshot();
    this.project.set({ ...(b.project as ProjectMeta), updatedAt: now() });
    this.englishSource.set((b.source as JsonValue) ?? null);
    this.english.set(b.english as Record<string, string>);
    this.languages.set((b.languages as Record<string, Record<string, string>>) ?? {});
    this.decisions.set(
      (b.decisions as Record<string, Record<string, DecisionStatus>>) ?? {},
    );
    this.history.set(Array.isArray(b.history) ? (b.history as HistoryEntry[]) : []);
    this.pushHistory('project-imported', `Imported project "${(b.project as ProjectMeta).name}"`);
    this.persist();
  }

  /** Reverts the most recent edit operation. */
  undo(): void {
    const stack = this.undoStack();
    if (stack.length === 0) {
      return;
    }
    this.redoStack.update((r) => [...r.slice(-(MAX_UNDO - 1)), this.capture()]);
    const previous = stack[stack.length - 1];
    this.undoStack.update((s) => s.slice(0, -1));
    this.restore(previous);
    this.pushHistory('undo', 'Reverted last change');
    this.markDirty();
  }

  /** Re-applies the most recently undone edit operation. */
  redo(): void {
    const stack = this.redoStack();
    if (stack.length === 0) {
      return;
    }
    this.undoStack.update((u) => [...u.slice(-(MAX_UNDO - 1)), this.capture()]);
    const next = stack[stack.length - 1];
    this.redoStack.update((s) => s.slice(0, -1));
    this.restore(next);
    this.pushHistory('redo', 'Re-applied last change');
    this.markDirty();
  }

  /**
   * Persists UI preferences immediately (does not affect dirty state).
   *
   * No-ops when nothing actually changed. This matters: the workspace keeps
   * view preferences in sync with this signal from inside effects, and a
   * write that always produced a fresh object reference would re-trigger
   * those effects forever (infinite change-detection loop).
   */
  updateUi(partial: Partial<UiState>): void {
    const current = this.ui();
    let changed = false;
    for (const key of Object.keys(partial)) {
      if (current[key as keyof UiState] !== partial[key as keyof UiState]) {
        changed = true;
        break;
      }
    }
    if (!changed) {
      return;
    }
    const next = { ...current, ...partial };
    this.ui.set(next);
    this.storage.set(SESSION_KEYS.ui, next);
  }

  /** Persists everything right now, cancelling any pending debounced save. */
  flush(): void {
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.persist();
  }

  /** Saves immediately (used by the dialog flow / tests). */
  private persist(): void {
    const p = this.project();
    if (p) {
      this.project.set({ ...p, updatedAt: now() });
    }
    try {
      this.storage.set(SESSION_KEYS.project, this.project());
      this.storage.set(SESSION_KEYS.english, this.english());
      this.storage.set(SESSION_KEYS.source, this.englishSource());
      this.storage.set(SESSION_KEYS.languages, this.languages());
      this.storage.set(SESSION_KEYS.decisions, this.decisions());
      this.storage.set(SESSION_KEYS.history, this.history());
      this.storage.set(SESSION_KEYS.ui, this.ui());
      this.storage.set(SESSION_KEYS.duplicates, this.duplicateChoices());
      this.storageWarning.set('');
      this.savedAt.set(now());
      this.dirty.set(false);
    } catch {
      // sessionStorage quota exceeded (large projects) — keep state in memory
      // and warn, so an unsaved project is never silently lost.
      this.storageWarning.set(
        'Browser session storage is full — changes cannot be saved in this tab. Download your results to keep them.',
      );
    }
  }

  private markDirty(): void {
    this.dirty.set(true);
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
    }
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.persist();
    }, SAVE_DEBOUNCE_MS);
  }

  private freshSession(): void {
    const meta = this.emptyProject();
    this.project.set(meta);
    this.englishSource.set(null);
    this.english.set({});
    this.languages.set({});
    this.decisions.set({});
    this.history.set([]);
    this.duplicateChoices.set([]);
    this.ui.set({
      search: '',
      selectedLang: null,
      historyOpen: false,
      theme: null,
      reviewMode: false,
      validationOpen: false,
    });
    this.persist();
    this.pushHistory('new-session', `Session started (${meta.sessionId})`);
    this.persist();
  }

  private hydrate(meta: ProjectMeta): void {
    this.project.set(meta);
    this.englishSource.set(this.storage.get<JsonValue>(SESSION_KEYS.source));
    this.english.set(this.storage.get<Record<string, string>>(SESSION_KEYS.english) ?? {});
    this.languages.set(
      this.storage.get<Record<string, Record<string, string>>>(SESSION_KEYS.languages) ?? {},
    );
    this.decisions.set(
      this.storage.get<Record<string, Record<string, DecisionStatus>>>(SESSION_KEYS.decisions) ??
        {},
    );
    this.history.set(this.storage.get<HistoryEntry[]>(SESSION_KEYS.history) ?? []);
    this.duplicateChoices.set(
      this.storage.get<DuplicateKeyChoice[]>(SESSION_KEYS.duplicates) ?? [],
    );
    this.ui.set(this.storage.get<UiState>(SESSION_KEYS.ui) ?? {
      search: '',
      selectedLang: null,
      historyOpen: false,
      theme: null,
      reviewMode: false,
      validationOpen: false,
    });
    this.dirty.set(false);
    this.savedAt.set(now());
  }

  private emptyProject(): ProjectMeta {
    const t = now();
    return {
      sessionId: uuid(),
      name: '',
      sourceLang: 'en',
      targetLangs: [],
      createdAt: t,
      updatedAt: t,
    };
  }

  private pushHistory(
    type: HistoryEntry['type'],
    detail: string,
    extra: {
      lang?: string;
      key?: string;
      sourceValue?: string;
      prevValue?: string;
      newValue?: string;
    } = {},
  ): void {
    const entry: HistoryEntry = {
      id: uuid(),
      time: new Date().toISOString(),
      type,
      detail,
      ...extra,
    };
    this.history.update((h) => [...h.slice(-(MAX_HISTORY - 1)), entry]);
  }

  private capture(): Snapshot {
    return {
      project: this.project(),
      englishSource: this.englishSource(),
      english: this.english(),
      languages: this.languages(),
      decisions: this.decisions(),
    };
  }

  private restore(snapshot: Snapshot): void {
    this.project.set(snapshot.project);
    this.englishSource.set(snapshot.englishSource);
    this.english.set(snapshot.english);
    this.languages.set(snapshot.languages);
    this.decisions.set(snapshot.decisions);
  }

  /** Records the current state before an edit operation so it can be undone. */
  private pushSnapshot(): void {
    this.undoStack.update((s) => [...s.slice(-(MAX_UNDO - 1)), this.capture()]);
    this.redoStack.set([]);
  }
}
