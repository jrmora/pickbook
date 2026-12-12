import { DOCUMENT } from '@angular/common';
import { effect, inject, Injectable, signal } from '@angular/core';

export type Theme = 'light' | 'dark';

const THEME_KEY = 'pickbook-theme';
const READ_KEY = 'pickbook-read';
const WANT_KEY = 'pickbook-want';

function load(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

@Injectable({ providedIn: 'root' })
export class PrefsService {
  private readonly doc = inject(DOCUMENT);

  readonly warning = signal<string | null>(null);
  readonly theme = signal<Theme>(this.initialTheme());
  readonly read = signal<ReadonlySet<string>>(new Set(JSON.parse(load(READ_KEY) ?? '[]') as string[]));
  readonly readReady = signal(true);
  readonly want = signal<ReadonlySet<string>>(new Set(JSON.parse(load(WANT_KEY) ?? '[]') as string[]));
  readonly wantReady = signal(true);
  private readHandler: ((id: string, value: boolean) => void) | null = null;
  private wantHandler: ((id: string, value: boolean) => void) | null = null;
  private bookIds: ReadonlyMap<string, { id: string }> = new Map();

  constructor() {
    effect(() => {
      this.doc.documentElement.dataset['theme'] = this.theme();
    });
  }

  toggleTheme() {
    const next = this.theme() === 'dark' ? 'light' : 'dark';
    this.theme.set(next);
    this.save(THEME_KEY, next, 'El tema cambió, pero no se pudo guardar en este navegador.');
  }

  isRead(id: string): boolean {
    return this.read().has(id);
  }

  toggleRead(id: string) {
    if (!this.readReady()) return;
    if (this.readHandler) {
      this.readHandler(id, !this.isRead(id));
      return;
    }
    const next = new Set(this.read());
    if (!next.delete(id)) next.add(id);
    this.read.set(next);
    this.save(READ_KEY, JSON.stringify([...next]), 'No se pudo guardar « leído » en este navegador.');
  }

  isWanted(id: string): boolean {
    return this.want().has(id);
  }

  toggleWant(id: string) {
    if (!this.wantReady()) return;
    if (this.wantHandler) {
      this.wantHandler(id, !this.isWanted(id));
      return;
    }
    const next = new Set(this.want());
    if (!next.delete(id)) next.add(id);
    this.want.set(next);
    this.save(WANT_KEY, JSON.stringify([...next]), 'No se pudo guardar « quiero leer » en este navegador.');
  }

  /** Moves marks saved under an edition ID to the ID of the merged book. */
  remapRead(byId: ReadonlyMap<string, { id: string }>) {
    this.bookIds = byId;
    const wanted = this.want();
    const normalizedWant = this.normalize(wanted);
    if (normalizedWant.size !== wanted.size || [...normalizedWant].some((id) => !wanted.has(id))) {
      this.want.set(normalizedWant);
      if (!this.wantHandler) this.save(WANT_KEY, JSON.stringify([...normalizedWant]), 'No se pudo guardar « quiero leer » en este navegador.');
    }
    const current = this.read();
    const next = this.normalize(current);
    if (next.size === current.size && [...next].every((id) => current.has(id))) return;
    this.read.set(next);
    if (!this.readHandler) this.save(READ_KEY, JSON.stringify([...next]), 'No se pudo guardar « leído » en este navegador.');
  }

  canonicalId(id: string): string {
    return this.bookIds.get(id)?.id ?? id;
  }

  relatedIds(id: string): string[] {
    const canonical = this.canonicalId(id);
    return [...new Set([canonical, id, ...[...this.bookIds]
      .filter(([, book]) => book.id === canonical)
      .map(([key]) => key)])];
  }

  setCloudReads(ids: Iterable<string>) {
    this.read.set(this.normalize(ids));
  }

  useCloudReads(handler: (id: string, value: boolean) => void) {
    this.readHandler = handler;
  }

  useLocalReads() {
    this.readHandler = null;
    this.read.set(this.normalize(JSON.parse(load(READ_KEY) ?? '[]') as string[]));
  }

  setCloudWants(ids: Iterable<string>) {
    this.want.set(this.normalize(ids));
  }

  useCloudWants(handler: (id: string, value: boolean) => void) {
    this.wantHandler = handler;
  }

  useLocalWants() {
    this.wantHandler = null;
    this.want.set(this.normalize(JSON.parse(load(WANT_KEY) ?? '[]') as string[]));
  }

  private normalize(ids: Iterable<string>): Set<string> {
    return new Set([...ids].map((id) => this.canonicalId(id)));
  }

  private initialTheme(): Theme {
    const saved = load(THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
    return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  private save(key: string, value: string, message: string) {
    try {
      localStorage.setItem(key, value);
      this.warning.set(null);
    } catch {
      this.warning.set(message);
    }
  }
}
