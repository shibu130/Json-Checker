// See AGENTS.md §3.4 & §4.5 — export/download formats.
import { Injectable, inject } from '@angular/core';
import JSZip from 'jszip';
import { SessionService } from './session.service';
import { translateTemplate } from '../utils/json-flatten';
import {
  BackupProjectFile,
  DecisionStatus,
  HistoryEntry,
  JsonValue,
  ProjectMeta,
} from '../models/session';

/**
 * Produces the permanent user output. sessionStorage holds the temporary
 * working session; downloaded JSON/ZIP files are the durable results.
 */
@Injectable({ providedIn: 'root' })
export class DownloadService {
  private readonly session = inject(SessionService);

  /** Downloads the English source as nested JSON (the source tab's file). */
  downloadSource(): void {
    const { name, sourceLang, source } = this.currentState();
    this.saveJson(`${safeName(name)}-${sourceLang}.json`, source);
  }

  /** Downloads the English source as a flat dotted-key JSON map. */
  downloadSourceFlat(): void {
    const { name, sourceLang, english } = this.currentState();
    this.saveJson(`${safeName(name)}-${sourceLang}-flat.json`, english);
  }

  /** Downloads a single language as nested JSON (mirrors the source structure). */
  downloadLanguage(lang: string): void {
    const { name, source, flat } = this.currentState();
    const data = translateTemplate(source, flat[lang] ?? {});
    this.saveJson(`${safeName(name)}-${lang}.json`, data);
  }

  /** Downloads a single language as a flat dotted-key JSON map. */
  downloadLanguageFlat(lang: string): void {
    const { name, flat } = this.currentState();
    const data = flat[lang] ?? {};
    this.saveJson(`${safeName(name)}-${lang}-flat.json`, data);
  }

  /** Downloads a single language as a gettext .po file. */
  downloadLanguagePo(lang: string): void {
    const { name, flat } = this.currentState();
    const map = flat[lang] ?? {};
    const lines: string[] = [
      `msgid ""`,
      `msgstr ""`,
      `"Content-Type: text/plain; charset=UTF-8\\n"`,
      `"Language: ${lang}\\n"`,
      '',
    ];
    for (const [key, value] of Object.entries(map)) {
      if (value === '') {
        continue;
      }
      lines.push(`#. ${key}`);
      lines.push(`msgid ${poQuote(key)}`);
      lines.push(`msgstr ${poQuote(value)}`);
      lines.push('');
    }
    this.saveBlob(`${safeName(name)}-${lang}.po`, lines.join('\n'), 'text/plain');
  }

  /** Downloads every language in one combined nested JSON file. */
  downloadCombined(): void {
    const { name, source, targetLangs, flat } = this.currentState();
    const combined: Record<string, JsonValue> = { en: source };
    for (const lang of targetLangs) {
      combined[lang] = translateTemplate(source, flat[lang] ?? {});
    }
    this.saveJson(`${safeName(name)}-all-languages.json`, combined);
  }

  /**
   * Downloads each language as its own single JSON file — the source plus one
   * file per target language. Files are staggered slightly so the browser
   * doesn't block the multiple automatic downloads.
   */
  downloadAllIndividual(): void {
    const { name, sourceLang, source, targetLangs, flat } = this.currentState();
    const base = safeName(name);
    const files: { filename: string; data: unknown }[] = [
      { filename: `${base}-${sourceLang}.json`, data: source },
      ...targetLangs.map((lang) => ({
        filename: `${base}-${lang}.json`,
        data: translateTemplate(source, flat[lang] ?? {}),
      })),
    ];
    files.forEach((file, index) => {
      setTimeout(() => this.saveJson(file.filename, file.data), index * 250);
    });
  }

