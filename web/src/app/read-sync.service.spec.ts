import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { vi } from 'vitest';
import { CatalogService } from './catalog.service';
import { PrefsService } from './prefs.service';
import { ReadSyncService } from './read-sync.service';

const firebase = vi.hoisted(() => ({
  authCallback: (_user: { uid: string } | null) => {},
  snapshotCallback: (_snapshot: unknown) => {},
  existing: new Map<string, boolean>(),
  writes: [] as Array<[string, boolean]>,
  failTransaction: false,
}));

vi.mock('firebase/app', () => ({ initializeApp: () => ({}) }));
vi.mock('firebase/auth', () => ({
  getAuth: () => ({}),
  GoogleAuthProvider: class {},
  onAuthStateChanged: (_auth: unknown, callback: typeof firebase.authCallback) => { firebase.authCallback = callback; },
  signInWithPopup: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock('firebase/firestore', () => ({
  getFirestore: () => ({}),
  collection: (_db: unknown, ...path: string[]) => path,
  doc: (_db: unknown, ...path: string[]) => path.at(-1),
  onSnapshot: (_collection: unknown, _options: unknown, callback: typeof firebase.snapshotCallback) => {
    firebase.snapshotCallback = callback;
    return () => {};
  },
  runTransaction: async (_db: unknown, callback: (transaction: unknown) => Promise<void>) => {
    if (firebase.failTransaction) throw new Error('offline');
    await callback({
      get: async (id: string) => ({ exists: () => firebase.existing.has(id) }),
      set: (id: string, value: { read: boolean }) => firebase.writes.push([id, value.read]),
    });
  },
  writeBatch: () => ({
    set: (id: string, value: { read: boolean }) => firebase.writes.push([id, value.read]),
    commit: () => Promise.resolve(),
  }),
}));

describe('ReadSyncService', () => {
  beforeEach(() => {
    localStorage.clear();
    firebase.existing.clear();
    firebase.writes.length = 0;
    firebase.failTransaction = false;
    TestBed.configureTestingModule({
      providers: [{ provide: CatalogService, useValue: { loaded: signal(true), error: signal(null) } }],
    });
  });

  it('imports local marks without overwriting cloud decisions and keeps a backup', async () => {
    localStorage.setItem('pickbook-read', '["1","2"]');
    firebase.existing.set('2', false);
    TestBed.inject(ReadSyncService);
    firebase.authCallback({ uid: 'user' });
    await vi.waitFor(() => expect(localStorage.getItem('pickbook-read')).toBeNull());
    expect(firebase.writes).toEqual([['1', true]]);
    expect(localStorage.getItem('pickbook-read-backup')).toBe('["1","2"]');
    firebase.snapshotCallback({
      docs: [{ id: '1', data: () => ({ read: true }) }, { id: '2', data: () => ({ read: false }) }],
      metadata: { hasPendingWrites: false },
    });
    const prefs = TestBed.inject(PrefsService);
    expect([...prefs.read()]).toEqual(['1']);
    prefs.toggleRead('1');
    expect(firebase.writes).toContainEqual(['1', false]);
    expect(localStorage.getItem('pickbook-read')).toBeNull();
  });

  it('unmarks every known edition of a merged book', async () => {
    const prefs = TestBed.inject(PrefsService);
    prefs.remapRead(new Map([['old', { id: 'main' }]]));
    TestBed.inject(ReadSyncService);
    firebase.authCallback({ uid: 'user' });
    await vi.waitFor(() => {
      firebase.snapshotCallback({
        docs: [{ id: 'old', data: () => ({ read: true }) }],
        metadata: { hasPendingWrites: false },
      });
      expect(prefs.isRead('main')).toBe(true);
    });
    prefs.toggleRead('main');
    expect(firebase.writes).toContainEqual(['main', false]);
    expect(firebase.writes).toContainEqual(['old', false]);
  });

  it('keeps local marks intact if import fails', async () => {
    localStorage.setItem('pickbook-read', '["1"]');
    firebase.failTransaction = true;
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const sync = TestBed.inject(ReadSyncService);
    firebase.authCallback({ uid: 'user' });
    await vi.waitFor(() => expect(sync.error()).toContain('No se pudieron importar'));
    expect(localStorage.getItem('pickbook-read')).toBe('["1"]');
    expect(TestBed.inject(PrefsService).readReady()).toBe(false);
    consoleError.mockRestore();
  });

  it('does not reimport an old edition that was unmarked in the cloud', async () => {
    localStorage.setItem('pickbook-read', '["old"]');
    firebase.existing.set('old', false);
    const prefs = TestBed.inject(PrefsService);
    prefs.remapRead(new Map([['old', { id: 'main' }]]));
    TestBed.inject(ReadSyncService);
    firebase.authCallback({ uid: 'user' });
    await vi.waitFor(() => expect(localStorage.getItem('pickbook-read')).toBeNull());
    expect(firebase.writes).toEqual([]);
  });
});
