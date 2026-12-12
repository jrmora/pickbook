import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { map } from 'rxjs';
import { BookCard } from './book-card';
import { CatalogService } from './catalog.service';
import { Book, Category, Subgenre } from './models';
import { PrefsService } from './prefs.service';

const PAGE = 48;
const ADULT_READING = 'lecturas-adultos';
const OTHER_TOPICS = 'otros-temas';
const READING_GENRES = [
  ['contemporanea', 'Novela contemporánea'],
  ['novela-historica', 'Novela histórica'],
  ['misterio-thriller', 'Misterio y thriller'],
  ['romance', 'Romance'],
  ['fantasia-ciencia-ficcion', 'Fantasía y ciencia ficción'],
  ['desarrollo-personal', 'Desarrollo personal'],
  ['biografia', 'Biografías y memorias'],
  ['psicologia-filosofia', 'Psicología y filosofía'],
  ['historia-divulgacion', 'Historia y divulgación'],
  ['religion', 'Espiritualidad y religión'],
] as const;
const NOVEL_GENRES = READING_GENRES.slice(0, 5).map(([id]) => id);
const OTHER_CATEGORIES = new Set([
  'juvenil', 'comic', 'poesia', 'biografia', 'ensayo', 'historia', 'ciencia', 'bienestar',
  'practica', 'arte', 'religion', 'idiomas', 'referencia',
]);

function isAdultReading(book: Book): boolean {
  return book.audience === 'adult' && (book.category === 'novela'
    || READING_GENRES.some(([id]) => book.browseFilters?.includes(id)));
}

function matchesReadingGenre(book: Book, genre: string): boolean {
  if (!isAdultReading(book)) return false;
  if (genre === 'otras-novelas') {
    return book.category === 'novela' && !NOVEL_GENRES.some((id) => book.browseFilters?.includes(id));
  }
  return !!book.browseFilters?.includes(genre);
}
// Remembers how many cards were shown per filter so going back restores the scroll position.
const shownByQuery = new Map<string, number>();

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

