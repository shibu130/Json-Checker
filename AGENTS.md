# AGENTS.md — Localization App knowledge graph

A complete handoff map for AI agents and developers. Every entity, relationship,
data flow, state machine, and rule is documented so the project can be picked up
without re-reading all the code. Read this before editing; `README.md` is the
user-facing summary.

---

## 0. Entity map (the whole graph)

```
                    ┌────────────────────────────────────────────────┐
                    │ src/main.ts                                    │
                    │   bootstrapApplication(App, appConfig)         │
                    └──────────────────────┬─────────────────────────┘
                                           │ renders
                                           ▼
                    ┌────────────────────────────────────────────────┐
                    │ [App] (app.ts / app.html / app.scss)           │
                    │   injects: SessionService, DialogService,      │
                    │            DownloadService                     │
                    │   owns: theme computed, onNewSession,          │
                    │         beforeunload guard                     │
                    └──┬──────────┬──────────┬───────────┬───────────┘
                       │          │          │           │
             hasProject?│          │          │           │
                       ▼          ▼          ▼           ▼
              [UploadScreen]  [Workspace]  [DialogHost] [FormDialogHost]
                       │          │          │           │
                       │          │          │           │
                       ▼          ▼          ▼           ▼
              ┌────────────────────────────────────────────────────────┐
              │               [SessionService]  (the hub)              │
              │  state signals + persistence + undo/redo + lifecycle   │
              │  injects: SessionStorageService                        │
              │  uses: flattenJson, setPath, duplicateKeyChoices       │
              └───────┬───────────────────┬────────────────────┬───────┘
                      │                   │                    │
                      ▼                   ▼                    ▼
        [SessionStorageService]  [DownloadService]      utils + models
        (namespaced wrapper)     (injects Session,      (pure functions)
                                 uses translateTemplate, JSZip)
```

**Dependency rule:** components → services → utils/models. Services never import
components; utils never import services. `[SessionService]` is the single source
of truth — all derived state lives in component `computed`s, never in the service.

---

## 1. Entities (nodes)

### 1.1 Entry / bootstrap

| Node | File | Role |
|---|---|---|
| `main.ts` | `src/main.ts` | `bootstrapApplication(App, appConfig)` |
| `appConfig` | `src/app/app.config.ts` | `provideBrowserGlobalErrorListeners()` only |
| `SESSION_STORAGE` token | `session-storage.service.ts` | `InjectionToken<Storage>`; `factory: () => sessionStorage` — tests provide `FakeStorage` |

### 1.2 Components

| Node | Selector | Injects | Renders | Key responsibility |
|---|---|---|---|---|
| `[App]` | `app-root` | Session, Dialog, Download | UploadScreen \| Workspace, DialogHost, FormDialogHost | Header (theme toggle, New Session), footer, theme effect, beforeunload guard |
| `[UploadScreen]` | `app-upload-screen` | Session | — | JSON upload (pick/drag-drop), project-backup import; runs `duplicateKeyChoices(text)` then `loadEnglishSource` |
| `[Workspace]` | `app-workspace` | Session, Download, FormDialog | — | **The entire main UI** (tabs, toolbar, table, panels, editor) |
| `[DialogHost]` | `app-dialog-host` | DialogService | modal | Renders confirm dialogs; **Escape resolves `'cancel'`** |
| `[FormDialogHost]` | `app-form-dialog-host` | FormDialogService | modal | Renders form dialogs ("Add key"); re-inits model per open; **Escape cancels** |

### 1.3 Services

| Node | Injectable | State it owns | Outgoing edges |
|---|---|---|---|
| `[SessionService]` | root | all project signals (see §2) | `SessionStorageService`, `flattenJson`, `setPath`, `duplicateKeyChoices` |
| `[DownloadService]` | root | none (stateless) | `SessionService`, `translateTemplate`, JSZip |
| `[DialogService]` | root | `dialog` signal + resolver | `DialogHost` consumes |
| `[FormDialogService]` | root | `dialog` signal + resolver | `FormDialogHost` consumes |
| `[SessionStorageService]` | root | none | `SESSION_STORAGE` token |

### 1.4 Pure utils (no Angular imports — unit-testable standalone)

