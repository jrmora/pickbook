import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { map } from 'rxjs';
import { BookCard } from './book-card';
import { CatalogService } from './catalog.service';
import { Book } from './models';
import { PrefsService } from './prefs.service';

const PAGE = 48;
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
        @for (c of catalog.meta()?.categories; track c.id) {
          <button class="pill" [class.active]="params().cat === c.id" (click)="setCategory(c.id)">
            {{ c.icon }} {{ c.label }} <small>{{ c.count }}</small>
          </button>
        }
      </div>

      @if (subgenres().length) {
        <div class="chip-row sub" role="group" aria-label="Subgéneros">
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
        <select [value]="params().saga" (change)="setParam('saga', $any($event.target).value)" aria-label="Sagas">
          <option value="">Sagas: todo</option>
          <option value="start">Sin spoilers: independientes o 1.º de saga</option>
          <option value="only">Solo libros de saga</option>
        </select>
        <select [value]="params().read" (change)="setParam('read', $any($event.target).value)" aria-label="Leídos">
          <option value="">Leídos: todos</option>
          <option value="hide">Ocultar leídos ({{ prefs.read().size }})</option>
          <option value="only">Solo leídos</option>
        </select>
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
        saga: p.get('saga') ?? '',
        sort: p.get('sort') ?? '',
        read: p.get('read') ?? '',
      })),
    ),
    { requireSync: true },
  );

  protected readonly subgenres = computed(
    () => this.catalog.meta()?.categories.find((c) => c.id === this.params().cat)?.subgenres ?? [],
  );

  protected readonly results = computed(() => {
    const { q, cat, sub, lib, saga, sort, read } = this.params();
    const done = this.prefs.read();
    const terms = norm(q).split(/\s+/).filter(Boolean);
    const list = this.catalog.books().filter((b) => {
      if (cat && b.category !== cat) return false;
      if (sub && !b.subgenres.includes(sub)) return false;
      if (lib && !b.libraries.includes(lib)) return false;
      if (read === 'hide' && done.has(b.id)) return false;
      if (read === 'only' && !done.has(b.id)) return false;
      if (saga === 'only' && !b.series) return false;
      if (saga === 'start' && b.series && (b.series.readAfter?.length || b.series.readAfterMissing?.length)) return false;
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
    this.router.navigate([], { queryParams, queryParamsHandling: 'merge', replaceUrl: true });
  }
}
