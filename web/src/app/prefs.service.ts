import { DOCUMENT } from '@angular/common';
import { effect, inject, Injectable, signal } from '@angular/core';

export type Theme = 'light' | 'dark';

const THEME_KEY = 'pickbook-theme';
const READ_KEY = 'pickbook-read';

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
    const next = new Set(this.read());
    if (!next.delete(id)) next.add(id);
    this.read.set(next);
    this.save(READ_KEY, JSON.stringify([...next]), 'No se pudo guardar « leído » en este navegador.');
  }

  /** Moves « leído » marks saved under an edition ID to the ID of the merged book. */
  remapRead(byId: ReadonlyMap<string, { id: string }>) {
    const current = this.read();
    const next = new Set([...current].map((id) => byId.get(id)?.id ?? id));
    if (next.size === current.size && [...next].every((id) => current.has(id))) return;
    this.read.set(next);
    this.save(READ_KEY, JSON.stringify([...next]), 'No se pudo guardar « leído » en este navegador.');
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