| Node | File | Functions | Notes |
|---|---|---|---|
| `[json-flatten]` | `utils/json-flatten.ts` | `flattenJson`, `translateTemplate`, `renderTranslatedDraft`, `renderTree`, `setPath` | See §6 for semantics |
| `[duplicate-keys]` | `utils/duplicate-keys.ts` | `findDuplicateKeys`, `duplicateKeyPaths`, `duplicateKeyChoices`, `scanKeys` (internal) | Text scanner, path-based (§7) |
| `[csv]` | `utils/csv.ts` | `parseCsv` | Quoted fields, escaped quotes, embedded newlines, CRLF |

### 1.5 Models

| Node | File | Contents |
|---|---|---|
| `[session-models]` | `models/session.ts` | `ProjectMeta`, `JsonValue`, `DecisionStatus`, `HistoryEntry`, `UiState`, `BackupProjectFile`, `SESSION_KEYS` |
| `SESSION_KEYS` | same | `project`, `english`, `source`, `languages`, `decisions`, `history`, `ui`, `duplicates` — all prefixed `localization-app:` |

---

## 2. SessionService state (every signal)

| Signal | Type | Writes come from | Read by |
|---|---|---|---|
| `project` | `ProjectMeta \| null` | load, addTargetLanguage, remove, rename, import backup, persist | App, Workspace, Download |
| `englishSource` | `JsonValue \| null` | load, chooseDuplicateValue, replaceEnglishSource, import backup | Workspace (drafts, preview), Download |
| `english` | `Record<string,string>` | load, chooseDuplicateValue, editEnglishKey, addKey, removeKey, replaceEnglishSource | Workspace table/validation, Download |
| `languages` | `lang → map` | add/remove lang, setTranslation, autoFill, import, fillFrom, replaceTranslationsJson, replaceEnglishSource(prune) | Workspace, Download |
| `decisions` | `key → lang → status` | setTranslation, autoFill, fillFrom, import, replaceTranslationsJson, editEnglishKey(clear auto) | Workspace table badges |
| `history` | `HistoryEntry[]` | `pushHistory` (every op) | Workspace history panel, Download backup |
| `duplicateChoices` | `DuplicateKeyChoice[]` | setDuplicateChoices (upload/edit), chooseDuplicateValue | Workspace banner + validation |
| `ui` | `UiState` | `updateUi` | App (theme), Workspace |
| `dirty` | `boolean` | `markDirty()` → true; `persist()` → false | Workspace badge, App beforeunload |
| `savedAt` | `number \| null` | persist | — |
| `storageWarning` | `string` | persist catch (quota) | App alert banner |
| `undoStack` / `redoStack` | `Snapshot[]` | pushSnapshot / undo / redo | `canUndo`, `canRedo` |

**Computed:** `hasProject` (= `englishSource() !== null`), `targetLangs`, `totalKeys`,
`canUndo`, `canRedo`, `duplicatePaths`.

**Internal plumbing:** `Snapshot` = {project, englishSource, english, languages, decisions}.
`capture()` / `restore()`; `pushSnapshot()` (cap 100, clears redo); `pushHistory` (cap 300);
`markDirty()` → debounced `persist()` at 600ms; `persist()` → writes all keys + `flush()` cancels timer and persists immediately.

---

## 3. Relationships (edges) — who calls whom

### 3.1 `[App]` edges
- `session.initialize()` (constructor) → hydrates or fresh session
- `effect(theme)` → sets `data-bs-theme` + `colorScheme` on `<html>`
- `onNewSession()` → `session.hasProject()`, `session.dirty()`, `dialog.open()` (3-branch flow, §5.3), `session.flush()`, `download.downloadProjectZip()`, `session.startNewSession()`
- `beforeunload` → blocks when `hasProject() || dirty()`

### 3.2 `[UploadScreen]` edges
- `duplicateKeyChoices(text)` → `session.setDuplicateChoices(choices)` → `session.loadEnglishSource(parsed, name)`
- backup file → `session.importProjectBackup(parsed)`
- Errors → `error` signal → danger alert in template

### 3.3 `[Workspace]` edges (the dense node)

**Writes to SessionService:** `setTranslation` (onEdit), `editEnglishKey` (onEditEnglish),
`addTargetLanguage`, `removeTargetLanguage`, `autoFill`, `addKey`, `removeKey`,
`chooseDuplicateValue` (row picker + validation panel), `importTranslationsMap` (via `importTranslationsJson`→ `importLanguageTranslations`), `fillFrom`, `importLanguageTranslations` (importFile), `replaceEnglishSource` (editor), `replaceTranslationsJson` (editor), `renameProject`, `updateUi` (search/prefs), `undo`, `redo`, `flush`.

