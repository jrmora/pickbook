import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { BackLink } from './back-link';
import { BookCard } from './book-card';
import { CatalogService } from './catalog.service';

@Component({
  selector: 'app-author-detail',
  imports: [BackLink, RouterLink, BookCard],
  template: `
    @if (author(); as a) {
      <article class="author-page">
        <header class="author-head">
          @if (a.photo) {
            <img class="portrait" [src]="a.photo" [alt]="a.displayName" />
          }
          <div class="author-body">
            <div class="detail-title">
              <h1>{{ a.displayName }}</h1>
              <app-back-link />
            </div>
            @if (a.lifespan || a.description) {
              <p class="muted">{{ a.lifespan }}{{ a.lifespan && a.description ? ' · ' : '' }}{{ a.description }}</p>
            }
            @if (a.bio) {
              <p class="synopsis">{{ a.bio }}</p>
            }
            @if (a.wikipedia) {
              <a [href]="a.wikipedia" target="_blank" rel="noopener">Leer más en Wikipedia ↗</a>
            }
          </div>
        </header>

        <h2>En español en las bibliotecas ({{ books().length }})</h2>
        <div class="grid">
          @for (b of books(); track b.id) {
            <app-book-card [book]="b" />
          }
        </div>

        @if (a.otherBooks.length) {
          <h2>En francés o inglés en las bibliotecas ({{ a.otherBooks.length }})</h2>
          <ul class="other-books">
            @for (o of a.otherBooks; track o.url) {
              <li>
                <a [href]="o.url" target="_blank" rel="noopener">{{ o.title }}</a>
                <span class="muted"> · {{ o.language }}{{ o.year ? ' · ' + o.year : '' }}</span>
              </li>
            }
          </ul>
        }
      </article>
    } @else if (catalog.loaded()) {
      <app-back-link />
      <p class="empty">Autor no encontrado. <a routerLink="/">Volver</a></p>
    } @else {
      <app-back-link />
      <p class="empty">Cargando…</p>
    }
  `,
})
export class AuthorDetail {
  protected readonly catalog = inject(CatalogService);
  readonly id = input.required<string>();

  protected readonly author = computed(() => this.catalog.authorById().get(this.id()));
  protected readonly books = computed(() =>
    [...(this.catalog.booksByAuthor().get(this.id()) ?? [])].sort((a, b) => {
      if (a.series && b.series && a.series.name === b.series.name) return (a.series.position ?? 0) - (b.series.position ?? 0);
      return (b.year ?? 0) - (a.year ?? 0);
    }),
  );
}
