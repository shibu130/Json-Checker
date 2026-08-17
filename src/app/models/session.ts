// See AGENTS.md §1.5 — shared types + sessionStorage key constants.

/**
 * Session-related types for the localization app.
 *
 * All persistent session data lives under the `localization-app:` namespace in
 * sessionStorage. Each browser tab gets its own independent session because
 * sessionStorage is per-tab by nature.
 */

export interface ProjectMeta {
  /** Unique id for the session — hidden from the UI, used to prevent state mixing. */
  sessionId: string;
  /** Name of the uploaded source file (without extension). */
  name: string;
  /** Source language of the uploaded JSON. */
  sourceLang: string;
  /** Target languages being translated into, e.g. ['es', 'fr']. */
  targetLangs: string[];
  createdAt: number;
  updatedAt: number;
}

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

/** How a translation value came to be. */
export type DecisionStatus = 'manual' | 'auto' | 'pending';

export interface HistoryEntry {
  id: string;
  /** ISO timestamp. */
  time: string;
  type:
    | 'upload'
    | 'edit'
    | 'edit-source'
    | 'auto-fill'
    | 'import'
    | 'language-added'
    | 'language-removed'
    | 'key-added'
    | 'key-removed'
    | 'project-imported'
    | 'undo'
    | 'redo'
    | 'new-session';
  detail: string;
  /** Language this entry belongs to (edits, fills, imports, language events). */
  lang?: string;
  /** Structured change data for translation edits. */
  key?: string;
  sourceValue?: string;
  prevValue?: string;
  newValue?: string;
}

export interface UiState {
  search: string;
  selectedLang: string | null;
  historyOpen: boolean;
  /** 'light' | 'dark', or null to follow the system preference. */
  theme: 'light' | 'dark' | null;
  reviewMode: boolean;
  validationOpen: boolean;
}

/**
 * The application's own namespace inside sessionStorage.
 * Only keys starting with `localization-app:` are ever touched — the app never
 * calls `sessionStorage.clear()`, so unrelated session data stays untouched.
 */
export const SESSION_KEYS = {
  project: 'localization-app:project',
  english: 'localization-app:english',
  source: 'localization-app:source',
  languages: 'localization-app:languages',
  decisions: 'localization-app:decisions',
  history: 'localization-app:history',
  ui: 'localization-app:ui',
  duplicates: 'localization-app:duplicates',
} as const;

/**
 * Structure of the exported/imported project backup file. Carries a `kind`
 * marker so plain language files are never mistaken for a backup.
 */
export interface BackupProjectFile {
  kind: 'localization-app-backup';
  version: 1;
  exportedAt: string;
  project: ProjectMeta;
  source: JsonValue;
  english: Record<string, string>;
  languages: Record<string, Record<string, string>>;
  decisions: Record<string, Record<string, DecisionStatus>>;
  history: HistoryEntry[];
}
