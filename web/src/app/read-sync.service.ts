import { computed, inject, Injectable, signal, WritableSignal } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import {
  collection, doc, getFirestore, onSnapshot, runTransaction, Unsubscribe, writeBatch,
} from 'firebase/firestore';
import { filter, firstValueFrom } from 'rxjs';
import { CatalogService } from './catalog.service';
import { PrefsService } from './prefs.service';

const app = initializeApp({
  apiKey: 'AIzaSyDMR5PAchJab6Zr5MjLMqf6Rc85E4vgeQk',
  authDomain: 'pickbook-qc.firebaseapp.com',
  projectId: 'pickbook-qc',
  appId: '1:936470704009:web:9208ef8ffd85924b3afb58',
});

interface BookList {
  collection: 'readBooks' | 'wantedBooks';
  field: 'read' | 'wanted';
  localKey: string;
  label: string;
  ready: WritableSignal<boolean>;
  pending: WritableSignal<boolean>;
  outstanding: WritableSignal<number>;
  remote: Map<string, boolean>;
  unsubscribe: Unsubscribe | null;
  setCloud: (ids: Iterable<string>) => void;
  useCloud: (handler: (id: string, value: boolean) => void) => void;
  useLocal: () => void;
}

@Injectable({ providedIn: 'root' })
export class ReadSyncService {
  private readonly prefs = inject(PrefsService);
  private readonly catalog = inject(CatalogService);
  private readonly catalogState = toObservable(computed(() =>
    this.catalog.error() ? 'error' : this.catalog.loaded() ? 'loaded' : 'loading',
  ));
  private readonly auth = getAuth(app);
  private readonly db = getFirestore(app);
  private readonly lists: BookList[] = [
    {
      collection: 'readBooks', field: 'read', localKey: 'pickbook-read', label: 'libros leídos',
      ready: this.prefs.readReady, pending: signal(false), outstanding: signal(0), remote: new Map(), unsubscribe: null,
      setCloud: (ids) => this.prefs.setCloudReads(ids),
      useCloud: (handler) => this.prefs.useCloudReads(handler),
      useLocal: () => this.prefs.useLocalReads(),
    },
    {
      collection: 'wantedBooks', field: 'wanted', localKey: 'pickbook-want', label: 'libros que quieres leer',
      ready: this.prefs.wantReady, pending: signal(false), outstanding: signal(0), remote: new Map(), unsubscribe: null,
      setCloud: (ids) => this.prefs.setCloudWants(ids),
      useCloud: (handler) => this.prefs.useCloudWants(handler),
      useLocal: () => this.prefs.useLocalWants(),
    },
  ];
  private generation = 0;
  readonly user = signal<User | null>(null);
  readonly pending = computed(() => this.lists.some((list) => list.pending() || list.outstanding() > 0));
  readonly error = signal<string | null>(null);

  constructor() {
    for (const list of this.lists) list.ready.set(false);
    onAuthStateChanged(this.auth, (user) => {
      this.onUserChanged(user);
    }, () => {
      this.error.set('No se pudo comprobar la sesión de Google. Recarga la página.');
    });
  }

  async login() {
    this.error.set(null);
    try {
      await signInWithPopup(this.auth, new GoogleAuthProvider());
    } catch (error) {
      console.error('Google sign-in failed', error);
      this.error.set('No se pudo iniciar sesión con Google. Comprueba las ventanas emergentes y vuelve a intentarlo.');
    }
  }

  async logout() {
    if (this.pending()) return;
    try {
      await signOut(this.auth);
    } catch (error) {
      console.error('Google sign-out failed', error);
      this.error.set('No se pudo cerrar la sesión.');
    }
  }

  private onUserChanged(user: User | null) {
    const generation = ++this.generation;
    this.user.set(user);
    this.error.set(null);
    for (const list of this.lists) {
      list.unsubscribe?.();
      list.unsubscribe = null;
      list.remote.clear();
      list.pending.set(false);
      list.outstanding.set(0);
      if (!user) {
        list.useLocal();
        list.ready.set(true);
      } else {
        list.ready.set(false);
        list.useCloud((id, value) => this.writeMark(list, user.uid, id, value));
        list.setCloud([]);
        void this.connectList(list, user.uid, generation);
      }
    }
  }

  private async connectList(list: BookList, uid: string, generation: number) {
    try {
      const state = await firstValueFrom(this.catalogState.pipe(filter((value) => value !== 'loading')));
      if (state === 'error') throw new Error('Catalog is unavailable');
      if (generation !== this.generation) return;
      await this.importLocalMarks(list, uid, generation);
      if (generation !== this.generation) return;
      list.unsubscribe = onSnapshot(
        collection(this.db, 'users', uid, list.collection),
        { includeMetadataChanges: true },
        (snapshot) => {
          if (generation !== this.generation) return;
          list.remote = new Map(snapshot.docs.map((entry) => [entry.id, entry.data()[list.field] === true]));
          list.setCloud([...list.remote].filter(([, value]) => value).map(([id]) => id));
          list.pending.set(snapshot.metadata.hasPendingWrites);
          list.ready.set(true);
        },
        (error) => {
          if (generation !== this.generation) return;
          console.error('Book list synchronization failed', error);
          list.ready.set(false);
          this.error.set(`No se pudieron sincronizar los ${list.label}. Comprueba la conexión y recarga la página.`);
        },
      );
    } catch (error) {
      console.error('Local book list import failed', error);
      if (generation !== this.generation) return;
      this.error.set(`No se pudieron importar los ${list.label} de este navegador. Comprueba la conexión y recarga la página; siguen guardados aquí.`);
    }
  }

  private async importLocalMarks(list: BookList, uid: string, generation: number) {
    const raw = localStorage.getItem(list.localKey);
    const ids: string[] = raw ? JSON.parse(raw) : [];
    for (const id of ids) {
      const ref = doc(this.db, 'users', uid, list.collection, this.prefs.canonicalId(id));
      await runTransaction(this.db, async (transaction) => {
        const existing = await Promise.all(this.prefs.relatedIds(id).map((related) =>
          transaction.get(doc(this.db, 'users', uid, list.collection, related)),
        ));
        if (!existing.some((entry) => entry.exists())) transaction.set(ref, { [list.field]: true });
      });
      if (generation !== this.generation) return;
    }
    if (generation === this.generation && raw !== null && localStorage.getItem(list.localKey) === raw) {
      localStorage.setItem(`${list.localKey}-backup`, raw);
      localStorage.removeItem(list.localKey);
    }
  }

  private writeMark(list: BookList, uid: string, id: string, value: boolean) {
    const generation = this.generation;
    const batch = writeBatch(this.db);
    const ids = new Set([id, ...[...list.remote.keys()].filter((key) => this.prefs.canonicalId(key) === id)]);
    for (const key of ids) batch.set(doc(this.db, 'users', uid, list.collection, key), { [list.field]: value });
    list.outstanding.update((count) => count + 1);
    void batch.commit().catch((error: unknown) => {
      if (generation !== this.generation) return;
      console.error('Saving book list status failed', error);
      this.error.set(`No se pudo guardar el cambio en ${list.label}. Comprueba la conexión y vuelve a intentarlo.`);
    }).finally(() => {
      if (generation === this.generation) list.outstanding.update((count) => count - 1);
    });
  }
}
