import { Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { BackLink } from './back-link';
import { CatalogService } from './catalog.service';
import { PrefsService } from './prefs.service';

@Component({
  selector: 'app-book-detail',
  imports: [BackLink, RouterLink],
  template: `
    <app-back-link />
    @if (book(); as b) {
      <article class="detail">
        <div class="detail-cover">
          @if (b.cover) {
            <img [src]="b.cover" [alt]="'Portada de ' + b.title" />
          } @else {
            <div class="fallback big"><span>{{ b.title }}</span></div>
          }
        </div>
        <div class="detail-body">
          <h1>{{ b.title }}</h1>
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

          @if (b.series; as s) {
            <section class="saga">
              <h2>Saga: {{ s.name }}{{ s.position ? ' · libro ' + s.position : '' }}{{ s.total ? ' de ' + s.total : '' }}</h2>
              @if (before().length || s.readAfterMissing?.length) {
                <p class="warn">Para evitar spoilers, lee antes:</p>
                <ul>
                  @for (p of before(); track p.id) {
                    <li><a [routerLink]="['/libro', p.id]">{{ p.title }}</a></li>
                  }
                  @for (t of s.readAfterMissing; track t) {
                    <li>{{ t }} <span class="muted">(no está en español en las bibliotecas)</span></li>
                  }
                </ul>
              } @else {
                <p class="ok">Puedes empezar por aquí.</p>
              }
              @if (s.note) {
                <p class="muted">{{ s.note }}</p>
              }
              @if (sagaBooks().length > 1) {
                <p class="muted">Toda la saga en español en las bibliotecas:</p>
                <ol class="saga-list">
                  @for (p of sagaBooks(); track p.id) {
                    <li [class.current]="p.id === b.id" [class.done]="prefs.isRead(p.id)">
                      <a [routerLink]="['/libro', p.id]">{{ p.series?.position ? p.series?.position + '. ' : '' }}{{ p.title }}</a>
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
      <p class="empty">Libro no encontrado. <a routerLink="/">Volver</a></p>
    } @else {
      <p class="empty">Cargando…</p>
    }
  `,
})
export class BookDetail {
  protected readonly catalog = inject(CatalogService);
  protected readonly prefs = inject(PrefsService);
  readonly id = input.required<string>();

  protected readonly originalFor = signal<string | null>(null);
  protected readonly book = computed(() => this.catalog.bookById().get(this.id()));
  protected readonly before = computed(() =>
    (this.book()?.series?.readAfter ?? []).map((id) => this.catalog.bookById().get(id)).filter((b) => !!b),
  );
  protected readonly sagaBooks = computed(() => {
    const s = this.book()?.series;
    return s ? (this.catalog.booksBySeries().get(s.name) ?? []) : [];
  });
}
