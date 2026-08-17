// See AGENTS.md §1.3 — namespaced sessionStorage wrapper.
import { Inject, Injectable, InjectionToken } from '@angular/core';
import { SESSION_KEYS } from '../models/session';

/**
 * Token for the underlying storage so tests can inject a fake.
 */
export const SESSION_STORAGE = new InjectionToken<Storage>('SESSION_STORAGE', {
  providedIn: 'root',
  factory: () => sessionStorage,
});

/**
 * Namespaced wrapper around sessionStorage.
 *
 * The app only ever reads and writes keys beginning with `localization-app:`
 * and must never call `sessionStorage.clear()`, because that would wipe
 * session data belonging to other applications sharing the same browser
 * context. `clearProject()` removes exactly the application's own keys.
 */
@Injectable({ providedIn: 'root' })
export class SessionStorageService {
  /** Keys belonging to this application. */
  static readonly NS = 'localization-app:';

  constructor(@Inject(SESSION_STORAGE) private readonly store: Storage) {}

  get<T>(key: string): T | null {
    const raw = this.store.getItem(key);
    if (raw === null || raw === undefined) {
      return null;
    }
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  set(key: string, value: unknown): void {
    this.store.setItem(key, JSON.stringify(value));
  }

  remove(key: string): void {
    this.store.removeItem(key);
  }

  /** All keys currently stored under the application's namespace. */
  projectKeys(): string[] {
    const keys: string[] = [];
    for (let i = 0; i < this.store.length; i++) {
      const key = this.store.key(i);
      if (key !== null && key.startsWith(SessionStorageService.NS)) {
        keys.push(key);
      }
    }
    return keys;
  }

  hasProjectData(): boolean {
    return this.projectKeys().length > 0;
  }

  /**
   * Removes ONLY the application's session keys. Unrelated sessionStorage
   * entries are left untouched.
   */
  clearProject(): void {
    for (const key of this.projectKeys()) {
      this.store.removeItem(key);
    }
  }

  /** Convenience: does the stored project contain an uploaded source? */
  hasEnglishSource(): boolean {
    return this.get(SESSION_KEYS.english) !== null;
  }
}
