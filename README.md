# 🌐 Localization App

A **private, session-based JSON localization tool**. Upload an English JSON file,
translate it into any number of target languages, and download the results — all
inside your browser tab. **Nothing is ever sent to a server.**

> Built with Angular 22 (standalone components + signals), Bootstrap 5, Vitest,
> and Playwright.

---

## ✨ What you can do

- **Upload English JSON** — file picker or drag & drop. Nested JSON is flattened
  into dotted keys and rebuilt faithfully on download.
- **Translate per language** — add any number of target languages, each with its
  own tab, its own progress %, and the full set of editing tools.
- **Edit JSON directly** — a language-aware JSON editor for the English source or
  any target language. Changes apply live to the table, validation, history, and
  exports — and are undoable.
- **Auto-fill & Fill from…** — copy English (or another language) into empty
  strings in one click.
- **Validation & Review mode** — flags missing translations and placeholder
  mismatches (`%s`, `{name}`, `{{name}}`) per language; Review mode walks you
  through just the strings with issues.
- **Final preview** — see the exact output that will be downloaded. It unlocks
  only once every validation issue is resolved.
- **Import** — bring in an existing translation per language (JSON) or a whole
  review sheet (CSV round-trip); the app tells you which source keys are still
  missing.
- **Export** — everything you'd expect:
  - **Current tab**: nested JSON, flat JSON, gettext PO, XLIFF, iOS `.strings`,
    Java `.properties`, Flutter ARB
  - **All languages**: combined JSON, one file each, CSV review sheet, project
    backup, or a full ZIP
- **Duplicate key detection** — when the same key appears twice in your file, the
  app lets you pick which value to keep (same key names under different roots are
  perfectly fine).
- **Undo / redo, search, stats, history, dark mode** — plus keyboard shortcuts
  (Ctrl+Z / Ctrl+Y / Ctrl+F / Ctrl+S / Escape).
- **Safe by design** — work lives only in this tab's `sessionStorage`; a
  close-tab guard warns you before you lose an unsaved project.

---

## 🚀 Quick start

```bash
npm install
npm start          # dev server → http://localhost:4200
```

Then: **upload** your English JSON → **add a language** (e.g. `es`) → **translate**
(typing, auto-fill, or Edit JSON) → check **Validation** → open **Preview** → hit
**Export** or **Download ZIP**.

---

## 🛠 Scripts

| Command | What it does |
|---|---|
| `npm start` | Dev server at `http://localhost:4200` |
| `npm run build` | Production build to `dist/` |
| `npm test` | Unit tests (Vitest via the Angular builder) |
| `npx vitest run` | Pure-TS unit tests only (lighter, no Angular builder) |
| `npm run e2e` | Playwright end-to-end tests (uses your installed Chrome) |

---

## 🧱 Tech stack

- **Angular 22** — standalone components, signals, computed/effect
- **Bootstrap 5** — styling
- **JSZip** — project ZIP export
- **Vitest** — unit tests
- **Playwright** — e2e tests

---

## 📁 Project structure

```
src/app/
  models/session.ts          # types + sessionStorage key constants
  utils/                     # pure helpers (JSON flatten, duplicate detection, CSV)
  services/                  # session state, downloads, dialogs, storage wrapper
  components/
    upload-screen/           # JSON upload + backup import
    workspace/               # tabs, table, toolbar, panels, JSON editor
    dialog-host/             # confirmation dialogs
    form-dialog-host/        # form dialogs
```

For maintainers and AI agents, the full architecture, behavioral rules, data
flows, and testing conventions live in **[AGENTS.md](./AGENTS.md)**.

---

## 🔒 Privacy & storage

- Everything is stored in this tab's `sessionStorage` under the
  `localization-app:` namespace — no accounts, no network calls, no tracking.
- Each browser tab has its own independent session.
- **Download your results to keep them** — the tab is temporary storage.
- The app never calls `sessionStorage.clear()`; it only ever touches its own
  namespace, so other apps' session data is never affected.

---

## 📄 License

MIT © 2026 [Shibu Thomas](./LICENSE)
