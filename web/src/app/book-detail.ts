import { Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { BackLink } from './back-link';
import { CatalogService } from './catalog.service';
import { AlternateCover, CoverLookupService } from './cover-lookup.service';
import { Book } from './models';
import { PrefsService } from './prefs.service';

@Component({
  selector: 'app-book-detail',
  imports: [BackLink, RouterLink],
  template: `
    @if (book(); as b) {
      <article class="detail">
        <div class="detail-cover">
          @if (displayCover(); as cover) {
            <img [src]="cover.url" [alt]="'Portada de ' + b.title" (error)="coverFailed(b.id)" />
            @if (cover.source) {
              <p class="muted small">Portada de otra edición · <a [href]="cover.source" target="_blank" rel="noopener">Open Library ↗</a></p>
            }
          } @else {
            <div class="fallback big"><span>{{ b.title }}</span></div>
            @if (b.authorName) {
              <button type="button" class="link-btn" [disabled]="coverLoading() === b.id" (click)="findCover(b)">
                {{ coverLoading() === b.id ? 'Buscando portada…' : 'Buscar portada en Open Library' }}
              </button>
            }
            @if (coverMessage()?.id === b.id) {
              <p class="muted small" role="status">{{ coverMessage()?.text }}</p>
            }
          }
        </div>
        <div class="detail-body">
          <div class="detail-title">
            <h1>{{ b.title }}</h1>
            <app-back-link />
          </div>
          @if (b.lgbtiSource) {
            <p class="topic-label">Temática LGBTI</p>
          }
          @if (b.subtitle) {
            <p class="subtitle">{{ b.subtitle }}</p>
          }
          <p class="by">
            @if (b.authorId) {
              <a [routerLink]="['/autor', b.authorId]">{{ b.authorName }}</a>
            } @else {
              {{ b.authorName }}
            }
            @if (b.year) {
              · {{ b.year }}
            }
            @if (b.pages) {
              · {{ b.pages }} págs.
            }
          </p>
          @let read = prefs.isRead(b.id);
          <button type="button" class="read-btn" [class.on]="read" [attr.aria-pressed]="read" [disabled]="!prefs.readReady()" (click)="prefs.toggleRead(b.id)">
            {{ read ? '✓ Leído' : 'Marcar como leído' }}
          </button>
          @let wanted = prefs.isWanted(b.id);
          <button type="button" class="want-btn" [class.on]="wanted" [attr.aria-pressed]="wanted" [disabled]="!prefs.wantReady()" (click)="prefs.toggleWant(b.id)">
            {{ wanted ? '♥ En Quiero leer' : '♡ Quiero leer' }}
          </button>
          @if (b.originalTitle) {
            <p class="muted">Título original: {{ b.originalTitle }}</p>
          }
          <div class="chips">
            <a class="chip" [routerLink]="['/']" [queryParams]="{ cat: b.category }">{{ catalog.categoryLabel(b.category) }}</a>
            @for (s of b.subgenres; track s) {
              <a class="chip" [routerLink]="['/']" [queryParams]="{ cat: b.category, sub: s }">{{ catalog.subgenreLabel(s) }}</a>
            }
            @if (b.rating) {
              <span class="chip muted">★ {{ b.rating.average.toFixed(1) }} ({{ b.rating.count }})</span>
            }
          </div>

          @if (b.films?.length) {
            <section class="films">
              <h2>Películas relacionadas</h2>
              <ul>
                @for (film of b.films; track film.id) {
                  <li>
                    <a [href]="'https://www.wikidata.org/wiki/' + film.id" target="_blank" rel="noopener">{{ film.title }}{{ film.year ? ' (' + film.year + ')' : '' }} ↗</a>
                  </li>
                }
              </ul>
              <p class="muted small">Según Wikidata; puede incluir películas inspiradas en el libro.</p>
            </section>
          }

          @if (b.series; as s) {
            <section class="saga">
              <h2>Saga: {{ s.name }}{{ s.position ? ' · libro ' + s.position : '' }}{{ s.total ? ' de ' + s.total : '' }}</h2>
              @if (before().length || s.readAfterMissing?.length) {
                <p class="warn">Para evitar spoilers, lee antes:</p>
                @if (s.works; as works) {
                  <ul>
                    @for (work of works; track work.position) {
                      @if (s.position && work.position < s.position) {
                        <li>
                          @if (work.bookId; as id) {
                            <a [routerLink]="['/libro', id]">{{ work.title }}</a>
                          } @else {
                            {{ work.title }} <span class="muted">(sin ficha en PickBook)</span>
                          }
                        </li>
                      }
                    }
                  </ul>
                } @else {
                  <ul>
                    @for (p of before(); track p.id) {
                      <li><a [routerLink]="['/libro', p.id]">{{ p.title }}</a></li>
                    }
                    @for (t of s.readAfterMissing; track t) {
                      <li>{{ t }} <span class="muted">(sin ficha en PickBook)</span></li>
                    }
                  </ul>
                }
              } @else {
                <p class="ok">Puedes empezar por aquí.</p>
              }
              @if (s.note) {
                <p class="muted">{{ s.note }}</p>
              }
              @if (s.works; as works) {
                <p class="muted">Orden completo de las novelas. Los títulos sin enlace no tienen ficha en PickBook:</p>
                <ol class="saga-list">
                  @for (work of works; track work.position) {
                    <li [value]="work.position" [class.current]="work.bookId === b.id" [class.done]="work.bookId && prefs.isRead(work.bookId)">
                      @if (work.bookId; as id) {
                        <a [routerLink]="['/libro', id]">{{ work.title }}</a>
                      } @else {
                        {{ work.title }} <span class="muted">(sin ficha en PickBook)</span>
                      }
                    </li>
                  }
                </ol>
                @if (s.source) {
                  <p class="muted">Orden: <a [href]="s.source" target="_blank" rel="noopener">sitio de la autora ↗</a>.</p>
                }
              } @else if (sagaBooks().length > 1) {
                <p class="muted">Libros de la saga registrados en PickBook:</p>
                <ol class="saga-list">
                  @for (p of sagaBooks(); track p.id; let i = $index) {
                    <li [value]="p.series?.position ?? i + 1" [class.current]="p.id === b.id" [class.done]="prefs.isRead(p.id)">
                      <a [routerLink]="['/libro', p.id]">{{ p.title }}</a>
                    </li>
                  }
                </ol>
              }
            </section>
          }

          @if (b.synopsis) {
            <section>
              <h2>Sinopsis</h2>
              @let lang = b.synopsisLang === 'fr' ? 'francés' : 'inglés';
              @if (b.synopsisOriginal) {
                @let original = originalFor() === b.id;
                <p class="synopsis" [attr.lang]="original ? b.synopsisLang : 'es'">{{ original ? b.synopsisOriginal : b.synopsis }}</p>
                <p class="muted">
                  {{ original ? 'Texto original en ' + lang + '.' : 'Traducción automática del ' + lang + '.' }}
                  <button type="button" class="link-btn" (click)="originalFor.set(original ? null : b.id)">
                    {{ original ? 'Ver en español' : 'Leer el original' }}
                  </button>
                </p>
              } @else {
                <p class="synopsis">{{ b.synopsis }}</p>
                @if (b.synopsisLang && b.synopsisLang !== 'es') {
                  <p class="muted">Sinopsis en {{ lang }} (fuente original).</p>
                }
              }
              @if (b.longerCatalogSynopsisUrl) {
                <p class="muted">La biblioteca tenía una sinopsis más extensa al actualizar el catálogo; puede estar en otro idioma.
                  <a [href]="b.longerCatalogSynopsisUrl" target="_blank" rel="noopener">Consultar la ficha ↗</a>
                </p>
              }
            </section>
          } @else {
            <section>
              <h2>Sinopsis</h2>
              <p class="muted">No hay sinopsis en PickBook. <a [href]="b.catalogUrl" target="_blank" rel="noopener">Consultar la ficha de la biblioteca ↗</a>.</p>
            </section>
          }

          <section>
            <h2>Dónde está</h2>
            @if (b.editions; as editions) {
              <p class="muted">{{ editions.length }} ediciones en las bibliotecas:</p>
              @for (e of editions; track e.id) {
                <div class="edition">
                  <p class="edition-head">
                    {{ e.year ?? 's. f.' }}{{ e.publisher ? ' · ' + e.publisher : '' }}{{ e.isbn ? ' · ISBN ' + e.isbn : '' }}
                  </p>
                  <ul class="libs-list">
                    @for (l of e.libraries; track l) {
                      <li><a [routerLink]="['/']" [queryParams]="{ lib: l }">{{ l }}</a></li>
                    }
                  </ul>
                  <a class="button" [href]="e.catalogUrl" target="_blank" rel="noopener">Ver esta edición en el catálogo ↗</a>
                </div>
              }
            } @else {
              <ul class="libs-list">
                @for (l of b.libraries; track l) {
                  <li>
                    <a [routerLink]="['/']" [queryParams]="{ lib: l }">{{ l }}</a>
                  </li>
                }
              </ul>
              <a class="button" [href]="b.catalogUrl" target="_blank" rel="noopener">
                Ver disponibilidad y reservar en el catálogo ↗
              </a>
            }
          </section>

          @if (!b.editions && (b.publisher || b.isbn || b.contributors)) {
            <p class="muted small">
              {{ b.publisher }}{{ b.isbn ? ' · ISBN ' + b.isbn : '' }}{{ b.contributors ? ' · ' + b.contributors : '' }}
            </p>
          }
        </div>
      </article>
    } @else if (catalog.loaded()) {
      <app-back-link />
      <p class="empty">Libro no encontrado. <a routerLink="/">Volver</a></p>
    } @else {
      <app-back-link />
      <p class="empty">Cargando…</p>
    }
  `,
})
export class BookDetail {
  protected readonly catalog = inject(CatalogService);
  protected readonly prefs = inject(PrefsService);
  private readonly coverLookup = inject(CoverLookupService);
  readonly id = input.required<string>();

  protected readonly originalFor = signal<string | null>(null);
  protected readonly book = computed(() => this.catalog.bookById().get(this.id()));
  protected readonly foundCover = signal<{ id: string; cover: AlternateCover } | null>(null);
  protected readonly failedCover = signal<string | null>(null);
  protected readonly coverLoading = signal<string | null>(null);
  protected readonly coverMessage = signal<{ id: string; text: string } | null>(null);
  protected readonly displayCover = computed(() => {
    const book = this.book();
    if (!book) return null;
    if (book.cover && this.failedCover() !== book.id) {
      return { url: book.cover, source: book.coverAlternative ? book.coverSource : undefined };
    }
    const found = this.foundCover();
    return found?.id === book.id ? found.cover : null;
  });

  protected async findCover(book: Book) {
    this.coverLoading.set(book.id);
    this.coverMessage.set(null);
    try {
      const cover = await this.coverLookup.find(book);
      if (this.book()?.id !== book.id) return;
      if (cover) this.foundCover.set({ id: book.id, cover });
      else this.coverMessage.set({ id: book.id, text: 'No se encontró una portada que se pueda identificar con seguridad.' });
    } catch (error) {
      console.error('Open Library cover search failed', error);
      if (this.book()?.id === book.id) this.coverMessage.set({ id: book.id, text: 'No se pudo buscar la portada. Inténtalo de nuevo.' });
    } finally {
      if (this.coverLoading() === book.id) this.coverLoading.set(null);
    }
  }

  protected coverFailed(id: string) {
    if (this.foundCover()?.id === id) {
      this.foundCover.set(null);
      this.coverMessage.set({ id, text: 'No se pudo cargar la portada encontrada. Inténtalo de nuevo.' });
    } else {
      this.failedCover.set(id);
      this.coverMessage.set({ id, text: 'No se pudo cargar la portada. Puedes buscar otra edición.' });
    }
  }
  protected readonly before = computed(() =>
    (this.book()?.series?.readAfter ?? []).map((id) => this.catalog.bookById().get(id)).filter((b) => !!b),
  );
  protected readonly sagaBooks = computed(() => {
    const s = this.book()?.series;
    return s ? (this.catalog.booksBySeries().get(s.name) ?? []) : [];
  });
}