@Component({
  selector: 'app-browse',
  imports: [BookCard],
  template: `
    <section class="filters">
      <input
        class="search"
        type="search"
        placeholder="Buscar por título, autor o saga…"
        [value]="params().q"
        (input)="setParam('q', $any($event.target).value)"
      />

      <div class="chip-row" role="group" aria-label="Categorías">
        <button class="pill" [class.active]="!params().cat" (click)="setCategory(null)">Todo</button>
        @for (c of filters(); track c.id) {
          <button class="pill" [class.active]="params().cat === c.id" (click)="setCategory(c.id)">
            {{ c.icon }} {{ c.label }} <small>{{ c.count }}</small>
          </button>
        }
        @if (legacyCategory(); as c) {
          <button class="pill active" (click)="setCategory(c.id)">{{ c.icon }} {{ c.label }} <small>{{ c.count }}</small></button>
        }
      </div>

      @if (subgenres().length) {
        <div class="chip-row sub" [class.expanded]="params().cat === 'lecturas-adultos'" role="group" aria-label="Subgéneros">
          <button class="pill" [class.active]="!params().sub" (click)="setParam('sub', null)">Todos los géneros</button>
          @for (s of subgenres(); track s.id) {
            <button class="pill" [class.active]="params().sub === s.id" (click)="setParam('sub', s.id)">
              {{ s.label }} <small>{{ s.count }}</small>
            </button>
          }
        </div>
      }

      <div class="row">
        <select [value]="params().lib" (change)="setParam('lib', $any($event.target).value)" aria-label="Biblioteca">
          <option value="">Todas las bibliotecas</option>
          @for (l of catalog.meta()?.libraries; track l.name) {
            <option [value]="l.name">{{ l.name }} ({{ l.count }})</option>
          }
        </select>
        <div class="read-filters" role="group" aria-label="Leídos">
          <button type="button" class="pill" [class.active]="!params().read" [attr.aria-pressed]="!params().read" (click)="setParam('read', null)">Todos</button>
          <button type="button" class="pill" [class.active]="params().read === 'hide'" [attr.aria-pressed]="params().read === 'hide'" (click)="setParam('read', 'hide')">Ocultar leídos ({{ prefs.read().size }})</button>
          <button type="button" class="pill" [class.active]="params().read === 'only'" [attr.aria-pressed]="params().read === 'only'" (click)="setParam('read', 'only')">Solo leídos</button>
        </div>
        <button type="button" class="pill" aria-label="Quiero leer" title="Quiero leer" [class.active]="params().wanted === '1'"
          [attr.aria-pressed]="params().wanted === '1'"
          (click)="setParam('wanted', params().wanted === '1' ? null : '1')">♡</button>
        <select [value]="params().sort" (change)="setParam('sort', $any($event.target).value)" aria-label="Orden">
          <option value="">Mejor valorados</option>
          <option value="recent">Más recientes</option>
          <option value="title">Título A-Z</option>
          <option value="old">Más antiguos</option>
        </select>
        <button class="surprise" (click)="surprise()" [disabled]="!results().length">🎲 Sorpréndeme</button>
      </div>
    </section>

    @if (catalog.error(); as err) {
      <p class="empty">{{ err }}</p>
    } @else if (!catalog.loaded()) {
      <p class="empty">Cargando catálogo…</p>
    } @else {
      <p class="count">{{ results().length }} libros</p>
      <div class="grid">
        @for (b of visible(); track b.id; let i = $index) {
          <app-book-card [book]="b" [eager]="i < 8" />
        } @empty {
          <p class="empty">Ningún libro coincide con estos filtros.</p>
        }
      </div>
      @if (visible().length < results().length) {
        <button class="more" (click)="showMore()">Ver más</button>
      }
    }
  `,
})
export class Browse {
  protected readonly catalog = inject(CatalogService);
  protected readonly prefs = inject(PrefsService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly PAGE = PAGE;
  protected readonly limit = signal(shownByQuery.get(location.search) ?? PAGE);

  protected readonly params = toSignal(
    this.route.queryParamMap.pipe(
      map((p) => ({
        q: p.get('q') ?? '',
        cat: p.get('cat') ?? '',
        sub: p.get('sub') ?? '',
        lib: p.get('lib') ?? '',
        sort: p.get('sort') ?? '',
        read: p.get('read') ?? '',
        wanted: p.get('wanted') ?? '',
      })),
    ),
    { requireSync: true },
  );

  protected readonly subgenres = computed((): Subgenre[] => {
    const cat = this.params().cat;
    const books = this.catalog.books();
    if (cat === ADULT_READING) {
      return [...READING_GENRES, ['otras-novelas', 'Otras novelas y relatos'] as const]
        .map(([id, label]) => ({ id, label, count: books.filter((book) => matchesReadingGenre(book, id)).length }));
    }
    if (cat === OTHER_TOPICS) {
      return (this.catalog.meta()?.categories ?? [])
        .filter((category) => OTHER_CATEGORIES.has(category.id))
        .map(({ id, label, count }) => ({ id, label, count }));
    }
    return this.catalog.meta()?.categories.find((c) => c.id === cat)?.subgenres ?? [];
  });

  protected readonly filters = computed((): Category[] => {
    const meta = this.catalog.meta();
    if (!meta) return [];
    const books = this.catalog.books();
    const categories = meta.categories.filter((c) => c.id === 'infantil').map((c) => ({ ...c, label: 'Niños' }));
    return [
      { id: ADULT_READING, label: 'Adultos', icon: '📚', count: books.filter(isAdultReading).length },
      ...categories,
      { id: OTHER_TOPICS, label: 'Otros temas', icon: '🗂️',
        count: books.filter((book) => OTHER_CATEGORIES.has(book.category)).length },
    ];
  });
  protected readonly legacyCategory = computed(() => {
    const id = this.params().cat;
    return id && !this.filters().some((filter) => filter.id === id)
      ? this.catalog.meta()?.browseFilters?.find((category) => category.id === id)
        ?? this.catalog.meta()?.categories.find((category) => category.id === id)
      : undefined;
  });

  protected readonly results = computed(() => {
    const { q, cat, sub, lib, sort, read, wanted } = this.params();
    const done = this.prefs.read();
    const wantedBooks = this.prefs.want();
    const terms = norm(q).split(/\s+/).filter(Boolean);
    const list = this.catalog.books().filter((b) => {
      if (cat === ADULT_READING) {
        if (!isAdultReading(b) || (sub && !matchesReadingGenre(b, sub))) return false;
      } else if (cat === OTHER_TOPICS) {
        if (!OTHER_CATEGORIES.has(b.category) || (sub && b.category !== sub)) return false;
      } else {
        if (cat && b.category !== cat && !b.browseFilters?.includes(cat)) return false;
        if (sub && !b.subgenres.includes(sub)) return false;
      }
      if (lib && !b.libraries.includes(lib)) return false;
      if (read === 'hide' && done.has(b.id)) return false;
      if (read === 'only' && !done.has(b.id)) return false;
      if (wanted === '1' && !wantedBooks.has(b.id)) return false;
      if (terms.length) {
        const hay = norm(`${b.title} ${b.authorName ?? ''} ${b.series?.name ?? ''} ${b.originalTitle ?? ''}`);
        return terms.every((t) => hay.includes(t));
      }
      return true;
    });
    const recent = (a: Book, b: Book) => (b.year ?? 0) - (a.year ?? 0);
    const score = (b: Book) => b.rating?.score ?? b.rating?.average ?? 0;
    const by: Record<string, (a: Book, b: Book) => number> = {
      title: (a, b) => a.title.localeCompare(b.title, 'es'),
      recent,
      old: (a, b) => (a.year ?? 9999) - (b.year ?? 9999),
      '': (a, b) => score(b) - score(a) || recent(a, b),
    };
    return list.sort(by[sort] ?? by['']);
  });

  protected readonly visible = computed(() => this.results().slice(0, this.limit()));

  showMore() {
    this.limit.update((n) => n + PAGE);
    shownByQuery.set(location.search, this.limit());
  }

  setCategory(cat: string | null) {
    this.navigate({ cat, sub: null });
  }

  setParam(key: string, value: string | null) {
    this.navigate({ [key]: value || null });
  }

  surprise() {
    const list = this.results();
    const pick = list[Math.floor(Math.random() * list.length)];
    this.router.navigate(['/libro', pick.id]);
  }

  private navigate(queryParams: Record<string, string | null>) {
    this.limit.set(PAGE);
    this.router.navigate([], { queryParams: { ...queryParams, saga: null }, queryParamsHandling: 'merge', replaceUrl: true });
  }
}
