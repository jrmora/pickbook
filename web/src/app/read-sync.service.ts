import { computed, inject, Injectable, signal } from '@angular/core';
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

@Injectable({ providedIn: 'root' })
export class ReadSyncService {
  private readonly prefs = inject(PrefsService);
  private readonly catalog = inject(CatalogService);
  private readonly catalogState = toObservable(computed(() =>
    this.catalog.error() ? 'error' : this.catalog.loaded() ? 'loaded' : 'loading',
  ));
  private readonly auth = getAuth(app);
  private readonly db = getFirestore(app);
  private unsubscribe: Unsubscribe | null = null;
  private generation = 0;
  private remote = new Map<string, boolean>();
  readonly user = signal<User | null>(null);
  readonly pending = signal(false);
  readonly error = signal<string | null>(null);

  constructor() {
    this.prefs.readReady.set(false);
    onAuthStateChanged(this.auth, (user) => {
      void this.onUserChanged(user);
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

  private async onUserChanged(user: User | null) {
    const generation = ++this.generation;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.remote.clear();
    this.user.set(user);
    this.pending.set(false);
    this.error.set(null);
    if (!user) {
      this.prefs.useLocalReads();
      this.prefs.readReady.set(true);
      return;
    }
    this.prefs.readReady.set(false);
    this.prefs.useCloudReads((id, read) => this.writeRead(user.uid, id, read));
    this.prefs.setCloudReads([]);
    try {
      const state = await firstValueFrom(this.catalogState.pipe(filter((value) => value !== 'loading')));
      if (state === 'error') throw new Error('Catalog is unavailable');
      if (generation !== this.generation) return;
      await this.importLocalReads(user.uid, generation);
      if (generation !== this.generation) return;
      this.unsubscribe = onSnapshot(
        collection(this.db, 'users', user.uid, 'readBooks'),
        { includeMetadataChanges: true },
        (snapshot) => {
          this.remote = new Map(snapshot.docs.map((entry) => [entry.id, entry.data()['read'] === true]));
          this.prefs.setCloudReads([...this.remote].filter(([, read]) => read).map(([id]) => id));
          this.pending.set(snapshot.metadata.hasPendingWrites);
          this.prefs.readReady.set(true);
        },
        (error) => {
          console.error('Read synchronization failed', error);
          this.prefs.readReady.set(false);
          this.error.set('No se pudieron sincronizar los libros leídos. Comprueba la conexión y recarga la página.');
        },
      );
    } catch (error) {
      console.error('Local read import failed', error);
      if (generation !== this.generation) return;
      this.error.set('No se pudieron importar los libros de este navegador. Comprueba la conexión y recarga la página; siguen guardados aquí.');
    }
  }

  private async importLocalReads(uid: string, generation: number) {
    const raw = localStorage.getItem('pickbook-read');
    const ids: string[] = raw ? JSON.parse(raw) : [];
    for (const id of ids) {
      const ref = doc(this.db, 'users', uid, 'readBooks', this.prefs.canonicalId(id));
      await runTransaction(this.db, async (transaction) => {
        const existing = await Promise.all(this.prefs.relatedIds(id).map((related) =>
          transaction.get(doc(this.db, 'users', uid, 'readBooks', related)),
        ));
        if (!existing.some((entry) => entry.exists())) transaction.set(ref, { read: true });
      });
      if (generation !== this.generation) return;
    }
    if (generation === this.generation && raw !== null && localStorage.getItem('pickbook-read') === raw) {
      localStorage.setItem('pickbook-read-backup', raw);
      localStorage.removeItem('pickbook-read');
    }
  }

  private writeRead(uid: string, id: string, read: boolean) {
    const batch = writeBatch(this.db);
    const ids = new Set([id, ...[...this.remote.keys()].filter((key) => this.prefs.canonicalId(key) === id)]);
    for (const key of ids) batch.set(doc(this.db, 'users', uid, 'readBooks', key), { read });
    this.pending.set(true);
    void batch.commit().catch((error: unknown) => {
      console.error('Saving read status failed', error);
      this.pending.set(false);
      this.error.set('No se pudo guardar el cambio. Comprueba la conexión y vuelve a intentarlo.');
    });
  }
}
