// See AGENTS.md §1.2, §3.3 & §9 — the main UI (tabs, table, panels, JSON editor).
import {
  afterNextRender,
  Component,
  computed,
  effect,
  ElementRef,
  HostListener,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SessionService } from '../../services/session.service';
import { DownloadService } from '../../services/download.service';
import { FormDialogService } from '../../services/form-dialog.service';
import type { DecisionStatus, JsonValue } from '../../models/session';
import { parseCsv } from '../../utils/csv';
import {
  flattenJson,
  renderTranslatedDraft,
  renderTree,
  translateTemplate,
} from '../../utils/json-flatten';

/** Placeholders commonly used in localized strings, e.g. %s, %1$s, {name}, {{name}}. */
const PLACEHOLDER_RE = /%[0-9]+\$[sdif]|%[0-9]*(\.[0-9]+)?[sdif]|\{\{[\w.-]+\}\}|\{[\w.-]+\}/g;

function extractPlaceholders(value: string): string[] {
  return Array.from(new Set(value.match(PLACEHOLDER_RE) ?? [])).sort();
}

export interface PlaceholderIssue {
  key: string;
  expected: string[];
  found: string[];
}

export interface LangValidation {
  missing: string[];
  mismatches: PlaceholderIssue[];
}

@Component({
  selector: 'app-workspace',
  imports: [FormsModule],
  templateUrl: './workspace.html',
})
export class Workspace {
  protected readonly session = inject(SessionService);
  private readonly download = inject(DownloadService);
  private readonly formDialog = inject(FormDialogService);

  protected readonly newLang = signal('');
  protected readonly activeLang = signal('');

  protected readonly exportOpen = signal(false);
  protected readonly validationOpen = signal(false);
  protected readonly statsOpen = signal(false);
  protected readonly fillOpen = signal(false);
  protected readonly fillSource = signal('');
  protected readonly copiedKey = signal<string | null>(null);
  protected readonly actionError = signal('');
  protected readonly notice = signal('');
  protected readonly renaming = signal(false);
  protected readonly editName = signal('');
  protected readonly dupDismissed = signal(false);
  protected readonly previewOpen = signal(false);
  protected readonly previewLang = signal('');
  protected readonly previewCopied = signal(false);
  protected readonly jsonEditorOpen = signal(false);
  /** '' edits the English source; otherwise the target language being edited. */
  protected readonly jsonLang = signal('');
  protected readonly jsonDraft = signal('');
  protected readonly jsonError = signal('');

  /** Review mode walks through only strings with issues for the active language. */
  protected readonly reviewMode = signal(false);
  protected readonly reviewIndex = signal(0);

  /** History panel filter: '' shows everything, otherwise a single language tag. */
  protected readonly historyFilter = signal('');
  protected readonly filteredHistory = computed(() => {
    const filter = this.historyFilter();
    if (filter === '') {
      return this.session.history();
    }
    return this.session.history().filter((e) => e.lang === filter);
  });
  /** Newest change first, so the latest edit is always visible at the top. */
  protected readonly historyEntries = computed(() => [...this.filteredHistory()].reverse());

  /** Label of the active tab: the source language code, or the target language. */
  protected readonly tabName = computed(() =>
    this.activeLang() === '' ? (this.session.project()?.sourceLang ?? 'en') : this.activeLang(),
  );

  /** Key of the row whose duplicate-value picker is open (pencil icon). */
  protected readonly dupPickerKey = signal<string | null>(null);

  /** Human label for a history entry: key with before → after values when known. */
  protected changeLabel(entry: {
    type: string;
    key?: string;
    sourceValue?: string;
    prevValue?: string;
    newValue?: string;
    detail: string;
  }): string {
    if (entry.key !== undefined && entry.prevValue !== undefined && entry.newValue !== undefined) {
      return `${entry.key}: "${entry.prevValue}" → "${entry.newValue}"`;
    }
    return entry.detail;
  }

