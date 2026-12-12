import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { forkJoin } from 'rxjs';
import { Author, Book, Meta } from './models';
import { PrefsService } from './prefs.service';

@Injectable({ providedIn: 'root' })
export class CatalogService {
  private readonly http = inject(HttpClient);
  private readonly prefs = inject(PrefsService);

  readonly books = signal<Book[]>([]);
  readonly authors = signal<Author[]>([]);
  readonly meta = signal<Meta | null>(null);
  readonly loaded = signal(false);
  readonly error = signal<string | null>(null);

  /** Includes the IDs of merged editions so old links keep working. */
  readonly bookById = computed(() => {
    const map = new Map<string, Book>();
    for (const b of this.books()) {
      for (const e of b.editions ?? []) map.set(e.id, b);
      map.set(b.id, b);
    }
    return map;
  });
  readonly authorById = computed(() => new Map(this.authors().map((a) => [a.id, a])));
  readonly booksByAuthor = computed(() => {
    const map = new Map<string, Book[]>();
    for (const b of this.books()) {
      if (b.authorId) map.set(b.authorId, [...(map.get(b.authorId) ?? []), b]);
    }
    return map;
  });
  readonly booksBySeries = computed(() => {
    const map = new Map<string, Book[]>();
    for (const b of this.books()) {
      if (b.series) map.set(b.series.name, [...(map.get(b.series.name) ?? []), b]);
    }
    for (const list of map.values()) list.sort((a, b) => (a.series?.position ?? 99) - (b.series?.position ?? 99));
    return map;
  });

  constructor() {
    forkJoin({
      books: this.http.get<Book[]>('data/books.json'),
      authors: this.http.get<Author[]>('data/authors.json'),
      meta: this.http.get<Meta>('data/meta.json'),
    }).subscribe({
      next: ({ books, authors, meta }) => {
        this.books.set(books);
        this.prefs.remapRead(this.bookById());
        this.authors.set(authors);
        this.meta.set(meta);
        this.loaded.set(true);
      },
      error: () => this.error.set('No se pudo cargar el catálogo.'),
    });
  }

  categoryLabel(id: string): string {
    return this.meta()?.categories.find((c) => c.id === id)?.label ?? id;
  }

  subgenreLabel(id: string): string {
    for (const c of this.meta()?.categories ?? []) {
      const s = c.subgenres?.find((x) => x.id === id);
      if (s) return s.label;
    }
    return id;
  }
}