**Reads from SessionService (via computed):** `english`, `languages`, `decisions`, `history`, `targetLangs`, `duplicateChoices`, `ui`, `project`, `totalKeys`, `englishSource`.

**Injects:** `FormDialogService` (addKey), `DownloadService` (all exports).

### 3.4 `[DownloadService]` edges
- All `download*` methods read `currentState()` (name, sourceLang, english, source, targetLangs, flat=languages, decisions, project, history)
- `downloadCombined` builds `{ en: source, ...langs }`; `downloadAllIndividual` staggers downloads 250ms apart; `downloadProjectZip` uses JSZip
- Every export calls `session.flush()` first (from the Workspace button handler, not inside the service)

### 3.5 Dialog wiring
- `dialog.open(config)` → sets signal → `[DialogHost]` renders → button → `dialog.resolve(value)` → promise resolves
- Same pattern for `FormDialogService.open` → `submit(values)` / `cancel()` → `null`

---

## 4. Data flows (ASCII sequences)

### 4.1 Upload flow
```
file ──► UploadScreen.loadFile
          ├─ JSON.parse(text)  (last-wins on duplicates)
          ├─ duplicateKeyChoices(text)  (text scan for real duplicates)
          ├─ session.setDuplicateChoices(choices)
          └─ session.loadEnglishSource(parsed, name)
                ├─ flattenJson(parsed) → english map
                ├─ project.name = filename; persist()
                └─ history += 'upload'
App template: hasProject() → renders [Workspace]
```

### 4.2 Translation edit flow
```
onEdit(lang, key, event)
  └─ session.setTranslation(lang, key, value)
       ├─ pushSnapshot()            (undo point)
       ├─ languages[lang][key] = value
       ├─ decisions[key][lang] = value.trim() ? 'manual' : 'pending'
       ├─ pushHistory('edit', ...)
       └─ markDirty() → debounce 600ms → persist()
Workspace recomputes (signals): validation, progress, stats, reviewEntries, preview, historyEntries
```

### 4.3 JSON editor apply flow (English)
```
applyJsonEdits() [active tab = source]
  └─ session.replaceEnglishSource(text)
       ├─ JSON.parse (throws → jsonError shown, state untouched)
       ├─ root must be object; must contain ≥1 string leaf
       ├─ pushSnapshot()
       ├─ duplicateChoices = duplicateKeyChoices(text)   (re-scan raw text)
       ├─ englishSource = parsed; english = flattenJson(parsed)
       ├─ prune languages/decisions for removed keys
       ├─ pushHistory('edit-source'); markDirty()
```

### 4.4 JSON editor apply flow (target language)
```
applyJsonEdits() [active tab = 'es']
  └─ session.replaceTranslationsJson('es', text)
       ├─ parse + validate object root
       ├─ pushSnapshot()
       ├─ keep only keys present in english() with non-empty value
       ├─ languages['es'] = next
       ├─ decisions: translated keys → 'manual'; removed/emptied → drop lang
       ├─ pushHistory('import'); markDirty()
Editor draft for a language = renderTranslatedDraft(source, languages[lang])
  → blanks (""), NOT English fallbacks → flatten round-trips cleanly
```

### 4.5 Export flow
```
button ─► session.flush() ─► download.downloadXxx() ─► saveBlob(name, data, type)
  names: {name}-{lang}.json / -flat.json / .po / .xlf / .strings / .properties / .arb
         {name}-all-languages.json / {name}-review.csv / {name}-project-backup.json
         {name}-localization.zip (JSZip)
  translated output = translateTemplate(source, languages[lang])   (English fallback)
  source tab: downloadSource() / downloadSourceFlat() → englishSource / english
```

### 4.6 Preview flow (gated)
```
togglePreview()
  if validationCount() > 0 → return (button also [disabled])
  else previewOpen = !previewOpen; previewLang = active tab (source → sourceLang)
effect: if validationCount() > 0 → previewOpen = false   (auto-close)
preview() computed = { english: renderTree(source),
                       translated: renderTree(translateTemplate(...)),
                       raw: JSON.stringify(translated, null, 2) }
copyPreviewJson() → navigator.clipboard, fallback execCommand
```

---

## 5. State machines