  private readonly searchInput = viewChild<ElementRef<HTMLInputElement>>('searchInput');
  private readonly tableScroll = viewChild<ElementRef<HTMLElement>>('tableScroll');
  private copyTimer: ReturnType<typeof setTimeout> | null = null;
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;

  /** Virtual scrolling: only visible rows are rendered, so big files stay light. */
  private static readonly ROW_HEIGHT = 48;
  protected readonly scrollTop = signal(0);
  protected readonly viewportHeight = signal(600);

  constructor() {
    // Restore persisted view preferences (survive refreshes within the tab).
    this.reviewMode.set(this.session.ui().reviewMode);
    this.validationOpen.set(this.session.ui().validationOpen);
    // Restore the previously selected language from UI state.
    const saved = this.session.ui().selectedLang;
    if (saved && this.session.targetLangs().includes(saved)) {
      this.activeLang.set(saved);
    }
    // Keep the active tab valid as languages are added/removed. '' is the
    // English (source) tab and stays selected even when languages exist.
    effect(() => {
      const langs = this.session.targetLangs();
      const current = this.activeLang();
      if (langs.length === 0) {
        this.activeLang.set('');
      } else if (current !== '' && !langs.includes(current)) {
        this.activeLang.set(langs[0]);
      }
    });
    // Persist view preferences and the selected language into UI state.
    effect(() => {
      this.session.updateUi({ selectedLang: this.activeLang() || null });
    });
    effect(() => {
      this.session.updateUi({ reviewMode: this.reviewMode() });
    });
    effect(() => {
      this.session.updateUi({ validationOpen: this.validationOpen() });
    });
    // Keep the review position valid as entries change (e.g. fixing an issue).
    effect(() => {
      const length = this.reviewEntries().length;
      const index = this.reviewIndex();
      if (length === 0) {
        this.reviewIndex.set(0);
      } else if (index > length - 1) {
        this.reviewIndex.set(length - 1);
      }
    });
    // Re-show the duplicate-key banner whenever a new file is uploaded.
    effect(() => {
      this.session.duplicatePaths();
      this.dupDismissed.set(false);
    });
    // Preview is only meaningful on a clean project: close it if issues appear.
    effect(() => {
      if (this.validationCount() > 0) {
        this.previewOpen.set(false);
      }
    });
    // Measure the table viewport once the layout is available.
    afterNextRender(() => {
      const el = this.tableScroll()?.nativeElement;
      if (el) {
        this.viewportHeight.set(el.clientHeight || 600);
      }
    });
  }

  protected readonly filteredEntries = computed(() => {
    const query = this.session.ui().search.trim().toLowerCase();
    const languages = this.session.languages();
    return Object.entries(this.session.english())
      .filter(([key, englishValue]) => {
        if (query === '') {
          return true;
        }
        if (key.toLowerCase().includes(query) || englishValue.toLowerCase().includes(query)) {
          return true;
        }
        // Also match any translation value.
        for (const map of Object.values(languages)) {
          if ((map[key] ?? '').toLowerCase().includes(query)) {
            return true;
          }
        }
        return false;
      })
      .sort((a, b) => a[0].localeCompare(b[0]));
  });

  protected readonly progress = computed(() => {
    const lang = this.activeLang();
    const total = this.session.totalKeys();
    if (lang === '' || total === 0) {
      return 0;
    }
    const values = this.session.languages()[lang] ?? {};
    let filled = 0;
    for (const value of Object.values(values)) {
      if (value.trim() !== '') {
        filled++;
      }
    }
    return Math.round((filled / total) * 100);
  });

  /** Per-language validation: missing translations and placeholder mismatches. */
  protected readonly validation = computed<Record<string, LangValidation>>(() => {
    const out: Record<string, LangValidation> = {};
    for (const lang of this.session.targetLangs()) {
      const missing: string[] = [];
      const mismatches: PlaceholderIssue[] = [];
      const map = this.session.languages()[lang] ?? {};
      for (const [key, englishValue] of Object.entries(this.session.english())) {
        const translation = map[key] ?? '';
        if (translation.trim() === '') {
          missing.push(key);
          continue;
        }
        const expected = extractPlaceholders(englishValue);
        const found = extractPlaceholders(translation);
        if (expected.join('|') !== found.join('|')) {
          mismatches.push({ key, expected, found });
        }
      }
      out[lang] = { missing, mismatches };
    }
    return out;
  });

