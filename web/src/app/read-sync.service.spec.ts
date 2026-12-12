import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { vi } from 'vitest';
import { CatalogService } from './catalog.service';
import { PrefsService } from './prefs.service';
import { ReadSyncService } from './read-sync.service';

const firebase = vi.hoisted(() => ({
  authCallback: (_user: { uid: string } | null) => {},
  snapshots: new Map<string, (snapshot: unknown) => void>(),
  existing: new Map<string, boolean>(),
  writes: [] as Array<[string, string, boolean]>,
  failTransaction: false,
  holdCommit: false,
  resolveCommit: () => {},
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
  doc: (_db: unknown, ...path: string[]) => ({ collection: path.at(-2), id: path.at(-1) }),
  onSnapshot: (path: string[], _options: unknown, callback: (snapshot: unknown) => void) => {
    firebase.snapshots.set(path.at(-1)!, callback);
    return () => {};
  },
  runTransaction: async (_db: unknown, callback: (transaction: unknown) => Promise<void>) => {
    if (firebase.failTransaction) throw new Error('offline');
    await callback({
      get: async (ref: { collection: string; id: string }) => ({ exists: () => firebase.existing.has(`${ref.collection}/${ref.id}`) }),
      set: (ref: { collection: string; id: string }, value: { read?: boolean; wanted?: boolean }) =>
        firebase.writes.push([ref.collection, ref.id, value.read ?? value.wanted!]),
    });
  },
  writeBatch: () => ({
    set: (ref: { collection: string; id: string }, value: { read?: boolean; wanted?: boolean }) =>
      firebase.writes.push([ref.collection, ref.id, value.read ?? value.wanted!]),
    commit: () => firebase.holdCommit
      ? new Promise<void>((resolve) => { firebase.resolveCommit = resolve; })
      : Promise.resolve(),
  }),
}));

describe('ReadSyncService', () => {
  beforeEach(() => {
    localStorage.clear();
    firebase.existing.clear();
    firebase.snapshots.clear();
    firebase.writes.length = 0;
    firebase.failTransaction = false;
    firebase.holdCommit = false;
    TestBed.configureTestingModule({
      providers: [{ provide: CatalogService, useValue: { loaded: signal(true), error: signal(null) } }],
    });
  });

  it('imports local marks without overwriting cloud decisions and keeps a backup', async () => {
    localStorage.setItem('pickbook-read', '["1","2"]');
    firebase.existing.set('readBooks/2', false);
    TestBed.inject(ReadSyncService);
    firebase.authCallback({ uid: 'user' });
    await vi.waitFor(() => expect(localStorage.getItem('pickbook-read')).toBeNull());
    expect(firebase.writes).toEqual([['readBooks', '1', true]]);
    expect(localStorage.getItem('pickbook-read-backup')).toBe('["1","2"]');
    firebase.snapshots.get('readBooks')!({
      docs: [{ id: '1', data: () => ({ read: true }) }, { id: '2', data: () => ({ read: false }) }],
      metadata: { hasPendingWrites: false },
    });
    const prefs = TestBed.inject(PrefsService);
    expect([...prefs.read()]).toEqual(['1']);
    prefs.toggleRead('1');
    expect(firebase.writes).toContainEqual(['readBooks', '1', false]);
    expect(localStorage.getItem('pickbook-read')).toBeNull();
  });

  it('unmarks every known edition of a merged book', async () => {
    const prefs = TestBed.inject(PrefsService);
    prefs.remapRead(new Map([['old', { id: 'main' }]]));
    TestBed.inject(ReadSyncService);
    firebase.authCallback({ uid: 'user' });
    await vi.waitFor(() => {
      firebase.snapshots.get('readBooks')!({
        docs: [{ id: 'old', data: () => ({ read: true }) }],
        metadata: { hasPendingWrites: false },
      });
      expect(prefs.isRead('main')).toBe(true);
    });
    prefs.toggleRead('main');
    expect(firebase.writes).toContainEqual(['readBooks', 'main', false]);
    expect(firebase.writes).toContainEqual(['readBooks', 'old', false]);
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
    firebase.existing.set('readBooks/old', false);
    const prefs = TestBed.inject(PrefsService);
    prefs.remapRead(new Map([['old', { id: 'main' }]]));
    TestBed.inject(ReadSyncService);
    firebase.authCallback({ uid: 'user' });
    await vi.waitFor(() => expect(localStorage.getItem('pickbook-read')).toBeNull());
    expect(firebase.writes).toEqual([]);
  });

  it('imports and synchronizes the wanted list separately without reviving removed editions', async () => {
    localStorage.setItem('pickbook-want', '["old","2"]');
    firebase.existing.set('wantedBooks/old', false);
    const prefs = TestBed.inject(PrefsService);
    prefs.remapRead(new Map([['old', { id: 'main' }]]));
    TestBed.inject(ReadSyncService);
    firebase.authCallback({ uid: 'user' });
    await vi.waitFor(() => expect(firebase.snapshots.has('wantedBooks')).toBe(true));
    expect(firebase.writes).toEqual([['wantedBooks', '2', true]]);
    expect(localStorage.getItem('pickbook-want-backup')).toBe('["main","2"]');
    firebase.snapshots.get('wantedBooks')!({
      docs: [{ id: 'old', data: () => ({ wanted: true }) }, { id: '2', data: () => ({ wanted: true }) }],
      metadata: { hasPendingWrites: false },
    });
    expect(prefs.isWanted('main')).toBe(true);
    prefs.toggleWant('main');
    expect(firebase.writes).toContainEqual(['wantedBooks', 'main', false]);
    expect(firebase.writes).toContainEqual(['wantedBooks', 'old', false]);
    expect(prefs.isRead('main')).toBe(false);
  });

  it('keeps pending changes visible until the wanted write finishes', async () => {
    firebase.holdCommit = true;
    const sync = TestBed.inject(ReadSyncService);
    const prefs = TestBed.inject(PrefsService);
    firebase.authCallback({ uid: 'user' });
    await vi.waitFor(() => expect(firebase.snapshots.has('wantedBooks')).toBe(true));
    const snapshot = { docs: [], metadata: { hasPendingWrites: false } };
    firebase.snapshots.get('wantedBooks')!(snapshot);
    prefs.toggleWant('1');
    firebase.snapshots.get('wantedBooks')!(snapshot);
    expect(sync.pending()).toBe(true);
    firebase.resolveCommit();
    await vi.waitFor(() => expect(sync.pending()).toBe(false));
  });
});