### 5.1 Session lifecycle
```
initialize()
  ├─ storage has project + english source → hydrate(meta)
  └─ else → freshSession()  (new sessionId, all keys reset)
startNewSession()
  ├─ clear timer, undo/redo, storage.clearProject() (namespaced only)
  └─ freshSession()
loadEnglishSource() → hasProject() true
dirty: markDirty() → persist() after 600ms (quota → storageWarning, keep in memory)
```

### 5.2 Tab scope machine
```
activeLang signal:
  ''        = English/source tab
  'es' etc. = target language tab
keep-valid effect:
  langs.length === 0            → activeLang = ''
  current !== '' && removed     → activeLang = langs[0]
  ('' is NEVER auto-reassigned — source tab is a valid resting state)
Tab determines:
  table columns   (2 on source, 3 on target; spacer colspan 2|3)
  toolbar scope   (Edit JSON, Auto-fill, Review, Import, Fill from, per-tab Export)
  progress badge  ('N keys' vs 'es · N% translated')
```

### 5.3 New Session dialog machine
```
onNewSession()
  ├─ !hasProject()               → startNewSession() immediately
  ├─ hasProject() && dirty()     → dialog '⚠ Current project has changes'
  │     ├─ 'download' → flush() + downloadProjectZip() + recurse
  │     ├─ 'cancel'   → stop
  │     └─ 'start'    → startNewSession()
  └─ hasProject() && !dirty()    → dialog 'Start a New Session?'
        ├─ 'cancel' / 'start'
```

### 5.4 Validation / preview gate
```
validationCount() = unresolvedDuplicates()
                  + Σ per-lang (missing.length + mismatches.length)
previewBlocked()  = validationCount() > 0
→ Preview button [disabled] + badge + tooltip; toggle guarded; auto-close effect
```

### 5.5 Duplicate resolution
```
upload/edit text → duplicateChoices (path-based, file-order values)
unresolved = choices where !resolved
user picks (row pencil or Validation dropdown) → chooseDuplicateValue(path, value)
  ├─ setPath(englishSource, segments, value)   (unambiguous segments)
  ├─ english[path] = value (if string)
  ├─ resolved = true
  └─ history 'edit-source'; markDirty
```

### 5.6 Undo/redo machine
```
pushSnapshot() before every mutating op → undoStack += capture(); redoStack = []
undo(): redoStack += capture(); restore(undoStack.pop()); history 'undo'
redo(): undoStack += capture(); restore(redoStack.pop()); history 'redo'
caps: 100 each
keyboard: Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y  (ignored while typing)
```

---

## 6. json-flatten semantics (critical, subtle)

| Function | Behavior | Used for |
|---|---|---|
| `flattenJson(v, prefix)` | dotted keys; **only string leaves**; arrays → indices | english map, imports, editor apply |
| `translateTemplate(t, flat)` | rebuild nested mirroring source; **missing/empty → English fallback** | exports, preview |
| `renderTranslatedDraft(t, flat)` | like translateTemplate but missing → `""` | JSON editor drafts for languages |
| `renderTree(v)` | indented draft text for preview panes | preview `english`/`translated` |
| `setPath(obj, segments, v)` | write at unambiguous segments | chooseDuplicateValue |

**The two fallback rules are intentional opposites** — never unify them:
- preview/export must show English where untranslated (`translateTemplate`)
- editor draft must show blanks (`renderTranslatedDraft`), else editing + applying would silently fill English into translations

**Literal dotted keys vs nesting:** `flattenJson({"a.b":1,"a":{"b":2}})` → both `'a.b'` → flat-map collision (last wins). `[duplicate-keys]` keeps them distinct (`['a.b']` vs `['a','b']`) but the flat map does not. Known unfixed edge case.

---

## 7. Duplicate key rules

- Detection scans **raw text** (`scanKeys`), because `JSON.parse` keeps the last value silently.
- Keys are grouped by full **segment path** (`JSON.stringify(segments)`), so:
  - `{"title": "Hi", "title": "Hello"}` → duplicate `['title']` → flagged
  - `{"menu":{"title":"Home"},"settings":{"title":"Settings"}}` → NOT duplicates (different paths) — enforced by tests
  - repeated keys inside different array elements → NOT duplicates
- Choices: `{path, segments, values[], chosen, resolved}`; default `chosen` = last value (JSON.parse behavior).
- Banner shows while `duplicateChoices.length > 0`; "all resolved ✓" when every choice is `resolved`.