  /** Duplicates the user has not yet picked a value for (still open issues). */
  protected readonly unresolvedDuplicates = computed(() =>
    this.session.duplicateChoices().filter((c) => !c.resolved),
  );

  protected readonly validationCount = computed(() => {
    let count = this.unresolvedDuplicates().length;
    for (const v of Object.values(this.validation())) {
      count += v.missing.length + v.mismatches.length;
    }
    return count;
  });

  /** Preview shows the final output as downloaded — locked until validation is clean. */
  protected readonly previewBlocked = computed(() => this.validationCount() > 0);

  protected readonly stats = computed(() => {
    const total = this.session.totalKeys();
    const words = Object.values(this.session.english()).reduce(
      (sum, value) => (value.trim() === '' ? sum : sum + value.trim().split(/\s+/).length),
      0,
    );
    const perLang = this.session.targetLangs().map((lang) => {
      const map = this.session.languages()[lang] ?? {};
      const filled = Object.values(map).filter((v) => v.trim() !== '').length;
      const chars = Object.values(map).reduce((sum, v) => sum + v.length, 0);
      return { lang, filled, missing: total - filled, chars };
    });
    return { total, words, perLang };
  });

  protected readonly otherLangs = computed(() =>
    this.session.targetLangs().filter((lang) => lang !== this.activeLang()),
  );

  /** Final draft of the active language: tree view + raw JSON as downloaded. */
  protected readonly preview = computed(() => {
    const source = this.session.englishSource() ?? {};
    const lang = this.previewLang();
    const translated = translateTemplate(source, this.session.languages()[lang] ?? {});
    return {
      english: renderTree(source),
      translated: renderTree(translated),
      raw: JSON.stringify(translated, null, 2),
    };
  });

  /** Keys with issues for the active language. */
  protected readonly reviewEntries = computed(() => {
    const lang = this.activeLang();
    if (lang === '') {
      return [];
    }
    const issues = new Set<string>();
    for (const key of this.validation()[lang].missing) {
      issues.add(key);
    }
    for (const issue of this.validation()[lang].mismatches) {
      issues.add(issue.key);
    }
    // Unresolved duplicate source keys are worth reviewing in every language.
    // Once the user picks a value, the duplicate is fixed and drops out.
    for (const choice of this.unresolvedDuplicates()) {
      issues.add(choice.path);
    }
    return this.filteredEntries().filter(([key]) => issues.has(key));
  });

  protected readonly reviewCount = computed(() => this.reviewEntries().length);

  /** The rows the table shows: everything, or only review items. */
  protected readonly visibleEntries = computed(() =>
    this.reviewMode() ? this.reviewEntries() : this.filteredEntries(),
  );

  /** Windowed slice of the visible rows plus spacer sizes for virtualization. */
  protected readonly windowedEntries = computed(() => {
    const entries = this.visibleEntries();
    const total = entries.length;
    if (total === 0) {
      return { rows: entries, start: 0, total };
    }
    const buffer = 10;
    const start = Math.max(0, Math.floor(this.scrollTop() / Workspace.ROW_HEIGHT) - buffer);
    const end = Math.min(
      total,
      Math.ceil((this.scrollTop() + this.viewportHeight()) / Workspace.ROW_HEIGHT) + buffer,
    );
    return { rows: entries.slice(start, end), start, total };
  });

  protected readonly topSpacer = computed(
    () => this.windowedEntries().start * Workspace.ROW_HEIGHT,
  );

  protected readonly bottomSpacer = computed(
    () =>
      (this.windowedEntries().total -
        (this.windowedEntries().start + this.windowedEntries().rows.length)) *
      Workspace.ROW_HEIGHT,
  );

  protected valueFor(lang: string, key: string): string {
    return this.session.languages()[lang]?.[key] ?? '';
  }

