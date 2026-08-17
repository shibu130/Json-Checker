import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { SESSION_STORAGE, SessionStorageService } from './session-storage.service';
import { FakeStorage } from '../testing/fake-storage';

describe('SessionStorageService', () => {
  let store: FakeStorage;
  let service: SessionStorageService;

  beforeEach(() => {
    store = new FakeStorage();
    TestBed.configureTestingModule({
      providers: [{ provide: SESSION_STORAGE, useValue: store }],
    });
    service = TestBed.inject(SessionStorageService);
  });

  it('round-trips values under the application namespace', () => {
    service.set('localization-app:project', { sessionId: 'abc' });
    expect(service.get<{ sessionId: string }>('localization-app:project')).toEqual({
      sessionId: 'abc',
    });
    service.remove('localization-app:project');
    expect(service.get('localization-app:project')).toBeNull();
  });

  it('clearProject removes only localization-app: keys', () => {
    store.setItem('localization-app:project', '{"a":1}');
    store.setItem('localization-app:english', '{"x":"y"}');
    store.setItem('other-app:data', '{"keep":true}');
    store.setItem('unrelated-key', 'still-here');

    service.clearProject();

    expect(store.getItem('localization-app:project')).toBeNull();
    expect(store.getItem('localization-app:english')).toBeNull();
    expect(store.getItem('other-app:data')).toBe('{"keep":true}');
    expect(store.getItem('unrelated-key')).toBe('still-here');
  });

  it('reports whether project data exists', () => {
    expect(service.hasProjectData()).toBe(false);
    service.set('localization-app:ui', {});
    expect(service.hasProjectData()).toBe(true);
  });

  it('never calls clear() on the underlying storage', () => {
    const spy = (store.clear = vi.fn());
    store.setItem('other-app:data', 'keep');
    service.clearProject();
    expect(spy).not.toHaveBeenCalled();
  });
});