---

## 8. Validation rules

- `PLACEHOLDER_RE = /%[0-9]+\$[sdif]|%[0-9]*(\.[0-9]+)?[sdif]|\{\{[\w.-]+\}\}|\{[\w.-]+\}/g`
- `extractPlaceholders(v)` → sorted unique set
- per language: `missing` = keys with empty/whitespace translation; `mismatches` = placeholder set differs from English
- `reviewEntries` = keys with issues in active lang + unresolved duplicates; Review mode navigates `reviewIndex` with Prev/Next
- **Import feedback** (`importFile`): notice with imported count + first 5 missing source keys + ignored unknown-key count; auto-opens Validation when missing > 0

---

## 9. Workspace signal dependency graph

```
session.english ─► filteredEntries ─► visibleEntries ─► windowedEntries ─► topSpacer/bottomSpacer
session.languages ─► progress / progressFor / valueFor / validation
session.english + languages ─► validation ─► validationCount ─► previewBlocked
session.duplicateChoices ─► unresolvedDuplicates ─► validationCount / reviewEntries
session.history ─► filteredHistory ─► historyEntries
session.englishSource ─► preview (via translateTemplate) / jsonDraftFor (via renderTranslatedDraft)
activeLang ─► progress / otherLangs / reviewEntries / tabName / table columns
ui.search ─► filteredEntries
scrollTop + viewportHeight ─► windowedEntries (virtualization, ROW_HEIGHT = 48)
```

**Effects (constructor):** keep activeLang valid; persist selectedLang; persist reviewMode;
persist validationOpen; keep reviewIndex in range; reset dupDismissed on new upload;
auto-close preview when validationCount > 0.

---

## 10. Conventions & rules to preserve

1. **Signals everywhere.** `protected readonly` fields; `computed` for derived; `effect` for sync/persistence only.
2. **`updateUi` must no-op when unchanged** — workspace effects write prefs back; a fresh object every time = infinite loop. Never remove the change check.
3. **`[value]` + `(input)` handler** for table inputs; `ngModel` only for panels/dialogs/selects.
4. **Never `sessionStorage.clear()`** — only `localization-app:*` keys via `SessionStorageService`.
5. **Never send data anywhere** — 100% client-side by design.
6. Preview gating, tab scoping, and the two fallback rules (§6) are hard invariants.
7. New copy is plain and friendly ("Apply changes", "No issues found 🎉"); errors via `actionError`, success via `showNotice` (4s).
8. Keyboard: Ctrl/Cmd+Z undo, Ctrl+Shift+Z / Ctrl+Y redo, Ctrl+F or `/` focus search, Ctrl+S save now, Escape closes export/validation (note: Escape fires even while typing — existing behavior).

---

## 11. Testing

### Unit (Vitest via `npm test`, or `npx vitest run` for pure TS)
| Spec | Covers |
|---|---|
| `utils/duplicate-keys.spec.ts` (12) | scanner, path-based dup, same-key-different-roots OK, string values, arrays, escaped quotes, literal dotted keys |
| `utils/json-flatten.spec.ts` (12) | flatten, translateTemplate fallback, renderTranslatedDraft round-trip, setPath, renderTree |
| `utils/csv.spec.ts` (4) | CSV parsing |
| `services/session-storage.service.spec.ts` (4) | namespaced wrapper |
| `services/session.service.spec.ts` (22) | lifecycle, load/replace source, translations, decisions, undo/redo, backups, JSON editor methods |
| `app.spec.ts` (3) | App shell |
| `components/workspace/workspace.spec.ts` (8) | validation, review mode, preview gating, JSON editor scoping + apply |

Component specs use `TestBed` + `FakeStorage` (provide for `SESSION_STORAGE`) and cast the component to a `ComponentWithInternals` type to touch `protected` signals.

### E2E (Playwright, `npm run e2e`, Chrome channel, port 4209, 1 worker)
`app.spec.ts` (upload/validate/new-session/theme) · `dup-history.spec.ts` · `edit-json.spec.ts`
(English + target flows) · `import-feedback.spec.ts` · `panels.spec.ts` (panels + Export
dropdown structure) · `preview-dup.spec.ts` (preview gating) · `responsive.spec.ts`
(effect-loop regression).