  /** Per-language completion percentage (shown in the language tabs). */
  protected progressFor(lang: string): number {
    const total = this.session.totalKeys();
    if (total === 0) {
      return 0;
    }
    const map = this.session.languages()[lang] ?? {};
    let filled = 0;
    for (const value of Object.values(map)) {
      if (value.trim() !== '') {
        filled++;
      }
    }
    return Math.round((filled / total) * 100);
  }

  protected decisionFor(lang: string, key: string): DecisionStatus {
    return this.session.decisions()[key]?.[lang] ?? 'pending';
  }

  protected onEdit(lang: string, key: string, event: Event): void {
    this.session.setTranslation(lang, key, (event.target as HTMLInputElement).value);
  }

  protected onEditEnglish(key: string, event: Event): void {
    this.session.editEnglishKey(key, (event.target as HTMLInputElement).value);
  }

  protected onSearch(event: Event): void {
    this.session.updateUi({ search: (event.target as HTMLInputElement).value });
  }

  protected addLang(): void {
    const lang = this.newLang().trim();
    if (lang === '') {
      return;
    }
    this.session.addTargetLanguage(lang);
    this.activeLang.set(lang);
    this.newLang.set('');
  }

  protected removeLang(lang: string): void {
    this.session.removeTargetLanguage(lang);
  }

  protected autoFill(): void {
    const lang = this.activeLang();
    if (lang !== '') {
      this.session.autoFill(lang);
    }
  }