  /** Downloads a CSV review sheet: one row per key, one column per language. */
  downloadCsv(): void {
    const { name, sourceLang, english, flat, targetLangs } = this.currentState();
    const header = ['Key', sourceLang, ...targetLangs];
    const rows = Object.keys(english)
      .sort((a, b) => a.localeCompare(b))
      .map((key) => [
        key,
        english[key] ?? '',
        ...targetLangs.map((lang) => flat[lang]?.[key] ?? ''),
      ]);
    const csv = [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\n');
    this.saveBlob(`${safeName(name)}-review.csv`, `\uFEFF${csv}`, 'text/csv');
  }

  /** Downloads the full project state as a single importable backup file. */
  downloadProjectBackup(): void {
    const { name, source, targetLangs, flat, decisions, project, history } =
      this.currentState();
    if (project === null) {
      return;
    }
    const backup: BackupProjectFile = {
      kind: 'localization-app-backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      project,
      source,
      english: this.session.english(),
      languages: flat,
      decisions,
      history,
    };
    this.saveJson(`${safeName(name)}-project-backup.json`, backup);
  }

  /** Downloads the active language as an XLIFF 1.2 file. */
  downloadLanguageXliff(lang: string): void {
    const { name, sourceLang, english, flat } = this.currentState();
    const map = flat[lang] ?? {};
    const units = Object.entries(map)
      .filter(([, value]) => value !== '')
      .map(([key, value]) => {
        const source = english[key] ?? '';
        return (
          `    <trans-unit id="${xmlEscape(key)}">\n` +
          `      <source>${xmlEscape(source)}</source>\n` +
          `      <target>${xmlEscape(value)}</target>\n` +
          `    </trans-unit>`
        );
      })
      .join('\n');
    const xliff =
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<xliff version="1.2" xmlns="urn:oasis:names:tc:xliff:document:1.2">\n` +
      `  <file source-language="${xmlEscape(sourceLang)}" target-language="${xmlEscape(
        lang,
      )}" datatype="plaintext" original="${xmlEscape(name)}">\n` +
      `    <body>\n${units}\n    </body>\n` +
      `  </file>\n` +
      `</xliff>\n`;
    this.saveBlob(`${safeName(name)}-${lang}.xlf`, xliff, 'application/xliff+xml');
  }

  /** Downloads the active language as an iOS/macOS .strings file. */
  downloadLanguageIosStrings(lang: string): void {
    const { name, flat } = this.currentState();
    const map = flat[lang] ?? {};
    const lines = Object.entries(map)
      .filter(([, value]) => value !== '')
      .map(([key, value]) => `"${stringsEscape(key)}" = "${stringsEscape(value)}";`);
    this.saveBlob(`${safeName(name)}-${lang}.strings`, lines.join('\n'), 'text/plain');
  }

  /** Downloads the active language as a Java .properties file. */
  downloadLanguageProperties(lang: string): void {
    const { name, flat } = this.currentState();
    const map = flat[lang] ?? {};
    const lines = [
      `# Generated by Localization App — language: ${lang}`,
      '',
      ...Object.entries(map)
        .filter(([, value]) => value !== '')
        .map(([key, value]) => `${propertiesEscapeKey(key)}=${propertiesEscapeValue(value)}`),
    ];
    this.saveBlob(`${safeName(name)}-${lang}.properties`, lines.join('\n'), 'text/plain');
  }

  /** Downloads the active language as a Flutter ARB file. */
  downloadLanguageArb(lang: string): void {
    const { name, flat } = this.currentState();
    const map = flat[lang] ?? {};
    const arb: Record<string, string> = { '@@locale': lang };
    for (const [key, value] of Object.entries(map)) {
      if (value !== '') {
        arb[key] = value;
      }
    }
    this.saveJson(`${safeName(name)}-${lang}.arb`, arb);
  }

  /** Downloads a ZIP with the source, every language, decisions, project meta and history. */
  async downloadProjectZip(): Promise<void> {
    const { name, source, targetLangs, flat, decisions, project, history } =
      this.currentState();
    const zip = new JSZip();
    const base = safeName(name);
    zip.file(`${base}-en.json`, JSON.stringify(source, null, 2));
    for (const lang of targetLangs) {
      zip.file(
        `${base}-${lang}.json`,
        JSON.stringify(translateTemplate(source, flat[lang] ?? {}), null, 2),
      );
    }
    zip.file('decisions.json', JSON.stringify(decisions, null, 2));
    zip.file('project.json', JSON.stringify(project, null, 2));
    zip.file('history.json', JSON.stringify(history, null, 2));
    const blob = await zip.generateAsync({ type: 'blob' });
    this.saveBlob(`${base}-localization.zip`, blob, 'application/zip');
  }

  private currentState(): {
    name: string;
    sourceLang: string;
    english: Record<string, string>;
    source: JsonValue;
    targetLangs: string[];
    flat: Record<string, Record<string, string>>;
    decisions: Record<string, Record<string, DecisionStatus>>;
    project: ProjectMeta | null;
    history: HistoryEntry[];
  } {
    return {
      name: this.session.project()?.name ?? 'project',
      sourceLang: this.session.project()?.sourceLang ?? 'en',
      english: this.session.english(),
      source: this.session.englishSource() ?? {},
      targetLangs: this.session.targetLangs(),
      flat: this.session.languages(),
      decisions: this.session.decisions(),
      project: this.session.project(),
      history: this.session.history(),
    };
  }

  private saveJson(filename: string, data: unknown): void {
    this.saveBlob(filename, JSON.stringify(data, null, 2), 'application/json');
  }

  private saveBlob(filename: string, data: Blob | string, type: string): void {
    const blob = data instanceof Blob ? data : new Blob([data], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }
}

function safeName(name: string): string {
  const cleaned = name.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '');
  return cleaned === '' ? 'project' : cleaned;
}

/** gettext quoting: wrap in double quotes, escape backslashes and quotes. */
function poQuote(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`;
}

/** CSV cell: quote when it contains a comma, quote or newline. */
function csvCell(value: string): string {
  if (/[",\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/** XML/HTML escaping for XLIFF. */
function xmlEscape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Escaping for iOS .strings values (keys and values). */
function stringsEscape(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}

/** Java .properties key escaping (leading specials). */
function propertiesEscapeKey(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/^[#!]/, '\\$&')
    .replace(/[=: ]/g, '\\$&');
}

/** Java .properties value escaping. */
function propertiesEscapeValue(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t');
}