**Playwright gotchas:** no `getByDisplayValue` (use `toHaveValue`); hidden file inputs via
`setInputFiles` on an attribute selector (`input[accept*=".json"]`); dev server auto-starts.

---

## 12. Pitfalls / gotchas (learned the hard way)

- Writing a fresh object into `ui` every effect tick → infinite loop (see rule 2).
- Editing an English value must clear **auto-filled** copies in other languages (`editEnglishKey`) — manual copies stay.
- Missing translations must fall back to English in preview/export, but must render as blanks in the editor draft (§6).
- Quota overflow: keep state in memory + `storageWarning`; never let persistence throw silently.
- Angular template control flow (`@if/@for`) + dynamic `colspan` — update all three places when column count changes (headers, both spacers, third cell).
- `activeLang === ''` is a real tab, not "nothing selected" — guard every per-language action with it.
- `getByText` matches substrings; use exact/role selectors when names overlap ("Validation" button vs panel header).
- E2E is order-sensitive (1 worker, shared dev server) — keep specs independent.

---

## 13. Mermaid diagrams (rendered by GitHub/GitLab)

### 13.1 Entity/dependency graph

```mermaid
graph TD
    main["src/main.ts"] --> app["[App] root shell"]
    app -->|hasProject| ws["[Workspace] tabs/table/panels/editor"]
    app -->|no project| us["[UploadScreen] upload + backup"]
    app --> dh["[DialogHost] confirms"]
    app --> fdh["[FormDialogHost] forms"]
    ws --> ss["[SessionService] hub"]
    us --> ss
    dh --> ds["[DialogService]"]
    fdh --> fds["[FormDialogService]"]
    ws --> fds
    ss --> sss["[SessionStorageService] namespaced storage"]
    ss --> dj["[DownloadService]"]
    dj --> ss
    ss --> flat["json-flatten"]
    ss --> dk["duplicate-keys"]
    dj --> flat
    us --> dk
```

### 13.2 Session lifecycle state machine

```mermaid
stateDiagram-v2
    [*] --> Empty: initialize() (no stored project)
    [*] --> Project: initialize() (stored project exists)
    Empty --> Project: loadEnglishSource()
    Project --> Project: edit/translate/import/auto-fill (markDirty → debounced persist)
    Project --> Project: flush() (persist now)
    Project --> Empty: startNewSession() (namespaced clear only)
    Project --> Project: undo/redo (snapshot stacks)
```

### 13.3 Tab-scope state machine

```mermaid
stateDiagram-v2
    state "activeLang" {
        [*] --> Source: '' (en tab)
        [*] --> Target: 'es' (after add / click)
        Source --> Target: click a language tab
        Target --> Source: click en (source) tab
        Target --> Target: click another language
    }
    note right of Target
        per-language actions (Auto-fill, Review,
        Import, Fill from, per-tab Export, Edit JSON)
        act on this tab only
    end note
    note right of Source
        Edit JSON + nested/flat export act on source;
        language-only actions are disabled
    end note
```

### 13.4 Upload → edit → export sequence

```mermaid
sequenceDiagram
    participant U as UploadScreen
    participant S as SessionService
    participant W as Workspace
    participant D as DownloadService
    U->>U: duplicateKeyChoices(text)
    U->>S: loadEnglishSource(parsed, name)
    S->>S: flattenJson → english map; persist()
    W->>W: validation/preview computeds recompute
    W->>S: setTranslation(lang, key, value)
    S->>S: pushSnapshot → languages/decisions → markDirty
    W->>S: flush()
    W->>D: downloadLanguage(lang)
    D->>D: translateTemplate(source, flat[lang]) → saveBlob
```

### 13.5 Workspace signal dependency graph

```mermaid
graph LR
    eng["session.english"] --> fe["filteredEntries"] --> ve["visibleEntries"] --> we["windowedEntries"] --> ts["top/bottomSpacer"]
    lang["session.languages"] --> val["validation"] --> vc["validationCount"] --> pb["previewBlocked"]
    dup["session.duplicateChoices"] --> ud["unresolvedDuplicates"] --> vc
    ud --> re["reviewEntries"] --> rc["reviewCount"]
    act["activeLang"] --> re
    act --> prog["progress"] --> tab["tabName"]
    hist["session.history"] --> fh["filteredHistory"] --> he["historyEntries"]
    src["session.englishSource"] --> prev["preview"]
    src --> draft["jsonDraftFor (renderTranslatedDraft)"]
```