  protected async importFile(lang: string, event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) {
      return;
    }
    try {
      const parsed = JSON.parse(await file.text()) as JsonValue;
      const count = this.session.importLanguageTranslations(lang, parsed);
      // Report coverage against the English source after the import.
      const missing = this.validation()[lang].missing;
      const unknown = Object.keys(flattenJson(parsed)).filter(
        (key) => this.session.english()[key] === undefined,
      );
      const parts: string[] = [`Imported ${count} strings into "${lang}".`];
      if (missing.length > 0) {
        const list = missing.slice(0, 5).join(', ') + (missing.length > 5 ? ', …' : '');
        parts.push(
          `${missing.length} source key${missing.length === 1 ? '' : 's'} still missing: ${list}`,
        );
      } else {
        parts.push('All source keys covered ✓');
      }
      if (unknown.length > 0) {
        parts.push(`${unknown.length} unknown key${unknown.length === 1 ? '' : 's'} ignored.`);
      }
      this.showNotice(parts.join(' '));
      // Surface any still-missing source keys right away.
      if (missing.length > 0) {
        this.validationOpen.set(true);
      }
    } catch (err) {
      this.actionError.set(err instanceof Error ? err.message : 'Could not read the file.');
    }
  }

  protected async addKey(): Promise<void> {
    const values = await this.formDialog.open({
      title: 'Add key',
      lines: ['Add a new translation key with its English value.'],
      fields: [
        { name: 'path', label: 'Key path', placeholder: 'e.g. menu.home.title' },
        { name: 'value', label: 'English value', placeholder: 'Hello' },
      ],
      submitLabel: 'Add key',
    });
    if (!values) {
      return;
    }
    try {
      this.session.addKey(values['path'] ?? '', values['value'] ?? '');
    } catch (err) {
      this.actionError.set(err instanceof Error ? err.message : 'Could not add the key.');
    }
  }

  protected removeKey(key: string): void {
    this.session.removeKey(key);
  }

  /** Applies the user's pick for a duplicated key (in-page, no popup). */
  protected onDuplicatePick(path: string, event: Event): void {
    const index = Number((event.target as HTMLSelectElement).value);
    const choice = this.session.duplicateChoices().find((c) => c.path === path);
    if (choice && choice.values[index] !== undefined) {
      this.session.chooseDuplicateValue(path, choice.values[index]);
    }
  }

  /** The duplicate choice for a table row key, if that key is duplicated. */
  protected duplicateChoiceFor(path: string): {
    path: string;
    values: JsonValue[];
    chosen: JsonValue;
  } | undefined {
    return this.session.duplicateChoices().find((c) => c.path === path);
  }

  /** Label of the value currently kept for a duplicate (for the ✓ fixed row). */
  protected keptLabel(choice: { values: JsonValue[]; chosen: JsonValue }): string {
    return this.valueOptions(choice).find((o) => o.selected)?.label ?? '';
  }

  /** Opens/closes the pencil picker for a row (kept inside the cell, no popup). */
  protected toggleDupPicker(path: string, event: Event): void {
    event.stopPropagation();
    this.dupPickerKey.update((current) => (current === path ? null : path));
  }

  /** Picks a duplicate value from the row's inline picker and closes it. */
  protected pickDuplicateFromRow(path: string, event: Event): void {
    this.onDuplicatePick(path, event);
    this.dupPickerKey.set(null);
  }

  /**
   * Dropdown entries for a duplicated key: every value with a human label
   * (identical values get an occurrence suffix) plus which one is selected.
   */
  protected valueOptions(choice: {
    values: JsonValue[];
    chosen: JsonValue;
  }): { label: string; raw: JsonValue; selected: boolean }[] {
    const seen = new Map<string, number>();
    const chosenRaw = JSON.stringify(choice.chosen);
    return choice.values.map((v) => {
      const raw = typeof v === 'string' ? v : (JSON.stringify(v) ?? '');
      const count = seen.get(raw) ?? 0;
      seen.set(raw, count + 1);
      return {
        label: count > 0 ? `${raw} (${count + 1})` : raw,
        raw: v,
        // Value-based compare: survives the sessionStorage JSON round-trip.
        selected: JSON.stringify(v) === chosenRaw,
      };
    });
  }

  protected startRename(): void {
    this.editName.set(this.session.project()?.name ?? '');
    this.renaming.set(true);
  }

  protected saveRename(): void {
    this.session.renameProject(this.editName());
    this.renaming.set(false);
  }

  protected cancelRename(): void {
    this.renaming.set(false);
  }

  protected toggleHistory(): void {
    this.session.updateUi({ historyOpen: !this.session.ui().historyOpen });
  }

  protected toggleReview(): void {
    this.reviewMode.update((mode) => !mode);
    this.reviewIndex.set(0);
  }

  protected togglePreview(): void {
    if (this.validationCount() > 0) {
      return;
    }
    this.previewOpen.update((open) => !open);
    const active = this.activeLang();
    this.previewLang.set(active === '' ? (this.session.project()?.sourceLang ?? 'en') : active);
  }

  /* ---- JSON editor (English source + target languages) ---- */

  /** Draft JSON for the language being edited ('' = English source). */
  private jsonDraftFor(lang: string): string {
    if (lang === '') {
      return JSON.stringify(this.session.englishSource() ?? {}, null, 2);
    }
    const source = this.session.englishSource() ?? {};
    return JSON.stringify(renderTranslatedDraft(source, this.session.languages()[lang] ?? {}), null, 2);
  }

  /** Opens the editor for the active tab ('' = English source, else the language). */
  protected openJsonEditor(): void {
    const lang = this.activeLang();
    this.jsonLang.set(lang);
    this.jsonDraft.set(this.jsonDraftFor(lang));
    this.jsonError.set('');
    this.jsonEditorOpen.set(true);
  }

  /** Switches which JSON the editor shows ('' = English source, else a language). */
  protected selectJsonLang(lang: string): void {
    this.jsonLang.set(lang);
    this.jsonDraft.set(this.jsonDraftFor(lang));
    this.jsonError.set('');
  }

  protected closeJsonEditor(): void {
    this.jsonEditorOpen.set(false);
    this.jsonError.set('');
  }

  protected onJsonInput(event: Event): void {
    this.jsonDraft.set((event.target as HTMLTextAreaElement).value);
  }

  /** Pretty-prints the draft if it parses; keeps the text otherwise. */
  protected formatJson(): void {
    try {
      this.jsonDraft.set(JSON.stringify(JSON.parse(this.jsonDraft()), null, 2));
      this.jsonError.set('');
    } catch {
      this.jsonError.set('Invalid JSON — cannot format.');
    }
  }

  /** Applies the edited JSON, live-updating the whole project. */
  protected applyJsonEdits(): void {
    const lang = this.jsonLang();
    try {
      if (lang === '') {
        this.session.replaceEnglishSource(this.jsonDraft());
        this.showNotice('English source updated.');
      } else {
        this.session.replaceTranslationsJson(lang, this.jsonDraft());
        this.showNotice(`Translations for "${lang}" updated.`);
      }
      this.jsonEditorOpen.set(false);
      this.jsonError.set('');
    } catch (err) {
      this.jsonError.set(err instanceof Error ? err.message : 'Could not apply the JSON edits.');
    }
  }

  protected async copyPreviewJson(): Promise<void> {
    const text = this.preview().raw;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    this.previewCopied.set(true);
    setTimeout(() => this.previewCopied.set(false), 1500);
  }

  protected toggleFill(): void {
    this.fillOpen.update((open) => !open);
    this.fillSource.set(this.otherLangs()[0] ?? '');
  }

  protected doFill(): void {
    const source = this.fillSource();
    const active = this.activeLang();
    if (source !== '' && active !== '') {
      const count = this.session.fillFrom(active, source);
      this.showNotice(
        count > 0 ? `Copied ${count} strings from "${source}".` : 'Nothing to copy — target is full or source is empty.',
      );
    }
    this.fillOpen.set(false);
  }

  protected async importCsv(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) {
      return;
    }
    try {
      const rows = parseCsv(await file.text());
      if (rows.length < 2) {
        throw new Error('The CSV file has no data rows.');
      }
      const header = rows[0].map((h) => h.trim());
      const keyColumn = header.findIndex((h) => h.toLowerCase() === 'key');
      if (keyColumn === -1) {
        throw new Error('The CSV must have a "Key" column.');
      }
      const sourceLang = this.session.project()?.sourceLang ?? 'en';
      let total = 0;
      for (let column = 0; column < header.length; column++) {
        if (column === keyColumn) {
          continue;
        }
        const lang = header[column];
        if (lang === '' || lang === sourceLang) {
          continue;
        }
        const map: Record<string, string> = {};
        for (let row = 1; row < rows.length; row++) {
          const key = (rows[row][keyColumn] ?? '').trim();
          if (key === '' || this.session.english()[key] === undefined) {
            continue;
          }
          const value = (rows[row][column] ?? '').trim();
          if (value !== '') {
            map[key] = value;
          }
        }
        if (Object.keys(map).length > 0) {
          total += this.session.importTranslationsMap(lang, map);
        }
      }
      this.showNotice(
        total > 0
          ? `Imported ${total} translations from CSV.`
          : 'No matching translations found in the CSV.',
      );
    } catch (err) {
      this.actionError.set(err instanceof Error ? err.message : 'Could not read the CSV file.');
    }
  }

  protected showNotice(message: string): void {
    this.notice.set(message);
    if (this.noticeTimer) {
      clearTimeout(this.noticeTimer);
    }
    this.noticeTimer = setTimeout(() => this.notice.set(''), 4000);
  }

  protected reviewPrev(): void {
    this.reviewIndex.update((index) => Math.max(0, index - 1));
  }

  protected reviewNext(): void {
    this.reviewIndex.update((index) =>
      Math.min(Math.max(this.reviewEntries().length - 1, 0), index + 1),
    );
  }

  protected currentIssueKey(): string {
    return this.reviewEntries()[this.reviewIndex()]?.[0] ?? '';
  }

  protected focusSearch(): void {
    this.searchInput()?.nativeElement.focus();
  }

  protected onTableScroll(event: Event): void {
    const el = event.target as HTMLElement;
    this.scrollTop.set(el.scrollTop);
    this.viewportHeight.set(el.clientHeight || 600);
  }

  protected async copyValue(lang: string, key: string): Promise<void> {
    const value = this.valueFor(lang, key);
    if (value === '') {
      return;
    }
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      // Fallback for non-secure contexts.
      const textarea = document.createElement('textarea');
      textarea.value = value;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    this.copiedKey.set(`${lang}:${key}`);
    if (this.copyTimer) {
      clearTimeout(this.copyTimer);
    }
    this.copyTimer = setTimeout(() => this.copiedKey.set(null), 1500);
  }

  /* ---- Export / download ---- */

  protected toggleExport(): void {
    this.exportOpen.update((open) => !open);
  }

  protected closeExport(): void {
    this.exportOpen.set(false);
  }

  protected downloadZip(): void {
    this.session.flush();
    void this.download.downloadProjectZip();
  }

  protected exportNested(): void {
    this.session.flush();
    if (this.activeLang() === '') {
      this.download.downloadSource();
    } else {
      this.download.downloadLanguage(this.activeLang());
    }
    this.closeExport();
  }

  protected exportFlat(): void {
    this.session.flush();
    if (this.activeLang() === '') {
      this.download.downloadSourceFlat();
    } else {
      this.download.downloadLanguageFlat(this.activeLang());
    }
    this.closeExport();
  }

  protected exportPo(): void {
    if (this.activeLang() === '') {
      return;
    }
    this.session.flush();
    this.download.downloadLanguagePo(this.activeLang());
    this.closeExport();
  }

  protected exportCombined(): void {
    this.session.flush();
    this.download.downloadCombined();
    this.closeExport();
  }

  protected exportAllIndividual(): void {
    this.session.flush();
    this.download.downloadAllIndividual();
    this.closeExport();
  }

  protected exportCsv(): void {
    this.session.flush();
    this.download.downloadCsv();
    this.closeExport();
  }

  protected exportBackup(): void {
    this.session.flush();
    this.download.downloadProjectBackup();
    this.closeExport();
  }

  protected exportXliff(): void {
    if (this.activeLang() === '') {
      return;
    }
    this.session.flush();
    this.download.downloadLanguageXliff(this.activeLang());
    this.closeExport();
  }

  protected exportIos(): void {
    if (this.activeLang() === '') {
      return;
    }
    this.session.flush();
    this.download.downloadLanguageIosStrings(this.activeLang());
    this.closeExport();
  }

  protected exportProperties(): void {
    if (this.activeLang() === '') {
      return;
    }
    this.session.flush();
    this.download.downloadLanguageProperties(this.activeLang());
    this.closeExport();
  }

  protected exportArb(): void {
    if (this.activeLang() === '') {
      return;
    }
    this.session.flush();
    this.download.downloadLanguageArb(this.activeLang());
    this.closeExport();
  }

  protected timeOf(iso: string): string {
    return iso.slice(11, 19);
  }

  /**
   * Keyboard shortcuts (ignored while typing in a field):
   * Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y redo, Ctrl/Cmd+F or `/`
   * focus search, Ctrl/Cmd+S save now, Escape closes the export menu/panels.
   */
  @HostListener('document:keydown', ['$event'])
  protected onKeydown(event: KeyboardEvent): void {
    const key = event.key.toLowerCase();
    const typing =
      event.target instanceof HTMLElement &&
      (event.target.tagName === 'INPUT' ||
        event.target.tagName === 'TEXTAREA' ||
        event.target.isContentEditable);

    if (key === 'escape') {
      this.exportOpen.set(false);
      this.validationOpen.set(false);
      return;
    }

    const modifier = event.ctrlKey || event.metaKey;
    if (!modifier && key === '/' && !typing) {
      event.preventDefault();
      this.focusSearch();
      return;
    }
    if (!modifier || typing) {
      return;
    }
    if (key === 'z') {
      event.preventDefault();
      if (event.shiftKey) {
        this.session.redo();
      } else {
        this.session.undo();
      }
    } else if (key === 'y') {
      event.preventDefault();
      this.session.redo();
    } else if (key === 'f') {
      event.preventDefault();
      this.focusSearch();
    } else if (key === 's') {
      event.preventDefault();
      this.session.flush();
    }
  }
}