---

## 14. Method reference

### 14.1 SessionService (public API)

| Method | Snapshot | History | Dirty | Notes |
|---|---|---|---|---|
| `initialize()` | — | — | — | hydrate from storage or fresh session |
| `startNewSession()` | — | + | — | clears only `localization-app:*` keys |
| `setDuplicateChoices(choices)` | — | — | — | from upload / JSON editor |
| `chooseDuplicateValue(path, value)` | ✓ | + | ✓ | swaps kept value; `setPath` on segments |
| `loadEnglishSource(source, name)` | — | + | — | flattens; sets project name; persists |
| `replaceEnglishSource(text)` | ✓ | + | ✓ | JSON editor (source); re-detects duplicates; prunes removed keys |
| `replaceTranslationsJson(lang, text)` | ✓ | + | ✓ | JSON editor (language); keeps known keys only |
| `addTargetLanguage(lang)` | ✓ | + | — | no-op if exists/empty |
| `removeTargetLanguage(lang)` | ✓ | + | — | drops languages/decisions for lang |
| `setTranslation(lang, key, value)` | ✓ | + | ✓ | empty value → `pending`, else `manual` |
| `autoFill(lang): number` | ✓ | + | ✓ | fills empties from English, marks `auto` |
| `renameProject(name)` | — | — | — | persists only |
| `editEnglishKey(key, value)` | ✓ | + | ✓ | clears stale `auto` copies in other languages |
| `addKey(path, value)` | ✓ | + | ✓ | throws on empty/duplicate key |
| `removeKey(key)` | ✓ | + | ✓ | removes from all languages + decisions |
| `importLanguageTranslations(lang, source): number` | ✓ | + | ✓ | via `importTranslationsMap`; ignores unknown/empty |
| `importTranslationsMap(lang, map): number` | ✓ | + | ✓ | adds lang if missing |
| `fillFrom(active, source): number` | ✓ | + | ✓ | fills empties only, marks `auto` |
| `importProjectBackup(backup)` | ✓ | + | — | validates `kind`/`version` |
| `undo()` / `redo()` | ✓ | + | ✓ | snapshot stacks (cap 100) |
| `updateUi(partial)` | — | — | — | no-ops when unchanged (loop guard) |
| `flush()` | — | — | — | cancels debounce, persists now |

**Computed getters:** `hasProject`, `targetLangs`, `totalKeys`, `canUndo`, `canRedo`, `duplicatePaths`.

### 14.2 DownloadService (public API)

| Method | Output file | Content |
|---|---|---|
| `downloadSource()` | `{name}-{sourceLang}.json` | raw English source |
| `downloadSourceFlat()` | `{name}-{sourceLang}-flat.json` | flat English map |
| `downloadLanguage(lang)` | `{name}-{lang}.json` | `translateTemplate(source, flat[lang])` |
| `downloadLanguageFlat(lang)` | `{name}-{lang}-flat.json` | flat map for lang |
| `downloadLanguagePo(lang)` | `{name}-{lang}.po` | gettext, skips empty |
| `downloadCombined()` | `{name}-all-languages.json` | `{ en: source, ...langs }` |
| `downloadAllIndividual()` | `{name}-{lang}.json` ×N | staggered 250ms |
| `downloadCsv()` | `{name}-review.csv` | BOM + CSV, header `Key,{source},…` |
| `downloadProjectBackup()` | `{name}-project-backup.json` | full `BackupProjectFile` |
| `downloadLanguageXliff(lang)` | `{name}-{lang}.xlf` | XLIFF 1.2, XML-escaped |
| `downloadLanguageIosStrings(lang)` | `{name}-{lang}.strings` | `"key" = "value";` |
| `downloadLanguageProperties(lang)` | `{name}-{lang}.properties` | Java-escaped |
| `downloadLanguageArb(lang)` | `{name}-{lang}.arb` | `{@@locale, …}` |
| `downloadProjectZip()` | `{name}-localization.zip` | source + langs + decisions + project + history |

`{name}` = sanitized project name (`safeName`); every button calls `session.flush()` before downloading.

### 14.3 Dialog services

| Service | `open()` resolves with | Escape behavior |
|---|---|---|
| `DialogService` | button `value` (`'cancel'` on Escape) | `resolve('cancel')` |
| `FormDialogService` | `Record<string,string>` or `null` (cancel) | `cancel()` |
